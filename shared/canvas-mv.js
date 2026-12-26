// A video cut to a song, on a canvas of cards made by hand: which stretch of the song it is for, and the cuts that lie on that
// stretch without a gap. A cut ends where nobody is in the middle of a line. Counted in frames, so that a hundred cuts end where
// the song does. The screen and the server both read it from here; everything else is a short (canvas-short.js).

export const FPS = 24;
/** What a cut is: the singer sings it, someone dances it after a video, or the song only goes on over it. */
export const SORTS = Object.freeze(['sing', 'dance', 'scene']);
/** What a cut on a song may last, in seconds; how many there are at most; how long the part of a song is that a short video is for. */
export const SONG_CUT = Object.freeze({ least: 2, most: 15, usual: 5 }), SONG_CUTS = 60, PART = 30, WHOLE_FROM = 42;
export const MV_RATIOS = Object.freeze(['16:9', '9:16']);
const SLACK = .06, frames = seconds => Math.round(seconds * FPS), inFrames = seconds => frames(seconds) / FPS;

/** Every beat of a song: four to a bar. */
export const beatsOf = song => { const bars = song?.bars || []; return bars.flatMap((bar, at) => bars[at + 1] ? [0, 1, 2, 3].map(n => bar + (bars[at + 1] - bar) * n / 4) : [bar]); };
export const lengthOfSpan = ({ from, to }) => to - from;
/** The cuts with the second of the song each begins and ends at. */
export function timed(cuts, { from }) { let at = frames(from); return cuts.map(cut => { const begin = at; at += frames(cut.seconds); return { cut, from: begin / FPS, to: at / FPS }; }); }
/** The line that is being sung at a second, if a cut there would go through it. */
export const lineAt = (song, at) => (song?.lines || []).find(line => at > line.from + SLACK && at < line.to - SLACK);
export const linesIn = (song, from, to) => (song?.lines || []).filter(line => Math.min(line.to, to) - Math.max(line.from, from) > Math.min(.4, (line.to - line.from) / 2));
/** Where a cut may end: on the beats nobody sings a line through, and just before each line begins. */
export function freePoints(song, { from, to }) {
  const bars = song?.bars || [], beats = beatsOf(song), lines = song?.lines || [];
  const before = lines.map((line, at) => { const end = lines[at - 1]?.to ?? 0; return Math.max((end + line.from) / 2, line.from - .25); }), last = lines.at(-1);
  const all = [...beats, ...before, ...(last ? [last.to + .3] : []), ...(bars.length ? [] : Array.from({ length: Math.ceil(to - from) }, (_, at) => from + at))];
  return [...new Set(all.map(inFrames))].filter(at => at > from && at < to && !lineAt(song, at)).sort((a, b) => a - b);
}
const nearest = (points, at) => points.reduce((best, point) => best === undefined || Math.abs(point - at) < Math.abs(best - at) ? point : best, undefined);
/** The place nearest to `at` where a cut may end, no nearer to `low` and `high` than a cut is long. */
export const freeNear = (points, at, low, high) => nearest(points.filter(point => point >= low + SONG_CUT.least && point <= high - SONG_CUT.least), at);

/** The stretch a video is for: the whole song, or about half a minute of it round its fullest chorus. */
export function songSpan(song, whole) {
  const all = { from: 0, to: inFrames(song.seconds) }; if (whole || song.seconds <= WHOLE_FROM) return all;
  const loud = part => { const wave = song.wave || [], each = song.seconds / (wave.length || 1), rows = wave.slice(Math.floor(part.from / each), Math.max(1, Math.ceil(part.to / each))); return rows.reduce((sum, value) => sum + value, 0) / (rows.length || 1); };
  const parts = (song.parts || []).filter(part => /chorus|hook|refrain|후렴/i.test(part.name) && !/pre/i.test(part.name)), best = (parts.length ? parts : (song.energy || []).filter(part => part.level === 'high')).reduce((most, part) => !most || loud(part) > loud(most) + .01 ? part : most, null);
  const wish = Math.max(0, Math.min(best ? best.from : song.seconds * .4, song.seconds - PART)), points = freePoints(song, all), from = wish < 1 ? 0 : nearest(points, wish) ?? wish, to = nearest(points.filter(at => at - from > PART * .7 && at - from < PART * 1.25), from + PART);
  return { from: inFrames(from), to: to ?? Math.min(all.to, inFrames(from + PART)) };
}

