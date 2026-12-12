import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const require = createRequire(import.meta.url);
export const VIDEO_REFERENCE_MAX_BYTES = 64 * 1024 ** 2;
// Motion follows a stretch of a longer dance, so its own videos may be kept whole up to five minutes.
export const MOTION_REFERENCE_MAX_SECONDS = 300;
export const VIDEO_REFERENCE_JSON_LIMIT = Math.ceil(VIDEO_REFERENCE_MAX_BYTES / 3) * 4 + 16384;
const AUDIO_MAX_BYTES = 32 * 1024 ** 2;
const ID = /^video_ref_[a-f0-9-]{36}$/;
const identity = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const tool = name => process.env[`AWIW_${name.toUpperCase()}_PATH`] || (name === 'ffmpeg' ? require('ffmpeg-static') : require('@ffprobe-installer/ffprobe').path);
const rate = value => { const [a, b = 1] = String(value || 0).split('/').map(Number); return a / b; };
function execute(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = []; let total = 0, diagnostic = '', failure;
    const timer = setTimeout(() => { failure = fail(504, 'Reference media preparation timed out.'); child.kill(); }, 120000);
    child.stdout.on('data', chunk => { total += chunk.length; if (total > 1024 * 1024) { failure = fail(413, 'Reference inspection exceeded its result limit.'); child.kill(); } else chunks.push(chunk); });
    child.stderr.on('data', chunk => { diagnostic = (diagnostic + chunk.toString()).slice(-2048); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => { clearTimeout(timer); if (failure || code !== 0) reject(failure ?? fail(422, `The reference media could not be decoded (${code}). ${diagnostic.slice(-300)}`)); else resolve(Buffer.concat(chunks)); });
  });
}
export const isVideoMediaReference = id => typeof id === 'string' && ID.test(id);

