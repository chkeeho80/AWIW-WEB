import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import sharp from 'sharp';
import { normalizeAudioTrack, AUDIO_TRACK_MAX_SECONDS, isAudioSourceRevision } from './comfy-video-audio-track.mjs';
import { audioMixPlan } from './comfy-video-audio-filter.mjs';
import { normalizeAudioCues, audioCuesMixPlan } from './comfy-video-audio-cues.mjs';
import { normalizeVideoColorTransform, videoColorTransformFilter } from './comfy-video-color-transform.mjs';
import { VIDEO_UPSCALE_RTX_ENGINE, videoUpscaleProcessing, videoUpscaleLimits, videoUpscaleGeometry } from './comfy-video-upscale-workflow.mjs';
import { normalizeMusicVideoSubtitlePlan } from '../src/music-video-subtitles.js';
import { resolveMusicVideoSubtitleFont } from './music-video-subtitle-fonts.mjs';
import { prepareMusicVideoSubtitleRender } from './music-video-subtitle-render.mjs';
import { prepareMusicVideoSubtitleEffectOverlay, MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION } from './music-video-subtitle-effects.mjs';
import { musicVideoSubtitleNeedsRaster } from '../src/music-video-subtitle-effects.js';

const require = createRequire(import.meta.url);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const rate = value => { const [a, b = 1] = String(value || 0).split('/').map(Number); return a / b; };
const identity = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && !/[\x00-\x1f/\\]/.test(value);
const fingerprint = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const FORMATS = Object.freeze({ mp4: 'video/mp4', webm: 'video/webm', avi: 'video/x-msvideo', webp: 'image/webp' });
const EVIDENCE_METHOD = 'video-decode-evidence-v1';
const EVIDENCE_MAX_FRAMES = 100000, EVIDENCE_MAX_BYTES = 16 * 1024 * 1024;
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
  if (!plain(value) || Object.keys(value).some(key => !['source', 'sourceRevision', 'promptId', 'fileIndex', 'trimStart', 'trimEnd', 'sceneId', 'timelineId', 'time', 'at', 'signal', 'colorTransform'].includes(key))
    || value.sourceRevision !== undefined && (typeof value.sourceRevision !== 'string' || !/^[a-f0-9]{64}$/i.test(value.sourceRevision))) {
    throw fail(400, 'Choose a recorded video result. File paths and remote URLs are not accepted.');
  }
  normalizeVideoColorTransform(value.colorTransform);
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
const audioSourceUrl = (environmentId, ref) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/project-audio-sources/${ref.kind}/${encodeURIComponent(ref.kind === 'upload' ? ref.uploadId : ref.assetId)}/file`;
function audioReference(value) {
  if (!plain(value) || Object.keys(value).some(key => !['source', 'sourceRevision', 'signal'].includes(key))
    || value.sourceRevision !== undefined && !isAudioSourceRevision(value.sourceRevision)) {
    throw fail(400, 'Choose a recorded audio asset or uploaded audio file. Paths and remote URLs are not accepted.');
  }
  if (plain(value.source) && value.source.kind === 'video-audio' && Object.keys(value.source).every(key => ['kind', 'assetId'].includes(key))
    && typeof value.source.assetId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value.source.assetId)) return { kind: 'video-audio', assetId: value.source.assetId };
  return normalizeAudioTrack({ source: value.source }).source;
}
function dimension(value, fallback) {
  const result = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(result) || result < 64 || result > 4096 || result % 2) throw fail(400, 'Export dimensions must be even numbers between 64 and 4096.');
  return result;
}
function voiceVideoRecord(value){
  if(value===undefined)return null;
  const allowed=['version','videoAssetId','audioAssetId','videoRevision','audioRevision','settings'];
  if(!plain(value)||Object.keys(value).some(key=>!allowed.includes(key))||value.version!==1
    ||![value.videoAssetId,value.audioAssetId].every(id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id))
    ||![value.videoRevision,value.audioRevision].every(isAudioSourceRevision)||!plain(value.settings)
    ||Object.keys(value.settings).some(key=>!['offset','volumeDb','originalVolumeDb','originalMuted'].includes(key)))throw fail(400,'Invalid video voice-over provenance.');
  const settings=normalizeAudioTrack({source:{kind:'asset',assetId:value.audioAssetId},...value.settings});
  return {version:1,videoAssetId:value.videoAssetId,audioAssetId:value.audioAssetId,videoRevision:value.videoRevision,audioRevision:value.audioRevision,
    settings:{offset:settings.offset,volumeDb:settings.volumeDb,originalVolumeDb:settings.originalVolumeDb,originalMuted:settings.originalMuted===true}};
}

// Timeline work is CPU-only and serialized. References are resolved by the job
// service, so neither an HTTP path nor an FFmpeg option can become an input file.
export async function createComfyVideoProjectMedia({ directory, resolveJobFile, resolveAssetFile, resolveAudioFile, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'),
  processTimeoutMs = 600000, maxPending = 16, spawnProcess = spawn, upscale, filmSave } = {}) {
  if (!directory || typeof resolveJobFile !== 'function') throw fail(500, 'Video project media requires private storage and a job-file resolver.');
  await fs.mkdir(directory, { recursive: true });
  if ((await fs.lstat(directory)).isSymbolicLink()) throw fail(403, 'Video project media storage must be a private directory.');
  const root = await fs.realpath(directory), records = new Map(), loading = new Map(), reserved = new Set(), queue = [], pending = new Set();
  let closed = false, running = null, closing;
  // Old voice-over receipts remain readable, but cannot enter Director saving.
  const saverFor=record=>record.voiceVideo?null:filmSave;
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
  function execute(binary, args, signal, limit = 2 * 1024 * 1024, rejectErrorOutput = false) {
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
    if (!Number.isFinite(duration) || duration <= 0 || duration > AUDIO_TRACK_MAX_SECONDS || !Number.isFinite(Number(stream.sample_rate))
      || Number(stream.sample_rate) < 8000 || Number(stream.sample_rate) > 192000 || !Number.isInteger(stream.channels) || stream.channels < 1 || stream.channels > 8) {
      throw fail(413, 'Choose readable audio up to one hour long, with up to eight channels and a sample rate from 8 to 192 kHz.');
    }
    return { duration, sampleRate: Number(stream.sample_rate), channels: stream.channels,
      startTime: stream.start_time !== undefined && Number.isFinite(Number(stream.start_time)) ? Number(stream.start_time) : null };
  }
  async function inspect(file, signal, { nativeSquarePixels = false } = {}) {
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
    // Native CreateVideo builds a VIDEO from square RGB frame tensors. Its
    // PyAV writer may omit SAR entirely. Honor that fact only for the admitted
    // upscale handoff; ordinary imports still need an explicit 1:1 SAR, and an
    // explicitly present unknown/non-square SAR is never treated as absent.
    const squarePixels = stream.sample_aspect_ratio === '1:1'
      || nativeSquarePixels && !Object.hasOwn(stream, 'sample_aspect_ratio');
    const copyVideo = stream.codec_name === 'h264' && ['Constrained Baseline', 'Baseline', 'Main', 'High'].includes(stream.profile) && stream.pix_fmt === 'yuv420p' && squarePixels
      && rotation === 0 && Number(stream.start_time) === 0 && rate(stream.r_frame_rate) === fps
      && Number.isSafeInteger(Number(stream.nb_frames)) && Math.abs(Number(stream.nb_frames) / fps - duration) < 0.000001;
    const copyAudio = audio?.codec_name === 'aac' && Number(audio.sample_rate) === 48000 && audio.channels === 2
      && Number(audio.start_time) === 0 && Math.abs(Number(audio.duration) - duration) < 0.000001;
    const colorOptions = ['color_range', 'color_space', 'color_primaries', 'color_transfer'].flatMap(key => {
      const value = stream[key], option = { color_range: '-color_range', color_space: '-colorspace', color_primaries: '-color_primaries', color_transfer: '-color_trc' }[key];
      return typeof value === 'string' && value !== 'unknown' && /^[a-z0-9_-]{1,40}$/.test(value) ? [option, value] : [];
    });
    return { width, height, duration, fps, hasAudio: Boolean(audio), hdr: ['smpte2084', 'arib-std-b67'].includes(stream.color_transfer), container: String(data.format?.format_name || ''), copyVideo, copyAudio, frameCount: Number(stream.nb_frames), colorOptions, colorSpace: stream.color_space, colorRange: stream.color_range };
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
    return { ...ref, path: file, filename: result.filename || path.basename(file), mimeType: result.mimeType || 'video/mp4', size: stat.size, revision, url: `${sourceUrl(owner, selected)}?revision=${encodeURIComponent(revision)}`, assertCurrent,
      ...(selected.kind === 'job' && result.generation ? { generation: { ...result.generation } } : {}) };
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
    return { source: selected, path: file, filename: result.filename || path.basename(file), mimeType: result.mimeType || 'audio/wav', size: stat.size, revision,
      url: `${audioSourceUrl(environmentId, selected)}?revision=${encodeURIComponent(revision)}`, assertCurrent };
  }
  async function audioSource(environmentId, value, signal) {
    const item = await audioFile(environmentId, value, signal);
    return { ...item, ...await inspectAudio(item.path, signal, item.source.kind === 'video-audio') };
  }
  const audioInfo = item => ({ duration: item.duration, sampleRate: item.sampleRate, channels: item.channels, startTime: item.startTime,
    filename: item.filename, mimeType: item.mimeType, url: item.url, revision: item.revision });
  async function dto(record) {
    const saver=saverFor(record);
    const base = `/api/comfy/environments/${encodeURIComponent(record.environmentId)}/video/project-exports/${record.id}`;
    const result = { ...record, clips: record.clips.map(clip => ({ ...clip, ...(clip.source ? { source: { ...clip.source } } : {}) })),
      ...(record.audioTrack ? { audioTrack: { ...record.audioTrack, source: { ...record.audioTrack.source }, sourceInfo: { ...record.audioTrack.sourceInfo } } } : {}),
      ...(record.audioMix ? { audioMix: structuredClone(record.audioMix), audioTimeMap: structuredClone(record.audioTimeMap),
        audioMixMeasurement: structuredClone(record.audioMixMeasurement) } : {}),
      url: `${base}/file`, ...(record.hasPreview ? { previewUrl: `${base}/preview`, previewMimeType: 'video/mp4' } : {}) };
    // Resolve the current private root on every read, including records created
    // before storage metadata existed. Never trust a persisted absolute path.
    delete result.storagePath; delete result.storageFolder; delete result.sizeBytes;
    result.fileAvailable = false;
    if (record.deletedAt) return { ...result, ...(saver ? await saver.view(record) : {}) };
    try {
      await checkRoot();
      const filename = owned(`${record.id}.${record.format ?? 'mp4'}`), info = await fs.lstat(filename);
      if (info.isFile() && !info.isSymbolicLink() && info.size > 0) {
        Object.assign(result, { storagePath: filename, storageFolder: root, sizeBytes: info.size, fileAvailable: true });
      }
    } catch { /* Keep the completed receipt visible when its local file is unavailable. */ }
    return { ...result, ...(saver ? await saver.view(record) : {}) };
  }
  async function persistRecord(record) {
    await checkRoot(); const temporary = owned(`${record.id}.${randomUUID()}.record.tmp`);
    try { await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 }); await checkRoot(); await fs.rename(temporary, owned(record.id + '.json')); records.set(record.id, record); }
    finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  const ownedRecord = (environmentId, id) => { const record = UUID.test(id) && records.get(id); if (!record || record.environmentId !== environmentId) throw fail(404, 'Video export not found.'); return record; };
  const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  async function assemblyKey(environmentId, body) {
    const clips = body.clips || body.scenes;
    if (!Array.isArray(clips) || !clips.length || clips.length > 96) throw fail(400, 'Choose recorded clips to assemble.');
    const pinned = [];
    for (const clip of clips) { const file = await sourceFile(environmentId, clip), colorTransform = normalizeVideoColorTransform(clip.colorTransform); pinned.push({ source: sourceReference(reference(clip)), revision: file.revision, trimStart: clip.trimStart ?? 0, trimEnd: clip.trimEnd ?? null, ...(colorTransform ? { colorTransform } : {}) }); }
    const options = Object.fromEntries(['format', 'width', 'height', 'fps', 'upscale'].map(key => [key, body[key] ?? (key === 'format' ? 'mp4' : null)]));
    if (body.upscale?.engine === VIDEO_UPSCALE_RTX_ENGINE) options.upscaleProcessing = videoUpscaleProcessing(VIDEO_UPSCALE_RTX_ENGINE);
    if (body.subtitles !== undefined) {
      const plan = normalizeMusicVideoSubtitlePlan(body.subtitles);
      if (plan.cues.length && (plan.version === 2 || plan.settings.mode === 'burn')) {
        const fonts = await Promise.all([...new Set(plan.version === 2 ? plan.cues.map(cue => cue.settings.fontId) : [plan.settings.fontId])].sort().map(resolveMusicVideoSubtitleFont));
        options.subtitles = plan.version === 1 ? {plan, fontSha256:fonts[0].sha256} : {plan, fonts:fonts.map(({id,sha256}) => ({id,sha256}))};
        if (plan.cues.some(cue => musicVideoSubtitleNeedsRaster(cue.settings || plan.settings))) options.subtitles.effectsRendererVersion = MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION;
      }
    }
    let audioTrack = null;
    // Identity needs the pinned file revision, just like video sources. Audio
    // metadata is inspected by the queued probe/export operations with their
    // AbortSignal; hashing must not launch an unqueued FFprobe process.
    if (body.audioTrack) { const track = normalizeAudioTrack(body.audioTrack), file = await audioFile(environmentId, { source: track.source, sourceRevision: body.audioTrack.sourceInfo?.revision }); audioTrack = { ...track, sourceRevision: file.revision }; }
    const audioMix = normalizeAudioCues(body.audioMix);
    if (audioTrack && audioMix) throw fail(400, 'Choose one explicit soundtrack contract.');
    if (audioMix) for (const cue of audioMix.cues) await audioFile(environmentId, { source: cue.source, sourceRevision: cue.sourceRevision });
    return createHash('sha256').update(JSON.stringify(canonical({ environmentId, clips: pinned, options, audioTrack, ...(audioMix ? { audioMix } : {}) }))).digest('hex');
  }
  async function saveFilm(environmentId, id, { folder } = {}) {
    return enqueue(async () => {
      await prepareRecord(id);
      const record = structuredClone(ownedRecord(environmentId, id)); if (record.deletedAt) throw fail(409, 'Restore the deleted film first.');
      const saver=saverFor(record);if(!saver)throw fail(503,'Video saving is unavailable.');
      try { Object.assign(record, await saver.save(record, { folder, open: () => open(environmentId, id) })); delete record.saveError; }
      catch (error) { Object.assign(record, await saver.view(record), { saveStatus: 'failed', saveError: error.message }); }
      await persistRecord(record); return dto(record);
    });
  }
  async function trashExport(environmentId, id) {
    return enqueue(async () => {
      await prepareRecord(id);
      const record = structuredClone(ownedRecord(environmentId, id)); if (record.deletedAt) return dto(record);
      const saver=saverFor(record);
      await checkRoot(); const files = [`${id}.${record.format || 'mp4'}`, ...(record.hasPreview ? [`${id}.preview.mp4`] : [])], moved = [];
      for (const filename of files) { const info = await fs.lstat(owned(filename)); if (!info.isFile() || info.isSymbolicLink()) throw fail(409, 'The assembled film changed. Its files were kept.'); }
      try {
        if (saver) await saver.trash(record);
        for (const filename of files) { const source = owned(filename), target = owned(`trash-${filename}`), before = await fs.lstat(source); await fs.copyFile(source, target, constants.COPYFILE_EXCL); if (fingerprint(await fs.lstat(source)) !== fingerprint(before)) { await fs.unlink(target); throw fail(409, 'The assembled film changed during deletion.'); } await fs.unlink(source); moved.push({ filename, trash: path.basename(target), signature: fingerprint(await fs.lstat(target)) }); }
        record.deletedAt = new Date().toISOString(); record.trashFiles = moved; if (saver) Object.assign(record, await saver.view(record)); await persistRecord(record); return dto(record);
      } catch (error) { for (const item of moved.reverse()) { await fs.copyFile(owned(item.trash), owned(item.filename), constants.COPYFILE_EXCL); await fs.unlink(owned(item.trash)); } if (saver) await saver.restore(record).catch(() => {}); throw error; }
    });
  }
  async function restoreExport(environmentId, id) {
    return enqueue(async () => {
      await prepareRecord(id);
      const record = structuredClone(ownedRecord(environmentId, id)); if (!record.deletedAt) return dto(record);
      const saver=saverFor(record);
      await checkRoot(); const files = record.trashFiles || [], restored = [];
      if (!files.length || files.some(item => ![`${id}.${record.format || 'mp4'}`, `${id}.preview.mp4`].includes(item.filename) || item.trash !== `trash-${item.filename}`)) throw fail(403, 'The film recovery manifest is invalid.');
      for (const item of files) { const info = await fs.lstat(owned(item.trash)); if (!info.isFile() || info.isSymbolicLink() || item.signature && fingerprint(info) !== item.signature) throw fail(409, 'The recoverable film changed.'); try { await fs.lstat(owned(item.filename)); throw fail(409, 'A file occupies the assembled film location. It was kept.'); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
      try {
        for (const item of files) { await fs.copyFile(owned(item.trash), owned(item.filename), constants.COPYFILE_EXCL); restored.push(item); }
        if (saver) Object.assign(record, await saver.restore(record)); record.deletedAt = null; delete record.trashFiles; await persistRecord(record);
      } catch (error) { for (const item of restored) await fs.unlink(owned(item.filename)); if (saver) await saver.trash(record).catch(() => {}); throw error; }
      for (const item of files) await fs.unlink(owned(item.trash)); return dto(record);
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
          if (item.id === id && item.version === 1 && item.status === 'complete' && identity(item.environmentId) && Object.hasOwn(FORMATS, item.format ?? 'mp4')
            && Array.isArray(item.clips) && item.clips.length <= 96 && item.clips.every(clip => { reference(clip); return true; })
            && (!item.audioTrack || normalizeAudioTrack(item.audioTrack, { duration: item.audioTrack.sourceInfo?.duration }))
            && (!item.audioMix || normalizeAudioCues(item.audioMix))
            && (!item.voiceVideo||voiceVideoRecord(item.voiceVideo))) records.set(item.id, item);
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
  function measureAudio(environmentId, value) {
    if (!plain(value) || Object.keys(value).some(key => !['source', 'sourceRevision', 'range', 'signal'].includes(key)) || !isAudioSourceRevision(value.sourceRevision))
      return Promise.reject(fail(400, 'Pin an exact registered audio source revision and optional measured range.'));
    return enqueue(async signal => {
      const item = await audioSource(environmentId, { source: value.source, sourceRevision: value.sourceRevision }, signal);
      await item.assertCurrent();
      const { measureAudioFile } = await import('./director-audio-measurement.mjs');
      const result = await measureAudioFile({ path: item.path, ffmpegPath, sourceRevision: item.revision, range: value.range,
        duration: item.duration, sampleRate: item.sampleRate, channels: item.channels, signal });
      await item.assertCurrent(); return { ...result, source: audioReference({ source: value.source }), sourceRevision: item.revision };
    }, value?.signal);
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
  // Private Director evidence ports. Only exact owned source identities cross
  // this boundary; none of these methods is exposed by the public Video API.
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
  function temporalIndex(environmentId, value) {
    let selected; try { selected = evidenceInput(value); } catch (error) { return Promise.reject(error); }
    return enqueue(async signal => decodeIndex(await source(environmentId, selected, signal), signal), value.signal);
  }
  function frameSheet(environmentId, value) {
    let selected, indices, cellWidth, columns;
    try {
      selected = evidenceInput(value, ['frameIndices', 'cellWidth', 'columns']);
      indices = structuredClone(value.frameIndices); cellWidth = value.cellWidth ?? 320;
      columns = value.columns ?? Math.min(4, indices?.length || 1);
      const maxCellWidth = indices?.length === 1 && columns === 1 ? 2048 : 1024;
      if (!Array.isArray(indices) || !indices.length || indices.length > 16
        || indices.some((index, at) => !Number.isSafeInteger(index) || index < 0 || index >= EVIDENCE_MAX_FRAMES || at && index !== indices[at - 1] + 1)
        || !Number.isSafeInteger(cellWidth) || cellWidth < 64 || cellWidth > maxCellWidth
        || !Number.isSafeInteger(columns) || columns < 1 || columns > 4)
        throw fail(400, 'Choose 1–16 contiguous chronological frame indices and a bounded image grid.');
    } catch (error) { return Promise.reject(error); }
    return enqueue(async signal => {
      const item = await source(environmentId, selected, signal), index = await decodeIndex(item, signal);
      if (indices.at(-1) >= index.frames.length) throw fail(400, 'The selected frame index is outside the actual decoded video.');
      const cellHeight = Math.max(1, Math.round(cellWidth * item.height / item.width)), rows = Math.ceil(indices.length / columns);
      const width = cellWidth * columns, height = cellHeight * rows;
      if (!Number.isSafeInteger(height) || width * height > 16777216 || height > 8192)
        throw fail(413, 'The evidence sheet exceeds its bounded pixel size. Choose a smaller cell width or page.');
      const filter = `select=between(n\\,${indices[0]}\\,${indices.at(-1)}),scale=${cellWidth}:${cellHeight},tile=${columns}x${rows}:nb_frames=${indices.length}:padding=0:margin=0:color=black`;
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
      return { mimeType: 'image/png', data: buffer.toString('base64'), width, height, cellWidth, cellHeight, columns, rows,
        frameIndices: indices, frames: indices.map(position => index.frames[position]), sourceRevision: item.revision,
        blankTileIndices: Array.from({ length: columns * rows - indices.length }, (_, offset) => indices.length + offset),
        methodVersion: EVIDENCE_METHOD };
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
  function exportVideo(environmentId, body) {
    if (!plain(body) || Object.keys(body).some(key => !['projectId', 'exportId', 'name', 'clips', 'scenes', 'width', 'height', 'fps', 'format', 'signal', 'upscale', 'onProgress', 'audioTrack', 'audioMix', 'executionEnvironmentId', 'executionBinding', 'assemblyKey', 'musicVideo', 'subtitles'].includes(key)) || body.assemblyKey !== undefined && !/^[a-f0-9]{64}$/.test(body.assemblyKey)) return Promise.reject(fail(400, 'Invalid video export settings.'));
    if (body.musicVideo !== undefined && (!plain(body.musicVideo) || !identity(body.musicVideo.workId) || JSON.stringify(body.musicVideo).length > 2 * 1024 * 1024)) return Promise.reject(fail(400, 'Invalid music video production record.'));
    const executionEnvironmentId = body.executionEnvironmentId ?? environmentId;
    if (!identity(executionEnvironmentId)) return Promise.reject(fail(400, 'Choose a ComfyUI execution environment.'));
    const format = body.format ?? 'mp4';
    let subtitlePlan;
    try {
      subtitlePlan = body.subtitles === undefined ? null : normalizeMusicVideoSubtitlePlan(body.subtitles);
      if (subtitlePlan && (format !== 'mp4' || subtitlePlan.version === 1 && subtitlePlan.settings.mode !== 'burn' || !subtitlePlan.cues.length || subtitlePlan.sourceRevision !== body.musicVideo?.source?.revision
        || subtitlePlan.cues.at(-1).end > body.musicVideo.source.duration + .001)) throw fail(400, 'Include current timed lyrics only in the owned Music Video MP4.');
    } catch (error) { return Promise.reject(error); }
    if (typeof format !== 'string' || !Object.hasOwn(FORMATS, format)) return Promise.reject(fail(400, 'Choose MP4, WebM, AVI or animated WebP for the export.'));
    let audioTrack, audioMix;
    try { audioTrack = normalizeAudioTrack(body.audioTrack); audioMix = normalizeAudioCues(body.audioMix);
      if (audioTrack && audioMix) throw fail(400, 'Choose either the legacy soundtrack or the explicit cue mix.');
    } catch (error) { return Promise.reject(error); }
    const audioRevision = audioTrack ? body.audioTrack.sourceInfo?.revision : undefined;
    if ((audioTrack || audioMix) && format === 'webp') return Promise.reject(fail(400, 'Animated WebP cannot contain audio. Choose MP4, WebM or AVI to export this soundtrack.'));
    if (body.upscale && (!upscale || format !== 'mp4' || ['width', 'height', 'fps'].some(key => body[key] !== undefined))) return Promise.reject(fail(400, 'AI upscaling uses MP4, the selected 2X or RTX 4K canvas and the original playback FPS.'));
    if (body.onProgress !== undefined && typeof body.onProgress !== 'function') return Promise.reject(fail(400, 'Invalid export progress callback.'));
    let clips = body.clips ?? body.scenes;
    if (!identity(environmentId) || !identity(body.projectId) || !Array.isArray(clips) || clips.length < 1 || clips.length > 96) return Promise.reject(fail(400, 'Choose between 1 and 96 recorded scenes to export.'));
    try { clips = clips.map(clip => {
      reference(clip); const colorTransform = normalizeVideoColorTransform(clip.colorTransform);
      return { ...clip, ...(clip.source ? { source: { ...clip.source } } : {}), colorTransform };
    }); } catch (error) { return Promise.reject(error); }
    const id = body.exportId ?? randomUUID();
    if (!UUID.test(id)) return Promise.reject(fail(400, 'Invalid video export identifier.'));
    if (records.has(id) || reserved.has(id)) return Promise.reject(fail(409, 'This video export already exists.'));
    reserved.add(id);
    const work = async signal => {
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
          const colorTransform = normalizeVideoColorTransform(clip.colorTransform);
          if (colorTransform && item.hdr) throw fail(400, 'RGB color transforms support SDR video. Convert HDR video to SDR before applying this edit.');
          const colorFilter = videoColorTransformFilter(colorTransform, item);
          inputs.push({ ...item, ...(colorTransform ? { colorTransform, colorFilter } : {}), trimStart: start, trimEnd: Math.min(end, item.duration), sceneId: typeof clip.sceneId === 'string' ? clip.sceneId.slice(0, 160) : undefined, timelineId: typeof clip.timelineId === 'string' ? clip.timelineId.slice(0, 160) : undefined });
        }
        const settings = body.upscale ? await upscale.validate(executionEnvironmentId, body.upscale) : null;
        if (settings && inputs.some(input => input.hdr)) throw fail(400, 'AI video upscaling currently supports SDR sources. Convert HDR video to SDR before using this processor.');
        if (settings && inputs.some(input => input.fps > 60)) throw fail(400, 'AI video upscaling preserves playback FPS and supports sources up to 60 FPS. Convert higher-frame-rate video before using this processor.');
        const fps = body.fps === undefined ? Math.min(60, inputs[0].fps) : Number(body.fps);
        const shape = settings ? videoUpscaleGeometry({ sourceWidth: Math.ceil(inputs[0].width / 2) * 2, sourceHeight: Math.ceil(inputs[0].height / 2) * 2,
          fps, frames: Math.max(1, Math.round((inputs[0].trimEnd - inputs[0].trimStart) * fps)), engine: settings.engine, target: settings.target }) : null;
        const width = dimension(body.width, shape?.width ?? Math.min(4096, Math.ceil(inputs[0].width / 2) * 2)), height = dimension(body.height, shape?.height ?? Math.min(4096, Math.ceil(inputs[0].height / 2) * 2));
        const maxPixels = settings ? videoUpscaleLimits(settings.engine).maxPixels : 8388608;
        if (!Number.isFinite(fps) || fps < 1 || fps > 60 || width * height > maxPixels) throw fail(400, 'Choose up to 60 FPS and a supported export pixel count.');
        if (settings?.engine === VIDEO_UPSCALE_RTX_ENGINE && (width % 8 || height % 8)) throw fail(400, 'RTX VSR requires exact output dimensions divisible by 8. Choose a source whose width and height are divisible by 4; automatic rounding is not used.');
        const report = progress => body.onProgress?.({ ...progress, clipCount: inputs.length });
        await report({ stage: 'preparing' });
        if (format === 'webp') validateAnimatedWebpExport({ width, height, fps, durations: inputs.map(input => input.trimEnd - input.trimStart) });
        const first = inputs[0];
        const copyMp4 = !settings && !first.colorTransform && format === 'mp4' && inputs.length === 1 && first.copyVideo && first.generation
          && first.trimStart === 0 && first.trimEnd === first.duration && first.width === width && first.height === height && first.fps === fps
          && first.generation.width === width && first.generation.height === height && first.generation.fps === fps && first.generation.frames === first.frameCount
          && /\.mp4$/i.test(first.filename) && first.container.split(',').includes('mp4');
        const direct = !settings && !first.colorTransform && format !== 'mp4' && inputs.length === 1 && ['width', 'height', 'fps'].every(key => body[key] === undefined)
          && first.trimStart === 0 && first.trimEnd === first.duration && first.width === width && first.height === height && first.fps === fps
          && /\.mp4$/i.test(first.filename) && first.container.split(',').includes('mp4');
        const originalMuted = audioTrack?.originalMuted || audioMix?.original.muted;
        const withOriginalAudio = inputs.some(input => input.hasAudio) && !originalMuted;
        const trackInput = audioTrack ? await audioSource(environmentId, { source: audioTrack.source, sourceRevision: audioRevision }, signal) : null;
        const trackSettings = trackInput ? normalizeAudioTrack(audioTrack, { duration: trackInput.duration }) : null;
        const cueInputs = [];
        if (audioMix) for (const cue of audioMix.cues) cueInputs.push(await audioSource(environmentId, { source: cue.source, sourceRevision: cue.sourceRevision }, signal));
        const outputDuration = copyMp4 || direct ? first.duration : inputs.reduce((sum, input) => sum + Math.max(1, Math.round((input.trimEnd - input.trimStart) * fps)) / fps, 0);
        if (audioMix) audioCuesMixPlan(audioMix, { audioSources: cueInputs, videoDuration: outputDuration, originalHasAudio: withOriginalAudio });
        if (trackSettings) {
          const duration = copyMp4 || direct ? first.duration : inputs.reduce((sum, input) => sum + Math.max(1, Math.round((input.trimEnd - input.trimStart) * fps)) / fps, 0);
          audioMixPlan(trackSettings, { audioDuration: trackInput.duration, videoDuration: duration, originalHasAudio: withOriginalAudio });
        }
        let joined = first.path, copiedUpscaleVideo = false;
        if (copyMp4) {
          await first.assertCurrent();
          joined = path.join(scratch, 'assembled.mp4');
          const samples = Math.round(first.duration * 48000);
          const audioOutput = !first.hasAudio || originalMuted ? ['-an'] : first.copyAudio ? ['-map', '0:a:0', '-c:a', 'copy']
            : ['-map', '0:a:0', '-af', `aresample=48000:async=1:first_pts=0,aformat=sample_fmts=s16:channel_layouts=stereo,apad=whole_len=${samples},atrim=end_sample=${samples},asetpts=N/SR/TB`, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'];
          // The unchanged fixed-rate native clip already has the desired frames.
          // Remux it into the export container instead of compressing it again.
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', first.path, '-map', '0:v:0', ...audioOutput,
            '-sn', '-dn', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', '-c:v', 'copy', '-movflags', '+faststart', '-n', joined], signal);
          await first.assertCurrent();
        } else if (direct) {
          // A completed scene already has its canonical MP4. Encode its chosen
          // delivery format directly instead of adding another lossy H.264 pass.
          await first.assertCurrent();
        } else {
          const manifest = [], audioManifest = []; let assembledDuration = 0;
          for (let index = 0; index < inputs.length; index++) {
            const input = inputs[index], filename = `clip-${String(index).padStart(4, '0')}.mp4`, frames = Math.max(1, Math.round((input.trimEnd - input.trimStart) * fps));
            const duration = frames / fps; assembledDuration += duration;
            check(signal); await checkRoot(); await input.assertCurrent();
            const processed = settings ? await upscale.processClip({ environmentId: executionEnvironmentId, input, width, height, fps, scratch, index, settings, signal, onProgress: report }) : null;
            await report({ stage: 'encoding', clipIndex: index, completedFrames: frames, frameCount: frames });
            // Independent short segments need monotonic decode timestamps: B
            // frame reordering can shorten two-frame clips during stream concat.
            const colorFilter = input.colorFilter;
            const processedInfo = processed ? await inspect(processed.path, signal, {
              nativeSquarePixels: processed.pixelGeometry === 'square-rgb-frames',
            }) : null;
            // A single compatible native result needs neither canvas fitting
            // nor a second lossy encode. Mixed sequences retain normalization
            // until their stream headers and timestamps can be made uniform.
            const copyProcessed = processedInfo && inputs.length === 1 && !colorFilter && !input.colorTransform && !processedInfo.hdr
              && processedInfo.copyVideo && processedInfo.container.split(',').includes('mp4')
              && processedInfo.width === width && processedInfo.height === height && processedInfo.frameCount === frames
              && Math.abs(processedInfo.fps - fps) < .000001 && Math.abs(processedInfo.duration - duration) < .000001;
            if (copyProcessed) {
              await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', processed.path,
                '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1',
                '-c:v', 'copy', '-video_track_timescale', '90000', '-movflags', '+faststart', '-n', path.join(scratch, filename)], signal);
              copiedUpscaleVideo = true;
            } else {
              await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', processed?.path || input.path, '-ss', String(processed ? 0 : input.trimStart), '-t', String(processed ? duration : input.trimEnd - input.trimStart), '-map', '0:v:0', '-an', '-sn', '-dn', '-map_metadata', '-1', '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps}${colorFilter ? ',' + colorFilter : ''}`, '-frames:v', String(frames), '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-bf', '0', '-pix_fmt', 'yuv420p', ...(colorFilter ? input.colorOptions : []), '-threads', '2', '-video_track_timescale', '90000', '-movflags', '+faststart', '-n', path.join(scratch, filename)], signal);
            }
            await input.assertCurrent(); manifest.push(`file '${filename}'`, `duration ${duration}`);
            if (withOriginalAudio) {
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
          if (withOriginalAudio) await fs.writeFile(audioList, audioManifest.join('\n') + '\n', { flag: 'wx' });
          joined = path.join(scratch, 'assembled.mp4');
          const audioInput = withOriginalAudio ? ['-protocol_whitelist', 'file,pipe', '-f', 'concat', '-safe', '1', '-i', audioList] : [];
          const audioOutput = withOriginalAudio ? ['-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : ['-an'];
          // The concat demuxer can prepend H.264 SPS/PPS to the first packet.
          // An unchanged single upscale needs no concat and can retain its
          // exact encoded packet payload while the original audio is restored.
          const videoInput = copiedUpscaleVideo ? [...inputOptions, '-i', path.join(scratch, 'clip-0000.mp4')]
            : ['-protocol_whitelist', 'file,pipe', '-f', 'concat', '-safe', '1', '-i', list];
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...videoInput, ...audioInput, '-map', '0:v:0', ...audioOutput, '-c:v', 'copy', '-t', String(assembledDuration), '-threads', '2', '-map_metadata', '-1', '-movflags', '+faststart', '-n', joined], signal);
        }
        let actual = direct ? { width: first.width, height: first.height, fps: first.fps, duration: first.duration, hasAudio: first.hasAudio } : await inspect(joined, signal), encoded = joined;
        if (trackInput) {
          const mix = audioMixPlan(trackSettings, { audioDuration: trackInput.duration, videoDuration: actual.duration, originalHasAudio: actual.hasAudio });
          await trackInput.assertCurrent();
          for (const input of inputs) await input.assertCurrent();
          const mixed = path.join(scratch, 'soundtrack.mp4');
          await report({ stage: 'mixing-audio' });
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', joined, ...audioInputOptions, '-threads', '2', '-i', trackInput.path,
            '-filter_complex_threads', '2', '-filter_complex', mix.filter, '-map', '0:v:0', '-map', mix.output, '-sn', '-dn', '-map_metadata', '-1',
            '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', String(actual.duration), '-threads', '2', '-movflags', '+faststart', '-n', mixed], signal);
          await trackInput.assertCurrent();
          joined = mixed; encoded = joined; actual = await inspect(joined, signal);
        }
        let cueMixPlan = null;
        if (audioMix) {
          cueMixPlan = audioCuesMixPlan(audioMix, { audioSources: cueInputs, videoDuration: actual.duration, originalHasAudio: actual.hasAudio });
          for (const input of [...inputs, ...cueInputs]) await input.assertCurrent();
          const mixed = path.join(scratch, 'cue-soundtrack.mp4');
          await report({ stage: 'mixing-audio-cues', cueCount: cueInputs.length });
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', joined,
            ...cueInputs.flatMap(input => [...(input.source.kind === 'video-audio' ? inputOptions : audioInputOptions), '-threads', '2', '-i', input.path]),
            ...(cueMixPlan.output ? ['-filter_complex_threads', '2', '-filter_complex', cueMixPlan.filter] : []),
            '-map', '0:v:0', ...(cueMixPlan.output ? ['-map', cueMixPlan.output, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : ['-an']),
            '-sn', '-dn', '-map_metadata', '-1', '-c:v', 'copy', '-t', String(actual.duration), '-threads', '2', '-movflags', '+faststart', '-n', mixed], signal);
          for (const input of [...inputs, ...cueInputs]) await input.assertCurrent();
          joined = mixed; encoded = mixed; actual = await inspect(mixed, signal);
        }
        let subtitleRecord = null;
        if (subtitlePlan) {
          const fonts = await Promise.all([...new Set(subtitlePlan.version === 2 ? subtitlePlan.cues.map(cue => cue.settings.fontId) : [subtitlePlan.settings.fontId])].sort().map(resolveMusicVideoSubtitleFont));
          const hasEffects = subtitlePlan.cues.some(cue => musicVideoSubtitleNeedsRaster(cue.settings || subtitlePlan.settings));
          const textPlan = hasEffects ? {...subtitlePlan,cues:subtitlePlan.cues.filter(cue => !musicVideoSubtitleNeedsRaster(cue.settings || subtitlePlan.settings))} : subtitlePlan;
          const rendered = await prepareMusicVideoSubtitleRender({ plan: textPlan, width: actual.width, height: actual.height, scratchDirectory: scratch, fonts });
          const overlay = hasEffects ? await prepareMusicVideoSubtitleEffectOverlay({plan:subtitlePlan,width:actual.width,height:actual.height,fps:actual.fps,duration:actual.duration,scratchDirectory:scratch,fonts,ffmpegPath,spawnProcess,processTimeoutMs,signal,onProgress:report}) : null;
          if (!rendered && !overlay) throw fail(400, 'The timed lyrics contain no displayable subtitle cues.');
          await report({ stage: 'rendering-subtitles' });
          const captioned = path.join(scratch, 'captioned.mp4');
          // The song packets are copied unchanged; only the captioned picture
          // is encoded. Publication and asset registration happen afterwards.
          const videoFilter = overlay ? ['-filter_complex', `${rendered ? `[0:v]${rendered.filter}[captionbase];` : ''}[${rendered ? 'captionbase' : '0:v'}][1:v]overlay=x=${overlay.left}:y=${overlay.top}:format=yuv420:alpha=straight:shortest=1[captioned]`,'-map','[captioned]'] : ['-vf',rendered.filter,'-map','0:v:0'];
          await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '2', '-i', joined, ...(overlay ? ['-i',overlay.overlayPath] : []),
            ...videoFilter, ...(actual.hasAudio ? ['-map', '0:a:0', '-c:a', 'copy'] : ['-an']), '-sn', '-dn', '-map_metadata', '-1',
            '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-threads', '2', '-movflags', '+faststart', '-n', captioned], signal);
          encoded = captioned; actual = await inspect(captioned, signal);
          subtitleRecord = { mode: 'burn', settings: structuredClone(subtitlePlan.settings), sourceRevision: subtitlePlan.sourceRevision,
            cueCount: subtitlePlan.cues.length, planDigest: createHash('sha256').update(JSON.stringify(canonical(subtitlePlan))).digest('hex'),
            cueDigest: overlay ? createHash('sha256').update(JSON.stringify({text:rendered?.cueDigest || null,effects:overlay.cueDigest})).digest('hex') : rendered.cueDigest,
            ...(overlay ? {effectsRendererVersion:MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION} : {}),
            ...(subtitlePlan.version === 2 ? {planVersion:2,fonts:fonts.map(({id,sha256}) => ({id,sha256}))} : {fontId:fonts[0].id,fontSha256:fonts[0].sha256}) };
        }
        const previewHasAudio = Boolean(actual.hasAudio);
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
        if (trackInput) await trackInput.assertCurrent();
        for (const input of cueInputs) await input.assertCurrent();
        for (const input of inputs) await input.assertCurrent();
        check(signal); await checkRoot();
        const name = typeof body.name === 'string' ? body.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim().slice(0, 120) : '';
        const hasPreview = format === 'avi' || format === 'webp';
        const record = { version: 1, id, projectId: body.projectId, environmentId, name: name || 'Video project', filename: `${name || 'Video project'}.${format}`, format, extension: format, status: 'complete', mimeType: FORMATS[format], width: actual.width, height: actual.height, fps: actual.fps, duration: actual.duration, hasAudio: Boolean(actual.hasAudio), ...(actual.animationFrames ? { animationFrames: actual.animationFrames } : {}), hasPreview, ...(hasPreview ? { previewHasAudio } : {}), createdAt: new Date().toISOString(), ...(body.assemblyKey ? { assemblyKey: body.assemblyKey } : {}),
          ...(settings ? { executionEnvironmentId, ...(body.executionBinding ? { executionBinding: structuredClone(body.executionBinding) } : {}),
            upscale: { ...settings, processing: videoUpscaleProcessing(settings.engine), videoEncoding: copiedUpscaleVideo ? 'stream-copy' : 'normalized-h264' } } : {}),
          ...(body.musicVideo ? { musicVideo: structuredClone(body.musicVideo) } : {}),
          ...(subtitleRecord ? { subtitles: subtitleRecord } : {}),
          ...(trackInput ? { audioTrack: { ...trackSettings, sourceInfo: audioInfo(trackInput) } } : {}),
          ...(audioMix ? { audioMix, audioTimeMap: cueMixPlan.timeMap, audioMixMeasurement: { outputSampleRate: cueMixPlan.outputSampleRate,
            outputSampleCount: cueMixPlan.outputSampleCount, automaticNormalization: false, automaticDucking: false, semanticReview: 'not-evaluated' } } : {}),
          clips: inputs.map(input => ({ ...(input.source ? { source: { ...input.source }, sourceRevision: input.revision } : { promptId: input.promptId, fileIndex: input.fileIndex }), trimStart: input.trimStart, trimEnd: input.trimEnd, ...(input.colorTransform ? { colorTransform: input.colorTransform } : {}), ...(input.sceneId ? { sceneId: input.sceneId } : {}), ...(input.timelineId ? { timelineId: input.timelineId } : {}) })) };
        await fs.link(encoded, output);
        madeOutput = true;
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
    };
    const operation = signal => enqueue(work, signal || body.signal);
    return Promise.resolve().then(async () => {
      await prepareRecord(id);
      if (records.has(id)) throw fail(409, 'This video export already exists.');
      return body.upscale ? upscale.run(executionEnvironmentId, operation, body.signal, { executionBinding: body.executionBinding }) : operation();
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
  function openAudioSource(environmentId, value) {
    return enqueue(async signal => {
      const item = await audioFile(environmentId, value, signal);
      const info = await fs.lstat(item.path), handle = await fs.open(item.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try {
        if (fingerprint(await handle.stat()) !== fingerprint(info)) throw fail(409, 'The audio changed before it could be opened.');
        await item.assertCurrent();
        return { handle, path: item.path, filename: item.filename, mime: item.mimeType, mimeType: item.mimeType, size: item.size, cacheKey: `project-audio-source-${item.revision}` };
      } catch (error) { await handle.close(); throw error; }
    }, value?.signal);
  }
  async function handle({ method, path: route, query }) {
    const audioMatch = route.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/project-audio-sources\/(asset|upload|video-audio)\/([^/]+)\/file$/);
    if (audioMatch) {
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'This project audio action does not support that method.');
      const decode = value => { try { return decodeURIComponent(value); } catch { throw fail(400, 'Invalid audio source identifier.'); } };
      const source = { kind: audioMatch[2], [audioMatch[2] === 'upload' ? 'uploadId' : 'assetId']: decode(audioMatch[3]) };
      const sourceRevision = query?.get ? query.get('revision') ?? undefined : query?.revision;
      return { file: await openAudioSource(decode(audioMatch[1]), { source, ...(sourceRevision !== undefined ? { sourceRevision } : {}) }) };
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
  return { probe, probeAudio, measureAudio, frame, temporalIndex, frameSheet, audioSegment, export: exportVideo, assemblyKey, saveFilm, trashExport, restoreExport,
    validateFilmFolder: (folder, context) => { if (!filmSave) throw fail(503, 'Director film saving is unavailable.'); return filmSave.validateFolder(folder, context); },
    get, open, openSource, openAudioSource, handle, close };
}
