import { CAPTION_LOOKS, CAPTION_TINTS, captionFade, captionLinger, captionLook, captionRise, captionWords, lyricRows, standingCaptions } from '../shared/caption-looks.js';
import { videoEditCaptionSrt } from '../shared/edit-video-state.js';
import { measureSong } from './director-canvas-song.mjs';
import { fail } from './app-error.mjs';

// Only this owner emits ASS syntax. Literal backslashes are separated from
// following text (as in FFmpeg's plain-text ASS encoder), and braces use
// libass literal escapes. User SRT cannot introduce styling or positioning.
const literal = value => value.replaceAll('\\', '\\\u2060').replaceAll('{', '\\{').replaceAll('}', '\\}').replaceAll('\n', '\\N');
const stamp = value => { const cs = Math.round(Math.max(0, value) * 100); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const bgr = colour => '&H' + colour.slice(5, 7) + colour.slice(3, 5) + colour.slice(1, 3) + '&';
const ms = seconds => Math.round(seconds * 1000), px = value => Math.round(value * 100) / 100;

export const captionFont = subs => captionLook(subs) === 'plain' ? subs.font : CAPTION_LOOKS[captionLook(subs)].font;

/** The layers of one caption in a look, the lowest first: [tags for all of it, its words]. `late` is how far into the caption the film begins. */
function layers(look, words, subs, late, rise) {
  const em = subs.fontSize, dark = `\\blur${px(em * .2)}\\bord${px(em * .05)}\\1c&H0&\\3c&H0&`;
  const lit = colour => `\\1c${bgr(colour)}\\3c${bgr(colour)}`;
  // From one state to another between two moments; what is over when the film begins is simply there.
  const turn = (at, long, before, after) => at + long <= late ? after : `${before}\\t(${ms(Math.max(0, at - late))},${ms(at + long - late)},${after})`;
  const each = tags => words.map(line => line.map(word => `{${tags(word)}}${literal(word.text)}`).join(' ')).join('\\N');
  const byLetter = seen => words.map(line => line.map(word => word.letters.map((letter, i) =>
    `{${turn(word.at + word.long * i / (word.letters.length + 1), rise, '\\alpha&HFF&', `\\alpha&H${seen}&`)}}${literal(letter)}`).join('')).join(' ')).join('\\N');
  if (look === 'film') return [[dark, each(({ at }) => turn(at, rise, '\\alpha&HFF&', '\\alpha&H88&'))],
    ['', each(({ at }) => turn(at, rise, `\\alpha&HFF&\\blur${px(em * .14)}`, `\\alpha&H00&\\blur${px(em * .012)}`))]];
  if (look === 'hand') return [[dark, byLetter('88')], [`\\blur${px(em * .14)}\\bord${px(em * .05)}${lit(CAPTION_TINTS.hand)}`, byLetter('50')], [`\\blur${px(em * .012)}`, byLetter('00')]];
  return [[dark + '\\alpha&H88&', words.map(line => line.map(word => literal(word.text)).join(' ')).join('\\N')],
    [`\\blur${px(em * .28)}\\bord${px(em * .1)}${lit(CAPTION_TINTS.light)}`, each(({ at }) => turn(at, rise, '\\alpha&HFF&', '\\alpha&H40&') + turn(at + rise + .15, 1.4, '', '\\alpha&HB0&'))],
    [`\\blur${px(em * .01)}`, each(({ at }) => turn(at, rise, `\\1c${bgr(CAPTION_TINTS.unlit)}\\alpha&H80&`, `\\1c${bgr(subs.color)}\\alpha&H00&`))]];
}

/** The captions of a film (or of the stretch of `duration` seconds from `start`) for libass; null when none is said there. */
export function captionDocument(said, subs, face, size, start, duration) {
  const colour = bgr(subs.color).replace('&H', '&H00').slice(0, -1), look = captionLook(subs), plain = look === 'plain', cues = standingCaptions(said, plain);
  const family = String(face.family || face.name).replace(/[\r\n,]/g, ' ');
  const place = subs.position ? `\\an2\\pos(${Math.round(subs.position.x * size.width)},${Math.round(subs.position.y * size.height)})` : '';
  const events = cues.flatMap((cue, i) => {
    const linger = plain ? 0 : captionLinger(cues, i), from = Math.max(0, cue.start - start), to = Math.min(duration, cue.end + linger - start);
    if (to <= from) return [];
    const line = (layer, tags, text) => `Dialogue: ${layer},${stamp(from)},${stamp(to)},Default,,0,0,0,,${place || tags ? `{${place}${tags}}` : ''}${text}`;
    if (plain) return [line(0, '', literal(cue.text))];
    const late = Math.max(0, start - cue.start), whole = cue.end + linger - start <= duration;
    const fade = `\\fad(${look === 'light' && !late ? 300 : 0},${whole ? ms(captionFade(linger)) : 0})`;
    return layers(look, captionWords(cue.text, cue.end - cue.start, cue.spoken), subs, late, captionRise(look, cue.spoken)).map(([tags, text], layer) => line(layer, tags + fade, text));
  });
  if (!events.length) return null;
  // Script dimensions, font size, outline and margins all use output pixels.
  // With no explicit position this matches the prior bottom-centred SRT style.
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${size.width}\nPlayResY: ${size.height}\nScaledBorderAndShadow: yes\nYCbCr Matrix: None\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,${family},${subs.fontSize * (face.assScale || 1)},${colour},${colour},&H00000000,&H00000000,0,${look === 'film' ? -1 : 0},0,0,100,100,0,0,1,${plain ? subs.outline : 0},0,2,10,10,${Math.round(subs.margin * size.height)},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join('\n')}\n`;
}

/** The files of the letters of the looks, in resources/fonts/mv-subtitles/faces. */
export const LOOK_FONT_FILES = Object.freeze({ maruburi: 'MaruBuri-SemiBold.otf', kimjungchul: 'KimjungchulScript-Regular.ttf' });

/** Captions for a song: each line of `sung` is found where it is sung in the file and says `shown` (its own words when that is empty). */
export async function songCaptions({ ffmpegPath, input, folder, sung, shown, align, hearAll, signal }) {
  const rows = lyricRows(sung), said = lyricRows(shown);
  if (!rows.length) throw fail(400, 'Write the words that are sung, one line for each caption.');
  if (said.length && said.length !== rows.length) throw fail(400, `The words to show must have as many lines as the words that are sung: ${rows.length}, not ${said.length}.`, 'song_captions_lines');
  const song = await measureSong({ ffmpegPath, input, folder, lyrics: rows.join('\n'), align, hearAll, signal });
  if (!song.lines?.length) throw fail(422, song.note || 'The lines could not be found in this sound.');
  let at = -1;
  const cues = song.lines.map(line => {
    at = rows.findIndex((row, i) => i > at && row.slice(0, 200) === line.text);
    return { start: line.from, end: Math.max(line.to, line.from + .4), text: said[at] || rows[at], sung: rows[at], ...(line.about ? { about: true } : {}) };
  });
  cues.forEach((cue, i) => { if (cues[i + 1]) cue.end = Math.min(cue.end, cues[i + 1].start); });
  const lines = cues.filter(cue => cue.end > cue.start);
  return { lines, missing: rows.length - lines.length, srt: videoEditCaptionSrt(lines), ...(song.note ? { note: song.note } : {}) };
}
