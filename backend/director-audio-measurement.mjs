import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sha = value => createHash('sha256').update(value).digest('hex');
const receipts = new Map();
const MAX_BYTES = 2 * 1024 * 1024;
const number = value => { const result = Number(value); return Number.isFinite(result) ? result : null; };

function run(binary, args, signal, spawnProcess = spawn) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(fail(499, 'Audio measurement was canceled.'));
    let child, length = 0, settled = false, output = '', errorOutput = '';
    const finish = (error, result) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(result);
    };
    const stop = error => { child?.kill(); finish(error); };
    const abort = () => stop(fail(499, 'Audio measurement was canceled.'));
    const timer = setTimeout(() => stop(fail(504, 'Audio measurement exceeded its 30 second elapsed time limit.')), 30000);
    try { child = spawnProcess(binary, args, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { finish(fail(503, 'The existing FFmpeg measurement executable could not start.')); return; }
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    const collect = stream => bytes => {
      length += bytes.length;
      if (length > MAX_BYTES) { stop(fail(413, 'Audio measurement exceeded its bounded diagnostic output.')); return; }
      if (stream === 'stdout') output += bytes.toString('utf8'); else errorOutput += bytes.toString('utf8');
    };
    child.stdout.on('data', collect('stdout')); child.stderr.on('data', collect('stderr'));
    child.on('error', () => finish(fail(503, 'The existing FFmpeg measurement executable failed.')));
    child.on('close', code => code === 0 ? finish(null, { stdout: output, stderr: errorOutput })
      : finish(fail(422, 'FFmpeg could not decode this exact audio range for signal measurement.')));
  });
}

export function parseAudioMeasurement(stderr, { start, sampleRate, sampleStart, sampleEnd, silenceDb = -50, silenceSeconds = 0.1 }) {
  const overall = stderr.slice(stderr.lastIndexOf('Overall'));
  const one = pattern => number((overall.match(pattern) || [])[1]);
  const samples = one(/Number of samples:\s*(\d+)/);
  const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
  const samplePeakDbfs = one(/Peak level dB:\s*([-+\w.]+)/);
  const rmsDbfs = one(/RMS level dB:\s*([-+\w.]+)/);
  const integratedLufs = number((summary.match(/\bI:\s*([-+\w.]+)\s*LUFS/) || [])[1]);
  const loudnessRangeLu = number((summary.match(/\bLRA:\s*([-+\w.]+)\s*LU/) || [])[1]);
  const truePeakDbfs = number((summary.match(/Peak:\s*([-+\w.]+)\s*dBFS/) || [])[1]);
  const silence = []; let openStart = null;
  for (const line of stderr.split(/\r?\n/)) {
    const begin = line.match(/silence_start:\s*([\d.]+)/), end = line.match(/silence_end:\s*([\d.]+)/);
    if (begin) openStart = Number(begin[1]);
    if (end) {
      const localEnd = Number(end[1]), localStart = openStart ?? 0;
      silence.push({ start: start + localStart, end: start + localEnd, duration: Math.max(0, localEnd - localStart) }); openStart = null;
    }
  }
  const measuredDuration = samples === null ? null : samples / sampleRate;
  if (openStart !== null && measuredDuration !== null) silence.push({ start: start + openStart, end: start + measuredDuration,
    duration: Math.max(0, measuredDuration - openStart) });
  const expected = sampleEnd - sampleStart;
  return {
    coverage: { sampleRate, sampleStart, sampleEnd, expectedSamples: expected, decodedSamples: samples,
      decodedDuration: measuredDuration, complete: samples !== null && Math.abs(samples - expected) <= 1,
      clock: 'decoded-audio-first-sample', interval: 'half-open', requestedStartSeconds: start },
    loudness: { integratedLufs, loudnessRangeLu, samplePeakDbfs, rmsDbfs, truePeakDbfs,
      unavailableNonfiniteValues: /(?:-?inf|nan)/i.test(overall + summary), shortRangeCaution: true },
    silence: { thresholdDbfs: silenceDb, minimumSeconds: silenceSeconds, clock: 'source-decoded-audio-first-sample', intervals: silence },
    clipping: { method: 'sample-or-true-peak-risk', thresholdDbfs: 0,
      possible: samplePeakDbfs === null && truePeakDbfs === null ? null : [samplePeakDbfs, truePeakDbfs].some(value => value !== null && value >= 0),
      clippedSampleCount: null, limitation: 'A peak at full scale is a risk indication, not a measured count or proof of audible clipping. Peak count is not clipped sample count.' },
  };
}

