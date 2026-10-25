import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { lstat, realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const require = createRequire(import.meta.url);
const fail = (statusCode, message, code = 'director_film_visual_identity_unavailable') => Object.assign(Error(message), { statusCode, code });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const stamp = value => [value.dev, value.ino, value.size, value.mtimeMs, value.ctimeMs].join(':');
const integer = value => ['string', 'number'].includes(typeof value) && /^-?\d+$/.test(String(value)) && Number.isSafeInteger(Number(value));
const sha = value => createHash('sha256').update(value).digest('hex');
export const DIRECTOR_FILM_VISUAL_IDENTITY_METHOD = 'director-film-exact-video-packets-and-timing-v1';
export const DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS = Object.freeze({ elapsedMs: 30000, fileBytes: 2 * 1024 ** 3,
  diagnosticBytes: 16 * 1024 ** 2, packets: 100000, processThreads: 2, maxSingleAllocationBytes: 268435456 });

/** Equality is deliberately stricter than perceptual equivalence. Missing facts never prove identity. */
export function directorFilmVideoPacketDescriptor(value) {
  if (!plain(value) || !Array.isArray(value.streams) || value.streams.length !== 1 || !Array.isArray(value.packets)
    || !value.packets.length || value.packets.length > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.packets)
    throw fail(422, 'Complete bounded video packet and stream data is required.');
  const stream = value.streams[0];
  const textFields = ['codec_name', 'codec_tag_string', 'profile', 'pix_fmt', 'time_base', 'sample_aspect_ratio', 'field_order'];
  if (!plain(stream) || stream.codec_type !== 'video' || textFields.some(key => typeof stream[key] !== 'string' || !stream[key].length || stream[key].length > 128)
    || !/^[1-9]\d*\/[1-9]\d*$/.test(stream.time_base)
    || !['width', 'height'].every(key => Number.isSafeInteger(stream[key]) && stream[key] > 0 && stream[key] <= 4096)
    || !Number.isSafeInteger(stream.extradata_size) || stream.extradata_size < 1
    || !/^SHA256:[a-f0-9]{64}$/i.test(stream.extradata_hash || ''))
    throw fail(422, 'Exact video codec, canvas, time base and codec initialization hash are required.');
  const metadata = Object.fromEntries([...textFields, 'width', 'height', 'extradata_size'].map(key => [key, stream[key]]));
  metadata.extradata_hash = stream.extradata_hash.toLowerCase();
  for (const key of ['color_range', 'color_space', 'color_transfer', 'color_primaries', 'chroma_location', 'level', 'has_b_frames'])
    metadata[key] = stream[key] ?? null;
  metadata.side_data_list = stream.side_data_list ?? [];
  if (!Array.isArray(metadata.side_data_list) || metadata.side_data_list.length > 32 || JSON.stringify(metadata.side_data_list).length > 32768)
    throw fail(422, 'The complete video display transformation metadata is unavailable.');
  const packets = value.packets.map(packet => {
    if (!plain(packet) || !['pts', 'dts', 'duration'].every(key => integer(packet[key])) || Number(packet.duration) <= 0
      || !integer(packet.size) || Number(packet.size) < 1 || !/^SHA256:[a-f0-9]{64}$/i.test(packet.data_hash || ''))
      throw fail(422, 'Every video packet needs its exact payload hash and presentation/decode timing.');
    return { pts: String(packet.pts), dts: String(packet.dts), duration: String(packet.duration), size: String(packet.size), dataHash: packet.data_hash.toLowerCase(),
      flags: typeof packet.flags === 'string' ? packet.flags : null, sideData: packet.side_data_list ?? [] };
  });
  if (packets.some(packet => !Array.isArray(packet.sideData) || packet.sideData.length > 32 || JSON.stringify(packet.sideData).length > 32768))
    throw fail(422, 'The complete video packet side data exceeds its bound.');
  return { stream: metadata, packets, digest: digest({ stream: metadata, packets }), packetCount: packets.length };
}

function run(binary, args, signal, spawnProcess, commands) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const record = { tool: 'ffprobe', startedAt: new Date().toISOString(), cpuOnly: true, exitCode: null };
    commands.push(record);
    let child, finished = false, failure, stopTimer, size = 0; const chunks = [], errors = [];
    const finish = (error, output) => {
      if (finished) return; finished = true; clearTimeout(stopTimer); signal.removeEventListener('abort', abort);
      record.finishedAt = new Date().toISOString(); record.stdoutBytes = size;
      if (error) reject(error); else resolve(output);
    };
    const stop = error => {
      if (failure || finished) return; failure = error; child?.kill('SIGKILL');
      stopTimer = setTimeout(() => finish(fail(503, 'The bounded video inspection process did not confirm exit after cancellation.')), 1000);
    };
    const abort = () => stop(signal.reason || fail(499, 'Video comparison was canceled.'));
    try { child = spawnProcess(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { finish(fail(503, 'The existing FFprobe could not start.')); return; }
    signal.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', data => { size += data.length; if (size > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.diagnosticBytes) stop(fail(413, 'Video packet diagnostics exceeded their bound.')); else chunks.push(data); });
    child.stderr.on('data', data => { if (errors.length < 16) errors.push(data.subarray(0, 512)); stop(fail(422, 'FFprobe reported a video packet inspection error.')); });
    child.on('error', () => finish(fail(503, 'The existing FFprobe failed.')));
    child.on('close', code => {
      record.exitCode = code; record.stderrSha256 = sha(Buffer.concat(errors));
      if (failure) { finish(failure); return; }
      if (code !== 0) { finish(fail(422, 'The exact video packet stream could not be inspected.')); return; }
      const bytes = Buffer.concat(chunks); record.stdoutSha256 = sha(bytes); finish(null, bytes);
    });
    if (signal.aborted) abort();
  });
}