// Only copied, verified bytes enter this private store. Original Gallery files
// are never edited. Caller filenames and source IDs cannot become file paths.
export async function createVideoReferenceSources({ directory, resolveGalleryVideo, resolveGalleryAudio, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe') }) {
  await fs.mkdir(directory, { recursive: true });
  if ((await fs.lstat(directory)).isSymbolicLink()) throw fail(403, 'Reference storage must be a private directory.');
  const root = await fs.realpath(directory), pending = new Set(); let closed = false;
  const owned = (id, suffix) => { if (!ID.test(id) || !['.json', '.mp4', '.wav', '.original'].includes(suffix)) throw fail(400, 'Invalid reference source ID.'); return path.join(root, id + suffix); };
  async function checkRoot() { const value = await fs.lstat(directory); if (!value.isDirectory() || value.isSymbolicLink() || await fs.realpath(directory) !== root) throw fail(403, 'Reference storage moved.'); }
  const dto = record => Object.fromEntries(['id', 'name', 'mediaType', 'duration', 'originalDuration', 'trimStart', 'trimEnd', 'width', 'height', 'fps', 'hasAudio', 'revision', 'size'].filter(key => record[key] !== undefined).map(key => [key, record[key]]));
  async function record(environmentId, id) {
    await checkRoot(); if (!identity(environmentId)) throw fail(400, 'Choose a ComfyUI environment.');
    let value; try { const info = await fs.lstat(owned(id, '.json')); if (!info.isFile() || info.isSymbolicLink() || info.size > 16384) throw Error(); value = JSON.parse(await fs.readFile(owned(id, '.json'), 'utf8')); }
    catch { throw fail(404, 'The saved media reference was not found.'); }
    if (value.version !== 1 || value.id !== id || value.environmentId !== environmentId || !['video', 'audio'].includes(value.mediaType)
      || !/^[a-f0-9]{64}$/.test(value.revision) || !Number.isFinite(value.duration) || value.duration < 2 || value.duration > (value.purpose === 'motion' ? MOTION_REFERENCE_MAX_SECONDS : 15) + 1e-6) throw fail(404, 'The media reference does not belong to this environment.');
    return value;
  }
  async function read(environmentId, id) {
    const value = await record(environmentId, id), file = owned(id, value.mediaType === 'video' ? '.mp4' : '.wav');
    const info = await fs.lstat(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size !== value.size || info.size > VIDEO_REFERENCE_MAX_BYTES) throw fail(409, 'The saved media reference changed. Import it again.');
    const buffer = await fs.readFile(file);
    if (digest(buffer) !== value.revision) throw fail(409, 'The saved media reference bytes changed. Import it again.');
    return { ...value, buffer, path: file, name: value.name, mimeType: value.mediaType === 'video' ? 'video/mp4' : 'audio/wav' };
  }
  const inputOptions = ['-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi,wav,mp3,flac,ogg,aac'];
  async function probe(file) {
    const bytes = await execute(ffprobePath, ['-v', 'error', ...inputOptions, '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,duration,sample_rate,channels:format=duration', '-of', 'json', file]);
    try { return JSON.parse(bytes.toString('utf8')); } catch { throw fail(422, 'Reference media metadata is unreadable.'); }
  }
  async function put(environmentId, body) {
    await checkRoot(); const mediaType = body.mediaType;
    if (!identity(environmentId) || !['video', 'audio'].includes(mediaType)) throw fail(400, 'Choose video or audio reference media.');
    if (body.sourceId) {
      if (body.trimStart !== undefined || body.trimEnd !== undefined || body.assetId || body.dataUrl) throw fail(400, 'A saved reference is immutable. Select its original asset to prepare a different trim.');
      const value = await read(environmentId, body.sourceId); if (value.mediaType !== mediaType) throw fail(400, 'Choose a reference of the requested media type.'); return dto(value);
    }
    if ([body.assetId, body.dataUrl].filter(Boolean).length !== 1 || body.promptId || body.fileIndex !== undefined) throw fail(400, 'Choose one uploaded file or registered media asset.');
    let buffer, name = body.name, sourceInfo;
    if (body.assetId) {
      if (!identity(body.assetId)) throw fail(400, 'Choose a registered media asset.');
      const resolver = mediaType === 'video' ? resolveGalleryVideo : resolveGalleryAudio;
      if (typeof resolver !== 'function') throw fail(503, 'Registered media access is unavailable.');
      const resolved = await resolver(body.assetId); await resolved.assertCurrent?.();
      const info = await fs.lstat(resolved.path);
      if (!info.isFile() || info.isSymbolicLink() || info.size > (mediaType === 'video' ? VIDEO_REFERENCE_MAX_BYTES : AUDIO_MAX_BYTES)) throw fail(413, 'Choose a smaller reference media asset.');
      buffer = await fs.readFile(resolved.path); await resolved.assertCurrent?.(); name ??= resolved.filename ?? path.basename(resolved.path); sourceInfo = { assetId: body.assetId, revision: resolved.revision };
    } else {
      const match = typeof body.dataUrl === 'string' && body.dataUrl.length <= VIDEO_REFERENCE_JSON_LIMIT && body.dataUrl.match(/^data:(?:video\/[\w.+-]+|audio\/[\w.+-]+|application\/octet-stream);base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match || match[1].length % 4) throw fail(400, 'Choose a readable video or audio file.');
      buffer = Buffer.from(match[1], 'base64'); if (buffer.toString('base64') !== match[1]) throw fail(400, 'Invalid media encoding.');
    }
    if (!buffer?.length || buffer.length > (mediaType === 'video' ? VIDEO_REFERENCE_MAX_BYTES : AUDIO_MAX_BYTES)) throw fail(413, 'Use video up to 64 MiB or audio up to 32 MiB.');
    if (name !== undefined && (typeof name !== 'string' || name.length > 255 || /[\\/\x00-\x1f]/.test(name))) throw fail(400, 'Choose a filename without a path.');
    const id = 'video_ref_' + randomUUID(), original = owned(id, '.original'), extension = mediaType === 'video' ? '.mp4' : '.wav', output = owned(id, extension);
    let committed = false;
    try {
      await fs.writeFile(original, buffer, { flag: 'wx', mode: 0o600 });
      const metadata = await probe(original), video = metadata.streams?.find(item => item.codec_type === 'video'), audio = metadata.streams?.find(item => item.codec_type === 'audio');
      const stream = mediaType === 'video' ? video : audio, originalDuration = Number(stream?.duration || metadata.format?.duration);
      if (!stream || !Number.isFinite(originalDuration) || originalDuration <= 0 || originalDuration > 14400
        || mediaType === 'video' && (!Number.isInteger(video.width) || !Number.isInteger(video.height) || video.width < 1 || video.height < 1 || video.width * video.height > 16777216 || !(rate(video.avg_frame_rate) > 0) || rate(video.avg_frame_rate) > 240)) throw fail(422, 'The selected file does not contain supported reference media.');
      if (audio && (!Number.isInteger(audio.channels) || audio.channels < 1 || audio.channels > 8 || Number(audio.sample_rate) < 8000 || Number(audio.sample_rate) > 192000)) throw fail(422, 'Choose audio with up to eight channels and an 8–192 kHz sample rate.');
      if (body.purpose !== undefined && !(body.purpose === 'motion' && mediaType === 'video')) throw fail(400, 'Only Motion keeps a longer video.');
      const maxSeconds = body.purpose === 'motion' ? MOTION_REFERENCE_MAX_SECONDS : 15;
      const trimStart = body.trimStart ?? 0, trimEnd = body.trimEnd ?? originalDuration;
      if (![trimStart, trimEnd].every(Number.isFinite) || trimStart < 0 || trimEnd > originalDuration + 1e-6 || trimEnd <= trimStart || trimEnd - trimStart < 2 || trimEnd - trimStart > maxSeconds + 1e-6) throw fail(400, maxSeconds > 15 ? `Choose a video of 2 seconds to ${maxSeconds / 60} minutes.` : 'Select a 2–15 second reference interval inside the original file. Longer files are never trimmed automatically.');
      const duration = trimEnd - trimStart;
      const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', ...inputOptions, '-ss', String(trimStart), '-i', original, '-t', String(duration), '-map_metadata', '-1'];
      if (mediaType === 'video') {
        // ffmpeg autorotates phone footage before filters. Scale those actual
        // dimensions rather than the pre-rotation coded dimensions from probe.
        // A caller may ask for a smaller reference (Set studio swaps run near 832×468 to stay in GPU memory).
        const pixels = Number.isInteger(body.maxPixels) && body.maxPixels >= 200000 && body.maxPixels < 1032192 ? body.maxPixels : 1032192;
        const scale = `min(1,sqrt(${pixels}/(iw*ih)))`;
        args.push('-map', '0:v:0', '-map', '0:a:0?', '-vf', `fps=24,scale=w='max(2,trunc(iw*${scale}/2)*2)':h='max(2,trunc(ih*${scale}/2)*2)',setsar=1`, '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ar', '32000', '-ac', '2', '-movflags', '+faststart');
      } else args.push('-map', '0:a:0', '-vn', '-c:a', 'pcm_s16le', '-ar', '32000', '-ac', '2');
      args.push('-n', output); await execute(ffmpegPath, args);
      const actual = await probe(output), normalizedVideo = actual.streams?.find(item => item.codec_type === 'video'), normalizedAudio = actual.streams?.find(item => item.codec_type === 'audio');
      const normalizedDuration = Number((mediaType === 'video' ? normalizedVideo : normalizedAudio)?.duration || actual.format?.duration);
      if (!Number.isFinite(normalizedDuration) || normalizedDuration < 2 || normalizedDuration > maxSeconds + 1e-6) throw fail(422, `The prepared reference interval is outside 2–${maxSeconds} seconds.`);
      const bytes = await fs.readFile(output); if (!bytes.length || bytes.length > VIDEO_REFERENCE_MAX_BYTES) throw fail(413, 'The normalized reference is too large.');
      const value = { version: 1, id, environmentId, mediaType, name: name || `Reference${extension}`, size: bytes.length, revision: digest(bytes), originalRevision: digest(buffer), originalDuration, duration: normalizedDuration, trimStart, trimEnd,
        ...(mediaType === 'video' ? { width: normalizedVideo.width, height: normalizedVideo.height, fps: 24, hasAudio: Boolean(normalizedAudio) } : { hasAudio: true }), ...(sourceInfo ? { sourceInfo } : {}), ...(body.purpose === 'motion' ? { purpose: 'motion' } : {}) };
      await checkRoot(); await fs.writeFile(owned(id, '.json'), JSON.stringify(value), { flag: 'wx', mode: 0o600 }); committed = true; return dto(value);
    } finally {
      // Only uncommitted files of this newly allocated ID are removed.
      if (!committed) { await fs.unlink(output).catch(error => { if (error.code !== 'ENOENT') throw error; }); await fs.unlink(original).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    }
  }
  function run(operation) { if (closed) return Promise.reject(fail(503, 'Reference storage is shutting down.')); const promise = Promise.resolve().then(operation); pending.add(promise); promise.finally(() => pending.delete(promise)).catch(() => {}); return promise; }
  return { libraryOrigin: (env, id) => run(async () => (await record(env, id)).sourceInfo?.assetId),
    get: (env, id) => run(async () => dto(await record(env, id))), read: (env, id) => run(() => read(env, id)), put: (env, body) => run(() => put(env, body)),
    open: (env, id) => run(async () => { const value = await read(env, id); const handle = await fs.open(value.path, 'r'); return { handle, mime: value.mimeType, cacheKey: value.revision }; }),
    clone: (env, id, target) => run(async () => {
      const value = await read(env, id); if (env === target) return dto(value); if (!identity(target)) throw fail(400, 'Choose a target environment.');
      const clonedId = 'video_ref_' + randomUUID(), cloned = { ...value, id: clonedId, environmentId: target };
      delete cloned.buffer; delete cloned.path; delete cloned.mimeType;
      const file = owned(clonedId, value.mediaType === 'video' ? '.mp4' : '.wav');
      await fs.writeFile(file, value.buffer, { flag: 'wx', mode: 0o600 });
      try { await fs.writeFile(owned(clonedId, '.json'), JSON.stringify(cloned), { flag: 'wx', mode: 0o600 }); } catch (error) { await fs.unlink(file); throw error; }
      return dto(cloned);
    }),
    close() { closed = true; return Promise.allSettled([...pending]); } };
}