async function binaryReceipt(binary) {
  const info = await stat(binary), key = `${binary}:${info.size}:${info.mtimeMs}`;
  if (!receipts.has(key)) receipts.set(key, (async () => {
    const result = await run(binary, ['-version']);
    return { tool: 'ffmpeg', version: result.stdout.split(/\r?\n/, 1)[0].slice(0, 240), sha256: sha(await readFile(binary)) };
  })().catch(error => { receipts.delete(key); throw error; }));
  return receipts.get(key);
}

// Private adapter only: a trusted media owner resolves and rechecks the file.
// Neither this module nor its public receipts accepts or returns arbitrary URLs.
export async function measureAudioFile({ path, ffmpegPath, sourceRevision, range, duration, sampleRate, channels, signal }) {
  if (![path, ffmpegPath].every(value => typeof value === 'string' && isAbsolute(value))
    || !/^[a-f0-9]{64}$/i.test(sourceRevision || '') || !Number.isFinite(duration) || duration <= 0
    || !Number.isSafeInteger(sampleRate) || sampleRate < 8000 || sampleRate > 384000
    || !Number.isSafeInteger(channels) || channels < 1 || channels > 32
    || !Number.isFinite(range?.start) || !Number.isFinite(range?.end) || range.start < 0 || range.end <= range.start
    || range.end > duration + 1e-6 || range.end - range.start > 120)
    throw fail(400, 'Choose a pinned decoded audio range of at most 120 seconds with real sample metadata.');
  const sampleStart = Math.round(range.start * sampleRate), sampleEnd = Math.round(range.end * sampleRate);
  if (sampleEnd <= sampleStart) throw fail(400, 'Choose a range containing at least one decoded audio sample.');
  const observer = await binaryReceipt(ffmpegPath);
  const filter = `atrim=start_sample=${sampleStart}:end_sample=${sampleEnd},asetpts=N/SR/TB,ebur128=peak=true,astats=metadata=0:reset=0,silencedetect=noise=-50dB:d=0.1`;
  const result = await run(ffmpegPath, ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file,pipe', '-threads', '2',
    '-i', path, '-map', '0:a:0', '-vn', '-sn', '-dn', '-af', filter, '-f', 'null', '-'], signal);
  const measured = parseAudioMeasurement(result.stderr, { start: sampleStart / sampleRate, sampleRate, sampleStart, sampleEnd });
  if (measured.coverage.decodedSamples === null) throw fail(422, 'FFmpeg did not return the actual decoded sample coverage.');
  const value = { schemaVersion: 1, kind: 'signal-measurement', methodVersion: 'director-audio-signal-v1', sourceRevision,
    range: { start: range.start, end: range.end }, channels, observer, ...measured,
    diagnosticsSha256: sha(result.stderr), observedAt: new Date().toISOString(),
    limitations: ['Signal measurement is not native AI listening, transcription, acting, music quality or AV/lip-sync review.',
      'Threshold silence may be an intended pause; integrated loudness is unreliable for very short excerpts.',
      'Decoded-audio time zero is not necessarily the video presentation start; no speech boundary or word timing is inferred.'],
    completed: false, reviewStatus: 'not-evaluated', audioAcceptancePolicy: 'technical-measurement-only' };
  return { ...value, observationId: sha(JSON.stringify({ ...value, observedAt: undefined })) };
}
