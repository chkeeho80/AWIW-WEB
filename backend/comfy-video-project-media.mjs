import { isObject as plain } from './plain-values.mjs';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { mediaToolPath as tool } from './media-tools.mjs';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import { boundedWebpPreview } from './bounded-image-preview.mjs';
import { fail } from './app-error.mjs';
import { watchFfmpeg, FFMPEG_STALL_MS } from './ffmpeg-watch.mjs';
import { fileSignatureMs as fingerprint } from './file-paths.mjs';
import { mimeTypesFor } from './media-types.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const AUDIO_MAX_SECONDS = 3600;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rate = value => { const [a, b = 1] = String(value || 0).split('/').map(Number); return a / b; };
const identity = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\x00-\x1f/\\]/.test(value);
const FORMATS = mimeTypesFor(['mp4', 'webm', 'avi', 'webp']);
const EVIDENCE_METHOD = 'video-decode-evidence-v1';
const EVIDENCE_MAX_FRAMES = 100000, EVIDENCE_MAX_BYTES = 16 * 1024 * 1024;
const PREVIEW_SHEET_WIDTH = 1024;
const ANIMATED_WEBP_LIMITS = Object.freeze({ duration: 20, frames: 600, side: 2048, pixels: 2097152, totalPixels: 125829120 });
function checkAnimatedWebp({ width, height, fps, duration }) {
  const frames = Math.max(1, Math.round(duration * fps)), limits = ANIMATED_WEBP_LIMITS;
  if (duration > limits.duration || frames > limits.frames) throw fail(413, 'Animated WebP supports up to 20 seconds and 600 frames. Make a shorter video or lower its FPS.');
  if (width > limits.side || height > limits.side || width * height > limits.pixels) throw fail(413, 'Animated WebP supports sides up to 2048 pixels and 2 megapixels per frame. Choose a smaller video size.');
  if (width * height * frames > limits.totalPixels) throw fail(413, 'This animated WebP would exceed the bounded animation memory budget. Reduce its dimensions, duration or FPS; video formats support longer videos.');
}
function reference(value) {
  if (!plain(value) || Object.keys(value).some(key => !['source', 'sourceRevision', 'promptId', 'fileIndex', 'time', 'at', 'signal'].includes(key))
    || value.sourceRevision !== undefined && (typeof value.sourceRevision !== 'string' || !/^[a-f0-9]{64}$/i.test(value.sourceRevision))) {
    throw fail(400, 'Choose a recorded video result. File paths and remote URLs are not accepted.');
  }
  if (value.source !== undefined && (value.promptId !== undefined || value.fileIndex !== undefined)) throw fail(400, 'Choose one video source.');
  const selected = value.source ?? { kind: 'job', promptId: value.promptId, fileIndex: value.fileIndex };
  if (plain(selected) && selected.kind === 'asset' && typeof selected.assetId === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(selected.assetId)
    && Object.keys(selected).every(key => ['kind', 'assetId'].includes(key))) return { source: { kind: 'asset', assetId: selected.assetId } };
  if (!plain(selected) || selected.kind !== 'job' || !identity(selected.promptId) || !Number.isSafeInteger(selected.fileIndex) || selected.fileIndex < 0 || selected.fileIndex > 4096
    || selected.environmentId !== undefined && !identity(selected.environmentId)
    || Object.keys(selected).some(key => !['kind', 'promptId', 'fileIndex', 'environmentId'].includes(key))) throw fail(400, 'Choose a recorded job video or registered Gallery video. Paths and URLs are not accepted.');
  return value.source ? { source: { kind: 'job', promptId: selected.promptId, fileIndex: selected.fileIndex, ...(selected.environmentId === undefined ? {} : { environmentId: selected.environmentId }) } } : { promptId: selected.promptId, fileIndex: selected.fileIndex };
}
const sourceReference = ref => ref.source || { kind: 'job', promptId: ref.promptId, fileIndex: ref.fileIndex };
const sourceUrl = (environmentId, ref) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/project-sources/${ref.kind === 'asset' ? `asset/${encodeURIComponent(ref.assetId)}` : `job/${encodeURIComponent(ref.promptId)}/${ref.fileIndex}`}/file`;
function audioReference(value) {
  if (!plain(value) || Object.keys(value).some(key => !['source', 'sourceRevision', 'signal'].includes(key))
    || value.sourceRevision !== undefined && !/^[a-f0-9]{64}$/.test(value.sourceRevision)) {
    throw fail(400, 'Choose a recorded audio asset or uploaded audio file. Paths and remote URLs are not accepted.');
  }
  const { source } = value;
  if (!plain(source) || !['asset', 'video-audio'].includes(source.kind) || Object.keys(source).some(key => !['kind', 'assetId'].includes(key))
    || typeof source.assetId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(source.assetId)) throw fail(400, 'Choose a registered audio or video asset. Paths and remote URLs are not accepted.');
  return { kind: source.kind, assetId: source.assetId };
}
// Looks at registered and generated videos, and converts a finished one to another file type (comfy-video-delivery.mjs).
// The work is CPU-only and serialized. References are resolved by the job
// service, so neither an HTTP path nor an FFmpeg option can become an input file.
export async function createComfyVideoProjectMedia({ directory, resolveJobFile, resolveAssetFile, resolveAudioFile, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'),
  processTimeoutMs = 600000, stallTimeoutMs = FFMPEG_STALL_MS, maxPending = 16, spawnProcess = spawn } = {}) {
  if (!directory || typeof resolveJobFile !== 'function') throw fail(500, 'Video project media requires private storage and a job-file resolver.');
  await fs.mkdir(directory, { recursive: true });
  if ((await fs.lstat(directory)).isSymbolicLink()) throw fail(403, 'Video project media storage must be a private directory.');
  const root = await fs.realpath(directory), records = new Map(), loading = new Map(), reserved = new Set(), queue = [], pending = new Set();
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
  // seconds: the length of video an FFmpeg run writes (an export step); its time limit grows with it and a stall stops it (ffmpeg-watch.mjs).
  function execute(binary, args, signal, limit = 2 * 1024 * 1024, rejectErrorOutput = false, seconds = 0) {
    check(signal);
    return new Promise((resolve, reject) => {
      let child, finished = false, failure, size = 0, errorSize = 0; const chunks = [], errors = [];
      const finish = (error, output) => { if (finished) return; finished = true; watch.clear(); signal.removeEventListener('abort', abort); error ? reject(error) : resolve(output); };
      const stop = error => { if (!failure) failure = error; child?.kill('SIGKILL'); };
      const abort = () => stop(closed ? stopped() : canceled());
      const keep = data => { if (errorSize >= 8192 || !data.length) return; const part = data.subarray(0, 8192 - errorSize); errorSize += part.length; errors.push(part); };
      const watch = watchFfmpeg({ args, seconds, baseMs: processTimeoutMs, stallMs: stallTimeoutMs,
        onTimeout: () => stop(fail(408, 'Video processing exceeded its time limit.')), onStall: () => stop(fail(408, 'Video processing stopped making progress for two minutes, so it was stopped.')) });
      signal.addEventListener('abort', abort, { once: true });
      try { child = spawnProcess(binary, watch.args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (error) { finish(error); return; }
      child.stdout.on('data', data => { size += data.length; if (size > limit) stop(fail(413, 'Video processing output exceeded its limit.')); else chunks.push(data); });
      child.stderr.on('data', data => keep(watch.text(data)));
      child.on('error', error => finish(error.code === 'ENOENT' ? fail(503, 'FFmpeg or FFprobe is unavailable. Reinstall AWIW dependencies.') : error));
      child.on('close', code => {
        keep(watch.flush());
        if (failure) { finish(failure); return; }
        if (code !== 0) { finish(fail(422, 'The video could not be processed. ' + Buffer.concat(errors).toString('utf8').trim().slice(-1200))); return; }
        if (rejectErrorOutput && errorSize) { finish(fail(422, 'The complete evidence could not be decoded without media errors.')); return; }
        finish(null, Buffer.concat(chunks));
      });
    });
  }
  const inputOptions = ['-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi'];
  const audioInputOptions = ['-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'wav,mp3,flac,ogg,mov,aac'];
  async function inspectAudio(file, signal, nativeVideo = false) {
    const bytes = await execute(ffprobePath, ['-v', 'error', ...(nativeVideo ? inputOptions : audioInputOptions), '-show_entries', 'stream=codec_type,start_time,duration,sample_rate,channels:format=duration', '-of', 'json', file], signal);
    let data; try { data = JSON.parse(bytes.toString('utf8')); } catch { throw fail(422, 'The audio metadata could not be read.'); }
    const stream = data.streams?.find(item => item.codec_type === 'audio'), duration = Number(stream?.duration || data.format?.duration);
    if (!stream) throw fail(422, 'The selected file has no audio stream.');
    if (!Number.isFinite(duration) || duration <= 0 || duration > AUDIO_MAX_SECONDS || !Number.isFinite(Number(stream.sample_rate))
      || Number(stream.sample_rate) < 8000 || Number(stream.sample_rate) > 192000 || !Number.isInteger(stream.channels) || stream.channels < 1 || stream.channels > 8) {
      throw fail(413, 'Choose readable audio up to one hour long, with up to eight channels and a sample rate from 8 to 192 kHz.');
    }
    return { duration, sampleRate: Number(stream.sample_rate), channels: stream.channels,
      startTime: stream.start_time !== undefined && Number.isFinite(Number(stream.start_time)) ? Number(stream.start_time) : null };
  }
  async function inspect(file, signal) {
    const bytes = await execute(ffprobePath, ['-v', 'error', ...inputOptions, '-show_entries', 'stream=codec_type,codec_name,profile,pix_fmt,color_transfer,color_space,color_primaries,color_range,sample_aspect_ratio,width,height,avg_frame_rate,r_frame_rate,nb_frames,start_time,duration,sample_rate,channels:stream_side_data=rotation:format=duration,format_name', '-of', 'json', file], signal);
    let data; try { data = JSON.parse(bytes.toString('utf8')); } catch { throw fail(422, 'The video metadata could not be read.'); }
    const stream = data.streams?.find(item => item.codec_type === 'video');
    if (!stream) throw fail(422, 'The selected result has no video stream.');
    let width = Number(stream.width), height = Number(stream.height);
    const rotation = Number(stream.side_data_list?.find(item => item.rotation !== undefined)?.rotation || 0);
    if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
    const duration = Number(stream.duration || data.format?.duration), fps = rate(stream.avg_frame_rate);
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || width * height > 16777216
      || !Number.isFinite(duration) || duration <= 0 || duration > 14400 || !Number.isFinite(fps) || fps <= 0 || fps > 240) throw fail(413, 'The video dimensions, duration or frame rate exceed project limits.');
    const audio = data.streams.find(item => item.codec_type === 'audio');
    return { width, height, duration, fps, hasAudio: Boolean(audio), container: String(data.format?.format_name || '') };
  }
  async function sourceFile(environmentId, value, signal) {
    if (!identity(environmentId)) throw fail(400, 'Choose a ComfyUI environment.');
    const ref = reference(value), selected = sourceReference(ref); check(signal);
    if (selected.kind === 'asset' && typeof resolveAssetFile !== 'function') throw fail(503, 'Gallery video access is unavailable.');
    const owner = selected.kind === 'job' ? selected.environmentId || environmentId : environmentId;
    const result = selected.kind === 'asset' ? await resolveAssetFile(selected.assetId) : await resolveJobFile(owner, selected.promptId, selected.fileIndex); check(signal);
    if (!result || typeof result.path !== 'string' || !path.isAbsolute(result.path)) throw fail(409, 'The recorded video is not available as a local file.');
    const stat = await fs.lstat(result.path).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw fail(409, 'The video is missing. Refresh its source before using it.'); throw error; });
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > 32 * 1024 ** 3) throw fail(413, 'The recorded video is unavailable or exceeds the project input limit.');
    const file = await fs.realpath(result.path), stamp = fingerprint(stat);
    // Implicit and explicit job environments identify the same resolved owner.
    // Inspection, continuation and export must pin one media revision for it.
    const revisionSource = selected.kind === 'job' ? { kind: 'job', promptId: selected.promptId, fileIndex: selected.fileIndex, environmentId: owner } : selected;
    const revision = result.revision || createHash('sha256').update(JSON.stringify([revisionSource, file, stamp])).digest('hex');
    if (value.sourceRevision && revision !== value.sourceRevision) throw fail(409, 'The timeline video changed. Add its current version again before exporting.');
    const assertCurrent = async () => {
      check(signal);
      await result.assertCurrent?.();
      const current = await fs.lstat(result.path).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw fail(409, 'The video was removed during processing.'); throw error; });
      if (current.isSymbolicLink() || fingerprint(current) !== stamp || await fs.realpath(result.path) !== file) throw fail(409, 'The recorded video changed during processing.');
    };
    await assertCurrent();
    return { ...ref, path: file, filename: result.filename || path.basename(file), mimeType: result.mimeType || 'video/mp4', size: stat.size, revision, url: `${sourceUrl(owner, selected)}?revision=${encodeURIComponent(revision)}`, assertCurrent };
  }
  async function source(environmentId, value, signal) {
    const item = await sourceFile(environmentId, value, signal);
    return { ...item, ...await inspect(item.path, signal) };
  }
  async function audioFile(environmentId, value, signal) {
    if (!identity(environmentId)) throw fail(400, 'Choose a ComfyUI environment.');
    const selected = audioReference(value); check(signal);
    const nativeVideo = selected.kind === 'video-audio';
    if (typeof (nativeVideo ? resolveAssetFile : resolveAudioFile) !== 'function') throw fail(503, nativeVideo ? 'Registered video audio access is unavailable.' : 'Project audio access is unavailable.');
    // Explicit native-video audio uses only the existing registered video owner.
    // Never retry an audio permission/missing-file error through another owner.
    const result = nativeVideo ? await resolveAssetFile(selected.assetId) : await resolveAudioFile(environmentId, selected); check(signal);
    if (!result || typeof result.path !== 'string' || !path.isAbsolute(result.path)) throw fail(409, 'The recorded audio is not available as a local file.');
    const stat = await fs.lstat(result.path).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw fail(409, 'The audio is missing. Choose its current source again.'); throw error; });
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > 1024 ** 3) throw fail(413, 'The audio is unavailable or exceeds the 1 GiB project input limit.');
    const file = await fs.realpath(result.path), stamp = fingerprint(stat);
    const revision = result.revision || createHash('sha256').update(JSON.stringify([selected, file, stamp])).digest('hex');
    if (value.sourceRevision !== undefined && revision !== value.sourceRevision) throw fail(409, 'The project audio changed. Choose its current version again before exporting.');
    const assertCurrent = async () => {
      check(signal); await result.assertCurrent?.();
      const current = await fs.lstat(result.path).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw fail(409, 'The audio was removed during processing.'); throw error; });
      if (current.isSymbolicLink() || fingerprint(current) !== stamp || await fs.realpath(result.path) !== file) throw fail(409, 'The recorded audio changed during processing.');
    };
    await assertCurrent();
    return { source: selected, path: file, filename: result.filename || path.basename(file), mimeType: result.mimeType || 'audio/wav', size: stat.size, revision, assertCurrent };
  }
  async function audioSource(environmentId, value, signal) {
    const item = await audioFile(environmentId, value, signal);
    return { ...item, ...await inspectAudio(item.path, signal, item.source.kind === 'video-audio') };
  }
  const audioInfo = item => ({ duration: item.duration, sampleRate: item.sampleRate, channels: item.channels, startTime: item.startTime,
    filename: item.filename, mimeType: item.mimeType, revision: item.revision });
  async function dto(record) {
    const base = `/api/comfy/environments/${encodeURIComponent(record.environmentId)}/video/project-exports/${record.id}`;
    const result = { ...structuredClone(record), url: `${base}/file`, ...(record.hasPreview ? { previewUrl: `${base}/preview`, previewMimeType: 'video/mp4' } : {}) };
    // Resolve the current private root on every read, including records created
    // before storage metadata existed. Never trust a persisted absolute path.
    delete result.storagePath; delete result.storageFolder; delete result.sizeBytes;
    result.fileAvailable = false;
    if (record.deletedAt) return result;
    try {
      await checkRoot();
      const filename = owned(`${record.id}.${record.format ?? 'mp4'}`), info = await fs.lstat(filename);
      if (info.isFile() && !info.isSymbolicLink() && info.size > 0) {
        Object.assign(result, { storagePath: filename, storageFolder: root, sizeBytes: info.size, fileAvailable: true });
      }
    } catch { /* Keep the completed receipt visible when its local file is unavailable. */ }
    return result;
  }
  const receipts = async () => (await fs.readdir(root)).filter(name => name.endsWith('.json') && UUID.test(name.slice(0, -5))).map(name => name.slice(0, -5));
  // Until 2026-12-24 Create > Video finished videos here, and a deleted work still takes those along: each one's
  // file, preview, recovery copy and receipt. Copies saved to a folder (the library) are separate files and stay.
  async function purgeExports(projectId) {
    return enqueue(async () => {
      await checkRoot(); await Promise.all((await receipts()).map(prepareRecord));
      const names = await fs.readdir(root);
      for (const { id } of [...records.values()].filter(record => record.projectId === projectId)) {
        for (const name of names) if (name.startsWith(id + '.') || name.startsWith('trash-' + id + '.'))
          await fs.unlink(owned(name)).catch(error => { if (error.code !== 'ENOENT') throw error; });
        records.delete(id);
      }
    });
  }
  // Only complete export receipts live here; active work remains in the queue.
  // A missing/damaged receipt is not cached as a successful preparation.
  async function prepareRecord(id) {
    check();
    if (!UUID.test(id) || records.has(id)) return;
    if (!loading.has(id)) {
      const reading = (async () => {
        await checkRoot();
        try {
          const filename = owned(id + '.json'), info = await fs.lstat(filename);
          if (!info.isFile() || info.isSymbolicLink() || info.size > 256 * 1024) return;
          const item = JSON.parse(await fs.readFile(filename, 'utf8'));
          if (item.id === id && item.version === 1 && item.status === 'complete' && identity(item.environmentId) && identity(item.projectId) && Object.hasOwn(FORMATS, item.format ?? 'mp4')) records.set(item.id, item);
        } catch { /* A partial or damaged record never exposes its file. */ }
      })().finally(() => loading.delete(id));
      loading.set(id, reading);
    }
    await loading.get(id); check();
  }
  function probe(environmentId, value) {
    return enqueue(async signal => { const item = await source(environmentId, value, signal); await item.assertCurrent(); return { width: item.width, height: item.height, fps: item.fps, duration: item.duration, hasAudio: item.hasAudio, filename: item.filename, mimeType: item.mimeType, url: item.url, revision: item.revision }; }, value?.signal);
  }
  function probeAudio(environmentId, value) {
    return enqueue(async signal => { const item = await audioSource(environmentId, value, signal); await item.assertCurrent(); return audioInfo(item); }, value?.signal);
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
  // One exact owned video at its current revision. The analysis of Library videos hears its sound through audioSegment.
  function evidenceInput(value, extras = []) {
    if (!plain(value) || Object.keys(value).some(key => !['source', 'sourceRevision', 'signal', ...extras].includes(key))
      || !/^[a-f0-9]{64}$/i.test(value.sourceRevision || '') || value.source === undefined
      || value.signal !== undefined && !(value.signal instanceof AbortSignal))
      throw fail(400, 'Choose an exact owned video and its current revision for evidence.');
    const selected = { source: value.source, sourceRevision: value.sourceRevision };
    reference(selected);
    return structuredClone(selected);
  }
  async function decodeIndex(item, signal) {
    await item.assertCurrent();
    const bytes = await execute(ffprobePath, ['-v', 'error', ...inputOptions, '-err_detect', 'explode', '-select_streams', 'v:0',
      '-show_frames', '-show_entries', 'frame=best_effort_timestamp,best_effort_timestamp_time,pts,pts_time,duration_time,pkt_duration_time:stream=time_base',
      '-of', 'json', item.path], signal, EVIDENCE_MAX_BYTES, true);
    await item.assertCurrent();
    let data; try { data = JSON.parse(bytes.toString('utf8')); } catch { throw fail(422, 'The complete decoded video index could not be read.'); }
    if (!Array.isArray(data.frames) || !data.frames.length) throw fail(422, 'The video has no readable decoded frames.');
    if (data.frames.length > EVIDENCE_MAX_FRAMES) throw fail(413, 'The complete video index exceeds 100,000 frames.');
    const timeBase = data.streams?.[0]?.time_base;
    const [numerator, denominator] = String(timeBase || '').split('/').map(Number);
    if (!Number.isSafeInteger(numerator) || numerator <= 0 || !Number.isSafeInteger(denominator) || denominator <= 0)
      throw fail(422, 'The decoder did not return an exact video time base.');
    let firstPts;
    const frames = data.frames.map((frame, index) => {
      const rawPts = plain(frame) && (frame.best_effort_timestamp ?? frame.pts), pts = Number(rawPts);
      if (!['string', 'number'].includes(typeof rawPts) || !/^-?\d+$/.test(String(rawPts)) || !Number.isSafeInteger(pts))
        throw fail(422, 'A decoded video frame has no exact presentation timestamp.');
      firstPts ??= pts;
      const time = (pts - firstPts) * numerator / denominator;
      if (!Number.isFinite(time) || time < 0 || index && pts < Number(data.frames[index - 1].best_effort_timestamp ?? data.frames[index - 1].pts))
        throw fail(422, 'The decoded video timestamps are not in presentation order.');
      const duration = Number(frame.duration_time ?? frame.pkt_duration_time);
      return { index, pts, time, ...(Number.isFinite(duration) && duration > 0 ? { duration } : {}) };
    });
    return { sourceRevision: item.revision, measurement: { width: item.width, height: item.height, fps: item.fps,
      duration: item.duration, hasAudio: item.hasAudio }, frames, timeBase, firstPts,
      timestampOrigin: 'first-decoded-presentation-timestamp', methodVersion: EVIDENCE_METHOD, fullFrameCoverage: true };
  }
  // Decoded frames laid in one exact PNG grid; the output preview uses it.
  async function tileFrames(item, indices, cellWidth, columns, select, signal) {
    const cellHeight = Math.max(1, Math.round(cellWidth * item.height / item.width)), rows = Math.ceil(indices.length / columns);
    const width = cellWidth * columns, height = cellHeight * rows;
    if (!Number.isSafeInteger(height) || width * height > 16777216 || height > 8192)
      throw fail(413, 'The evidence sheet exceeds its bounded pixel size. Choose a smaller cell width or page.');
    const filter = `select=${select},scale=${cellWidth}:${cellHeight},tile=${columns}x${rows}:nb_frames=${indices.length}:padding=0:margin=0:color=black`;
    const buffer = await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-err_detect', 'explode', '-threads', '2',
      '-i', item.path, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', filter, '-fps_mode', 'passthrough', '-frames:v', '1',
      '-c:v', 'png', '-threads', '2', '-f', 'image2pipe', 'pipe:1'], signal, EVIDENCE_MAX_BYTES, true);
    await item.assertCurrent();
    let info;
    try { info = await sharp(buffer, { limitInputPixels: 16777216, animated: false }).metadata(); }
    catch { throw fail(422, 'The decoded evidence sheet is not a readable PNG.'); }
    if (info.format !== 'png' || info.width !== width || info.height !== height)
      throw fail(422, 'The decoded evidence sheet does not match the exact frame grid.');
    check(signal); await item.assertCurrent();
    return { buffer, grid: { width, height, cellWidth, cellHeight, columns, rows } };
  }
  // A look at a whole finished video before (or without) saving it: eight frames spread from the first to the
  // last, read left to right and top to bottom, as one bounded WebP, with the time of each frame.
  function outputPreview(environmentId, value) {
    let selected;
    try {
      if (!plain(value) || Object.keys(value).some(key => !['promptId', 'fileIndex', 'signal'].includes(key))) throw fail(400, 'Choose a recorded video output.');
      selected = reference({ source: { kind: 'job', promptId: value.promptId, fileIndex: value.fileIndex } });
    } catch (error) { return Promise.reject(error); }
    return enqueue(async signal => {
      const item = await source(environmentId, selected, signal), index = await decodeIndex(item, signal), total = index.frames.length;
      if (!total) throw fail(422, 'The video has no decoded frames.');
      const count = Math.min(8, total), picks = [...new Set(Array.from({ length: count }, (_, at) => count === 1 ? 0 : Math.round(at * (total - 1) / (count - 1))))];
      const columns = Math.min(4, picks.length), cellWidth = Math.max(64, Math.floor(PREVIEW_SHEET_WIDTH / columns));
      const sheet = await tileFrames(item, picks, cellWidth, columns, picks.map(at => `eq(n\\,${at})`).join('+'), signal);
      const { original, preview } = await boundedWebpPreview(sheet.buffer);
      return { environmentId, promptId: value.promptId, fileIndex: value.fileIndex, sourceRevision: item.revision,
        video: { width: item.width, height: item.height, fps: item.fps, duration: item.duration, hasAudio: item.hasAudio, frames: total },
        sheet: { columns: sheet.grid.columns, rows: sheet.grid.rows, width: original.width, height: original.height,
          frames: picks.map(at => ({ index: at, time: Math.round(index.frames[at].time * 1000) / 1000 })) }, preview };
    }, value.signal);
  }
  function audioSegment(environmentId, value) {
    let selected, start, end;
    try {
      selected = evidenceInput(value, ['start', 'end']); start = value.start; end = value.end;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > 30)
        throw fail(400, 'Choose an exact video audio range of at most 30 seconds.');
    } catch (error) { return Promise.reject(error); }
    return enqueue(async signal => {
      const item = await source(environmentId, selected, signal);
      if (!item.hasAudio) throw fail(422, 'Audio evidence is unsupported for a video without an audio stream.');
      if (end > item.duration + 1e-6) throw fail(400, 'The audio evidence range is outside the actual video.');
      const index = await decodeIndex(item, signal), videoOrigin = index.firstPts * rate(index.timeBase);
      await item.assertCurrent();
      const buffer = await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-err_detect', 'explode', '-threads', '2',
        '-copyts', '-i', item.path, '-ss', String(start), '-t', String(end - start), '-map', '0:a:0', '-vn', '-sn', '-dn',
        '-af', `asetpts=PTS-(${videoOrigin})/TB,aresample=16000:async=1:first_pts=0`,
        '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'], signal, 30 * 16000 * 2 + 65536, true);
      await item.assertCurrent();
      if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE')
        throw fail(422, 'The audio evidence could not be decoded as PCM WAV.');
      let sampleCount = 0, format = false;
      for (let offset = 12; offset + 8 <= buffer.length;) {
        const tag = buffer.toString('ascii', offset, offset + 4), length = buffer.readUInt32LE(offset + 4), content = offset + 8;
        if (tag === 'fmt ' && length >= 16 && content + 16 <= buffer.length)
          format = buffer.readUInt16LE(content) === 1 && buffer.readUInt16LE(content + 2) === 1 && buffer.readUInt32LE(content + 4) === 16000 && buffer.readUInt16LE(content + 14) === 16;
        if (tag === 'data') { sampleCount = Math.min(length, buffer.length - content) / 2; break; }
        if (length > buffer.length - content) break;
        offset = content + length + (length % 2);
      }
      if (!format || !Number.isSafeInteger(sampleCount) || sampleCount < 1 || sampleCount < Math.floor((end - start) * 16000) - 32
        || sampleCount > Math.ceil((end - start) * 16000) + 32)
        throw fail(422, 'The decoded audio does not cover the requested video range.');
      return { mimeType: 'audio/wav', data: buffer.toString('base64'), sourceRevision: item.revision, start, end,
        sampleRate: 16000, channels: 1, sampleCount, duration: sampleCount / 16000, methodVersion: EVIDENCE_METHOD };
    }, value.signal);
  }
  // One finished MP4 as another file type, with its own sound. The MP4 itself is never changed.
  function convert(environmentId, { id, projectId, name: wanted, promptId, fileIndex, format, signal: caller } = {}) {
    if (!['webm', 'avi', 'webp'].includes(format)) return Promise.reject(fail(400, 'Choose WebM, AVI or animated WebP.'));
    if (!UUID.test(id) || !identity(environmentId) || !identity(projectId)) return Promise.reject(fail(400, 'Invalid video conversion.'));
    if (reserved.has(id)) return Promise.reject(fail(409, 'This video conversion already exists.'));
    reserved.add(id);
    const work = async signal => {
      await checkRoot(); const scratch = owned(`work-${id}`), output = owned(`${id}.${format}`), preview = owned(`${id}.preview.mp4`), recordFile = owned(`${id}.json`), temporaryRecord = owned(`${id}.json.tmp`);
      let madeScratch = false, committed = false, madeOutput = false, madePreview = false, madeRecord = false;
      try {
        await fs.mkdir(scratch); madeScratch = true;
        const item = await source(environmentId, { promptId, fileIndex }, signal);
        if (item.duration > 3600) throw fail(413, 'A converted video is limited to one hour.');
        if (format === 'webp') checkAnimatedWebp(item);
        await item.assertCurrent();
        const encoded = path.join(scratch, `export.${format}`), codecs = {
          webm: ['-c:v', 'libvpx-vp9', '-crf', '30', '-b:v', '0', '-deadline', 'good', '-cpu-used', '4', '-pix_fmt', 'yuv420p'],
          avi: ['-c:v', 'mpeg4', '-q:v', '3', '-pix_fmt', 'yuv420p'],
          webp: ['-c:v', 'libwebp_anim', '-lossless', '0', '-quality', '85', '-compression_level', '4', '-loop', '0'],
        };
        const sound = item.hasAudio && format !== 'webp' ? ['-map', '0:a:0', '-c:a', ...(format === 'webm' ? ['libopus', '-b:a', '160k'] : ['pcm_s16le']), '-ar', '48000', '-ac', '2'] : ['-an'];
        await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', item.path, '-map', '0:v:0', ...sound, '-sn', '-dn', '-map_metadata', '-1', ...codecs[format],
          '-t', String(item.duration), '-threads', '2', '-n', encoded], signal, undefined, false, item.duration);
        let actual;
        if (format === 'webp') {
          // Bundled FFmpeg can encode animated WebP but cannot decode it.
          // Buffering compressed bytes avoids libvips retaining a Windows
          // file lock on the temporary file; decoded frames are not loaded.
          if ((await fs.stat(encoded)).size > 128 * 1024 * 1024) throw fail(413, 'The animated WebP exceeds the 128 MiB output limit. Reduce its dimensions, duration or FPS.');
          const info = await sharp(await fs.readFile(encoded), { animated: true, limitInputPixels: ANIMATED_WEBP_LIMITS.totalPixels }).metadata();
          if (info.format !== 'webp' || info.width !== item.width || (info.pageHeight || info.height) !== item.height) throw fail(422, 'The animated WebP could not be verified.');
          const duration = info.delay?.reduce((sum, delay) => sum + delay, 0) / 1000;
          actual = { width: item.width, height: item.height, fps: item.fps, duration: duration > 0 ? duration : item.duration, hasAudio: false, animationFrames: info.pages || 1 };
        } else actual = await inspect(encoded, signal);
        await item.assertCurrent(); check(signal); await checkRoot();
        const name = (typeof wanted === 'string' ? wanted.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim().slice(0, 120) : '') || 'Video', hasPreview = format !== 'webm';
        const record = { version: 1, id, projectId, environmentId, name, filename: `${name}.${format}`, format, extension: format, status: 'complete', mimeType: FORMATS[format],
          width: actual.width, height: actual.height, fps: actual.fps, duration: actual.duration, hasAudio: actual.hasAudio, ...(actual.animationFrames ? { animationFrames: actual.animationFrames } : {}),
          hasPreview, ...(hasPreview ? { previewHasAudio: item.hasAudio } : {}), createdAt: new Date().toISOString(), promptId, fileIndex };
        await fs.link(encoded, output); madeOutput = true;
        if (hasPreview) { await fs.copyFile(item.path, preview, constants.COPYFILE_EXCL); madePreview = true; await item.assertCurrent(); }
        await fs.writeFile(temporaryRecord, JSON.stringify(record), { flag: 'wx', mode: 0o600 }); madeRecord = true;
        check(signal); await replaceAtomicFile(temporaryRecord, recordFile); committed = true; records.set(id, record);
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
    };
    return Promise.resolve().then(async () => {
      await prepareRecord(id);
      if (records.has(id)) throw fail(409, 'This video conversion already exists.');
      return enqueue(work, caller);
    }).finally(() => reserved.delete(id));
  }
  async function open(environmentId, id, kind = 'file') {
    check(); await prepareRecord(id); const item = UUID.test(id) && records.get(id);
    if (!item || item.environmentId !== environmentId || item.deletedAt || !['file', 'preview'].includes(kind) || kind === 'preview' && !item.hasPreview) throw fail(404, 'Video export not found.');
    const format = kind === 'preview' ? 'mp4' : item.format ?? 'mp4', mime = FORMATS[format];
    await checkRoot(); const filename = owned(kind === 'preview' ? `${id}.preview.mp4` : `${id}.${format}`), info = await fs.lstat(filename);
    if (!info.isFile() || info.isSymbolicLink()) throw fail(404, 'Video export not found.');
    const handle = await fs.open(filename, 'r');
    try { const stat = await handle.stat(); if (fingerprint(stat) !== fingerprint(info)) throw fail(409, 'The exported file changed.'); }
    catch (error) { await handle.close(); throw error; }
    return { handle, mime, mimeType: mime, filename: kind === 'preview' ? `${item.name}.preview.mp4` : item.filename, path: filename, size: info.size, cacheKey: `project-export-${id}-${kind}-${info.size}-${info.mtimeMs}` };
  }
  async function get(environmentId, id) {
    check(); await prepareRecord(id); const item = UUID.test(id) && records.get(id);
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
    const look = route.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/project-sources\/job\/([^/]+)\/(\d{1,4})\/preview$/);
    if (look) {
      if (method !== 'GET') throw fail(405, 'A video output preview requires GET.');
      const decode = value => { try { return decodeURIComponent(value); } catch { throw fail(400, 'Invalid video source identifier.'); } };
      return { data: await outputPreview(decode(look[1]), { promptId: decode(look[2]), fileIndex: Number(look[3]) }) };
    }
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
  return { probe, probeAudio, frame, audioSegment, outputPreview, convert, purgeExports,
    get, open, openSource, handle, close };
}