/** Cuts laid on their stretch without a gap: each ends as near as can be to where it was meant to (`until`, or after its seconds), and a cut nobody sings in is not a sung one. */
export function fitCuts(rows, song, span, { dance = false } = {}) {
  const points = freePoints(song, span), length = lengthOfSpan(span), total = rows.reduce((sum, row) => sum + (Number(row.seconds) || SONG_CUT.usual), 0), known = rows.every(row => Number(row.until) > 0); let at = span.from, meant = span.from; const cuts = [];
  const wishes = rows.map(row => { meant += (Number(row.seconds) || SONG_CUT.usual) * length / total; return known ? Number(row.until) : meant; });
  // (Whoever wrote too few cuts for the stretch: the last one is written again until the song is over.)
  for (let n = 0; at < span.to - 1 / FPS && n < SONG_CUTS; n += 1) {
    const row = rows[Math.min(n, rows.length - 1)], left = span.to - at, far = Math.min(at + SONG_CUT.most, span.to - SONG_CUT.least), last = n >= rows.length - 1 && left <= SONG_CUT.most || left < SONG_CUT.least * 2, wish = wishes[n] ?? at + SONG_CUT.usual;
    const near = points.filter(point => point >= at + SONG_CUT.least && point <= far), end = last ? span.to : near.length ? nearest(near, wish) : inFrames(Math.min(far, Math.max(at + SONG_CUT.least, wish)));
    const sung = linesIn(song, at, end).length > 0, sort = row.sort === 'dance' && dance ? 'dance' : row.sort === 'sing' && sung ? 'sing' : 'scene';
    cuts.push({ ...row, ...(n >= rows.length ? { id: `${row.id}_${n}` } : {}), sort, seconds: end - at }); at = end;
  }
  return cuts.map(({ until, ...cut }) => cut);
}
/** The cuts as they are when they fill their stretch; else laid on it anew. */
export const settled = (cuts, song, span, how) => cuts.length && Math.abs(frames(lengthOfSpan(span)) - cuts.reduce((sum, cut) => sum + frames(cut.seconds), 0)) < 1 && cuts.every(cut => cut.seconds >= SONG_CUT.least - .01 && cut.seconds <= SONG_CUT.most + .01) ? cuts : cuts.length ? fitCuts(cuts, song, span, how) : [];
/** The end of a cut moved to a second of the song: the next one gives or takes what it loses. */
export function moveEnd(cuts, id, to, span) {
  const rows = timed(cuts, span), at = rows.findIndex(row => row.cut.id === id), one = rows[at], next = rows[at + 1]; if (!one || !next) return cuts;
  const low = Math.max(one.from + SONG_CUT.least, next.to - SONG_CUT.most), high = Math.min(next.to - SONG_CUT.least, one.from + SONG_CUT.most), end = inFrames(Math.min(high, Math.max(low, to)));
  return cuts.map((cut, n) => n === at ? { ...cut, seconds: end - one.from } : n === at + 1 ? { ...cut, seconds: next.to - end } : cut);
}
/** A cut taken out: the one before it (or, of the first, the one after) goes on for as long; null when that would be too long. */
export function withoutCut(cuts, id) {
  const at = cuts.findIndex(cut => cut.id === id), to = at ? at - 1 : 1; if (at < 0 || !cuts[to] || cuts[at].seconds + cuts[to].seconds > SONG_CUT.most + .01) return null;
  return cuts.map((cut, n) => n === to ? { ...cut, seconds: cut.seconds + cuts[at].seconds } : cut).filter((_, n) => n !== at);
}
/** A cut parted in two where nobody sings, as near its middle as can be; null when it is too short. */
export function partCut(cuts, id, song, span, fresh) {
  const row = timed(cuts, span).find(one => one.cut.id === id), end = row && freeNear(freePoints(song, span), (row.from + row.to) / 2, row.from, row.to); if (end === undefined || !row || cuts.length >= SONG_CUTS) return null;
  return cuts.flatMap(cut => cut.id === id ? [{ ...cut, seconds: end - row.from }, { ...cut, ...fresh, seconds: row.to - end }] : [cut]);
}

/** How long the made video of a cut is used, in frames. */
export const cutFrames = cut => frames(cut.seconds);
const ROW = 8, CARD = { '16:9': { w: 360, h: 203 }, '9:16': { w: 260, h: 462 } }, GAP = 56, FOOT = 26, BETWEEN = 90;
const WIDE = { person: 190, clothes: 200, place: 340, thing: 200, dance: 300 };
/** Where the cards stand: the song above, the cuts under it in rows of eight, the film at their end, and what they are made of at the bottom. */
export function songSpots({ cuts, ratio }, materials) {
  const { w, h } = CARD[ratio] || CARD['16:9'], step = w + GAP, down = h + FOOT + BETWEEN, spots = {}, rows = Math.ceil(cuts.length / ROW), across = Math.min(ROW, cuts.length);
  cuts.forEach((cut, at) => { spots[cut.id] = { x: at % ROW * step, y: Math.floor(at / ROW) * down, w }; });
  spots.song = { x: 0, y: -430, w: 420 }; spots.film = { x: across * step + 40, y: 0, w: Math.round(w * 1.35) }; let x = 0;
  for (const row of materials) { spots[row.id] = { x, y: rows * down + 110, w: WIDE[row.kind] }; x += WIDE[row.kind] + 70; }
  cuts.filter(cut => cut.sort === 'dance').forEach((cut, at) => { spots['d_' + cut.id] = { x: at * 260, y: rows * down + 520, w: 200 }; });
  return spots;
}
