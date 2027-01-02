// Videos joined by hand: where each cut and each sound lies. The preview on the screen and the film made on the server both read it
// from here, so what is heard before is what is made.
import { captionAcross, captionBreak, captionRoom } from './caption-looks.js';

/** Sounds are brought to one loudness first (LUFS), then set as loud as asked: this much of it for a song and for a bed. */
export const HEARD_AT = -14, LEVELS = Object.freeze({ own: 100, song: 30, bed: 50 }), SEAM_SECONDS = .5;
export const CAPTIONS = Object.freeze(['none', 'bottom', 'middle', 'top']), FADE = Object.freeze({ in: .4, out: 1.5 });
/** How far down the picture captions stand: the middle of plain ones, the foot of those in a look. */
const CAPTION_AT = Object.freeze({ top: .14, middle: .5, bottom: .86 }), CAPTION_FOOT = Object.freeze({ top: .16, middle: .53, bottom: .88 });
/** How far down the words stand: where a hand put them, else at one of the three places. */
export const captionHigh = ({ captions, captionAt } = {}, plain = true) => captionAt === undefined ? (plain ? CAPTION_AT : CAPTION_FOOT)[captions] ?? (plain ? CAPTION_AT : CAPTION_FOOT).bottom : plain ? captionAt : captionAt + .02;
/** The title of a song: when it comes (seconds of the film), how long it takes to gather, stands and is there at all, and how far down. */
export const TITLED = Object.freeze({ at: .9, come: 2.2, stay: 3.3, long: 4.9, high: .33 });
/** How large the letters are in a picture of this size: plain captions, and a title, smaller where it would not fit across. */
export const plainCaptionSize = ({ width, height }) => Math.round(Math.min(width, height) * 46 / 768);
export const titleSize = (title, { width, height }) => Math.round(Math.min(Math.min(width, height) * 72 / 768, .92 * width / (captionAcross(title) + .3 * title.length)));
/** A plain caption, broken where it would not fit across. */
export const plainCaption = (text, size) => captionBreak(text.trim(), captionRoom({ look: 'plain', fontSize: plainCaptionSize(size) }, size.width));
/** How dark the picture is (0 to 1) at a moment of a film that comes out of the dark and goes back into it, as its sounds do. */
export const darkAt = (t, seconds) => Math.min(1, Math.max(0, 1 - t / FADE.in, 1 - (seconds - t) / FADE.out));
/** The words written on the cards of songs that were brought in, by card, for a film whose captions say them: with other words it is another film. '' = none. */
export function filmLyrics(board, id) {
  const { captions = CAPTIONS[0] } = board.nodes.find(node => node.id === id)?.settings || {}; if (captions === CAPTIONS[0]) return '';
  const said = board.wires.filter(wire => wire.to === id && wire.role === 'song').flatMap(wire => { const from = board.nodes.find(node => node.id === wire.from), text = from?.fileId || from?.assetId ? from.settings?.lyrics?.trim() : ''; return text ? [[wire.from, text]] : []; });
  return said.length ? JSON.stringify(said) : '';
}
export const levelOf = (settings, wire) => settings?.levels?.[wire.from] ?? LEVELS[wire.role];
/** Percent as decibels; nothing at all is silence. */
export const decibels = (percent, loud) => percent > 0 ? 20 * Math.log10(percent / 100) + (Number.isFinite(loud) ? HEARD_AT - loud : 0) : -90;

