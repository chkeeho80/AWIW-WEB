// Joining videos into one film for the Director canvas. Every video is fitted into the frame of the first one (letterboxed, never
// stretched), its sound is brought into one mix with the sounds laid under the film, and the whole is brought to one loudness.
// A cut here is one row: { path, width, height, fps, seconds, audio } as measured, and how it is used: `skip` frames left out at its
// start, `keep` seconds used, `mute`, `gain` in dB, `tone` (see cutTones), `talk` when someone speaks in it, `lines`, `carries`.
import { rm } from 'node:fs/promises';
import { fail } from './app-error.mjs';
import { runMedia } from './media-run.mjs';

const NO_FFMPEG = [503, 'FFmpeg is unavailable for video and sound.'];
/** Runs FFmpeg for what it writes to its files. `failed`: what to say when it could not. */
export const runFfmpeg = (ffmpegPath, args, { signal, cwd, failed = 'The video or sound could not be prepared.' } = {}) => runMedia(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { signal, cwd, faults: { missing: NO_FFMPEG, failed: [422, failed] } });
/** What FFmpeg says about a file, all of its last part; '' when it cannot be read. */
const heardOf = (ffmpegPath, args, signal) => runMedia(ffmpegPath, ['-hide_banner', '-nostdin', ...args, '-f', 'null', '-'], { signal, said: 65536 }).then(({ text }) => text, () => '');
/** Raw bytes of a file as FFmpeg writes them; none when it cannot be read. */
const bytesOf = (ffmpegPath, args, signal) => runMedia(ffmpegPath, ['-hide_banner', '-nostdin', '-v', 'error', ...args, '-'], { signal }).then(({ output }) => output, () => Buffer.alloc(0));
/** The sound of a file as numbers from -1 to 1, one channel, `rate` of them a second. */
export async function soundSamples(ffmpegPath, path, rate, { signal, seconds } = {}) {
  const { output } = await runMedia(ffmpegPath, ['-hide_banner', '-nostdin', '-v', 'error', ...(seconds ? ['-t', String(seconds)] : []), '-i', path, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { signal, limit: 512 * 1024 ** 2, faults: { missing: NO_FFMPEG, failed: [422, 'The sound could not be read.'] } });
  return new Float32Array(output.buffer.slice(output.byteOffset, output.byteOffset + Math.floor(output.length / 4) * 4));
}

/** What a clip is — its frame, its rate (24 when it does not say a usable one), its length, whether it has sound — read from what FFmpeg says about the file. */
export async function probeClip(ffmpegPath, path, { signal } = {}) {
  // (Asked only what the file is, FFmpeg always ends badly: there was nothing to write.)
  let text = ''; await runMedia(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path], { signal, said: 65536, faults: { missing: NO_FFMPEG, failed: words => { text = words; return new Error(); } } }).then(row => { text = row.text; }, error => { if (error.name === 'AbortError' || error.statusCode) throw error; });
  const video = /Stream #[^\n]*: Video: [^\n]*?, (\d{2,5})x(\d{2,5})[ ,\[][^\n]*/.exec(text), time = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text), rate = Number((video && /, (\d+(?:\.\d+)?) fps/.exec(video[0]))?.[1]);
  return { width: video ? Number(video[1]) : 0, height: video ? Number(video[2]) : 0, fps: rate >= 1 && rate <= 120 ? rate : 24, seconds: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0, audio: /Stream #[^\n]*: Audio:/.test(text) };
}
/** The stretch of a cut that is used, whole frames of its own rate. (Cut by time, a start a thousandth past its frame began on the next one.) */
function usedOf({ fps, seconds, skip, keep }) {
  const first = skip > 0 ? Math.min(skip, Math.max(0, Math.round((seconds - 0.2) * fps))) : 0, lead = first / fps, rest = seconds - lead, count = Math.max(1, Math.round((keep > 0 ? Math.min(rest, keep) : rest) * fps));
  return { first, count, lead, plays: count / fps };
}

const apart = (one, two) => { let sum = 0; for (let index = 0; index < one.length; index += 1) sum += Math.abs(one[index] - two[index]); return sum / one.length; };
// Whether a made video's very first frame is a blend of two pictures (the engine's first frame now and then shows the picture it
// was given half over its own first moment): that one frame is unlike the next while the frames after it hardly change.
export async function blendedStart(ffmpegPath, path, { signal } = {}) {
  const W = 64, H = 36, size = W * H, all = await bytesOf(ffmpegPath, ['-i', path, '-t', '0.200', '-vf', `scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'gray'], signal); if (all.length < size * 3) return false;
  const frame = at => all.subarray(at * size, (at + 1) * size), first = apart(frame(0), frame(1)), next = apart(frame(1), frame(2)); return first > 1.5 && first > next * 5 + 0.5;
}
/** A part of the picture as FFmpeg cuts it out: [left, top, width, height] in parts of it. */
const cropped = box => box ? `crop=iw*${box[2]}:ih*${box[3]}:iw*${box[0]}:ih*${box[1]},` : '';
/** One moment of a clip, small, as raw bytes of the kind asked for; null when it cannot be read. */
const moment = async (ffmpegPath, path, seconds, side, kind, planes, signal, box) => { const data = await bytesOf(ffmpegPath, ['-ss', Math.max(0, seconds).toFixed(3), '-i', path, '-frames:v', '1', '-vf', `${cropped(box)}scale=${side}:${side}`, '-f', 'rawvideo', '-pix_fmt', kind], signal), size = side * side * planes; return data.length < size ? null : data.subarray(0, size); };
// The colours of one moment of a clip: mean and spread of its brightness and its two colour planes (Y, U, V), as the clip
// itself holds them — measured and corrected there, a clip never goes through RGB and back, which tints it by itself.
// Null when it cannot be read.
async function frameTone(ffmpegPath, path, seconds, signal, box) {
  const data = await moment(ffmpegPath, path, seconds, 64, 'yuv444p', 3, signal, box); if (!data) return null; const count = 64 * 64, sum = [0, 0, 0], square = [0, 0, 0];
  for (let channel = 0; channel < 3; channel += 1) for (let at = 0; at < count; at += 1) { const value = data[channel * count + at]; sum[channel] += value; square[channel] += value * value; }
  return { mean: sum.map(value => value / count), spread: sum.map((value, channel) => Math.sqrt(Math.max(1e-6, square[channel] / count - (value / count) ** 2))) };
}
// Whether one moment of a clip and one moment of another are the same picture (a clip begun on the frame another ends on):
// their brightness, held small, differs by little everywhere. False when either cannot be read.
export async function samePicture(ffmpegPath, beforePath, beforeAt, path, at, { signal, boxes = [] } = {}) {
  const [before, first] = await Promise.all([[beforePath, beforeAt], [path, at]].map(([file, time], index) => moment(ffmpegPath, file, time, 32, 'gray', 1, signal, boxes[index])));
  return Boolean(before && first) && apart(before, first) < 7;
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
// Cuts made one by one stand in other places, hours and framings: a wide sky against a close face is brighter without being lit
// otherwise. Brought most of the way, a cut with much sky lost half its light and a noon went the colour of the dawn before it
// (2026-12-26). So only a small step is brought nearer, less the further apart the two are, and from 30 on none.
export function cutMatch(before, first) {
  if (!before || !first) return null; const gap = Math.abs(before.mean[0] - first.mean[0]) + 0.5 * (Math.abs(before.mean[1] - first.mean[1]) + Math.abs(before.mean[2] - first.mean[2])), strength = 0.6 * (1 - gap / 30), full = strength > 0 && toneMatch(before, first); if (!full) return null;
  const gain = full.gain.map(value => 1 + strength * (value - 1)), offset = full.offset.map(value => strength * value);
  return gain.every(value => Math.abs(value - 1) < 0.01) && offset.every(value => Math.abs(value) < 1.5) ? null : { gain: gain.map(value => Math.round(value * 1000) / 1000), offset: offset.map(value => Math.round(value * 10) / 10) };
}
export const toned = (tone, fix) => !tone || !fix ? tone : { mean: tone.mean.map((value, channel) => fix.gain[channel] * value + fix.offset[channel]), spread: tone.spread.map((value, channel) => fix.gain[channel] * value) };
/** The colours each cut is brought to, so that one follows from the last; null for one left as it is. */
export async function cutTones(ffmpegPath, cuts, { signal } = {}) {
  const tones = []; let shown = null, last = null;
  for (const [index, cut] of cuts.entries()) {
    const { path, box } = cut, { lead, plays } = usedOf(cut), ends = lead + plays; let tone = null;
    if (shown) {
      const first = await frameTone(ffmpegPath, path, Math.min(lead + 0.45, Math.max(lead, ends - 0.2)), signal, box);
      // (A clip also carries on when it begins on the very picture the clip before it ends on though no wire says so — a join
      // card, or a clip begun on a frame cut from the one before: left as it was after clips brought to the first one's
      // colours, it stepped back darker at the cut, 2026-12-06. And a clip carried on is eased into its colours over its
      // first moment: see joinClips.)
      const carried = cut.carries || await samePicture(ffmpegPath, last.path, last.at, path, lead, { signal, boxes: [last.box, box] }); tone = carried ? toneMatch(shown, first) : cutMatch(shown, first);
      // (Eased from what takes its very first frame — the same picture as the last one shown — to that picture's colours:
      // eased from the correction of the clip before, or from none, the first frame still stepped darker by 1.2 to 1.4.)
      if (carried && tone) { const begin = toneMatch(shown, await frameTone(ffmpegPath, path, lead, signal, box)); if (begin) tone.from = begin; }
    }
    tones[index] = tone; last = { path, box, at: Math.max(0, ends - 0.12) }; shown = toned(await frameTone(ffmpegPath, path, last.at, signal, box), tone);
  }
  return tones;
}

// How loud a clip is: its mean and its peak, in dB (null when it has no sound or cannot be measured).
export async function clipLevel(ffmpegPath, path, { signal } = {}) {
  const text = await heardOf(ffmpegPath, ['-i', path, '-vn', '-af', 'highpass=f=120,volumedetect'], signal), of = what => Number(new RegExp(what + '_volume:\\s*(-?[\\d.]+) dB').exec(text)?.[1]), mean = of('mean'), max = of('max');
  return Number.isFinite(mean) && Number.isFinite(max) ? { mean, max } : null;
}
// What each speaking clip is turned up or down by so that all speak about as loud: a shot of two comes out louder than a
// shot of one, and a cut from one to the other jumps. Each is brought to the middle of them, never into clipping.
export function levelGains(levels) {
  const heard = levels.flatMap(level => level ? [level.mean] : []).sort((a, b) => a - b), target = heard[Math.floor(heard.length / 2)]; if (heard.length < 2) return levels.map(() => 0);
  return levels.map(level => level ? Math.round(Math.max(-12, Math.min(12, target - level.mean, -1 - level.max)) * 10) / 10 : 0);
}
// The integrated loudness of a file's sound (LUFS), or null.
export async function loudness(ffmpegPath, path, { signal } = {}) {
  const value = Number(/Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec((await heardOf(ffmpegPath, ['-i', path, '-vn', '-af', 'ebur128'], signal)).slice(-4000))?.[1]); return Number.isFinite(value) ? value : null;
}
const FILM_LOUDNESS = -14, SEAM = 0.5, TAIL = 0.1, DUCK_DOWN = 0.3, DUCK_UP = 0.6;
const dbGain = db => Math.pow(10, db / 20).toFixed(4);
export function duckExpression(talks, level, duck) {
  const spans = talks.filter(row => row.to > row.from).slice(0, 40);
  if (!spans.length || !(duck > 0)) return dbGain(level);
  const one = row => `min(clip((t-${(row.from - DUCK_DOWN).toFixed(3)})/${DUCK_DOWN}\\,0\\,1)\\,clip((${(row.to + DUCK_UP).toFixed(3)}-t)/${DUCK_UP}\\,0\\,1))`;
  const most = spans.map(one).reduce((all, part) => all ? `max(${all}\\,${part})` : part, '');
  return `pow(10\\,(${level}-${duck}*${most})/20)`;
}
// The sound of a film: every cut's own sound where it plays, with what of its file is left before and after for a seam that carries
// sound across ("j", "l"), and the sounds laid under it, each from its own `from`, over and over when it is a bed, lowered while
// someone speaks. mix: { talk, duck, seams, laid, fade }; fade: the film comes out of the dark and goes back into it, so the first and the last cut's own sound does too. Returns the inputs to add after the clips and the filters that end in [a].
export function soundMix(cuts, { talk = 0, duck = 0, seams = {}, laid = [], fade }) {
  const used = cuts.map(usedOf), at = []; let clock = 0; for (const { plays } of used) { at.push(clock); clock += plays; } const total = clock, filters = [], labels = [], inputs = [];
  const speaking = cuts.flatMap((cut, index) => cut.talk ? [{ from: at[index], to: at[index] + used[index].plays }] : []);
  for (const [index, cut] of cuts.entries()) { if (!cut.audio || cut.mute) continue;
    const { lead, plays } = used[index], left = Math.max(0, cut.seconds - lead - plays), next = seams[index + 1];
    // How far before its place this clip's sound begins (a "j" seam before it), and how far past its end it runs (an "l" seam after it, or a short tail always).
    const early = seams[index] === 'j' ? Math.min(SEAM, lead) : 0, late = Math.min(next === 'l' ? SEAM : TAIL, left);
    const begin = Math.max(0, at[index] - early), from = lead - (at[index] - begin), seconds = plays + (at[index] - begin) + (index === cuts.length - 1 ? 0 : late);
    // Faded in over what comes early (else a moment), and out over what runs past its end — or, when the next clip comes in early, over that.
    const fadeIn = fade && !index ? Math.min(fade.in, seconds) : early > 0 ? early : 0.03, fadeOut = fade && index === cuts.length - 1 ? Math.min(fade.out, seconds) : Math.max(0.03, late, next === 'j' ? Math.min(SEAM, used[index + 1].lead) : 0);
    filters.push(`[${index}:a]atrim=start=${from.toFixed(3)}:duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,volume=${(talk + (cut.gain || 0)).toFixed(2)}dB,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=${fadeIn.toFixed(3)},afade=t=out:st=${Math.max(0, seconds - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)},adelay=${Math.round(begin * 1000)}:all=1[c${index}]`);
    labels.push(`[c${index}]`); }
  let input = cuts.length;
  for (const [index, sound] of laid.entries()) { const seconds = Math.min(sound.seconds, total - sound.at); if (seconds < 0.3) continue;
    inputs.push(...(sound.loop ? ['-stream_loop', '-1'] : []), '-i', sound.path); const fadeOut = Math.min(sound.fadeOut, seconds / 3);
    filters.push(`[${input}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=start=${sound.from.toFixed(3)}:duration=${seconds.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=${Math.min(sound.fadeIn, seconds / 3).toFixed(3)},afade=t=out:st=${(seconds - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)},adelay=${Math.round(sound.at * 1000)}:all=1,volume=${duckExpression(speaking, sound.level, duck)}:eval=frame[l${index}]`);
    labels.push(`[l${index}]`); input += 1; }
  // Silence the length of the film, so the mix is always exactly as long as the pictures; then one loudness for the whole.
  filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${total.toFixed(3)}[quiet]`); labels.push('[quiet]');
  filters.push(`${labels.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0:normalize=0,atrim=duration=${total.toFixed(3)},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a]`);
  return { inputs, filters };
}
// (A clip carried on is eased into its colours over its first half second, from what takes its first frame to the last one shown
// ("from"): its first frames are still the picture it was given, close to that picture's colours, and only then
// settle into its own — its whole correction laid on them too, the colours jumped at the cut and came back, 2026-12-06.
// The half added rounds: what the blend works out is cut down to a whole number, which took half a step off every plane.
// Worked out ten bits deep and rounded there too: eight deep, corrections a step or two apart did not ease, they flipped
// half way; and a correction cut down to a whole number took most of a step off the colour planes.)
function toneFilter(tone, index) {
  if (!tone) return ''; const channel = (fix, at) => `clip(val*${fix.gain[at]}+${(fix.offset[at] * 4 + 0.5).toFixed(2)}\\,0\\,1023)`, lut = fix => `lutyuv=y=${channel(fix, 0)}:u=${channel(fix, 1)}:v=${channel(fix, 2)}`;
  return tone.from === undefined ? `format=yuv444p10le,${lut(tone)},` : `format=yuv444p10le,split[e${index}a][e${index}b];[e${index}a]${tone.from ? lut(tone.from) : 'null'}[e${index}c];[e${index}b]${lut(tone)}[e${index}d];[e${index}c][e${index}d]blend=all_expr='A+(B-A)*min(1\\,T/0.5)+0.5',`;
}
/** Out of the dark and back into it. */
export const darkEnds = ({ in: from, out }, seconds) => `fade=t=in:st=0:d=${from},fade=t=out:st=${Math.max(0, seconds - out).toFixed(3)}:d=${out}`;
/** How loud a sound is, and the gain (dB) that makes it about as loud as a film usually is, never into clipping; null when nothing is heard. */
export async function fittingGain(ffmpegPath, path, { signal } = {}) {
  const text = await heardOf(ffmpegPath, ['-i', path, '-vn', '-af', 'ebur128,volumedetect'], signal), loud = Number(/Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(text)?.[1]), peak = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(text)?.[1]);
  return Number.isFinite(loud) && Number.isFinite(peak) && loud > -70 ? { loudness: loud, peak, gainDb: Math.round(Math.max(-24, Math.min(24, FILM_LOUDNESS - loud, -1 - peak))) } : null;
}
/** Makes one film of the cuts, one after another. mix.lit: something is written on it afterwards and the dark is laid over both then. */
export async function joinClips({ ffmpegPath, cuts, mix = {}, output, signal }) {
  if (!cuts.length) throw fail(409, 'There is no video to join.'); if (cuts.some(cut => !cut.width || !cut.height || !(cut.seconds > 0))) throw fail(422, 'One of the wired videos could not be read.');
  const even = value => Math.max(2, Math.round(value / 2) * 2), [{ fps }] = cuts, width = even(cuts[0].width), height = even(cuts[0].height), used = cuts.map(usedOf), sound = soundMix(cuts, mix), long = used.reduce((sum, { plays }) => sum + plays, 0), dark = mix.fade && !mix.lit ? ',' + darkEnds(mix.fade, long) : '', raw = output + '.mix.mov', failed = 'These videos could not be joined.';
  const pictures = cuts.map((cut, index) => { const { first, count, plays } = used[index];
    return `[${index}:v]${first || plays < cut.seconds - 0.001 ? `trim=start_frame=${first}:end_frame=${first + count},setpts=PTS-STARTPTS,` : ''}${cut.box ? `${cropped(cut.box)}scale=${cut.width}:${cut.height}:flags=lanczos,` : ''}${toneFilter(cut.tone, index)}scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[v${index}]`; });
  try {
    await runFfmpeg(ffmpegPath, [...cuts.flatMap(cut => ['-i', cut.path]), ...sound.inputs, '-filter_complex', [...pictures, `${cuts.map((_, index) => `[v${index}]`).join('')}concat=n=${cuts.length}:v=1:a=0${dark}[v]`, ...sound.filters].join(';'),
      '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'pcm_s16le', raw], { signal, failed });
    // One loudness for the whole film, measured once it is mixed and set by one steady gain (a loudness that follows the sound
    // as it goes undid the lowering of the music under the lines), with peaks held under the top.
    const loud = await loudness(ffmpegPath, raw, { signal }), gain = loud === null ? 0 : Math.max(-20, Math.min(20, FILM_LOUDNESS - loud));
    await runFfmpeg(ffmpegPath, ['-i', raw, '-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-af', `volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=0.8:level=false,aresample=48000`, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output], { signal, failed });
  } finally { await rm(raw, { force: true }).catch(() => {}); }
  return { width, height, seconds: Number(long.toFixed(2)) };
}

// Where the voice is in a clip, for laying its lines under it: FFmpeg's silence detection on the speech band only,
// so steady room sound below the voice is taken as quiet. The first and the last voiced moment (seconds from `from`);
// the clip with a little margin when nothing clear is heard.
async function speechSpan(ffmpegPath, path, { from = 0, seconds, signal } = {}) {
  const text = await heardOf(ffmpegPath, ['-ss', from.toFixed(3), '-t', seconds.toFixed(3), '-i', path, '-vn', '-af', 'highpass=f=200,lowpass=f=3500,silencedetect=n=-32dB:d=0.3'], signal), quiet = []; let open = null;
  for (const match of text.matchAll(/silence_(start|end): (-?\d+(?:\.\d+)?)/g)) { const at = Math.max(0, Number(match[2])); if (match[1] === 'start') open = at; else { quiet.push([open ?? 0, at]); open = null; } }
  if (open !== null) quiet.push([open, seconds]);
  const voiced = []; let at = 0; for (const [a, b] of quiet) { if (a - at > 0.15) voiced.push([at, a]); at = Math.max(at, b); } if (seconds - at > 0.15) voiced.push([at, seconds]);
  return voiced.length && !(voiced.length === 1 && voiced[0][0] === 0 && voiced[0][1] === seconds) ? { start: voiced[0][0], end: voiced.at(-1)[1] } : { start: Math.min(0.2, seconds / 4), end: Math.max(seconds - 0.2, seconds * 3 / 4) };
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
    // (Where each was heard: it stands a moment longer than it is said, but not into the next.)
    if (clip.heard?.length === lines.length) { for (const [nth, text] of lines.entries()) { const { from, to } = clip.heard[nth], next = clip.heard[nth + 1]?.from ?? Infinity; out.push({ from: Number((clip.offset + from).toFixed(2)), to: Number((clip.offset + Math.max(from + 0.5, Math.min(next, Math.max(to + 0.3, from + 1)))).toFixed(2)), text, card: clip.card, nth }); } continue; }
    const span = Math.max(0.6, clip.end - clip.start), total = lines.reduce((sum, line) => sum + line.length, 0); let at = clip.start;
    for (const [nth, line] of lines.entries()) { const length = span * line.length / total, from = clip.offset + at, to = clip.offset + at + length; out.push({ from: Number(from.toFixed(2)), to: Number(Math.max(from + 0.5, to).toFixed(2)), text: line, card: clip.card, nth }); at += length; }
  }
  return out;
}

// When each line of the cuts is said, by the aligner that also times songs (`align`): for a cut its lines' times, null where it is not there or cannot
// make them out. All cuts are listened to in one go, a silence between them; one whose lines do not land in it is listened to once more by itself.
const LINE_PAD = 1.5, LINES_AT_ONCE = 170;
async function linesHeard(ffmpegPath, cuts, align, signal) {
  const file = cuts[0].path + '.lines.flac', at = []; let long = 0, lines = [], nth = 0; for (const { plays } of cuts) { at.push(long); long += plays + LINE_PAD; }
  try {
    await runMedia(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...cuts.flatMap(({ path, lead, plays }) => ['-ss', String(lead), '-t', String(plays), '-i', path]),
      '-filter_complex', cuts.map(({ plays }, index) => `[${index}:a]aresample=16000,aformat=channel_layouts=mono,apad,atrim=duration=${plays + LINE_PAD}[c${index}];`).join('') + cuts.map((_, index) => `[c${index}]`).join('') + `concat=n=${cuts.length}:v=0:a=1[a]`, '-map', '[a]', '-c:a', 'flac', file], { signal, faults: { missing: NO_FFMPEG, failed: words => new Error(words) } });
    ({ lines } = await align({ inputPath: file, text: cuts.flatMap(({ pieces }) => pieces).join('\n'), duration: long, signal }));
  } catch (error) { if (signal?.aborted) throw error; if (error.statusCode === 409) return cuts.map(() => null); } finally { await rm(file, { force: true }).catch(() => {}); }
  const all = lines?.length === cuts.reduce((sum, { pieces }) => sum + pieces.length, 0), heard = [];
  for (const [index, cut] of cuts.entries()) {
    const { plays, pieces } = cut, from = at[index], own = all ? lines.slice(nth, nth += pieces.length) : [];
    if (own.length && own.every(line => line.start >= from - 0.05 && line.start <= from + plays && line.end >= line.start)) heard.push(own.map(line => ({ from: Math.min(Math.max(0, line.start - from), Math.max(0, plays - 0.5)), to: Math.min(line.end - from, plays) })));
    else heard.push(cuts.length > 1 ? (await linesHeard(ffmpegPath, [cut], align, signal))[0] : null);
  }
  return heard;
}
/** The lines said in each cut as captions on the film's clock. */
export async function cutCaptions(ffmpegPath, cuts, { width, height, seconds: whole, align, signal }) {
  const maxChars = Math.max(10, Math.floor(width * 0.9 / (Math.min(width, height) / 768 * 46 * 0.6))), said = [], groups = []; let offset = 0, long = Infinity;
  for (const cut of cuts) { const { lead, plays } = usedOf(cut), pieces = cut.talk ? cut.lines.flatMap(line => captionPieces(line, maxChars)) : []; if (pieces.length) said.push({ offset, card: cut.card, lines: cut.lines, path: cut.path, lead, plays, pieces }); offset += plays; }
  for (const cut of said) { long += cut.plays + LINE_PAD; if (long > LINES_AT_ONCE) { groups.push([]); long = cut.plays + LINE_PAD; } groups.at(-1).push(cut); }
  for (const group of groups) { const heard = align ? await linesHeard(ffmpegPath, group, align, signal) : []; for (const [index, cut] of group.entries()) Object.assign(cut, heard[index] ? { heard: heard[index] } : await speechSpan(ffmpegPath, cut.path, { from: cut.lead, seconds: cut.plays, signal })); }
  return dialogueCaptions(said, { maxChars }).filter(line => line.from < whole);
}
/** Where a clip that speaks is cut close to its line: the frames left out before it, and the seconds used after them. */
export async function closeToLine(ffmpegPath, { path, fps, seconds }, { signal } = {}) {
  const span = await speechSpan(ffmpegPath, path, { seconds, signal }), skip = Math.round(Math.max(0, span.start - 0.35) * fps);
  return { skip, keep: Math.round(Math.max(1, Math.min(seconds, span.end + 0.45) - skip / fps) * 100) / 100 };
}
