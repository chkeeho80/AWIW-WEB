import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fail } from './app-error.mjs';
import { fileSignatureMs as fingerprint } from './file-paths.mjs';

const require = createRequire(import.meta.url);
const tool = name => process.env['AWIW_' + name.toUpperCase() + '_PATH'] || (() => {
  try { const value = require(name === 'ffmpeg' ? 'ffmpeg-static' : '@ffprobe-installer/ffprobe'); return typeof value === 'string' ? value : value.path; }
  catch { return name; }
})();
export function waveformBins(value = 96) {
  if (value === undefined) return 96;
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isInteger(Number(value)) || Number(value) < 32 || Number(value) > 512)
    throw fail(400, 'Waveform bins must be a whole number between 32 and 512.');
  return Number(value);
}

// Actual native-channel sample peaks, measured by FFmpeg. Neither source
// metadata nor random/synthetic bars are used to invent a waveform.
export function parseWaveformPeaks(text, duration, bins, frameSeconds = duration / bins) {
  const peaks = Array(bins).fill(0); let time = null, measured = 0, lastTime = 0;
  for (const line of text.split(/\r?\n/)) {
    const frame = /\bpts_time:([\d.e+-]+)/.exec(line);
    if (frame) { time = Number(frame[1]); continue; }
    const value = /^lavfi\.astats\.Overall\.Peak_level=(-?inf|[\d.e+-]+)$/i.exec(line.trim());
    if (!value || !Number.isFinite(time) || time < 0) continue;
    if (time > duration + Math.max(.1, frameSeconds)) throw fail(422, 'The decoded audio length differs from its duration metadata.');
    const db = /^-inf$/i.test(value[1]) ? -Infinity : Number(value[1]), amplitude = db === -Infinity ? 0 : 10 ** (db / 20);
    if (!Number.isFinite(amplitude)) throw fail(422, 'The audio waveform contains invalid sample measurements.');
    const index = Math.min(bins - 1, Math.floor(time / duration * bins));
    peaks[index] = Math.max(peaks[index], Math.min(1, amplitude)); measured++; lastTime = Math.max(lastTime, time);
  }
  if (!measured) throw fail(422, 'The audio decoder returned no waveform measurements.');
  if (lastTime + frameSeconds + Math.max(.1, duration / bins) < duration) throw fail(422, 'The waveform decoder did not cover the complete audio.');
  return peaks.map(value => Math.round(value * 100000) / 100000);
}