/** The cuts on one clock. `use`: the frames of each that are used, by the wire, else as its own card says. */
export function cutsOf(clips) {
  let at = 0; return clips.map(clip => { const fps = clip.fps || 24, all = clip.frames || 0, [a, b] = clip.wire.use || clip.use || [0, all], from = Math.min(a, Math.max(0, all - 1)), to = Math.min(b, all), cut = { ...clip, fps, all, a: from, b: Math.max(from, to), at, seconds: Math.max(0, to - from) / fps }; at += cut.seconds; return cut; });
}
export const lengthOf = cuts => cuts.reduce((sum, cut) => sum + cut.seconds, 0);
/** Where a sound lies: over the whole until it is moved, then from the cut it begins in, which it follows. A bed is played over and over. */
export function soundSpan({ wire, seconds = 10 }, cuts) {
  const all = lengthOf(cuts), loop = wire.role === 'bed', { put } = wire, cut = put && cuts.find(row => row.wire.from === put.id), at = put ? Math.min(Math.max(0, (cut?.at || 0) + put.off), Math.max(0, all - .5)) : 0;
  return { at, seconds: Math.max(0, Math.min(put ? put.len : loop ? all : seconds, all - at)), from: put?.from || 0, loop, whole: seconds };
}
/** The stretch of a sound that is used, in frames: the wire's own, else the one chosen on its card. */
export const heardUse = (wire, use) => wire?.use || use;
/** Where the second 0 of a cut or of a laid sound would lie on the clock of the film: what a hand changed of a line is kept in the seconds of what it is said in, and goes along with it. */
export const cutZero = cut => cut.at - cut.a / cut.fps, soundZero = (span, skip = 0) => span.at - span.from - skip;
const sameLine = (one, two) => one.card === two.card && one.nth === two.nth && (one.said || '') === (two.said || '');
/** The captions as the person left them. `heard`: the lines as they are said, on the clock of the film, each with its card and which of its
 * lines it is; `zeros`: cutZero or soundZero by card. `said`: '' for one added by hand. `waits`: not put into the chosen language yet. */
export function captionLines(heard, settings = {}, zeros = new Map(), seconds = Infinity) {
  const { captionLang: lang = '', captionRows: rows = [] } = settings || {}, all = [...heard.map(({ text, ...line }) => ({ ...line, said: text, row: rows.find(row => sameLine(row, { ...line, said: text })) })), ...rows.filter(row => !row.said && zeros.has(row.card)).map(row => ({ card: row.card, nth: row.nth, said: '', from: 0, to: 0, row }))];
  return all.filter(line => !line.row?.gone).map(({ row, ...line }) => {
    const { off, len, words = {} } = row || {}, from = off === undefined ? line.from : (zeros.get(line.card) || 0) + off, to = from + (len ?? line.to - line.from), mine = words[lang];
    return { ...line, from: Math.max(0, from), to: Math.min(seconds, to), text: mine ?? words[''] ?? (line.said || Object.values(words)[0] || ''), ...(lang && mine === undefined ? { waits: true } : {}) };
  }).filter(line => line.to > line.from && line.from < seconds).sort((a, b) => a.from - b.from);
}
/** The rows with one line changed: its words in a language, its place ({ from, to } on the clock), or taken off. */
export function captionRow(settings, line, { words, from, to, gone }, zeros = new Map()) {
  const rows = settings?.captionRows || [], was = rows.find(row => sameLine(row, line)), rest = rows.filter(row => row !== was); if (gone && !line.said) return rest;
  const next = { card: line.card, nth: line.nth, ...(line.said ? { said: line.said } : {}), ...was, ...(words ? { words: { ...was?.words, ...words } } : {}), ...(from === undefined ? {} : { off: Math.round((from - (zeros.get(line.card) || 0)) * 100) / 100, len: Math.round((to - from) * 100) / 100 }), ...(gone ? { gone: true } : {}) };
  return [...rest, next].slice(-600);
}
/** What `lines` are in the language chosen on the card, put on it; `by`: the AI that did it. */
export const captionsSaid = (settings, { lines, by }) => lines.reduce((all, { text, ...line }) => ({ ...all, captionRows: captionRow(all, line, { words: { [settings.captionLang]: text } }) }), { ...settings, ...(by ? { captionBy: by } : {}) });
/** The lines of a laid song on the clock of the film: those of which more than half is heard there. `use` is the stretch of the song. */
export function sungLines(lines, span, use, fps = 24) {
  const shift = soundZero(span, use ? use[0] / fps : 0), end = span.at + span.seconds;
  return (lines || []).map(({ from, to, text }, nth) => ({ from: from + shift, to: to + shift, text, nth })).map(row => ({ ...row, whole: row.to - row.from, from: Math.max(span.at, row.from), to: Math.min(end, row.to) }))
    .filter(row => row.to - row.from > row.whole / 2).map(({ whole: _whole, ...row }) => row);
}
/** Seconds of a sound that are used: the stretch chosen of it, or all of it. */
export const heardSeconds = ({ use, seconds, fps = 24 }) => use ? (use[1] - use[0]) / fps : seconds;
