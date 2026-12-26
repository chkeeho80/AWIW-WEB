// Joining clips into one video for the Director canvas. Every clip is fitted
// into the frame of the first one (letterboxed, never stretched), a clip
// without sound gets silence, and sound laid under the whole (music, a
// narration) is mixed in without changing how loud the clips themselves are.
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { fail } from './app-error.mjs';

export function runFfmpeg(ffmpegPath, args, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) { reject(fail(503, 'FFmpeg is unavailable for film sound.')); return; }
    const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal });
    const errors = []; child.stderr.on('data', chunk => { if (errors.length < 64) errors.push(chunk); });
    child.on('error', error => reject(error.name === 'AbortError' ? error : fail(503, 'FFmpeg could not start for film sound.')));
    child.on('close', code => code === 0 ? resolve() : reject(fail(422, 'Film sound could not be prepared. ' + Buffer.concat(errors).toString('utf8').trim().slice(-600))));
  });
}


// What a clip is — its frame, its length, whether it has sound — read from what FFmpeg says about the file.
export function probeClip(ffmpegPath, path, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) { reject(fail(503, 'FFmpeg is unavailable, so videos cannot be joined.')); return; }
    const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal }), chunks = [];
    child.stderr.on('data', chunk => { if (chunks.length < 64) chunks.push(chunk); });
    child.on('error', error => reject(error.name === 'AbortError' ? error : fail(503, 'FFmpeg could not start, so videos cannot be joined.')));
    child.on('close', () => { const text = Buffer.concat(chunks).toString('utf8'), video = /Stream #[^\n]*: Video: [^\n]*?, (\d{2,5})x(\d{2,5})[ ,\[][^\n]*/.exec(text), time = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text), rate = video && /, (\d+(?:\.\d+)?) fps/.exec(video[0]);
      resolve({ width: video ? Number(video[1]) : 0, height: video ? Number(video[2]) : 0, fps: rate ? Number(rate[1]) : 0, seconds: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0, audio: /Stream #[^\n]*: Audio:/.test(text) }); });
  });
}

// clips: file paths in the order they play. beds: [{ path, gain }] laid under the whole from its start.
// song: { path, from, slots, skips } — the clips are cut to a song: clip n fills exactly slots[n] seconds (cut short, or held
// on its last frame) and begins skips[n] frames in (a video that sings was made beginning that much before its place), the song from `from` on is the one soundtrack at its own level, and the clips' own sound is left out.
// Small gray frames of a clip, from `from` seconds on for `seconds` (to its end when not given): enough to tell two moments apart.
function grayFrames(ffmpegPath, path, { from = 0, seconds, signal } = {}) {
  return new Promise((resolve, reject) => { const W = 64, H = 36, size = W * H;
    const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-v', 'error', ...(from > 0 ? ['-ss', from.toFixed(3)] : []), '-i', path, ...(seconds ? ['-t', seconds.toFixed(3)] : []), '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], signal }), chunks = [];
    child.stdout.on('data', chunk => chunks.push(chunk)); child.on('error', reject);
    child.on('close', () => { const all = Buffer.concat(chunks), frames = []; for (let at = 0; at + size <= all.length; at += size) frames.push(all.subarray(at, at + size)); resolve(frames); }); });
}
// Whether a made video's very first frame is a blend of two pictures (the engine's first frame now and then shows the picture it
// was given half over its own first moment): that one frame is unlike the next while the frames after it hardly change.
export async function blendedStart(ffmpegPath, path, { signal } = {}) {
  const frames = await grayFrames(ffmpegPath, path, { from: 0, seconds: 0.2, signal }).catch(() => []); if (frames.length < 3) return false;
  const first = apart(frames[0], frames[1]), next = apart(frames[1], frames[2]); return first > 1.5 && first > next * 5 + 0.5;
}
const apart = (one, two) => { let sum = 0; for (let index = 0; index < one.length; index += 1) sum += Math.abs(one[index] - two[index]); return sum / one.length; };
// How far back from a piece's end its seam is looked for, and how alike (mean gray difference, 0-255) two moments must be to be the same one.
export const SEAM_LOOK = 1.2, SEAM_ALIKE = 14;
// Pieces of one shot: a piece made on the last moment of the piece before begins on (about) that moment, so played one after the
// other that moment would show twice and the movement would jump back. Where the next piece's first moment is found again near
// the end of the one before, the one before stops just before it. Returns how long each piece plays.
export async function seamLengths(ffmpegPath, clips, info, { signal } = {}) {
  const lengths = info.map(item => item.seconds);
  for (let index = 0; index + 1 < clips.length; index += 1) {
    const [first] = await grayFrames(ffmpegPath, clips[index + 1], { seconds: 0.1, signal }); if (!first) continue;
    const look = Math.min(SEAM_LOOK, info[index].seconds / 2), from = info[index].seconds - look, tail = await grayFrames(ffmpegPath, clips[index], { from, signal });
    let best = -1, low = Infinity; tail.forEach((frame, at) => { const gap = apart(frame, first); if (gap < low) { low = gap; best = at; } });
    if (best >= 0 && low <= SEAM_ALIKE) lengths[index] = Math.max(0.2, Math.round((from + best / (info[index].fps || 24)) * 1000) / 1000); }
  return lengths;
}

