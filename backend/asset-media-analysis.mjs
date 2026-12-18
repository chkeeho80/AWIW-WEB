import { isObject as plain } from './plain-values.mjs';
import { pathKey as fold } from './file-paths.mjs';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { voiceTranscriptionTiming } from './voice-transcription-timing.mjs';
import { waitForJob, voiceRunMoved } from './job-wait.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const require = createRequire(import.meta.url);
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const HASH = /^[a-f0-9]{64}$/;
const MODELS = ['qwen3-asr-0.6b', 'whisper-large-v3-turbo'];
const ACTIVE = new Set(['queued', 'running']);
const STATES = new Set([...ACTIVE, 'complete', 'failed', 'cancelled', 'interrupted']);
const OWNER = 'registered-asset-analysis';
const METHOD = 'registered-media-analysis-v1';
const AUDIO_PROCESSING = 'PCM16 16kHz mono decode; no denoising, gain, source replacement or creative sound generation';
const COVERAGE_SCOPE = 'Prepared bounded evidence and optional local ASR; not a whole-source observation or creative review.';
const MAX_PART_BYTES = 2_500_000;
const MAX_RECORD_BYTES = 512 * 1024;
const copy = value => structuredClone(value);
const exact = (value, keys) => plain(value) && Object.keys(value).every(key => keys.includes(key));
const sha = value => createHash('sha256').update(value).digest('hex');
const digest = value => sha(JSON.stringify(value));
const fail = (statusCode, code, message) => Object.assign(Error(message), { statusCode, code, assetMediaAnalysisError: true });
const invalid = () => fail(400, 'media_analysis_invalid', 'Choose an exact registered media asset, revision and bounded analysis options.');
const changed = () => fail(409, 'media_analysis_source_changed', 'The registered source changed. Preserve this request and inspect the current asset before starting a new analysis.');
const cancelled = () => fail(499, 'media_analysis_cancelled', 'This media analysis was cancelled.');
const unavailable = () => fail(503, 'media_analysis_unavailable', 'Registered media analysis is unavailable.');
const limitations = [
  'Decoded frames and original-source sound are evidence; preparing them does not establish that the receiving AI observed them.',
  'ASR can hallucinate words in music or silence, miss speech, and misrecognize language or singing. A transcript is auxiliary analysis, not a listening or quality pass.',
  'No word or utterance timestamps, confidence, vocal performance, music emotion, instrument identity, sound-effect meaning, or audiovisual/lip-sync judgment is supplied.',
  'Signal measurements do not establish audible clipping, meaningful silence, noise quality, musical quality or creative suitability.',
];