async function boundFile(value, signal) {
  if (!plain(value) || typeof value.path !== 'string' || !isAbsolute(value.path) || typeof value.handle?.stat !== 'function'
    || typeof value.handle?.read !== 'function' || !hash(value.sourceRevision)) throw fail(400, 'Use only exact private media-owner file handles and revisions.');
  const file = await realpath(value.path), info = await lstat(value.path), opened = await value.handle.stat();
  if (!info.isFile() || info.isSymbolicLink() || file !== value.path || info.size < 1 || info.size > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.fileBytes || stamp(info) !== stamp(opened))
    throw fail(409, 'The owned video path or opened file changed.', 'director_film_source_changed');
  const before = stamp(info);
  const assertCurrent = async () => {
    if (signal.aborted) throw signal.reason;
    const [now, held, currentPath] = await Promise.all([lstat(value.path), value.handle.stat(), realpath(value.path)]);
    if (!now.isFile() || now.isSymbolicLink() || currentPath !== file || stamp(now) !== before || stamp(held) !== before)
      throw fail(409, 'The exact video file changed during comparison.', 'director_film_source_changed');
  };
  const fileHash = async () => {
    await assertCurrent(); const hasher = createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024); let position = 0;
    while (position < info.size) {
      if (signal.aborted) throw signal.reason;
      const { bytesRead } = await value.handle.read(buffer, 0, Math.min(buffer.length, info.size - position), position);
      if (!bytesRead) throw fail(409, 'The exact opened video ended during hashing.', 'director_film_source_changed');
      hasher.update(buffer.subarray(0, bytesRead)); position += bytesRead;
    }
    await assertCurrent(); return hasher.digest('hex');
  };
  return { path: file, sourceRevision: value.sourceRevision, bytes: info.size, assertCurrent, fileHash };
}

/** Private CPU read only. This creates no review, perception claim or reusable approval. */
export async function compareDirectorFilmVisualFiles({ previous, current, signal, ffprobePath = process.env.AWIW_FFPROBE_PATH || require('@ffprobe-installer/ffprobe').path,
  spawnProcess = spawn, elapsedMs = DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.elapsedMs } = {}) {
  if (typeof ffprobePath !== 'string' || !isAbsolute(ffprobePath) || !Number.isSafeInteger(elapsedMs) || elapsedMs < 1 || elapsedMs > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.elapsedMs)
    throw fail(400, 'Use the existing local FFprobe and the bounded comparison deadline.');
  const started = performance.now(), controller = new AbortController(), commands = [];
  const abort = () => controller.abort(fail(499, 'Video comparison was canceled.'));
  signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort();
  const timer = setTimeout(() => controller.abort(fail(408, 'Video comparison exceeded its 30 second elapsed time limit.')), elapsedMs);
  try {
    const files = [await boundFile(previous, controller.signal), await boundFile(current, controller.signal)], descriptors = [], fileRecords = [];
    for (const file of files) {
      const beforeHash = await file.fileHash();
      const args = ['-v', 'error', '-max_alloc', String(DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.maxSingleAllocationBytes), '-protocol_whitelist', 'file,pipe',
        '-format_whitelist', 'mov,matroska,webm,avi', '-threads', '2', '-select_streams', 'v:0', '-show_streams', '-show_packets', '-show_data_hash', 'sha256',
        '-show_entries', 'stream=codec_type,codec_name,codec_tag_string,profile,pix_fmt,time_base,sample_aspect_ratio,field_order,width,height,extradata_size,extradata_hash,color_range,color_space,color_transfer,color_primaries,chroma_location,level,has_b_frames:stream_side_data:packet=pts,dts,duration,size,data_hash,flags:packet_side_data', '-of', 'json', file.path];
      const bytes = await run(ffprobePath, args, controller.signal, spawnProcess, commands);
      let parsed; try { parsed = JSON.parse(bytes.toString('utf8')); } catch { throw fail(422, 'Video packet diagnostics are not complete JSON.'); }
      descriptors.push(directorFilmVideoPacketDescriptor(parsed));
      const afterHash = await file.fileHash();
      if (beforeHash !== afterHash) throw fail(409, 'The video bytes changed during comparison.', 'director_film_source_changed');
      fileRecords.push({ sourceRevision: file.sourceRevision, sha256: beforeHash, bytes: file.bytes });
    }
    for (const file of files) await file.assertCurrent();
    const identical = descriptors[0].digest === descriptors[1].digest;
    return { schemaVersion: 1, methodVersion: DIRECTOR_FILM_VISUAL_IDENTITY_METHOD, identical,
      reason: identical ? 'exact-video-payload-codec-display-metadata-and-packet-timing-match' : 'video-packet-or-display-metadata-or-timing-differ',
      previous: { ...fileRecords[0], videoDigest: descriptors[0].digest, packetCount: descriptors[0].packetCount },
      current: { ...fileRecords[1], videoDigest: descriptors[1].digest, packetCount: descriptors[1].packetCount },
      resource: { elapsedMs: performance.now() - started, bounds: { ...DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS, elapsedMs }, commands,
        actualPeakChildRamBytes: null, actualChildCpuMicros: null, memoryScope: 'max_alloc bounds one allocation, not total process RSS' },
      scope: 'Exact complete first video stream bytes and timing only; audio and creative criteria are outside this comparator.',
      actualAiPerception: false, audioVerified: false, approvalGranted: false };
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}