// seams: the clips are pieces of one shot (see seamLengths).
// A camera move made in the join, for a clip whose own camera would not do it: the picture is enlarged first (so the
// move is smooth), then zoompan eases from 1.6x on the upper middle (where a face usually is) to the whole frame ("out"),
// or the reverse ("in").
// "close" is no move: the whole clip is shown a quarter closer, held on the upper middle — for a clip whose lower edge
// shows what should not be seen (a waistband under a shower).
export function cameraMove(move, seconds, width, height, fps) {
  if (move === 'close') return "crop=iw/1.25:ih/1.25:(iw-iw/1.25)/2:(ih-ih/1.25)*0.1,";
  if (move !== 'out' && move !== 'in') return '';
  const frames = Math.max(1, Math.round(seconds * fps)), ease = `(1-cos(PI*min(on/${frames},1)))/2`, z = move === 'out' ? `1.6-0.6*${ease}` : `1+0.6*${ease}`;
  return `scale=${width * 2}:${height * 2}:flags=lanczos,zoompan=z='${z}':x='iw/2-iw/zoom/2':y='(ih-ih/zoom)*0.2':d=1:s=${width}x${height}:fps=${fps},setpts=N/${fps}/TB,`;
}
// The colours of one moment of a clip: mean and spread of its brightness and its two colour planes (Y, U, V), as the clip
// itself holds them — measured and corrected there, a clip never goes through RGB and back, which tints it by itself.
// Null when it cannot be read.
export function frameTone(ffmpegPath, path, seconds, { signal } = {}) {
  return new Promise(resolve => { let child; try { child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-ss', Math.max(0, seconds).toFixed(3), '-i', path, '-frames:v', '1', '-vf', 'scale=64:64', '-f', 'rawvideo', '-pix_fmt', 'yuv444p', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], signal }); } catch { resolve(null); return; }
    const chunks = []; child.stdout.on('data', chunk => chunks.push(chunk)); child.on('error', () => resolve(null));
    child.on('close', () => { const data = Buffer.concat(chunks); if (data.length < 64 * 64 * 3) { resolve(null); return; } const count = 64 * 64, sum = [0, 0, 0], square = [0, 0, 0];
      for (let channel = 0; channel < 3; channel += 1) for (let at = 0; at < count; at += 1) { const value = data[channel * count + at]; sum[channel] += value; square[channel] += value * value; }
      resolve({ mean: sum.map(value => value / count), spread: sum.map((value, channel) => Math.sqrt(Math.max(1e-6, square[channel] / count - (value / count) ** 2))) }); }); });
}
// Whether one moment of a clip and one moment of another are the same picture (a clip begun on the frame another ends on):
// their brightness, held small, differs by little everywhere. False when either cannot be read.
function framePlane(ffmpegPath, path, seconds, { signal } = {}) {
  return new Promise(resolve => { let child; try { child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-ss', Math.max(0, seconds).toFixed(3), '-i', path, '-frames:v', '1', '-vf', 'scale=32:32', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], signal }); } catch { resolve(null); return; }
    const chunks = []; child.stdout.on('data', chunk => chunks.push(chunk)); child.on('error', () => resolve(null));
    child.on('close', () => { const data = Buffer.concat(chunks); resolve(data.length < 32 * 32 ? null : data.subarray(0, 32 * 32)); }); });
}
export async function samePicture(ffmpegPath, beforePath, beforeAt, path, at, { signal } = {}) {
  const [before, first] = await Promise.all([framePlane(ffmpegPath, beforePath, beforeAt, { signal }), framePlane(ffmpegPath, path, at, { signal })]);
  if (!before || !first) return false; let sum = 0; for (let index = 0; index < before.length; index += 1) sum += Math.abs(before[index] - first[index]);
  return sum / before.length < 7;
}
// A clip that carries on from the clip before it shows the same moment at its start as that clip at its end — but not in
// the same colours: a video model given a frame to begin on begins a little darker and harder than it, so every clip
// carried on steps down. What takes the first moment of this clip to the colours of the last moment of the one before
// (a gain and an offset for brightness and for each colour plane) is laid over the whole clip. `before` is that last moment as
// it is shown (after its own correction); null when the two cannot be held against each other or are too far apart.
export function toneMatch(before, first) {
  if (!before || !first) return null;
  const gain = before.spread.map((value, channel) => Math.max(0.8, Math.min(1.25, value / first.spread[channel]))), offset = before.mean.map((value, channel) => value - gain[channel] * first.mean[channel]);
  return offset.some(value => Math.abs(value) > 40) ? null : { gain: gain.map(value => Math.round(value * 1000) / 1000), offset: offset.map(value => Math.round(value * 10) / 10) };
}
// A cut that is not carried on, brought part of the way to the colours of the moment before it (where the eye compares them:
// across the cut). Measured, the whole cuts differed by little (a mean brightness of 56 against 59), yet the cut from one to the
// next showed a step: the last moment of one against the first of the next differed by 7 in brightness and was warmer.
// Part of the way (0.6), so a cut keeps its own light; not at all across a change of scene (brightness apart by more than 30).
// How far it is brought goes with how far apart the two are: a small step a little (most of a cut's look is its own), a jump
// most of the way. (C4 began darker and greener than C3 ended — more than 30 apart, it was left as it was and stood out.)
export function cutMatch(before, first, strength = null) {
  if (!before || !first) return null; const gap = Math.abs(before.mean[0] - first.mean[0]) + 0.5 * (Math.abs(before.mean[1] - first.mean[1]) + Math.abs(before.mean[2] - first.mean[2]));
  if (gap > 60) return null; strength = typeof strength === 'function' ? strength(gap) : strength ?? Math.max(0.6, Math.min(0.95, 0.6 + (gap - 6) / 25)); const full = toneMatch(before, first); if (!full) return null;
  const gain = full.gain.map(value => 1 + strength * (value - 1)), offset = full.offset.map(value => strength * value);
  return gain.every(value => Math.abs(value - 1) < 0.01) && offset.every(value => Math.abs(value) < 1.5) ? null : { gain: gain.map(value => Math.round(value * 1000) / 1000), offset: offset.map(value => Math.round(value * 10) / 10) };
}
// Cuts made one by one stand in other places, hours and framings: a wide sky against a close face is brighter without being lit
// otherwise. Brought most of the way, a cut with much sky lost half its light and a noon went the colour of the dawn before it
// (2026-12-26). So only a small step is brought nearer, less the further apart the two are, and from 30 on none.
export const lightly = gap => 0.6 * Math.max(0, 1 - gap / 30);
export const toned = (tone, fix) => !tone || !fix ? tone : { mean: tone.mean.map((value, channel) => fix.gain[channel] * value + fix.offset[channel]), spread: tone.spread.map((value, channel) => fix.gain[channel] * value) };
// How loud a clip is: its mean and its peak, in dB (null when it has no sound or cannot be measured).
export function clipLevel(ffmpegPath, path, { signal } = {}) {
  return new Promise(resolve => { let child; try { child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path, '-vn', '-af', 'highpass=f=120,volumedetect', '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal }); } catch { resolve(null); return; }
    const chunks = []; child.stderr.on('data', chunk => { if (chunks.length < 256) chunks.push(chunk); }); child.on('error', () => resolve(null));
    child.on('close', () => { const text = Buffer.concat(chunks).toString('utf8'), mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(text)?.[1]), max = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(text)?.[1]); resolve(Number.isFinite(mean) && Number.isFinite(max) ? { mean, max } : null); }); });
}
// What each speaking clip is turned up or down by so that all speak about as loud: a shot of two comes out louder than a
// shot of one, and a cut from one to the other jumps. Each is brought to the middle of them, never into clipping.
export function levelGains(levels, speaks) {
  const heard = levels.map((level, index) => speaks[index] && level ? level.mean : null).filter(Number.isFinite); if (heard.length < 2) return levels.map(() => 0);
  const sorted = [...heard].sort((a, b) => a - b), target = sorted[Math.floor(sorted.length / 2)];
  return levels.map((level, index) => speaks[index] && level ? Math.round(Math.max(-12, Math.min(12, target - level.mean, -1 - level.max)) * 10) / 10 : 0);
}
// The sound of a film in four layers (see cleanCanvasSound): where each clip plays on the film's clock (`at`, `plays`), from how
// far into its own file (`leads`), and how much of the file is left before and after for a seam that carries sound across ("j",
// "l"); the beds of the places' air under their scenes, looped and crossed over a second at a scene change; the music over its
// stretch, faded in and out; both lowered while someone speaks (talks), and the whole brought to one loudness at the end.
// Returns the inputs to add after the clips and the filters that end in [a].
// The integrated loudness of a file's sound (LUFS), or null.
export function loudness(ffmpegPath, path, { signal } = {}) {
  return new Promise(resolve => { let child; try { child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal }); } catch { resolve(null); return; }
    let text = ''; child.stderr.on('data', chunk => { text = (text + chunk).slice(-4000); }); child.on('error', () => resolve(null));
    child.on('close', () => { const value = Number(/Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(text)?.[1]); resolve(Number.isFinite(value) ? value : null); }); });
}
export const SOUND_LOUDNESS = -14, SOUND_SEAM = 0.5, SOUND_TAIL = 0.1, SOUND_BED_CROSS = 1, DUCK_DOWN = 0.3, DUCK_UP = 0.6;
const dbGain = db => Math.pow(10, db / 20).toFixed(4);
export function duckExpression(talks, level, duck) {
  const spans = talks.filter(row => row.to > row.from).slice(0, 40);
  if (!spans.length || !(duck > 0)) return dbGain(level);
  const one = row => `min(clip((t-${(row.from - DUCK_DOWN).toFixed(3)})/${DUCK_DOWN}\\,0\\,1)\\,clip((${(row.to + DUCK_UP).toFixed(3)}-t)/${DUCK_UP}\\,0\\,1))`;
  const most = spans.map(one).reduce((all, part) => all ? `max(${all}\\,${part})` : part, '');
  return `pow(10\\,(${level}-${duck}*${most})/20)`;
}
export function soundMix({ info, leads, plays, mutes = [], gains = [], talks = [], mix, firstInput }) {
  const at = []; let clock = 0; for (const seconds of plays) { at.push(clock); clock += seconds; } const total = clock;
  const levels = mix.levels || {}, talk = Number(levels.talk) || 0, ducked = mix.duck === false ? 0 : Number(levels.duck) || 0, filters = [], labels = [], inputs = [];
  const speaking = talks.map((yes, index) => yes ? { from: at[index], to: at[index] + plays[index] } : null).filter(Boolean);
  for (const [index, item] of info.entries()) { if (!item.audio || mutes[index] === true) continue;
    const lead = leads[index], left = Math.max(0, item.seconds - lead - plays[index]), next = mix.seams?.[index + 1], own = mix.seams?.[index];
    // How far before its place this clip's sound begins (a "j" seam before it), and how far past its end it runs (an "l" seam after it, or a short tail always).
    const early = own === 'j' ? Math.min(SOUND_SEAM, lead) : 0, late = next === 'l' ? Math.min(SOUND_SEAM, left) : Math.min(SOUND_TAIL, left);
    const begin = Math.max(0, at[index] - early), from = lead - (at[index] - begin), seconds = plays[index] + (at[index] - begin) + (index === info.length - 1 ? 0 : late);
    // Faded in over what comes early (else a moment), and out over what runs past its end — or, when the next clip comes in early, over that.
    const fadeIn = early > 0 ? early : 0.03, overlapNext = next === 'j' ? Math.min(SOUND_SEAM, leads[index + 1] || 0) : 0, fadeOut = Math.max(0.03, late, overlapNext);
    filters.push(`[${index}:a]atrim=start=${from.toFixed(3)}:duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,volume=${(talk + (Number.isFinite(gains[index]) ? gains[index] : 0)).toFixed(2)}dB,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=${fadeIn.toFixed(3)},afade=t=out:st=${Math.max(0, seconds - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)},adelay=${Math.round(begin * 1000)}:all=1[c${index}]`);
    labels.push(`[c${index}]`); }
  let input = firstInput;
  for (const [index, bed] of (mix.beds || []).entries()) { const first = bed.from, last = bed.to; if (!(first >= 0) || !(last >= first) || last >= info.length) continue;
    const begin = Math.max(0, at[first] - (first > 0 ? SOUND_BED_CROSS / 2 : 0)), end = Math.min(total, at[last] + plays[last] + (last < info.length - 1 ? SOUND_BED_CROSS / 2 : 0)), seconds = end - begin; if (seconds < 0.5) continue;
    inputs.push('-stream_loop', '-1', '-i', bed.path);
    const fade = Math.min(SOUND_BED_CROSS, seconds / 3);
    filters.push(`[${input}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=${(first > 0 ? fade : 0.3).toFixed(3)},afade=t=out:st=${Math.max(0, seconds - (last < info.length - 1 ? fade : 1.5)).toFixed(3)}:d=${(last < info.length - 1 ? fade : 1.5).toFixed(3)},adelay=${Math.round(begin * 1000)}:all=1,volume=${duckExpression(speaking, (Number(levels.amb) || -18) + (Number.isFinite(bed.gain) ? bed.gain : 0), ducked * 0.6)}:eval=frame[b${index}]`);
    labels.push(`[b${index}]`); input += 1; }
  // Sounds placed by the second (a film joined by hand): each from its own `from`, over and over when it is a bed.
  for (const [index, laid] of (mix.laid || []).entries()) { const seconds = Math.min(laid.seconds, total - laid.at); if (seconds < 0.3) continue;
    inputs.push(...(laid.loop ? ['-stream_loop', '-1'] : []), '-i', laid.path); const fadeOut = Math.min(laid.fadeOut, seconds / 3);
    filters.push(`[${input}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=start=${laid.from.toFixed(3)}:duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=${Math.min(laid.fadeIn, seconds / 3).toFixed(3)},afade=t=out:st=${(seconds - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)},adelay=${Math.round(laid.at * 1000)}:all=1,volume=${duckExpression(speaking, laid.level, ducked)}:eval=frame[l${index}]`);
    labels.push(`[l${index}]`); input += 1; }
  const music = mix.music;
  if (music?.path && music.from >= 0 && music.to >= music.from && music.to < info.length) {
    const begin = Math.min(total, at[music.from] + (music.fromAt || 0)), end = Math.min(total, Number.isFinite(music.toAt) ? at[music.to] + music.toAt : at[music.to] + plays[music.to]), seconds = end - begin;
    if (seconds >= 1) { inputs.push('-i', music.path); const fadeIn = Math.min(music.fadeIn ?? 2, seconds / 2), fadeOut = Math.min(music.fadeOut ?? 3, seconds / 2);
      filters.push(`[${input}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=start=${(music.start || 0).toFixed(3)}:duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS${fadeIn > 0 ? `,afade=t=in:d=${fadeIn.toFixed(3)}` : ''}${fadeOut > 0 ? `,afade=t=out:st=${(seconds - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}` : ''},adelay=${Math.round(begin * 1000)}:all=1,volume=${duckExpression(speaking, Number(levels.music) || -14, ducked)}:eval=frame[m]`);
      labels.push('[m]'); input += 1; } }
  // Silence the length of the film, so the mix is always exactly as long as the pictures; then one loudness for the whole.
  filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${total.toFixed(3)}[quiet]`); labels.push('[quiet]');
  filters.push(`${labels.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0:normalize=0,atrim=duration=${total.toFixed(3)},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a]`);
  return { inputs, filters, spans: at.map((from, index) => ({ at: Math.round(from * 1000) / 1000, seconds: Math.round(plays[index] * 1000) / 1000, before: Math.round(leads[index] * 100) / 100, after: Math.round(Math.max(0, info[index].seconds - leads[index] - plays[index]) * 100) / 100 })), talks: speaking };
}
export async function joinClips({ ffmpegPath, clips, beds = [], output, signal, song = null, seams = false, skips = [], moves = [], mutes = [], keeps = [], gains = [], tones = [], mix = null, talks = [] }) {
  if (song) return joinToSong({ ffmpegPath, clips, song, output, signal });
  const info = [];
  for (const path of clips) { const item = await probeClip(ffmpegPath, path, { signal }); if (!item.width || !item.height || !(item.seconds > 0)) throw fail(422, 'One of the wired videos could not be read.'); info.push(item); }
  if (!info.length) throw fail(409, 'There is no video to join.');
  // A clip may leave out frames at its start (a card's "skip": an awkward first moment), counted at that clip's own rate.
  const leads = info.map((item, index) => { const frames = Number.isInteger(skips[index]) && skips[index] > 0 ? skips[index] : 0, rate = item.fps >= 1 && item.fps <= 120 ? item.fps : 24;
    return Math.min(frames / rate, Math.max(0, item.seconds - 0.2)); });
  const plays = seams && info.length > 1 ? await seamLengths(ffmpegPath, clips, info, { signal }) : info.map((item, index) => { const rest = item.seconds - leads[index], keep = Number(keeps[index]); return Number.isFinite(keep) && keep > 0 ? Math.min(rest, keep) : rest; });
  // Cut to the frame (not seams): a start and an end chosen on frames are counted in frames, at the clip's own rate, and its
  // seconds made whole frames — cut by time, a start a thousandth past its frame began on the next one.
  const rateOf = item => item.fps >= 1 && item.fps <= 120 ? item.fps : 24, firsts = info.map((item, index) => Number.isInteger(skips[index]) && skips[index] > 0 ? Math.min(skips[index], Math.max(0, Math.round((item.seconds - 0.2) * rateOf(item)))) : 0);
  const counts = info.map((item, index) => seams && info.length > 1 ? 0 : Math.max(1, Math.round(plays[index] * rateOf(item))));
  if (!(seams && info.length > 1)) for (const [index, item] of info.entries()) plays[index] = counts[index] / rateOf(item);
  const even = value => Math.max(2, Math.round(value / 2) * 2), width = even(info[0].width), height = even(info[0].height), fps = info[0].fps >= 1 && info[0].fps <= 120 ? info[0].fps : 24, total = plays.reduce((sum, seconds) => sum + seconds, 0);
  const inputs = [], filters = [], parts = [];
  for (const [index, item] of info.entries()) { inputs.push('-i', clips[index]); const seconds = plays[index], lead = leads[index], cut = lead > 0 || seconds < item.seconds - 0.001, from = lead > 0 ? `start=${lead.toFixed(3)}:` : '';
    // (A clip carried on is eased into its colours over its first half second, from what takes its first frame to the last one shown
    // ("from"): its first frames are still the picture it was given, close to that picture's colours, and only then
    // settle into its own — its whole correction laid on them too, the colours jumped at the cut and came back, 2026-12-06.
    // The half added rounds: what the blend works out is cut down to a whole number, which took half a step off every plane.
    // Worked out ten bits deep and rounded there too: eight deep, corrections a step or two apart did not ease, they flipped
    // half way; and a correction cut down to a whole number took most of a step off the colour planes.)
    const tone = tones[index], channel = (fix, at) => `clip(val*${fix.gain[at]}+${(fix.offset[at] * 4 + 0.5).toFixed(2)}\\,0\\,1023)`, lut = fix => `lutyuv=y=${channel(fix, 0)}:u=${channel(fix, 1)}:v=${channel(fix, 2)}`,
      colour = !tone ? '' : 'from' in tone ? `format=yuv444p10le,split[e${index}a][e${index}b];[e${index}a]${tone.from ? lut(tone.from) : 'null'}[e${index}c];[e${index}b]${lut(tone)}[e${index}d];[e${index}c][e${index}d]blend=all_expr='A+(B-A)*min(1\\,T/0.5)+0.5',` : `format=yuv444p10le,${lut(tone)},`;
    const byFrame = counts[index] > 0, trimmed = byFrame ? `trim=start_frame=${firsts[index]}:end_frame=${firsts[index] + counts[index]},setpts=PTS-STARTPTS,` : `trim=${from}duration=${seconds.toFixed(3)},setpts=PTS-STARTPTS,`;
    filters.push(`[${index}:v]${cut ? trimmed : ''}${colour}${cameraMove(moves[index], seconds, width, height, fps)}scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[v${index}]`,
      mix ? '' : item.audio && mutes[index] !== true ? `[${index}:a]${cut ? `atrim=${from}duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,` : ''}${Number.isFinite(gains[index]) && Math.abs(gains[index]) >= 0.5 ? `volume=${gains[index]}dB,` : ''}aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03,afade=t=out:st=${Math.max(0, seconds - 0.03).toFixed(3)}:d=0.03[a${index}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${seconds.toFixed(3)}[a${index}]`);
    parts.push(mix ? `[v${index}]` : `[v${index}][a${index}]`); }
  let sound = null;
  if (mix) { filters.splice(0, filters.length, ...filters.filter(Boolean)); filters.push(`${parts.join('')}concat=n=${info.length}:v=1:a=0[v]`); sound = soundMix({ info, leads, plays, mutes, gains, talks, mix, firstInput: info.length }); }
  else filters.push(`${parts.join('')}concat=n=${info.length}:v=1:a=1[v][${beds.length ? 'clips' : 'a'}]`);
  // A bed lasts exactly as long as the whole (silence after it ends, a fade at the end), so the mix never changes level;
  // amix halves what it mixes, which the volume after it puts back.
  if (sound) { inputs.push(...sound.inputs); filters.push(...sound.filters); }
  else for (const [index, bed] of beds.entries()) { inputs.push('-i', bed.path);
    filters.push(`[${info.length + index}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${Number(bed.gain) || 1},apad,atrim=duration=${total.toFixed(3)},afade=t=out:st=${Math.max(0, total - 1.5).toFixed(3)}:d=1.5[b${index}]`); }
  if (beds.length && !sound) filters.push(`[clips]${beds.map((_, index) => `[b${index}]`).join('')}amix=inputs=${beds.length + 1}:duration=first,volume=${beds.length + 1}[a]`);
  const mixed = sound ? output + '.mix.mp4' : output;
  try { await runFfmpeg(ffmpegPath, ['-y', ...inputs, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', sound ? 'pcm_s16le' : 'aac', ...(sound ? [] : ['-b:a', '192k', '-movflags', '+faststart']), sound ? mixed.replace(/\.mp4$/, '.mov') : mixed], { signal });
    // One loudness for the whole film, measured once it is mixed and set by one steady gain (a loudness that follows the sound
    // as it goes undid the lowering of the music under the lines), with peaks held under the top.
    if (sound) { const raw = mixed.replace(/\.mp4$/, '.mov'), loud = await loudness(ffmpegPath, raw, { signal }), gain = Number.isFinite(loud) ? Math.max(-20, Math.min(20, SOUND_LOUDNESS - loud)) : 0;
      await runFfmpeg(ffmpegPath, ['-y', '-i', raw, '-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-af', `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=0.8:level=false,aresample=48000`, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output], { signal });
      await rm(raw, { force: true }).catch(() => {}); } }
  catch (error) { if (error?.name === 'AbortError') throw error; throw fail(422, 'These videos could not be joined. ' + String(error?.message || '').replace(/^Film sound could not be prepared\.\s*/, '').slice(-400)); }
  return { width, height, seconds: Number(total.toFixed(2)), clips: info.length, ...(sound ? { spans: sound.spans } : {}) };
}
async function joinToSong({ ffmpegPath, clips, song, output, signal }) {
  const info = [];
  for (const path of clips) { const item = await probeClip(ffmpegPath, path, { signal }); if (!item.width || !item.height || !(item.seconds > 0)) throw fail(422, 'One of the wired videos could not be read.'); info.push(item); }
  if (!info.length || song.slots.length !== info.length || song.slots.some(slot => !(slot > 0))) throw fail(409, 'The videos do not fit the song: every video needs its place in it.');
  const even = value => Math.max(2, Math.round(value / 2) * 2), width = even(info[0].width), height = even(info[0].height), fps = info[0].fps >= 1 && info[0].fps <= 120 ? info[0].fps : 24, total = song.slots.reduce((sum, slot) => sum + slot, 0);
  const inputs = [], filters = [];
  for (const [index] of info.entries()) { inputs.push('-i', clips[index]); const slot = song.slots[index].toFixed(3), skip = Number.isInteger(song.skips?.[index]) && song.skips[index] > 0 ? `trim=start_frame=${song.skips[index]},setpts=PTS-STARTPTS,` : '';
    filters.push(`[${index}:v]${skip}scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p,tpad=stop_mode=clone:stop_duration=${slot},trim=duration=${slot},setpts=PTS-STARTPTS[v${index}]`); }
  inputs.push('-i', song.path);
  filters.push(`${info.map((_, index) => `[v${index}]`).join('')}concat=n=${info.length}:v=1:a=0[v]`,
    `[${info.length}:a]atrim=start=${Math.max(0, song.from || 0).toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${total.toFixed(3)}[a]`);
  try { await runFfmpeg(ffmpegPath, ['-y', ...inputs, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', output], { signal }); }
  catch (error) { if (error?.name === 'AbortError') throw error; throw fail(422, 'These videos could not be joined to the song. ' + String(error?.message || '').replace(/^Film sound could not be prepared\.\s*/, '').slice(-400)); }
  return { width, height, seconds: Number(total.toFixed(2)), clips: info.length, song: true };
}

// Where the voice is in a clip, for laying its lines under it: FFmpeg's silence detection on the speech band only,
// so steady room sound below the voice is taken as quiet. The first and the last voiced moment (seconds from `from`);
// the clip with a little margin when nothing clear is heard.
export function speechSpan(ffmpegPath, path, { from = 0, seconds, signal } = {}) {
  return new Promise(resolve => {
    const whole = { start: Math.min(0.2, seconds / 4), end: Math.max(seconds - 0.2, seconds * 3 / 4) };
    let child; try { child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-ss', from.toFixed(3), '-t', seconds.toFixed(3), '-i', path, '-vn', '-af', 'highpass=f=200,lowpass=f=3500,silencedetect=n=-32dB:d=0.3', '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal }); }
    catch { resolve(whole); return; }
    const chunks = []; child.stderr.on('data', chunk => { if (chunks.length < 256) chunks.push(chunk); });
    child.on('error', () => resolve(whole));
    child.on('close', () => {
      const text = Buffer.concat(chunks).toString('utf8'), quiet = []; let open = null;
      for (const match of text.matchAll(/silence_(start|end): (-?\d+(?:\.\d+)?)/g)) { const at = Math.max(0, Number(match[2])); if (match[1] === 'start') open = at; else { quiet.push([open ?? 0, at]); open = null; } }
      if (open !== null) quiet.push([open, seconds]);
      const voiced = []; let at = 0; for (const [a, b] of quiet) { if (a - at > 0.15) voiced.push([at, a]); at = Math.max(at, b); } if (seconds - at > 0.15) voiced.push([at, seconds]);
      resolve(voiced.length && !(voiced.length === 1 && voiced[0][0] === 0 && voiced[0][1] === seconds) ? { start: voiced[0][0], end: voiced[voiced.length - 1][1] } : whole);
    });
  });
}

// The lines of each clip as captions on the joined video's clock: a clip's lines share its voiced span by their length.
// clips: [{ offset, start, end, lines }] — offset is where the clip begins in the joined video.
// A line longer than `maxChars` is shown in pieces: at the end of a sentence first, then at a space.
export function captionPieces(line, maxChars = 16) {
  const text = String(line).trim(); if (text.length <= maxChars) return text ? [text] : [];
  const sentences = text.split(/(?<=[.?!~…。])\s+/).filter(Boolean);
  if (sentences.length > 1) return sentences.flatMap(part => captionPieces(part, maxChars));
  // Balanced pieces, so a line does not end on one lonely word.
  const words = text.split(/\s+/), target = text.length / Math.ceil(text.length / maxChars), pieces = []; let piece = '';
  for (const word of words) { const longer = piece ? piece + ' ' + word : word; if (piece && (longer.length > maxChars || piece.length >= target)) { pieces.push(piece); piece = word; } else piece = longer; }
  if (piece) pieces.push(piece);
  return pieces;
}
export function dialogueCaptions(clips, { maxChars = 16 } = {}) {
  const out = [];
  for (const clip of clips) {
    const lines = (clip.lines || []).flatMap(line => captionPieces(line, maxChars)); if (!lines.length) continue;
    const span = Math.max(0.6, clip.end - clip.start), total = lines.reduce((sum, line) => sum + line.length, 0); let at = clip.start;
    for (const line of lines) { const length = span * line.length / total, from = clip.offset + at, to = clip.offset + at + length; out.push({ from: Number(from.toFixed(2)), to: Number(Math.max(from + 0.5, to).toFixed(2)), text: line }); at += length; }
  }
  return out;
}

/** The colours each cut is brought to, so that one follows from the last. `carries`: cuts made to go on from the one before.
 * `drawns`: cuts drawn from people's pictures. `leads`: frames left out at the start; `keeps`: seconds used.
 * `strength`: how far a cut not carried on is brought (see cutMatch). */
export async function cutTones(ffmpegPath, clips, { leads = [], keeps = [], carries = [], drawns = [], strength = null, signal } = {}) {
  const tones = clips.map(() => null); let shown = null, last = null;
  for (const [index, path] of clips.entries()) { const info = await probeClip(ffmpegPath, path, { signal }), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24, lead = Math.min((Number(leads[index]) || 0) / fps, Math.max(0, info.seconds - 0.2)), kept = Number(keeps[index]), ends = lead + (kept > 0 ? Math.min(info.seconds - lead, kept) : info.seconds - lead);
    // (A cut not carried on is brought part of the way across the cut: see cutMatch.)
    if (shown) { const first = await frameTone(ffmpegPath, path, Math.min(lead + 0.45, Math.max(lead, ends - 0.2)), { signal }); // (Not a cut drawn from people's pictures, nor the cut after one: such cuts are other views — a face close, then two people — and
    // their colours differ because what is in them differs. Brought to each other they changed colour: cuts four to six of a
    // scene went off though each was right by itself, 2026-12-02. Cuts that begin on pictures of one view are matched as before.)
    // (A clip also carries on when it begins on the very picture the clip before it ends on though no wire says so — a join
      // card, or a clip begun on a frame cut from the one before: left as it was after clips brought to the first one's
      // colours, it stepped back darker at the cut, 2026-12-06. And a clip carried on is eased into its colours over its
      // first moment: see joinClips.)
      const carried = carries[index] || await samePicture(ffmpegPath, last.path, last.at, path, lead, { signal });
      tones[index] = carried ? toneMatch(shown, first) : drawns[index] || drawns[index - 1] ? null : cutMatch(shown, first, strength);
      // (Eased from what takes its very first frame — the same picture as the last one shown — to that picture's colours:
      // eased from the correction of the clip before, or from none, the first frame still stepped darker by 1.2 to 1.4.)
      if (carried && tones[index]) { const begin = toneMatch(shown, await frameTone(ffmpegPath, path, lead, { signal })); if (begin) tones[index].from = begin; } }
    shown = toned(await frameTone(ffmpegPath, path, Math.max(0, ends - 0.12), { signal }), tones[index]); last = { path, at: Math.max(0, ends - 0.12) }; }
  return tones;
}
/** The lines said in each cut as captions on the film's clock. */
export async function cutCaptions(ffmpegPath, clips, { leads = [], keeps = [], spoken = [], width, height, seconds: whole, signal } = {}) {
  const clocks = []; let offset = 0;
  for (const [index, path] of clips.entries()) { const info = await probeClip(ffmpegPath, path, { signal }), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24, lead = Math.min((Number(leads[index]) || 0) / fps, Math.max(0, info.seconds - 0.2)), kept = Number(keeps[index]), seconds = kept > 0 ? Math.min(info.seconds - lead, kept) : info.seconds - lead, lines = spoken[index] || [];   // a clip of which only its first seconds are used moves every line after it earlier
    clocks.push({ offset, lines, ...(lines.length ? await speechSpan(ffmpegPath, path, { from: lead, seconds, signal }) : { start: 0, end: seconds }) }); offset += seconds; }
  return dialogueCaptions(clocks, { maxChars: Math.max(10, Math.floor(width * 0.9 / (Math.min(width, height) / 768 * 46 * 0.6))) }).filter(line => line.from < whole);
}
/** Where a clip that speaks is cut close to its line: the frames left out before it, and the seconds used after a start. */
export async function closeToLine(ffmpegPath, path, { signal } = {}) {
  const info = await probeClip(ffmpegPath, path, { signal }), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24, span = await speechSpan(ffmpegPath, path, { from: 0, seconds: info.seconds, signal });
  return { lead: Math.round(Math.max(0, span.start - 0.35) * fps), keepAfter: from => Math.round(Math.max(1, Math.min(info.seconds, span.end + 0.45) - from / fps) * 100) / 100 };
}
