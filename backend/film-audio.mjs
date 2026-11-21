// Film sound preparation with FFmpeg: padded speech for lip sync and the
// premixed bed (voices, narration and music) laid under each assembled reel.
import { spawn } from 'node:child_process';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// Length of a RIFF/WAVE recording, read from its own header.
export function wavDuration(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') throw fail(422, 'The speech recording is not a WAV file.');
  let offset = 12, byteRate = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4), size = buffer.readUInt32LE(offset + 4);
    if (id === 'fmt ' && offset + 20 <= buffer.length) byteRate = buffer.readUInt32LE(offset + 16);
    if (id === 'data') { if (!byteRate) break; return Math.min(size, buffer.length - offset - 8) / byteRate; }
    offset += 8 + size + (size % 2);
  }
  throw fail(422, 'The speech recording has no readable audio.');
}

export function runFfmpeg(ffmpegPath, args, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) { reject(fail(503, 'FFmpeg is unavailable for film sound.')); return; }
    const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal });
    const errors = []; child.stderr.on('data', chunk => { if (errors.length < 64) errors.push(chunk); });
    child.on('error', error => reject(error.name === 'AbortError' ? error : fail(503, 'FFmpeg could not start for film sound.')));
    child.on('close', code => code === 0 ? resolve() : reject(fail(422, 'Film sound could not be prepared. ' + Buffer.concat(errors).toString('utf8').trim().slice(-600))));
  });
}

// Average level of a file's first audio stream in dB, or null when it has none.
// The moments (seconds) where a clip jumps to a different picture. A film
// shot is one continuous take, so any such jump is a fault in the take.
export function findCuts(ffmpegPath, path, { signal, threshold = 0.4 } = {}) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) { resolve(null); return; }
    const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path, '-an', '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal });
    let output = ''; child.stderr.on('data', chunk => { if (output.length < 262144) output += chunk; });
    child.on('error', error => error.name === 'AbortError' ? reject(error) : resolve(null));
    child.on('close', code => resolve(code === 0 ? [...output.matchAll(/pts_time:\s*([\d.]+)/g)].map(match => Number(match[1])).filter(Number.isFinite) : null));
  });
}
export function measureMeanVolume(ffmpegPath, path, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) { reject(fail(503, 'FFmpeg is unavailable for film sound.')); return; }
    const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path, '-map', '0:a:0?', '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal });
    let output = ''; child.stderr.on('data', chunk => { if (output.length < 262144) output += chunk; });
    child.on('error', error => reject(error.name === 'AbortError' ? error : fail(503, 'FFmpeg could not start for film sound.')));
    child.on('close', () => { const match = /mean_volume:\s*(-?[\d.]+) dB/.exec(output), value = match ? Number(match[1]) : NaN; resolve(Number.isFinite(value) ? value : null); });
  });
}
export function measurePeakVolume(ffmpegPath, path, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) { reject(fail(503, 'FFmpeg is unavailable for film sound.')); return; }
    const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path, '-map', '0:a:0?', '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal });
    let output = ''; child.stderr.on('data', chunk => { if (output.length < 262144) output += chunk; });
    child.on('error', error => reject(error.name === 'AbortError' ? error : fail(503, 'FFmpeg could not start for film sound.')));
    child.on('close', () => { const match = /max_volume:\s*(-?[\d.]+) dB/.exec(output), value = match ? Number(match[1]) : NaN; resolve(Number.isFinite(value) ? value : null); });
  });
}
// Generated location sound is often far too quiet to hear. Lift it toward a
// present room-tone level, but never by more than the cap, so a truly silent
// clip does not turn into hiss.
export const ambienceGain = mean => Math.max(0, Math.min(20, -36 - mean));
export const nativeSpeechGain = mean => Math.max(-6, Math.min(12, -20 - mean));

// Removes the silence a speech model leaves before and after the words.
export const trimSpeechArgs = ({ input, output }) => ['-i', input, '-af',
  'silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.12,areverse,silenceremove=start_periods=1:start_threshold=-60dB:start_silence=0.15,areverse',
  '-c:a', 'pcm_s16le', '-y', output];
