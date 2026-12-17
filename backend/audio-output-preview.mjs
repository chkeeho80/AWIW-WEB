import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fail } from './app-error.mjs';
import { parseWaveformPeaks } from './gallery-waveform.mjs';
import { parseAudioMeasurement } from './director-audio-measurement.mjs';

const require = createRequire(import.meta.url);
const tool = name => process.env['AWIW_' + name.toUpperCase() + '_PATH'] || (() => {
  try { const value = require(name === 'ffmpeg' ? 'ffmpeg-static' : '@ffprobe-installer/ffprobe'); return typeof value === 'string' ? value : value.path; }
  catch { return name; }
})();
const MAX_BYTES = 2 * 1024 * 1024, MAX_SECONDS = 1800, BINS = 48;
const SILENCE_DB = -50, SILENCE_SECONDS = 0.5;
const round = (value, digits = 2) => value === null || value === undefined ? null : Math.round(value * 10 ** digits) / 10 ** digits;

function run(binary, args, signal, spawnProcess) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(fail(499, 'The audio preview was canceled.'));
    let child, settled = false, length = 0, stdout = '', stderr = '';
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(value); };
    const stop = error => { child?.kill(); finish(error); };
    const abort = () => stop(fail(499, 'The audio preview was canceled.'));
    const timer = setTimeout(() => stop(fail(504, 'The audio preview exceeded its time limit.')), 60000);
    try { child = spawnProcess(binary, args, { windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { finish(fail(503, 'The audio decoder is unavailable.')); return; }
    signal?.addEventListener('abort', abort, { once: true });
    const collect = out => bytes => { length += bytes.length; if (length > MAX_BYTES) return stop(fail(413, 'The audio preview exceeded its bounded output.')); if (out) stdout += bytes; else stderr += bytes; };
    child.stdout.on('data', collect(true)); child.stderr.on('data', collect(false));
    child.on('error', () => finish(fail(503, 'The audio decoder is unavailable.')));
    child.on('close', code => code === 0 ? finish(null, { stdout, stderr }) : finish(fail(422, 'This audio file could not be decoded.')));
  });
}

// What an AI can know of a finished song without hearing it: its real length, how loud it is over time
// (48 measured peak levels from start to end), its loudness, and where it is silent for half a second or more.
// The numbers are measured from the decoded file; they are not a judgement of the music.
export async function previewAudioFile(filename, { signal, ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'), spawnProcess = spawn } = {}) {
  const probe = await run(ffprobePath, ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels,duration:format=duration', '-of', 'json', filename], signal, spawnProcess);
  let value; try { value = JSON.parse(probe.stdout); } catch { throw fail(422, 'The audio length could not be read.'); }
  const stream = value.streams?.[0], streamDuration = Number(stream?.duration);
  const duration = Number.isFinite(streamDuration) && streamDuration > 0 ? streamDuration : Number(value.format?.duration);
  const rate = Number(stream?.sample_rate), channels = Number(stream?.channels);
  if (!stream || !Number.isFinite(duration) || duration <= 0 || !Number.isInteger(rate) || rate < 1 || rate > 384000 || !Number.isInteger(channels) || channels < 1) throw fail(422, 'This audio stream is unsupported for a preview.');
  if (duration > MAX_SECONDS) throw fail(413, 'Audio previews support up to 30 minutes.');
  const samples = Math.min(1048576, Math.max(1, Math.ceil(duration * rate / BINS)));
  const filter = `asetnsamples=n=${samples}:p=0,astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=Peak_level,ametadata=print:key=lavfi.astats.Overall.Peak_level:file=-,`
    + `ebur128=peak=true,astats=metadata=0:reset=0,silencedetect=noise=${SILENCE_DB}dB:d=${SILENCE_SECONDS}`;
  const measured = await run(ffmpegPath, ['-hide_banner', '-nostdin', '-threads', '1', '-i', filename, '-map', '0:a:0', '-vn', '-sn', '-dn', '-af', filter, '-f', 'null', '-'], signal, spawnProcess);
  const peaks = parseWaveformPeaks(measured.stdout, duration, BINS, samples / rate);
  const measurement = parseAudioMeasurement(measured.stderr, { start: 0, sampleRate: rate, sampleStart: 0, sampleEnd: Math.round(duration * rate), silenceDb: SILENCE_DB, silenceSeconds: SILENCE_SECONDS });
  const loudness = measurement.loudness;
  return {
    duration: round(duration, 3), sampleRate: rate, channels,
    levels: { bins: BINS, secondsPerBin: round(duration / BINS, 3), peakDbfs: peaks.map(peak => peak > 0 ? round(20 * Math.log10(peak), 1) : null) },
    loudness: { integratedLufs: round(loudness.integratedLufs, 1), loudnessRangeLu: round(loudness.loudnessRangeLu, 1), peakDbfs: round(loudness.samplePeakDbfs, 1), truePeakDbfs: round(loudness.truePeakDbfs, 1), rmsDbfs: round(loudness.rmsDbfs, 1) },
    silence: { thresholdDbfs: SILENCE_DB, minimumSeconds: SILENCE_SECONDS, stretches: measurement.silence.intervals.map(item => ({ start: round(item.start), end: round(item.end), duration: round(item.duration) })) },
    clippingPossible: measurement.clipping.possible,
    note: 'Measured from the decoded file. Levels show where the song is loud or quiet; a silent stretch may be an intended pause. This is not listening.',
  };
}