function safeError(error) {
  if (error?.assetMediaAnalysisError) return error;
  const status = [400, 403, 404, 409, 413, 422, 429, 499, 503, 504].includes(error?.statusCode) ? error.statusCode : 503;
  if (status === 499) return cancelled();
  if (status === 409) return changed();
  return fail(status, 'media_analysis_processing_failed', 'The exact registered media could not be processed. Existing source files and retained request information were preserved.');
}
function requestId(value) { if (typeof value !== 'string' || !UUID.test(value)) throw invalid(); return value.toLowerCase(); }
function assetId(value) { if (typeof value !== 'string' || !ID.test(value)) throw invalid(); return value; }
function normalizeInput(body, mediaType) {
  if (!exact(body, ['requestId', 'assetId', 'sourceRevision', 'range', 'frameCount', 'transcription'])
    || typeof body.sourceRevision !== 'string' || !HASH.test(body.sourceRevision)
    || !exact(body.range, ['start', 'end']) || ![body.range.start, body.range.end].every(Number.isFinite)
    || body.range.start < 0 || body.range.start > 14400 || body.range.end > 14400 || body.range.end <= body.range.start || body.range.end - body.range.start > 30
    || body.frameCount !== undefined && (!Number.isInteger(body.frameCount) || body.frameCount < 0 || body.frameCount > 12)) throw invalid();
  let transcription;
  if (body.transcription !== undefined) {
    if (!exact(body.transcription, ['modelId', 'language']) || !MODELS.includes(body.transcription.modelId)
      || body.transcription.language !== undefined && (typeof body.transcription.language !== 'string' || !/^[A-Za-z][A-Za-z -]{0,39}$/.test(body.transcription.language))) throw invalid();
    transcription = { modelId: body.transcription.modelId, language: body.transcription.language ?? 'Auto' };
  }
  const frameCount = body.frameCount ?? (mediaType === 'audio' ? 0 : mediaType === 'video' ? 6 : null);
  if (mediaType === 'audio' && frameCount !== 0) throw invalid();
  return { requestId: requestId(body.requestId), assetId: assetId(body.assetId), sourceRevision: body.sourceRevision,
    range: { start: body.range.start, end: body.range.end }, frameCount, ...(transcription ? { transcription } : {}) };
}
function wavInfo(bytes, expectedSeconds) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 44 || bytes.length > MAX_PART_BYTES
    || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') throw fail(422, 'media_analysis_audio_invalid', 'The original-source audio did not decode as a bounded PCM WAV.');
  let format = false, samples = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = bytes.toString('ascii', offset, offset + 4), size = bytes.readUInt32LE(offset + 4), start = offset + 8;
    if (name === 'fmt ' && size >= 16 && start + 16 <= bytes.length)
      format = bytes.readUInt16LE(start) === 1 && bytes.readUInt16LE(start + 2) === 1 && bytes.readUInt32LE(start + 4) === 16000 && bytes.readUInt16LE(start + 14) === 16;
    if (name === 'data') { samples = Math.min(size, bytes.length - start) / 2; break; }
    if (size > bytes.length - start) break;
    offset = start + size + size % 2;
  }
  if (!format || !Number.isSafeInteger(samples) || samples < 1 || Math.abs(samples - expectedSeconds * 16000) > 64)
    throw fail(422, 'media_analysis_audio_coverage', 'Decoded PCM does not cover the exact requested audio range.');
  return { sampleRate: 16000, channels: 1, sampleCount: samples, duration: samples / 16000 };
}
function validRecoveredRecord(record, id) {
  if (!plain(record) || record.version !== 1 || record.methodVersion !== METHOD || record.requestId !== id || !['video', 'audio'].includes(record.mediaType) || !STATES.has(record.status)) return false;
  if (!['queued', 'frames', 'audio', 'measurement', 'transcription', 'complete', 'failed', 'cancelled', 'interrupted'].includes(record.phase)
    || ![record.createdAt, record.updatedAt, ...(record.finishedAt === undefined ? [] : [record.finishedAt])].every(value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(value) && Number.isFinite(Date.parse(value)))) return false;
  let input;
  try { input = normalizeInput(record.input, record.mediaType); } catch { return false; }
  if (digest(input) !== record.fingerprint || input.requestId !== id || input.assetId !== record.assetId || input.sourceRevision !== record.sourceRevision
    || digest(input.range) !== digest(record.range) || !Number.isFinite(record.sourceDuration) || record.sourceDuration <= 0 || record.sourceDuration > 14400 || input.range.end > record.sourceDuration + 1e-6
    || !exact(record.streams, ['video', 'audio']) || !plain(record.streams.audio) || typeof record.streams.audio.present !== 'boolean') return false;
  const video = record.streams.video, audio = record.streams.audio;
  if (record.mediaType === 'video' ? !exact(video, ['width', 'height', 'fps']) || ![video.width, video.height].every(value => Number.isSafeInteger(value) && value > 0) || video.width * video.height > 16777216 || !Number.isFinite(video.fps) || video.fps <= 0 || video.fps > 240 : video !== undefined || !audio.present) return false;
  if (!exact(audio, audio.present ? ['present', 'sampleRate', 'channels', 'duration', 'startTime'] : ['present'])) return false;
  if (audio.present && (!Number.isSafeInteger(audio.sampleRate) || audio.sampleRate < 8000 || audio.sampleRate > 192000 || !Number.isSafeInteger(audio.channels) || audio.channels < 1 || audio.channels > 8
    || !Number.isFinite(audio.duration) || audio.duration <= 0 || audio.startTime !== null && !Number.isFinite(audio.startTime))) return false;
  const gaps = []; if (input.range.start > 0) gaps.push({ start: 0, end: input.range.start }); if (input.range.end < record.sourceDuration) gaps.push({ start: input.range.end, end: record.sourceDuration });
  const coverage = record.coverage;
  if (!exact(coverage, ['requestedRange', 'sourceDuration', 'wholeSource', 'gaps', 'complete', 'sampledFrames', 'fullFrameCoverage', 'requestedFrameCount', 'frameTimes', 'decodedAudioPrepared', 'scope'])
    || coverage.scope !== COVERAGE_SCOPE || digest(coverage.requestedRange) !== digest(input.range) || coverage.sourceDuration !== record.sourceDuration || digest(coverage.gaps) !== digest(gaps)
    || coverage.wholeSource !== (gaps.length === 0) || typeof coverage.complete !== 'boolean' || coverage.fullFrameCoverage !== false || coverage.sampledFrames !== (input.frameCount > 0)
    || coverage.requestedFrameCount !== input.frameCount || typeof coverage.decodedAudioPrepared !== 'boolean' || !Array.isArray(coverage.frameTimes)
    || coverage.frameTimes.some(time => !Number.isFinite(time) || time < input.range.start || time > input.range.end)) return false;
  if (!Array.isArray(record.parts) || record.parts.length > input.frameCount + (audio.present ? 1 : 0)) return false;
  for (const [index, part] of record.parts.entries()) {
    if (!plain(part) || part.partIndex !== index || !HASH.test(part.sha256 || '') || !Number.isSafeInteger(part.bytes) || part.bytes < 1 || part.bytes > MAX_PART_BYTES) return false;
    if (part.kind === 'frame') {
      if (!exact(part, ['partIndex', 'kind', 'mimeType', 'time', 'requestedTime', 'timeBasis', 'width', 'height', 'bytes', 'sha256'])
        || part.timeBasis !== 'requested-source-seek-not-verified-exact-frame-pts' || index >= input.frameCount || record.mediaType !== 'video' || part.mimeType !== 'image/webp' || ![part.time, part.requestedTime].every(time => Number.isFinite(time) && time >= input.range.start && time <= input.range.end)
        || ![part.width, part.height].every(side => Number.isSafeInteger(side) && side > 0 && side <= 1024)) return false;
    } else if (part.kind === 'audio') {
      if (!exact(part, ['partIndex', 'kind', 'mimeType', 'start', 'end', 'sampleRate', 'channels', 'sampleCount', 'duration', 'sourceClock', 'processing', 'bytes', 'sha256'])
        || part.processing !== AUDIO_PROCESSING || part.sourceClock !== (record.mediaType === 'video' ? 'video-first-presentation-timestamp' : 'decoded-audio-first-sample')
        || !audio.present || index !== input.frameCount || part.mimeType !== 'audio/wav' || part.start !== input.range.start || part.end !== input.range.end || part.sampleRate !== 16000 || part.channels !== 1
        || !Number.isSafeInteger(part.sampleCount) || part.sampleCount < 1 || Math.abs(part.sampleCount - (input.range.end - input.range.start) * 16000) > 64 || part.duration !== part.sampleCount / 16000) return false;
    } else return false;
  }
  const audioPart = record.parts.find(part => part.kind === 'audio');
  if (record.voice && (record.voice.runId !== id || !UUID.test(record.voice.sourceId || '') || record.voice.sourceRevision !== audioPart?.sha256)) return false;
  if (Boolean(input.transcription) !== Boolean(record.transcription)) return false;
  if (record.transcription && (record.transcription.modelId !== input.transcription.modelId || record.transcription.language !== input.transcription.language
    || !STATES.has(record.transcription.status) || record.transcription.text !== undefined && (typeof record.transcription.text !== 'string' || record.transcription.text.length > 64000)
    || record.transcription.sourceSha256 !== undefined && record.transcription.sourceSha256 !== audioPart?.sha256
    || record.transcription.voiceRunId !== undefined && record.transcription.voiceRunId !== id)) return false;
  if (record.measurements && (!audioPart || record.measurements.sourceRevision !== audioPart.sha256 || record.measurements.input?.sha256 !== audioPart.sha256
    || record.measurements.sourceMapping?.sourceRevision !== record.sourceRevision || digest(record.measurements.sourceMapping?.range) !== digest(input.range))) return false;
  if (record.status === 'complete' && (!coverage.complete || record.parts.length !== input.frameCount + (audio.present ? 1 : 0)
    || record.transcription && record.transcription.status !== 'complete' || digest(coverage.frameTimes) !== digest(record.parts.filter(part => part.kind === 'frame').map(part => part.time)))) return false;
  return true;
}

