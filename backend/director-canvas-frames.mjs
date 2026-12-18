// What a finished video is checked by and carried on with: its last moment as a
// picture (what the next shot starts from), a few moments side by side (what an
// AI is shown when it looks at a video), and what is said in it (written down by
// the app's own transcriber and held against the line the card asked for).
import { runFfmpeg, probeClip } from './director-canvas-join.mjs';
import { fail } from './app-error.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// The model renders on its own frame lattice; the shot is trimmed back to its
// written length when the film is assembled.
export function videoShotFrames(duration, fps, recipe) {
  const bounds = recipe?.limits?.frames;
  if (!Number.isFinite(fps) || fps <= 0 || !bounds || ![bounds.min, bounds.max, bounds.step].every(Number.isFinite) || bounds.step <= 0) throw fail(409, 'The selected video model does not expose usable frame limits.');
  const offset = bounds.offset ?? 1, wanted = Math.ceil(duration * fps - 1e-7);
  const frames = Math.max(bounds.min, offset + Math.ceil((wanted - offset) / bounds.step - 1e-9) * bounds.step);
  if (frames > bounds.max) throw fail(400, `A ${duration}-second shot is longer than the selected model renders in one take.`);
  return frames;
}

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
function speechMatch(text, heard) {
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
const FILM_SPEECH_MATCH = 0.6;
// Longer lines must match more closely: a short line leaves the transcriber little to go on.
const speechMatches = (text, heard) => speechMatch(text, heard) >= ([...String(text).replace(/[^\p{L}\p{N}]/gu, '')].length >= 10 ? 0.86 : FILM_SPEECH_MATCH);

// The last moment of a video as a PNG. FFmpeg writes every frame of the last quarter second over the same file,
// so what is left is the very last one.
export const lastFrame = (ffmpegPath, input, output, { signal } = {}) => runFfmpeg(ffmpegPath, ['-y', '-sseof', '-0.25', '-i', input, '-update', '1', '-frames:v', '60', output], { signal });

// Six moments of a video in one picture, in reading order (left to right, top to bottom), evenly spread over a span of
// it: [0, 1] is the whole video, [0, 0.5] its first half, [0.5, 1] its second. Two across for a wide video, three across
// for a tall one, so each moment stays large enough to look at. (Three moments showed where a shot begins and ends;
// what goes wrong in between was not seen. A video of five seconds or more is shown as two such pictures: twelve moments.)
export async function frameStrip(ffmpegPath, input, output, { side = 512, span = [0, 1], signal } = {}) {
  const { seconds, width, height } = await probeClip(ffmpegPath, input, { signal }), wide = width >= height, from = Math.max(0.05, seconds * span[0]), to = Math.max(from + 0.1, Math.min(seconds - 0.25, seconds * span[1]));
  const moments = Array.from({ length: 6 }, (_, index) => (from + (to - from) * index / 5).toFixed(2));
  const scale = index => `[${index}:v]scale=${wide ? `${side}:-2` : `-2:${side}`},setsar=1[f${index}]`, row = (name, cells) => `${cells.map(index => `[f${index}]`).join('')}hstack=inputs=${cells.length}[${name}]`;
  const grid = wide ? `${row('r0', [0, 1])};${row('r1', [2, 3])};${row('r2', [4, 5])};[r0][r1][r2]vstack=inputs=3[out]` : `${row('r0', [0, 1, 2])};${row('r1', [3, 4, 5])};[r0][r1]vstack=inputs=2[out]`;
  await runFfmpeg(ffmpegPath, ['-y', ...moments.flatMap(time => ['-ss', time, '-i', input]), '-filter_complex', `${[0, 1, 2, 3, 4, 5].map(scale).join(';')};${grid}`, '-map', '[out]', '-frames:v', '1', '-q:v', '4', output], { signal });
  return { seconds, wide };
}
// Moments of a video at full size, one picture each: at these parts of its length (0 to 1). For close-ups of what a strip shows small.
export async function framesAt(ffmpegPath, input, folder, parts, { signal } = {}) {
  const { seconds } = await probeClip(ffmpegPath, input, { signal }), out = [];
  for (const [index, part] of parts.entries()) { const time = Math.max(0.05, Math.min(seconds - 0.1, seconds * part)), output = join(folder, `at-${index}.png`);
    await runFfmpeg(ffmpegPath, ['-y', '-ss', time.toFixed(2), '-i', input, '-frames:v', '1', output], { signal }); out.push({ time: Math.round(time * 10) / 10, bytes: await readFile(output) }); }
  return out;
}
// The sound of a video as the transcriber takes it: one channel, 16 kHz.
export const soundtrack = (ffmpegPath, input, output, { signal } = {}) => runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', output], { signal });

// The lines a video card asks to be spoken: what stands in quotes right after a word of speaking.
// ('He says in Korean: "같이 쓰실래요?"' → ['같이 쓰실래요?']; a quoted sign text is not a line. A sound made with the voice in quotes —
// 'then laughs softly: "하하"' — is said too, so it is a line: the transcript will hear it.)
const SAYS = /\b(?:says?|said|asks?|asked|answers?|answered|repl(?:y|ies|ied)|whispers?|shouts?|murmurs?|mutters?|calls?(?: out)?|speaks?|tells?|adds?|continues?|repeats?|repeated|goes on|mumbl(?:es?|ed|ing)|blurts?(?: out)?|snaps?|admits?|protests?|insists?|interrupts?|responds?|retorts?|stammers?|pleads?|narrat(?:es?|or)|voice-?over|laugh(?:s|ed|ing)?|chuckl(?:es?|ed|ing)|giggl(?:es?|ed|ing)|sigh(?:s|ed|ing)?|exclaim(?:s|ed|ing)?|cheer(?:s|ed|ing)?|sings?|sang|hums?|hummed)\b[^"“”\n]{0,320}["“]([^"“”\n]{1,400})["”]/gi;
export function spokenLines(prompt) { const lines = []; for (const match of String(prompt || '').matchAll(SAYS)) lines.push(match[1].trim()); return lines.filter(Boolean); }
// The same words with each line written the way the video model reads speech: the speaker marked (S1) and the
// line between <d> tags with its language. ('He says in Korean: "..."' becomes 'He (S1) says in Korean: <d>[Korean] ...</d>')
// Who says each line, as a place in `names` (the people of the card, in their order): the first of them named in the
// sentence the line is spoken in, else in the sentence before it, and so on back; with no name found, whoever spoke last.
// ('Leo leans in and asks Jihu: "..."' is Leo's line; 'Jihu looks away. He says: "..."' is Jihu's.)
export function lineSpeakers(prompt, names = []) { const text = String(prompt || ''), low = text.toLowerCase(), known = names.map(name => /^[A-Za-z][A-Za-z0-9 .'-]*$/.test(name || '') ? name.toLowerCase() : ''), out = []; let last = 0;
  for (const match of text.matchAll(SAYS)) { const end = match.index + match[0].search(/["“]/); let from = end, who = -1;
    while (who < 0 && from > 0) { const cut = Math.max(low.lastIndexOf('. ', from - 2), low.lastIndexOf('" ', from - 2), low.lastIndexOf('” ', from - 2), low.lastIndexOf('\n', from - 2)), begin = cut < 0 ? 0 : cut + 1, part = low.slice(begin, from); let at = Infinity;
      known.forEach((name, index) => { if (!name) return; const found = part.search(new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b')); if (found >= 0 && found < at) { at = found; who = index; } }); from = begin; }
    if (who < 0) who = last; out.push(who); last = who; }
  return out; }
// The same words with each line written the way the video model reads speech: the speaker marked (S1) and the
// line between <d> tags with its language. ('He says in Korean: "..."' becomes 'He (S1) says in Korean: <d>[Korean] ...</d>')
// `tags` numbers the speaker of each line in turn when more than one person speaks: (S1), (S2).
export const nativeLines = (prompt, tags = []) => { let at = 0; return String(prompt || '').replace(SAYS, (whole, line) => `(S${tags[at++] || 1}) ${whole.slice(0, whole.search(/["“]/)).trimEnd()} <d>[${lineLanguage(line)}] ${line.trim()}</d>`); };
// The language a line is spoken in, as the transcriber names it.
export const lineLanguage = text => /[가-힯ᄀ-ᇿ㄰-㆏]/.test(text) ? 'Korean' : /[぀-ヿ]/.test(text) ? 'Japanese' : /[一-鿿]/.test(text) ? 'Chinese' : /[A-Za-z]/.test(text) ? 'English' : 'Auto';
const letters = value => String(value || '').replace(/[^\p{L}\p{N}]/gu, '').length;
// How long a line takes to say, roughly, and how long its video should then be: the model starts speaking a
// little into the shot, and a video much longer than its line is filled with speech nobody wrote.
export const lineSeconds = text => { const count = letters(text); return /[가-힯぀-ヿ一-鿿]/.test(text) ? count / 3.5 : count / 13; };
// A video whose line leaves this many seconds over is one the model tends to fill with words of its own.
export const lineSlack = (prompt, seconds) => { const lines = spokenLines(prompt); return lines.length ? seconds - lines.reduce((sum, line) => sum + lineSeconds(line), 0) : 0; };

// What was heard against what was asked. `heard` null: nothing could be transcribed, so nothing is judged.
export function judgeSound({ lines = [], heard = null }) {
  if (typeof heard !== 'string') return null;
  const expected = lines.join(' '), said = heard.trim().slice(0, 600);
  if (expected) { const match = speechMatch(expected, heard); return { ok: speechMatches(expected, heard), heard: said, expected, match, ...(speechMatches(expected, heard) ? {} : { issue: letters(heard) ? 'words' : 'silent' }) }; }
  return letters(heard) > 3 ? { ok: false, heard: said, issue: 'unexpected-speech' } : { ok: true, heard: said };
}
// Of several takes, the one whose sound is closest to what was asked.
export const soundScore = sound => !sound ? 0.5 : sound.ok ? 2 : sound.issue === 'unexpected-speech' ? 1 / (1 + letters(sound.heard)) : sound.match || 0;

// The words a video model is told about speech. A model that is not told who speaks makes voices up.
export function speechRule(prompt, { voice = false, speakers = 1 } = {}) {
  if (/<d>|\bOnly [^.]{1,60} speaks\b|mouths? stays? closed/i.test(prompt)) return '';
  if (spokenLines(prompt).length && speakers > 1) { const who = Array.from({ length: speakers }, (_, index) => `(S${index + 1})`); return `Only ${who.slice(0, -1).join(', ')} and ${who[who.length - 1]} speak in this video, each only their own lines, once and exactly as written, in the order written, one after the other and never at the same time; each speaks in their own voice; while one speaks the others listen with a closed mouth; before, between and after the lines nobody says anything else. Sound: the natural sound of this place and of what moves, only these voices, no music.`; }
  if (spokenLines(prompt).length) return 'Only (S1) speaks in this video, and only the line given, once and exactly as written; before and after the line nobody speaks, and everyone else stays silent with a closed mouth. Sound: the natural sound of this place and of what moves, one voice only, no music.';
  // Words about singing, talking or narration are the person's own direction: nothing is added to them.
  const rest = String(prompt).replace(/\b(nobody|no one|no-one)\s+(speaks|talks|says anything)\b/gi, '').replace(/\bno (dialogue|speech|voices?|talking)\b/gi, '');
  if (/["“”]|\b(sing|speak|talk|say|narrat|voice|shout|whisper|laugh|scream|cry|cries|chant|rap)\w*\b|[가-힯]/i.test(rest) || voice) return '';
  return 'Nobody speaks in this video; mouths stay closed. Sound: the natural sound of this place and of what moves, no voices, no music.';
}

// How far the first moment of a video is from the picture it was given to begin on. Both are brought down to 32 by 18
// in grey and held against each other: 0 is the same picture, a few hundredths is that picture as a video shows it,
// and from about a tenth it is another view. Null when either cannot be read.
export const START_OFF = 0.06;
// Flicker: the brightness of a large part of the picture going up and straight down again from one frame to the next.
// Stills of a video do not show it. Each quarter of the picture is followed through every frame (a quarter, so that
// something moving past — a train's windows — averages out while a shimmering ground or wall does not): the mean
// second difference of its brightness. A steady video stays near 0.5; one that was seen to flicker measured 1.85.
export const FLICKER = 1.3;
export async function flickerOf(ffmpegPath, video, folder, { signal } = {}) {
  const output = join(folder, 'flicker.gray'); await runFfmpeg(ffmpegPath, ['-y', '-i', video, '-an', '-vf', 'scale=16:16:flags=area,format=gray', '-f', 'rawvideo', output], { signal });
  const bytes = await readFile(output), frames = Math.floor(bytes.length / 256); if (frames < 12) return null;
  const quarter = (frame, q) => { let sum = 0; const x0 = q % 2 * 8, y0 = (q >> 1) * 8; for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) sum += bytes[frame * 256 + (y0 + y) * 16 + x0 + x]; return sum / 64; };
  let worst = 0; for (let q = 0; q < 4; q += 1) { const row = Array.from({ length: frames }, (_, frame) => quarter(frame, q)); let sum = 0; for (let t = 2; t < frames; t += 1) sum += Math.abs(row[t] - 2 * row[t - 1] + row[t - 2]); worst = Math.max(worst, sum / (frames - 2)); }
  return Math.round(worst * 100) / 100;
}
export async function startDistance(ffmpegPath, video, picture, folder, { signal } = {}) {
  const grey = async (input, name) => { const output = join(folder, name); await runFfmpeg(ffmpegPath, ['-y', '-i', input, '-frames:v', '1', '-vf', 'scale=32:18,format=gray', '-f', 'rawvideo', output], { signal }); return readFile(output); };
  const first = await grey(video, 'first.gray'), start = await grey(picture, 'start.gray'); if (first.length < 576 || start.length < 576) return null;
  let sum = 0; for (let index = 0; index < 576; index += 1) sum += Math.abs(first[index] - start[index]); return Math.round(sum / 576 / 255 * 1000) / 1000;
}
