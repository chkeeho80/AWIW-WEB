// The one way the server runs FFmpeg and FFprobe: started without a window, stopped with its request, within its time and within
// the size of what it may write. Each caller says in its own words what went wrong.
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { fail } from './app-error.mjs';
import { watchFfmpeg } from './ffmpeg-watch.mjs';

const aborted = () => Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
const FAULTS = {
  missing: [503, 'FFmpeg is unavailable.'], failed: [422, 'The media could not be read.'], slow: [504, 'Media processing took too long.'],
  still: [408, 'Media processing stopped making progress, so it was stopped.'], large: [413, 'Media processing wrote more than it may.'], stopped: aborted,
};

/** Runs the program to its end; resolves with what it wrote and what it said (the last `said` characters of it).
 * `faults`: for each way it can go wrong its [status, words], or a function of what the program said that makes the error. What the program itself said names files of this
 * PC in its own words, so it goes to the log, not to the person:
 * `missing` it cannot be started, `failed` it ended badly, `slow` and `still` out of time and out of progress, `large` it wrote more than `limit`, `stopped` by the signal.
 * `seconds`: the length of media it writes; its time grows with that and its progress is watched (ffmpeg-watch.mjs), told to `onTime` in seconds.
 * `stops`: a set its stop is kept in while it runs, for an owner that closes with programs still running.
 * A program stopped half way is waited for, so that its files are free once this rejects.
 * @returns {Promise<{ output: Buffer, text: string }>} */
export function runMedia(binary, args, { signal, input, cwd, limit = 64 * 1024 ** 2, said = 8192, timeoutMs = 0, seconds = 0, stallMs, onTime, stops, faults = {}, spawnProcess = spawn } = {}) {
  const fault = (what, text = '') => { const row = faults[what] || FAULTS[what]; if (typeof row === 'function') return row(text); const [status, words] = row;
    if (what === 'failed' && text.trim()) console.error(words, text.trim().slice(-1200));
    return what === 'failed' && /No space left on device/.test(text) ? fail(507, 'The drive has no room left.') : fail(status, words); };
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(fault('stopped'));
    if (!binary) return reject(fault('missing'));
    let child, wrong = '', size = 0, text = ''; const parts = [], words = new StringDecoder('utf8');
    const stop = what => { wrong ||= what; child?.kill('SIGKILL'); }, abort = () => stop('stopped');
    const watch = timeoutMs > 0 ? watchFfmpeg({ args, seconds, baseMs: timeoutMs, stallMs, onTime, onTimeout: () => stop('slow'), onStall: () => stop('still') }) : null;
    const hear = data => { text = (text + words.write(watch ? watch.text(data) : data)).slice(-said); };
    const settle = (error, value) => { watch?.clear(); signal?.removeEventListener('abort', abort); stops?.delete(abort); if (error) reject(error); else resolve(value); };
    try { child = spawnProcess(binary, watch?.args || args, { ...(cwd ? { cwd } : {}), shell: false, windowsHide: true, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] }); }
    catch { return settle(fault('missing')); }
    signal?.addEventListener('abort', abort, { once: true }); stops?.add(abort);
    child.stdout.on('data', data => { size += data.length; if (size > limit) stop('large'); else parts.push(data); });
    child.stderr.on('data', hear);
    child.on('error', () => settle(fault(wrong || 'missing')));
    child.on('close', code => { if (watch) hear(watch.flush()); if (wrong || code !== 0) settle(fault(wrong || 'failed', text)); else settle(null, { output: Buffer.concat(parts), text }); });
    // (A program that ends before it has read everything closes its end: how it ended says why.)
    if (input) { child.stdin.on('error', () => {}); child.stdin.end(input); }
  });
}