// A line read far slower than speech (or padded with invented words) is not
// usable: about 2.2 spoken characters per second is already very slow.
// Unhurried speech is about three syllables a second; a written pause (… or a dash) adds time.
export const speechTooLong = (text, seconds) => seconds > 1.5 + [...text.replace(/[\s.,!?…~"'“”‘’—-]/g, '')].length / 3 + 0.8 * (text.match(/…|\.{3}|—/g) || []).length;

// How closely what was heard matches the written line, 0 to 1. Spacing,
// punctuation and the way numbers are written are ignored; extra words
// after the line count against it as much as wrong words.
const NUMERALS = [['영', '0'], ['일', '1'], ['이', '2'], ['삼', '3'], ['사', '4'], ['오', '5'], ['육', '6'], ['칠', '7'], ['팔', '8'], ['구', '9'], ['한', '1'], ['두', '2'], ['세', '3'], ['네', '4']];
const heardKey = value => [...String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')].map(char => /\d/.test(char) ? '#' : char);
// Korean as it sounds: a line written for the video model the way it is said ("너 어깨 다 저저써") is heard back by the
// transcriber in its usual spelling ("너 어깨 다 젖었어"), and letter by letter the two did not match (C2, C4, C5, C6 and C7b of
// "우산 하나" were all marked as saying something else). Each syllable is taken apart into its sounds and brought to how it is
// heard: a silent ㅇ dropped (so a final consonant carried to the next syllable is the same either way), plain, tense and
// aspirated consonants as one, ㅎ dropped, ㅔ as ㅐ. Two lines that sound alike then read alike; different words still differ.
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JONG = ['', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ', 'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
const SOUND = { ㄲ: 'ㄱ', ㅋ: 'ㄱ', ㄸ: 'ㄷ', ㅌ: 'ㄷ', ㅅ: 'ㄷ', ㅆ: 'ㄷ', ㅈ: 'ㄷ', ㅉ: 'ㄷ', ㅊ: 'ㄷ', ㅃ: 'ㅂ', ㅍ: 'ㅂ', ㅎ: '', ㅔ: 'ㅐ', ㅖ: 'ㅒ', ㅚ: 'ㅙ', ㅞ: 'ㅙ' };
const soundKey = value => [...String(value || '').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '')].flatMap(char => { const code = char.charCodeAt(0) - 0xAC00;
  if (code < 0 || code > 11171) return [char.toLowerCase()];
  const first = CHO[Math.floor(code / 588)], parts = [first === 'ㅇ' ? '' : first, JUNG[Math.floor(code % 588 / 28)], ...JONG[code % 28]];
  return parts.join('').split('').map(part => SOUND[part] ?? part).filter(Boolean); });
const editScore = (a, b) => { if (!a.length || !b.length) return 0; let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return Math.max(0, 1 - row[b.length] / Math.max(a.length, b.length)); };
export function speechMatch(text, heard) {
  const spelled = speechMatchSpelled(text, heard), said = /[가-힣]/.test(String(text)) ? Number(editScore(soundKey(text), soundKey(heard)).toFixed(3)) : 0;
  // (Only a close likeness by sound counts: taken apart into sounds, two short different lines share enough to look half alike —
  // "편의점 앞까지만" against "편의점 안 갈 거야" came to 0.63 — so below the strict bar the spelling alone decides.)
  return said >= 0.86 ? Math.max(spelled, said) : spelled;
}
function speechMatchSpelled(text, heard) {
  const a = heardKey(text), b = heardKey(heard); if (!a.length || !b.length) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) { const next = [i];
    for (let j = 1; j <= b.length; j++) { const same = a[i - 1] === b[j - 1] || (b[j - 1] === '#' && NUMERALS.some(([word]) => word === a[i - 1])) || (a[i - 1] === '#' && NUMERALS.some(([word]) => word === b[j - 1]));
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (same ? 0 : 1)); }
    row = next; }
  return Number(Math.max(0, 1 - row[b.length] / Math.max(a.length, b.length)).toFixed(3));
}
// Short lines are judged leniently: the transcriber often mishears a few murmured syllables.
export const FILM_SPEECH_MATCH = 0.6;
// Longer lines must match more closely: a short line leaves the transcriber little to go on.
export const speechMatches = (text, heard) => speechMatch(text, heard) >= ([...String(text).replace(/[^\p{L}\p{N}]/gu, '')].length >= 10 ? 0.86 : FILM_SPEECH_MATCH);

// Speech with silence before it and enough after it to fill the whole shot,
// so the picture model hears exactly what the finished shot will carry.
export const padSpeechArgs = ({ input, output, lead, total }) => ['-i', input, '-af',
  `aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo,adelay=${Math.round(lead * 1000)}:all=1,apad=whole_dur=${total.toFixed(3)}`,
  '-t', total.toFixed(3), '-c:a', 'pcm_s16le', '-y', output];

const db = value => `${Number(value).toFixed(2)}dB`;
// One stereo track for a whole reel. Speech is mixed at full level; music
// fades in and out with its scenes and drops under speech by itself.
export function mixBedArgs({ duration, speech = [], music = [], clips = [], duckDb = -10, output }) {
  if (!Number.isFinite(duration) || duration <= 0 || duration > 3600) throw fail(400, 'Choose a film reel up to one hour long.');
  const args = ['-f', 'lavfi', '-t', duration.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo'], filters = [], voices = [], scores = [];
  let input = 1;
  const shape = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
  for (const row of speech) { args.push('-i', row.path);
    filters.push(`[${input}:a]${shape},volume=${db(row.volumeDb ?? 0)},adelay=${Math.max(0, Math.round(row.at * 1000))}:all=1[v${input}]`); voices.push(`[v${input}]`); input++; }
  for (const row of music) { const length = row.end - row.start; if (!(length > 0.2)) continue;
    const fadeIn = Math.min(0.8, length / 4), fadeOut = Math.min(1.5, length / 3);
    args.push('-stream_loop', '-1', '-i', row.path);
    filters.push(`[${input}:a]${shape},dynaudnorm=f=500:g=31:m=6:p=0.5,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:${length.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=${fadeIn.toFixed(3)},afade=t=out:st=${(length - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)},volume=${db(row.volumeDb ?? -14)},adelay=${Math.max(0, Math.round(row.start * 1000))}:all=1[m${input}]`);
    scores.push(`[m${input}]`); input++; }
  const outputs = ['[0:a]'];
  // Each shot's own generated sound, cut to the shot and placed where it plays.
  const sounds = [];
  for (const row of clips) { if (!(row.duration > 0.1)) continue; const fade = Math.min(0.04, row.duration / 4);
    args.push('-i', row.path);
    filters.push(`[${input}:a:0]${shape},atrim=0:${row.duration.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=${fade.toFixed(3)},afade=t=out:st=${(row.duration - fade).toFixed(3)}:d=${fade.toFixed(3)},volume=${db(row.gainDb ?? 0)},adelay=${Math.max(0, Math.round(row.at * 1000))}:all=1[c${input}]`);
    sounds.push(`[c${input}]`); input++; }
  if (sounds.length) { filters.push(`${sounds.join('')}amix=inputs=${sounds.length}:normalize=0:duration=longest[location]`); outputs.push('[location]'); }
  if (voices.length) { filters.push(`${voices.join('')}amix=inputs=${voices.length}:normalize=0:duration=longest${scores.length ? ',asplit=2[voice][key]' : '[voice]'}`); outputs.push('[voice]'); }
  if (scores.length) {
    filters.push(`${scores.join('')}amix=inputs=${scores.length}:normalize=0:duration=longest[score]`);
    if (voices.length && duckDb < 0) {
      // A sidechain compressor follows the actual speech level, so music
      // eases down and back without written timings.
      const ratio = Math.max(2, Math.min(20, Math.round(10 ** (-duckDb / 12))));
      filters.push(`[score][key]sidechaincompress=threshold=0.015:ratio=${ratio}:attack=120:release=700:makeup=1[bedscore]`); outputs.push('[bedscore]');
    } else { if (voices.length) filters.push('[key]anullsink'); outputs.push('[score]'); }
  }
  filters.push(`${outputs.join('')}amix=inputs=${outputs.length}:normalize=0:duration=first,alimiter=limit=0.95[out]`);
  return [...args, '-filter_complex', filters.join(';'), '-map', '[out]', '-t', duration.toFixed(3), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-y', output];
}
