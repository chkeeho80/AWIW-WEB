// What a finished video is checked by and carried on with: its last moment as a
// picture (what the next shot starts from), a few moments side by side (what an
// AI is shown when it looks at a video), and what is said in it (written down by
// the app's own transcriber and held against the line the card asked for).
import { runFfmpeg, probeClip } from './director-canvas-join.mjs';
import { fail } from './app-error.mjs';
import { SAYS, lineLanguage } from '../shared/spoken-lines.js';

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

// One frame of a video, counted from its first.
export const frameAt = (ffmpegPath, input, output, at, { signal } = {}) => runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vf', `select=eq(n\\,${at})`, '-frames:v', '1', output], { signal });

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
// The sound of a video as the transcriber takes it: one channel, 16 kHz.
export const soundtrack = (ffmpegPath, input, output, { signal } = {}) => runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', output], { signal });

// The lines a video card asks to be spoken: what stands in quotes right after a word of speaking.
// ('He says in Korean: "같이 쓰실래요?"' → ['같이 쓰실래요?']; a quoted sign text is not a line. A sound made with the voice in quotes —
// 'then laughs softly: "하하"' — is said too, so it is a line: the transcript will hear it.)
export function spokenLines(prompt) { const lines = []; for (const match of String(prompt || '').matchAll(SAYS)) lines.push(match[1].trim()); return lines.filter(Boolean); }
// The same words with each line written the way the video model reads speech: the speaker marked (S1) and the
// line between <d> tags with its language. ('He says in Korean: "..."' becomes 'He (S1) says in Korean: <d>[Korean] ...</d>')
// `tags` numbers the speaker of each line in turn when more than one person speaks: (S1), (S2).
export const nativeLines = (prompt, tags = []) => { let at = 0; return String(prompt || '').replace(SAYS, (whole, line) => `(S${tags[at++] || 1}) ${whole.slice(0, whole.search(/["“]/)).trimEnd()} <d>[${lineLanguage(line)}] ${line.trim()}</d>`); };
const letters = value => String(value || '').replace(/[^\p{L}\p{N}]/gu, '').length;

// What was heard against what was asked. `heard` null: nothing could be transcribed, so nothing is judged.
export function judgeSound({ lines = [], heard = null }) {
  if (typeof heard !== 'string') return null;
  const expected = lines.join(' '), said = heard.trim().slice(0, 600);
  if (expected) { const match = speechMatch(expected, heard); return { ok: speechMatches(expected, heard), heard: said, expected, match, ...(speechMatches(expected, heard) ? {} : { issue: letters(heard) ? 'words' : 'silent' }) }; }
  return letters(heard) > 3 ? { ok: false, heard: said, issue: 'unexpected-speech' } : { ok: true, heard: said };
}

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