// durationLimit: four hours (a long mix or a recorded talk; it was 30 minutes). Only peak lines leave FFmpeg, so the length
// costs time, not memory: the decoding run is given processTimeoutMs plus 50 ms per second of audio (decoding runs at well
// over 100x realtime; estimated, not measured here), the 512 MiB copy limit stays.
export function createGalleryWaveforms({ scratchDir, validateScratch = async () => {}, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'),
  spawnProcess = spawn, maxPending = 12, maxCache = 128, inputLimit = 512 * 1024 ** 2, durationLimit = 14400, processTimeoutMs = 30000 } = {}) {
  let closed = false, running = null;
  const queue = [], cache = new Map(), cancellations = new Set();
  const stopped = () => fail(503, 'Waveform preparation is stopped.');
  const aborted = () => fail(499, 'Waveform preparation was canceled.');
  const check = signal => { if (closed) throw stopped(); if (signal?.aborted) throw aborted(); };
  function pump() {
    if (closed || running || !queue.length) return;
    const job = queue.shift(); job.signal?.removeEventListener('abort', job.cancel);
    running = Promise.resolve().then(() => { check(job.signal); return job.work(); }).then(job.resolve, job.reject).finally(() => { running = null; pump(); });
  }
  function enqueue(work, signal) {
    try { check(signal); } catch (error) { return Promise.reject(error); }
    if (queue.length + Number(Boolean(running)) >= maxPending) return Promise.reject(fail(429, 'Waveform preparation is busy. Try again shortly.'));
    return new Promise((resolve, reject) => {
      const job = { work, signal, resolve, reject, cancel: () => { const index = queue.indexOf(job); if (index !== -1) { queue.splice(index, 1); reject(aborted()); } } };
      signal?.addEventListener('abort', job.cancel, { once: true }); queue.push(job); pump();
    });
  }
  function execute(binary, args, signal, limit, timeoutMs = processTimeoutMs) {
    check(signal);
    return new Promise((resolve, reject) => {
      let child, settled = false, problem = null, length = 0; const chunks = [];
      const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel); cancellations.delete(stop); error ? reject(error) : resolve(value); };
      const stop = error => { if (problem) return; problem = error; child?.kill('SIGKILL'); };
      const cancel = () => stop(aborted());
      const timer = setTimeout(() => stop(fail(408, 'Audio waveform preparation exceeded its time limit.')), timeoutMs);
      try { child = spawnProcess(binary, args, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch { finish(fail(503, 'The audio decoder is unavailable.')); return; }
      cancellations.add(stop); signal?.addEventListener('abort', cancel, { once: true }); if (signal?.aborted) cancel();
      child.stdout.on('data', chunk => { length += chunk.length; if (length > limit) stop(fail(413, 'The waveform measurement exceeds its output limit.')); else chunks.push(chunk); });
      // Drain diagnostics but never keep arbitrary decoder text or paths.
      child.stderr.resume();
      child.on('error', () => finish(fail(503, 'The audio decoder is unavailable.')));
      child.on('close', code => finish(problem || (code === 0 ? null : fail(422, 'This audio file could not be decoded.')), Buffer.concat(chunks)));
    });
  }
  async function read({ handle, size, revision, assertCurrent = async () => {}, bins: requested = 96, signal } = {}) {
    const bins = waveformBins(requested);
    if (!handle || !Number.isSafeInteger(size) || size < 1) throw fail(422, 'Choose a nonempty registered audio file.');
    if (typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision)) throw fail(400, 'Choose a current registered audio revision.');
    if (size > inputLimit) throw fail(413, 'Waveform previews support audio files up to 512 MiB.');
    const before = await handle.stat(), verify = async () => { check(signal); await assertCurrent(); if (fingerprint(await handle.stat()) !== fingerprint(before)) throw fail(409, 'The audio changed while preparing its waveform.'); };
    if (before.size !== size) throw fail(409, 'The audio changed before waveform preparation.');
    await verify(); const key = createHash('sha256').update('waveform-native-v1:' + revision + ':' + bins).digest('hex');
    const cached = () => { if (!cache.has(key)) return null; const saved = cache.get(key); cache.delete(key); cache.set(key, saved); return structuredClone(saved); };
    const ready = cached(); if (ready) return ready;
    return enqueue(async () => {
      await verify(); const ready = cached(); if (ready) return ready;
      await validateScratch(); const scratch = await fs.lstat(scratchDir);
      if (!scratch.isDirectory() || scratch.isSymbolicLink()) throw fail(403, 'The waveform cache must be a private directory.');
      const real = await fs.realpath(scratchDir), input = path.join(real, '.waveform-input-' + randomUUID() + '.tmp'); let output;
      try {
        output = await fs.open(input, 'wx', 0o600);
        const chunk = Buffer.allocUnsafe(Math.min(1024 ** 2, size)), started = Date.now(); let position = 0;
        while (position < size) {
          check(signal); if (Date.now() - started > processTimeoutMs) throw fail(408, 'Preparing the waveform input exceeded its time limit.');
          const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, size - position), position);
          if (!bytesRead) throw fail(409, 'The audio changed while preparing its waveform.');
          let written = 0; while (written < bytesRead) { const result = await output.write(chunk, written, bytesRead - written, position + written); if (!result.bytesWritten) throw fail(500, 'The waveform cache could not be written.'); written += result.bytesWritten; }
          position += bytesRead;
        }
        await output.close(); output = null; await verify(); await validateScratch();
        if (await fs.realpath(scratchDir) !== real || (await fs.lstat(scratchDir)).isSymbolicLink()) throw fail(403, 'The waveform cache moved.');
        const inputOptions = ['-max_alloc', '67108864', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'flac,mp3,wav,ogg,mov,aac,matroska,webm'];
        const probeBytes = await execute(ffprobePath, ['-v', 'error', ...inputOptions, '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels,duration:format=duration', '-of', 'json', input], signal, 65536);
        let probe; try { probe = JSON.parse(probeBytes.toString('utf8')); } catch { throw fail(422, 'The audio duration could not be read.'); }
        const stream = probe.streams?.[0], streamDuration = Number(stream?.duration), duration = Number.isFinite(streamDuration) && streamDuration > 0 ? streamDuration : Number(probe.format?.duration), rate = Number(stream?.sample_rate), channels = Number(stream?.channels);
        if (!stream || !Number.isFinite(duration) || duration <= 0 || !Number.isInteger(rate) || rate < 1 || rate > 192000 || !Number.isInteger(channels) || channels < 1 || channels > 8) throw fail(422, 'This audio stream is unsupported for waveform previews.');
        if (duration > durationLimit) throw fail(413, `Waveform previews support audio up to ${Math.round(durationLimit / 60)} minutes.`);
        // Keep filter frames small even for long/multichannel recordings; only
        // compact measured peak lines cross into JavaScript, never decoded PCM.
        const samples = Math.min(65536, Math.max(1, Math.ceil(duration * rate / bins)));
        const filter = `asetnsamples=n=${samples}:p=0,astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,ametadata=print:key=lavfi.astats.Overall.Peak_level:file=-`;
        const bytes = await execute(ffmpegPath, ['-v', 'error', '-nostdin', ...inputOptions, '-threads', '1', '-i', input, '-map', '0:a:0', '-vn', '-sn', '-dn', '-t', String(durationLimit + 1), '-af', filter, '-filter_threads', '1', '-threads', '1', '-f', 'null', '-'], signal, 4 * 1024 ** 2, processTimeoutMs + duration * 50); // (a frame of at most 65536 samples per peak line: four hours at 48 kHz is about 10 000 lines)
        const value = { peaks: parseWaveformPeaks(bytes.toString('utf8'), duration, bins, samples / rate), duration, bins, revision, method: 'ffmpeg-native-channel-peaks-v1' };
        await verify(); if (cache.size >= maxCache) cache.delete(cache.keys().next().value); cache.set(key, value); return structuredClone(value);
      } finally { await output?.close(); await fs.unlink(input).catch(() => {}); }
    }, signal);
  }
  async function close() { closed = true; cache.clear(); for (const job of queue.splice(0)) { job.signal?.removeEventListener('abort', job.cancel); job.reject(stopped()); } for (const cancel of cancellations) cancel(stopped()); await running; }
  return { read, close };
}