// This owner derives bounded evidence from registered originals. It never
// registers a Gallery asset, edits a work, generates creative media, installs a
// model, or asks an ASR to judge a generation prompt or musical quality.
export async function createAssetMediaAnalysis({ directory, resolveAssetFile, resolveAudioFile, readAsset, voice,
  onActivity = () => {}, createMedia, loadSharp = () => import('sharp').then(module => module.default),
  ffmpegPath, spawnProcess = spawn, clock = () => Date.now(), pollIntervalMs = 500, maxPending = 4, maxRecords = 128,
  processTimeoutMs = 600000 } = {}) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || ![resolveAssetFile, resolveAudioFile, readAsset].every(value => typeof value === 'function')) throw new TypeError('Media analysis requires private storage and registered media owners.');
  let ancestor = path.parse(path.resolve(directory)).root;
  for (const segment of path.relative(ancestor, path.resolve(directory)).split(path.sep).filter(Boolean)) {
    ancestor = path.join(ancestor, segment);
    let info;
    try { info = await fs.lstat(ancestor); }
    catch (error) { if (error.code !== 'ENOENT') throw error; await fs.mkdir(ancestor); info = await fs.lstat(ancestor); }
    if (!info.isDirectory() || info.isSymbolicLink() || fold(await fs.realpath(ancestor)) !== fold(ancestor)) throw unavailable();
  }
  const initial = await fs.lstat(directory);
  if (!initial.isDirectory() || initial.isSymbolicLink()) throw unavailable();
  const root = await fs.realpath(directory), records = new Map(), admissions = new Map(), reservations = new Set(), damaged = new Set(), workers = new Map(), controllers = new Map();
  let mediaPromise, sharpPromise, stopping = false, closing, stopPromise;
  const stamp = () => new Date(clock()).toISOString();
  const owned = name => { const value = path.resolve(root, name); if (path.dirname(value) !== root || name !== path.basename(name)) throw unavailable(); return value; };
  const recordPath = id => owned(id + '.json');
  const partName = (id, part) => `${id}-${part.partIndex}.${part.kind === 'audio' ? 'wav' : 'webp'}`;
  const checkOpen = () => { if (stopping) throw unavailable(); };
  const checkSignal = signal => { if (signal?.aborted) throw cancelled(); };
  async function guard() {
    const current = await fs.lstat(directory);
    if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== initial.dev || current.ino !== initial.ino || fold(await fs.realpath(directory)) !== fold(root)) throw unavailable();
  }
  async function checkedFile(filename, max = MAX_PART_BYTES) {
    await guard();
    const info = await fs.lstat(filename);
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size < 1 || info.size > max || path.dirname(await fs.realpath(filename)) !== root) throw unavailable();
    return info;
  }
  async function persist(record) {
    await guard();
    const filename = recordPath(record.requestId), temporary = owned(record.requestId + '-' + randomUUID() + '.tmp');
    try { await checkedFile(filename, MAX_RECORD_BYTES); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const data = JSON.stringify(record);
    if (Buffer.byteLength(data) > MAX_RECORD_BYTES) throw unavailable();
    const handle = await fs.open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600);
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    try { await guard(); await replaceAtomicFile(temporary, filename); }
    catch (error) { await fs.unlink(temporary).catch(() => {}); throw error; }
  }
  async function media() {
    checkOpen();
    mediaPromise ??= Promise.resolve().then(async () => {
      const factory = createMedia ?? (await import('./comfy-video-project-media.mjs')).createComfyVideoProjectMedia;
      return factory({ directory: path.join(root, 'media'), resolveJobFile: async () => { throw invalid(); }, resolveAssetFile,
        resolveAudioFile: (_environmentId, source) => resolveAudioFile(source.assetId), ...(ffmpegPath ? { ffmpegPath } : {}), processTimeoutMs, maxPending: 16 });
    });
    return mediaPromise;
  }
  function observe(record) { try { onActivity({ kind: 'media-analysis', data: { id: record.requestId, requestId: record.requestId, status: record.status, phase: record.phase, updatedAt: record.updatedAt } }); } catch { /* An observer cannot invalidate source processing. */ } }
  async function update(record, changes) { Object.assign(record, changes, { updatedAt: stamp() }); await persist(record); observe(record); }
  function publicRecord(record) {
    const value = copy(Object.fromEntries(['requestId', 'assetId', 'mediaType', 'sourceRevision', 'range', 'sourceDuration', 'status', 'phase', 'createdAt', 'updatedAt', 'finishedAt', 'coverage', 'streams', 'measurements', 'transcription', 'parts']
      .filter(key => record[key] !== undefined).map(key => [key, record[key]])));
    value.limitations = [...limitations];
    if (value.transcription) value.transcription.timing = voiceTranscriptionTiming(value.transcription.modelId);
    if (record.error) value.error = { code: /^[a-z_]{1,100}$/.test(record.error.code || '') ? record.error.code : 'media_analysis_processing_failed',
      message: record.status === 'interrupted' ? 'The application restarted before this analysis completed. Its original request was preserved; no inference was resumed.'
        : record.status === 'cancelled' ? 'This exact media analysis was cancelled. Existing source files were preserved.'
          : 'The retained analysis did not complete. Inspect its error code and recover this same original request without an automatic retry.' };
    return value;
  }
  async function models() {
    let catalog;
    try { catalog = typeof voice?.catalog === 'function' ? await voice.catalog() : null; } catch { catalog = null; }
    return { available: Boolean(catalog), automaticInstall: false, models: MODELS.map(modelId => {
      const profile = modelId === 'whisper-large-v3-turbo' ? catalog?.whisper : catalog?.stt || catalog?.asr;
      return { modelId, ready: profile?.ready === true && (profile.modelId === modelId || profile.id === modelId), modelReady: profile?.modelReady === true, runtimeReady: profile?.runtimeReady === true };
    }), ...(catalog ? {} : { reason: 'existing-voice-readiness-unavailable' }) };
  }
  async function sourceType(id) {
    const detail = await readAsset(id);
    if (detail?.id !== id || !['video', 'audio'].includes(detail?.mediaType)) throw fail(400, 'media_analysis_unsupported_asset', 'Choose an available registered video or audio asset.');
    return detail.mediaType;
  }
  async function assertSource(record, signal) {
    checkSignal(signal);
    if (await sourceType(record.assetId) !== record.mediaType) throw changed();
    const resolved = await (record.mediaType === 'video' ? resolveAssetFile : resolveAudioFile)(record.assetId);
    await resolved?.assertCurrent?.(); checkSignal(signal);
    if (HASH.test(resolved?.revision || '')) { if (resolved.revision !== record.sourceRevision) throw changed(); return; }
    const owner = await media(), selected = { source: { kind: 'asset', assetId: record.assetId }, signal };
    const info = await (record.mediaType === 'video' ? owner.probe(OWNER, selected) : owner.probeAudio(OWNER, selected));
    if (info.revision !== record.sourceRevision) throw changed();
  }
  async function inspectInner(id, { signal, includeAsr = true } = {}) {
    checkOpen(); assetId(id); checkSignal(signal);
    const mediaType = await sourceType(id), owner = await media(), source = { kind: 'asset', assetId: id };
    const info = await (mediaType === 'video' ? owner.probe(OWNER, { source, signal }) : owner.probeAudio(OWNER, { source, signal }));
    if (!HASH.test(info?.revision || '') || !Number.isFinite(info.duration) || info.duration <= 0) throw unavailable();
    if (info.duration > 14400) throw fail(413, 'media_analysis_source_limit', 'Choose registered media no longer than four hours and analyze one bounded range at a time.');
    const audio = mediaType === 'audio' ? info : info.hasAudio ? await owner.probeAudio(OWNER, { source: { kind: 'video-audio', assetId: id }, sourceRevision: info.revision, signal }) : null;
    const record = { assetId: id, mediaType, sourceRevision: info.revision };
    await assertSource(record, signal);
    return { ...record, duration: info.duration, streams: { ...(mediaType === 'video' ? { video: { width: info.width, height: info.height, fps: info.fps } } : {}),
      audio: { present: Boolean(audio), ...(audio ? { sampleRate: audio.sampleRate, channels: audio.channels, duration: audio.duration, startTime: audio.startTime ?? null } : {}) } },
      ...(includeAsr ? { asr: await models() } : {}), limits: { maxRangeSeconds: 30, maxFrameCount: 12, maxPartBytes: MAX_PART_BYTES },
      methodVersion: METHOD, originalPreserved: true, analysisIsPerception: false,
      next: { prepare: { tool: 'awiw_media_analysis_prepare', required: ['requestId', 'assetId', 'sourceRevision', 'range'],
        assetId: id, sourceRevision: info.revision } }, limitations: [...limitations] };
  }
  async function inspect(id, options) { try { return await inspectInner(id, options); } catch (error) { throw safeError(error); } }
  async function writePart(record, bytes, descriptor) {
    checkSignal(controllers.get(record.requestId)?.signal);
    if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_PART_BYTES) throw fail(413, 'media_analysis_part_limit', 'The prepared media part exceeds its bounded native delivery size.');
    const part = { partIndex: record.parts.length, ...descriptor, bytes: bytes.length, sha256: sha(bytes) }, filename = owned(partName(record.requestId, part));
    await guard();
    const handle = await fs.open(filename, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600);
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
    record.parts.push(part); await persist(record); return part;
  }
  async function readDerivedPart(record, selected) {
    const filename = owned(partName(record.requestId, selected)), before = await checkedFile(filename), handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    let bytes;
    try { const opened = await handle.stat(); if (opened.size !== before.size || opened.mtimeMs !== before.mtimeMs || opened.nlink !== 1) throw unavailable(); bytes = await handle.readFile(); const after = await handle.stat(); if (opened.size !== after.size || opened.mtimeMs !== after.mtimeMs) throw unavailable(); }
    finally { await handle.close(); }
    if (bytes.length !== selected.bytes || sha(bytes) !== selected.sha256) throw fail(409, 'media_analysis_part_changed', 'The retained derived media part changed. The original request was preserved; do not treat this part as valid evidence.');
    return bytes;
  }
  async function normalizedFrame(value) {
    if (typeof value?.dataUrl !== 'string' || !/^data:image\/(png|jpeg|webp);base64,/.test(value.dataUrl) || value.dataUrl.length > 24 * 1024 * 1024) throw unavailable();
    const bytes = Buffer.from(value.dataUrl.slice(value.dataUrl.indexOf(',') + 1), 'base64');
    sharpPromise ??= loadSharp(); const sharp = await sharpPromise;
    const output = await sharp(bytes, { limitInputPixels: 16777216, failOn: 'error', animated: false }).rotate().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82, effort: 2 }).toBuffer({ resolveWithObject: true });
    return { bytes: output.data, width: output.info.width, height: output.info.height };
  }
  async function extractAudioAsset(record, signal) {
    const resolved = await resolveAudioFile(record.assetId); await resolved?.assertCurrent?.(); await assertSource(record, signal);
    if (typeof resolved?.path !== 'string' || !path.isAbsolute(resolved.path)) throw unavailable();
    const binary = ffmpegPath || require('ffmpeg-static');
    const args = ['-v', 'error', '-nostdin', '-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'wav,mp3,flac,ogg,mov,aac',
      // The seek is before -i: FFmpeg jumps to the range (still sample-exact when decoding) instead of decoding the whole
      // file up to it, so a 30-second range near the end of a four-hour recording takes as long as one at its start.
      '-ss', String(record.range.start), '-i', resolved.path, '-t', String(record.range.end - record.range.start), '-map', '0:a:0', '-vn', '-sn', '-dn', '-map_metadata', '-1',
      '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'];
    const bytes = await new Promise((resolve, reject) => {
      checkSignal(signal); let child, settled = false, count = 0; const chunks = [];
      const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); signal.removeEventListener('abort', abort); error ? reject(error) : resolve(value); };
      const abort = () => { child?.kill('SIGKILL'); finish(cancelled()); };
      const timer = setTimeout(() => { child?.kill('SIGKILL'); finish(fail(504, 'media_analysis_timeout', 'Audio extraction exceeded its elapsed time limit.')); }, Math.min(processTimeoutMs, 60000));
      signal.addEventListener('abort', abort, { once: true });
      try { child = spawnProcess(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch { finish(unavailable()); return; }
      child.stdout.on('data', chunk => { count += chunk.length; if (count > MAX_PART_BYTES) { child.kill('SIGKILL'); finish(fail(413, 'media_analysis_part_limit', 'Decoded audio exceeded its bounded output.')); } else chunks.push(chunk); });
      child.stderr.on('data', () => {});
      child.on('error', () => finish(unavailable()));
      child.on('close', code => finish(code === 0 ? null : fail(422, 'media_analysis_audio_invalid', 'The exact registered audio could not be decoded.'), Buffer.concat(chunks)));
    });
    await resolved.assertCurrent?.(); await assertSource(record, signal); return bytes;
  }
  function voiceFingerprint(record) { return digest({ method: METHOD, requestId: record.requestId, assetId: record.assetId, sourceRevision: record.sourceRevision,
    range: record.range, transcription: record.input.transcription, audioSha256: record.parts.find(part => part.kind === 'audio')?.sha256 }); }
  function assertVoiceRun(record, run) {
    if (!record.voice || run?.id !== record.requestId || run.kind !== 'stt' || run.mcpRequestFingerprint !== voiceFingerprint(record)
      || run.settings?.modelId !== record.input.transcription?.modelId || run.settings?.language !== record.input.transcription?.language
      || run.source?.id !== record.voice.sourceId || run.source?.revision !== record.voice.sourceRevision) throw fail(409, 'media_analysis_voice_owner_changed', 'The retained transcription request does not match this exact media analysis.');
    return run;
  }
  async function cancelVoice(record) {
    if (!record.voice || typeof voice?.get !== 'function' || typeof voice?.cancel !== 'function') return;
    let run;
    try { run = assertVoiceRun(record, await voice.get(record.requestId)); }
    catch (error) { if (error.statusCode === 404) return; throw error; }
    if (!ACTIVE.has(run.status)) return;
    await voice.cancel(record.requestId);
    await waitForJob({ read: async () => assertVoiceRun(record, await voice.get(record.requestId)), done: row => !ACTIVE.has(row.status),
      intervalMs: Math.max(10, Math.min(500, pollIntervalMs)), timeoutMs: 30000, sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
      timedOut: () => fail(503, 'media_analysis_cancellation_pending', 'The exact transcription child is still stopping. Its original request was preserved.') });
  }
  function pause(signal) { return new Promise((resolve, reject) => {
    checkSignal(signal); const abort = () => { clearTimeout(timer); reject(cancelled()); }, timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, Math.max(10, Math.min(5000, pollIntervalMs)));
    signal.addEventListener('abort', abort, { once: true });
  }); }
  async function transcribe(record, bytes, signal) {
    if (!['catalog', 'putSource', 'submit', 'get', 'cancel'].every(key => typeof voice?.[key] === 'function')) throw unavailable();
    const selected = (await models()).models.find(item => item.modelId === record.input.transcription.modelId);
    if (!selected?.ready) throw fail(503, 'media_analysis_asr_not_ready', 'The explicitly selected existing transcription model is not ready. No model was installed or substituted.');
    await assertSource(record, signal);
    const imported = await voice.putSource({ name: 'Media-analysis-' + record.requestId + '.wav', dataUrl: 'data:audio/wav;base64,' + bytes.toString('base64') });
    if (!UUID.test(imported?.id || '') || imported.revision !== sha(bytes) || imported.size !== bytes.length || imported.mimeType !== 'audio/wav') throw unavailable();
    record.voice = { runId: record.requestId, sourceId: imported.id, sourceRevision: imported.revision };
    await update(record, { phase: 'transcription', transcription: { ...record.transcription, status: 'queued' } });
    await assertSource(record, signal); checkSignal(signal);
    let run;
    try { run = await voice.submit({ kind: 'stt', sourceId: imported.id, settings: copy(record.input.transcription) },
      { requestId: record.requestId, fingerprint: voiceFingerprint(record), assertExecutionAdmission: () => assertSource(record, signal) }); }
    catch (error) { try { run = await voice.get(record.requestId); } catch { throw error; } }
    // (A failed or stopped analysis cancels this exact run afterwards, in execute(), once it is verified as its own.)
    assertVoiceRun(record, run); checkSignal(signal);
    // processTimeoutMs is how long the run may stand still (its state, phase and progress unchanged): waiting in the voice
    // queue behind other runs, or a long first model load that reports its phase, is not cut short.
    run = await waitForJob({ signal, intervalMs: Math.max(10, Math.min(5000, pollIntervalMs)), timeoutMs: processTimeoutMs, now: clock, progress: row => voiceRunMoved(row, clock),
      sleep: (_ms, s) => pause(s), stopped: () => cancelled(), done: row => !ACTIVE.has(row.status),
      timedOut: () => fail(504, 'media_analysis_timeout', 'The retained transcription exceeded its elapsed time limit.'),
      read: async () => { const row = assertVoiceRun(record, run.status && !ACTIVE.has(run.status) ? run : await voice.get(record.requestId)); checkSignal(signal); return row; } });
    {
      if (run.status === 'complete') {
        if (typeof run.result?.text !== 'string' || run.result.text.length > 64000 || run.result.modelId !== record.input.transcription.modelId) throw unavailable();
        await assertSource(record, signal);
        record.transcription = { ...record.transcription, status: 'complete', text: run.result.text, detectedLanguage: typeof run.result.language === 'string' ? run.result.language : null,
          ...(Number.isFinite(run.result.duration) ? { reportedInputDuration: run.result.duration } : {}), voiceRunId: record.requestId, sourceSha256: sha(bytes) };
        return;
      }
      throw fail(422, 'media_analysis_asr_failed', 'The retained transcription did not complete. Recover this same request; it was not automatically retried.');
    }
  }
  async function execute(record, controller) {
    const signal = controller.signal;
    try {
      checkSignal(signal);
      await update(record, { status: 'running', phase: 'frames' });
      await assertSource(record, signal); const owner = await media();
      const count = record.input.frameCount, span = record.range.end - record.range.start, fps = record.streams.video?.fps;
      const last = Math.max(record.range.start, record.range.end - (fps ? 1 / fps : 0));
      for (let index = 0; index < count; index++) {
        checkSignal(signal);
        const time = count === 1 ? (record.range.start + last) / 2 : record.range.start + (last - record.range.start) * index / (count - 1);
        const frame = await owner.frame(OWNER, { source: { kind: 'asset', assetId: record.assetId }, sourceRevision: record.sourceRevision, time, signal });
        await assertSource(record, signal); const normalized = await normalizedFrame(frame);
        await writePart(record, normalized.bytes, { kind: 'frame', mimeType: 'image/webp', time: frame.time,
          requestedTime: time, timeBasis: 'requested-source-seek-not-verified-exact-frame-pts', width: normalized.width, height: normalized.height });
      }
      let audioBytes;
      if (record.streams.audio.present) {
        await update(record, { phase: 'audio' }); checkSignal(signal);
        if (record.mediaType === 'video') {
          const audio = await owner.audioSegment(OWNER, { source: { kind: 'asset', assetId: record.assetId }, sourceRevision: record.sourceRevision,
            start: record.range.start, end: record.range.end, signal });
          if (audio?.mimeType !== 'audio/wav' || audio.sourceRevision !== record.sourceRevision || typeof audio.data !== 'string' || audio.data.length > 3_400_000) throw unavailable();
          audioBytes = Buffer.from(audio.data, 'base64');
        } else audioBytes = await extractAudioAsset(record, signal);
        const decoded = wavInfo(audioBytes, span);
        await assertSource(record, signal);
        const audioPart = await writePart(record, audioBytes, { kind: 'audio', mimeType: 'audio/wav', start: record.range.start, end: record.range.end,
          ...decoded, sourceClock: record.mediaType === 'video' ? 'video-first-presentation-timestamp' : 'decoded-audio-first-sample',
          processing: AUDIO_PROCESSING });
        await update(record, { phase: 'measurement' });
        await readDerivedPart(record, audioPart);
        const { measureAudioFile } = await import('./director-audio-measurement.mjs');
        const measured = await measureAudioFile({ path: owned(partName(record.requestId, audioPart)), ffmpegPath: ffmpegPath || require('ffmpeg-static'),
          sourceRevision: audioPart.sha256, range: { start: 0, end: decoded.duration }, duration: decoded.duration, sampleRate: 16000, channels: 1, signal });
        record.measurements = { ...measured, input: { kind: 'exact-prepared-audio-part', partIndex: audioPart.partIndex, sha256: audioPart.sha256, bytes: audioPart.bytes },
          sourceMapping: { assetId: record.assetId, sourceRevision: record.sourceRevision, range: copy(record.range),
            decodedPartRange: { start: 0, end: decoded.duration }, clock: audioPart.sourceClock, audiovisualAlignmentVerified: false } };
        await readDerivedPart(record, audioPart);
      }
      if (record.input.transcription) await transcribe(record, audioBytes, signal);
      checkSignal(signal); await assertSource(record, signal);
      await update(record, { status: 'complete', phase: 'complete', finishedAt: stamp(), coverage: { ...record.coverage, complete: true,
        frameTimes: record.parts.filter(part => part.kind === 'frame').map(part => part.time), decodedAudioPrepared: Boolean(audioBytes) } });
    } catch (error) {
      const failure = safeError(error);
      try { await cancelVoice(record); } catch { /* Never cancel an unverified or unrelated Voice run. */ }
      if (record.transcription && record.transcription.status !== 'complete') record.transcription.status = signal.aborted ? 'cancelled' : 'failed';
      await update(record, { status: signal.aborted ? 'cancelled' : 'failed', phase: signal.aborted ? 'cancelled' : 'failed', finishedAt: stamp(),
        error: { code: failure.code, message: failure.message } }).catch(() => {});
    } finally { controllers.delete(record.requestId); }
  }
  // The history keeps at most maxRecords analyses. A new one removes the oldest finished analyses (record and its parts);
  // only a history made entirely of running analyses refuses new work.
  const historyFull = () => fail(429, 'media_analysis_cache_full', 'Every retained media analysis is still running. Wait for one to finish or cancel it before preparing another.');
  const pendingOthers = id => [...reservations].filter(key => key !== id && !records.has(key)).length;
  const finishedRecords = () => [...records.values()].filter(record => !ACTIVE.has(record.status) && !workers.has(record.requestId) && !controllers.has(record.requestId))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const roomFor = id => records.size + pendingOthers(id) - finishedRecords().length < maxRecords;
  async function removeRecord(record) {
    records.delete(record.requestId);
    await guard();
    for (const filename of await fs.readdir(root)) {
      if (filename !== record.requestId + '.json' && !filename.startsWith(record.requestId + '-')) continue;
      await fs.unlink(owned(filename)).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
    console.log('AWIW removed the oldest finished media analysis to make room:', record.requestId, record.assetId, record.createdAt);
  }
  async function makeRoom(id) {
    while (records.size + pendingOthers(id) >= maxRecords) {
      const oldest = finishedRecords()[0];
      if (!oldest) throw historyFull();
      await removeRecord(oldest);
    }
  }
  async function prepareInner(body, options = {}) {
    checkOpen(); checkSignal(options.signal); const raw = normalizeInput(body);
    if (damaged.has(raw.requestId)) throw fail(409, 'media_analysis_record_unreadable', 'The saved record for this request ID could not be read. It was kept unchanged; start a new analysis with a new request ID.');
    const existing = records.get(raw.requestId);
    if (existing) {
      if (digest(normalizeInput(body, existing.mediaType)) !== existing.fingerprint) throw fail(409, 'media_analysis_request_conflict', 'This request ID belongs to different analysis inputs. Recover the original request without changing its identity.');
      await assertSource(existing, options.signal); return publicRecord(existing);
    }
    if (!roomFor(raw.requestId)) throw historyFull();
    if ([...records.values()].filter(record => ACTIVE.has(record.status)).length >= maxPending) throw fail(429, 'media_analysis_busy', 'Wait for an existing media analysis to finish or cancel it before preparing another.');
    const info = await inspectInner(raw.assetId, { signal: options.signal });
    if (info.sourceRevision !== raw.sourceRevision) throw changed();
    const input = normalizeInput(body, info.mediaType);
    if (input.range.end > info.duration + 1e-6) throw invalid();
    if (input.transcription && !info.streams.audio.present) throw fail(422, 'media_analysis_no_audio', 'The selected video has no audio stream to transcribe.');
    if (input.transcription && !info.asr.models.some(model => model.modelId === input.transcription.modelId && model.ready)) throw fail(503, 'media_analysis_asr_not_ready', 'The explicitly selected existing transcription model is not ready. No model was installed or substituted.');
    checkOpen(); checkSignal(options.signal);
    const gaps = []; if (input.range.start > 0) gaps.push({ start: 0, end: input.range.start }); if (input.range.end < info.duration) gaps.push({ start: input.range.end, end: info.duration });
    const record = { version: 1, methodVersion: METHOD, requestId: input.requestId, assetId: input.assetId, mediaType: info.mediaType, sourceRevision: input.sourceRevision,
      input, fingerprint: digest(input), range: copy(input.range), sourceDuration: info.duration, streams: copy(info.streams), status: 'queued', phase: 'queued', createdAt: stamp(), updatedAt: stamp(),
      coverage: { requestedRange: copy(input.range), sourceDuration: info.duration, wholeSource: gaps.length === 0, gaps, complete: false,
        sampledFrames: input.frameCount > 0, fullFrameCoverage: false, requestedFrameCount: input.frameCount, frameTimes: [], decodedAudioPrepared: false,
        scope: COVERAGE_SCOPE }, parts: [], limitations: [...limitations],
      ...(input.transcription ? { transcription: { status: 'queued', ...copy(input.transcription), kind: 'asr-transcript-not-audio-quality-review', timing: voiceTranscriptionTiming(input.transcription.modelId), actualListeningVerified: false } } : {}) };
    await makeRoom(record.requestId); await persist(record); records.set(record.requestId, record);
    const controller = new AbortController(); if (stopping) controller.abort(); controllers.set(record.requestId, controller);
    const promise = Promise.resolve().then(() => execute(record, controller)); workers.set(record.requestId, promise);
    void promise.finally(() => workers.delete(record.requestId)).catch(() => {});
    return publicRecord(record);
  }
  function prepare(body, options) {
    let id, rawDigest;
    try { checkOpen(); id = requestId(body?.requestId); rawDigest = digest(normalizeInput(body)); } catch (error) { return Promise.reject(safeError(error)); }
    const admission = admissions.get(id);
    if (admission) return admission.rawDigest === rawDigest ? admission.promise : admission.promise.then(() => prepare(body, options));
    if (!records.has(id)) {
      const reserved = [...reservations].filter(key => !records.has(key)).length;
      if (!roomFor(id)) return Promise.reject(historyFull());
      if ([...records.values()].filter(record => ACTIVE.has(record.status)).length + reserved >= maxPending) return Promise.reject(fail(429, 'media_analysis_busy', 'Wait for an existing media analysis to finish or cancel it before preparing another.'));
      reservations.add(id);
    }
    const promise = prepareInner(body, options).catch(error => { throw safeError(error); });
    const entry = { rawDigest, promise }; admissions.set(id, entry);
    void promise.finally(() => { reservations.delete(id); if (admissions.get(id) === entry) admissions.delete(id); }).catch(() => {});
    return promise;
  }
  function find(id) { const record = records.get(requestId(id)); if (!record) throw fail(404, 'media_analysis_not_found', 'This retained media analysis request was not found.'); return record; }
  async function get(id, options = {}) { try { checkOpen(); const record = find(id); await assertSource(record, options.signal); return publicRecord(record); } catch (error) { throw safeError(error); } }
  async function part(id, index, options = {}) {
    try {
      checkOpen(); const record = find(id); if (!Number.isInteger(index) || index < 0 || index > 12) throw invalid();
      await assertSource(record, options.signal); const selected = record.parts.find(item => item.partIndex === index);
      if (!selected) throw fail(404, 'media_analysis_part_not_found', 'This prepared media part is not available. Read the retained request for its current progress.');
      const bytes = await readDerivedPart(record, selected);
      await assertSource(record, options.signal);
      return { requestId: record.requestId, assetId: record.assetId, sourceRevision: record.sourceRevision, ...copy(selected), data: bytes.toString('base64') };
    } catch (error) { throw safeError(error); }
  }
  async function cancel(id) {
    try {
      checkOpen(); const record = find(id); if (!ACTIVE.has(record.status)) return publicRecord(record);
      controllers.get(record.requestId)?.abort();
      await cancelVoice(record); await workers.get(record.requestId); return publicRecord(record);
    } catch (error) { throw safeError(error); }
  }
  async function handle({ method, path: route, query = {}, body, signal } = {}) {
    if (typeof route !== 'string' || !route.startsWith('/api/mcp/media-analysis/')) return null;
    const keys = query instanceof URLSearchParams ? [...query.keys()] : Object.keys(query || {});
    if (keys.length) throw invalid();
    let match;
    if ((match = /^\/api\/mcp\/media-analysis\/inspect\/([A-Za-z0-9][A-Za-z0-9_-]{0,159})$/.exec(route)) && method === 'GET') return { data: await inspect(match[1], { signal }) };
    if (route === '/api/mcp/media-analysis/prepare' && method === 'POST') return { status: 202, data: await prepare(body, { signal }) };
    if ((match = /^\/api\/mcp\/media-analysis\/requests\/([a-f0-9-]{36})(?:\/parts\/(0|[1-9]\d*)|\/(cancel))?$/.exec(route))) {
      if (match[2] !== undefined && method === 'GET') return { data: await part(match[1], Number(match[2]), { signal }) };
      if (match[3] && method === 'POST') { if (body !== undefined && !exact(body, [])) throw invalid(); return { data: await cancel(match[1]) }; }
      if (match[2] === undefined && !match[3] && method === 'GET') return { data: await get(match[1], { signal }) };
    }
    throw fail(405, 'media_analysis_route_invalid', 'Use the supported exact media analysis route and method.');
  }
  async function stop() {
    if (stopPromise) return stopPromise;
    stopping = true;
    for (const controller of controllers.values()) controller.abort();
    stopPromise = (async () => {
      await Promise.allSettled([...admissions.values()].map(item => item.promise));
      await Promise.allSettled([...records.values()].filter(record => record.voice).map(record => cancelVoice(record)));
      await Promise.allSettled([...workers.values()]);
    })();
    return stopPromise;
  }
  async function close() {
    if (closing) return closing;
    closing = (async () => { await stop(); if (mediaPromise) await mediaPromise.then(value => value.close(), () => {}); })();
    return closing;
  }
  for (const filename of await fs.readdir(root)) {
    if (!/^[a-f0-9-]{36}\.json$/.test(filename)) continue;
    const id = filename.slice(0, -5);
    await guard();
    let record;
    try {
      if (!UUID.test(id)) throw unavailable();
      const file = owned(filename); await checkedFile(file, MAX_RECORD_BYTES);
      record = JSON.parse(await fs.readFile(file, 'utf8'));
      if (!validRecoveredRecord(record, id)) throw unavailable();
    } catch (error) {
      // One unreadable record must not stop media analysis; the file is kept unchanged and its ID is never reused.
      console.error('AWIW skipped an unreadable media analysis record:', filename, error.message); damaged.add(id.toLowerCase()); continue;
    }
    records.set(id, record);
    if (ACTIVE.has(record.status)) {
      if (record.transcription && record.transcription.status !== 'complete') record.transcription.status = 'interrupted';
      await update(record, { status: 'interrupted', phase: 'interrupted', finishedAt: stamp(), error: { code: 'media_analysis_interrupted', message: 'The application restarted before this analysis completed. Its original request and derived evidence were preserved; no inference was resumed.' } });
    }
  }
  return { handle, inspect, prepare, get, part, cancel, stop, close,
    isBusy: () => workers.size > 0 || admissions.size > 0,
    activityJobs: () => [...records.values()].filter(record => ACTIVE.has(record.status)).map(record => ({ id: record.requestId, action: 'media-analysis', status: record.status, phase: record.phase, createdAt: record.createdAt, updatedAt: record.updatedAt })) };
}
