// Where each person is in a picture of two, and how alike each face is to its character.
//
// The app's face comparison holds ONE face against a character; a picture with two faces gets no score at all, and
// nothing says who stands where. So a picture of two went unchecked — and the second person in it, drawn small, was
// often a stranger. Here the picture is looked at in squares down its left and its right side: each square that
// holds one face is held against the character, and the best square is where that person is. With that:
//   - each face in a picture of two has its own likeness,
//   - a face that drifted is put right in its own square (the editor works on that part alone, so the face is large),
//   - a close picture of one person is cut out of the picture of both — the same place behind them, the same clothes
//     and light — instead of being made anew somewhere else in the room.
import sharp from 'sharp';

const SIDE = 0.56;   // how much of the width one side's squares span (they overlap in the middle: people lean in)
// The squares of one side, from the top down to where heads are still found.
function squares(width, height, side) {
  const size = Math.min(Math.round(width * SIDE), height), x = side === 'left' ? 0 : width - size, last = Math.max(0, Math.min(height - size, Math.round(height * 0.55))), count = last ? 4 : 1;
  return Array.from({ length: count }, (_, index) => ({ x, y: Math.round(last * index / Math.max(1, count - 1)), width: size, height: size }));
}
export const cutBox = (buffer, box) => cut(buffer, box);
const cut = (buffer, box) => sharp(buffer).extract({ left: box.x, top: box.y, width: box.width, height: box.height }).png().toBuffer();
// The best square of each side for one character: { left: { box, score } | null, right: … }.
async function sides(buffer, size, characterId, score) {
  const rows = []; for (const side of ['left', 'right']) for (const [index, box] of squares(size.width, size.height, side).entries()) rows.push({ id: `${side}${index}`, side, box, buffer: await cut(buffer, box) });
  const found = new Map(((await score(characterId, rows.map(({ id, buffer: bytes }) => ({ id, buffer: bytes }))))?.items || []).map(item => [item.id, item])), best = { left: null, right: null };
  for (const row of rows) { const item = found.get(row.id); if (item?.status !== 'ready' || !Number.isFinite(item.score)) continue; if (!best[row.side] || item.score > best[row.side].score) best[row.side] = { box: row.box, score: item.score, ...(Number.isFinite(item.turn) ? { turn: item.turn } : {}) }; }
  return best;
}
// The two faces of a picture, each in a square of its own — only when both stand in the same side's squares (else null).
async function faceSquares(buffer, size, score, anyone) {
  let rows; try { rows = (await score(anyone, [{ id: 'all', buffer }]))?.items?.[0]?.faces; } catch { return null; }
  if (!Array.isArray(rows) || rows.length !== 2) return null;
  const [l, r] = rows.map(row => ({ cx: row[0] + row[2] / 2, cy: row[1] + row[3] / 2, h: row[3] })).sort((a, b) => a.cx - b.cx);
  if (!(r.cx < size.width * SIDE || l.cx > size.width * (1 - SIDE))) return null;
  const edge = Math.max(64, Math.round(Math.min(size.height, 3.2 * Math.max(l.h, r.h), 1.9 * (r.cx - l.cx))));
  const box = face => ({ x: Math.max(0, Math.min(size.width - edge, Math.round(face.cx - edge / 2))), y: Math.max(0, Math.min(size.height - edge, Math.round(face.cy + face.h * 0.1 - edge / 2))), width: edge, height: edge });
  return Promise.all([['left', l], ['right', r]].map(async ([side, face]) => { const at = box(face); return { id: side, side, box: at, buffer: await cut(buffer, at) }; }));
}
async function scoredSquares(rows, characterId, score) {
  const found = new Map(((await score(characterId, rows.map(({ id, buffer }) => ({ id, buffer }))))?.items || []).map(item => [item.id, item])), best = { left: null, right: null };
  for (const row of rows) { const item = found.get(row.id); if (item?.status === 'ready' && Number.isFinite(item.score)) best[row.side] = { box: row.box, score: item.score, ...(Number.isFinite(item.turn) ? { turn: item.turn } : {}) }; }
  return best;
}
// Two characters in one picture: who is on which side, where, and how alike. Null when it cannot be told.
export async function placeTwo(buffer, characterIds, score, told = null) {
  if (characterIds.length !== 2 || typeof score !== 'function') return null;
  const meta = await sharp(buffer).metadata(), size = { width: meta.width, height: meta.height }; if (!(size.width > 64 && size.height > 64)) return null;
  // Two people standing in the same half (both on the left of the picture, the gate on the right) both fall in each square of that
  // side, and a square with two faces gets no score: such a picture was never checked. There each face is found first and looked
  // at in a square of its own, the left face as the left side.
  const close = await faceSquares(buffer, size, score, characterIds[0]);
  const [one, two] = close ? await Promise.all(characterIds.map(id => scoredSquares(close, id, score))) : [await sides(buffer, size, characterIds[0], score), await sides(buffer, size, characterIds[1], score)], of = row => row ? row.score : -1;
  if (!one.left && !one.right && !two.left && !two.right) return null;
  // Who is on which side is taken from the card's own words when they say it: the faces cannot tell — a face that came out
  // as the other person's is exactly what is to be put right, and going by likeness would move each face to the wrong body.
  // Not told the sides, and the faces fit both ways about as well: both are still measured, the way they fit better is taken, and
  // it is marked unsure (left out, the picture was not checked at all). Nothing is put right on an unsure reading.
  const gap = of(one.left) + of(two.right) - of(one.right) - of(two.left), unsure = !told && Math.abs(gap) < 0.3;
  const straight = told ? told[0] === 'left' : gap >= 0, place = (best, side) => ({ side, box: best[side]?.box || squares(size.width, size.height, side)[1] || squares(size.width, size.height, side)[0], score: best[side] ? Math.round(best[side].score * 100) / 100 : null, ...(Number.isFinite(best[side]?.turn) ? { turn: best[side].turn } : {}) });
  // Told the sides, and the faces fit far better the other way round: the two came out on each other's places.
  return { size, people: [place(one, straight ? 'left' : 'right'), place(two, straight ? 'right' : 'left')], ...(told && (straight ? -gap : gap) >= 0.3 ? { swapped: true } : {}), ...(unsure ? { unsure: true } : {}) };
}
// One character somewhere in a picture (of one or of several): the square it is found in. Null when it is not found.
// With "side" known (from the picture it was cut from), that side is taken: by likeness alone, two faces that are both only
// half like their characters were taken the wrong way round (Leo's close view was cut on Minjun).
export async function placeOne(buffer, characterId, score, side = null) {
  if (typeof score !== 'function') return null;
  const meta = await sharp(buffer).metadata(), size = { width: meta.width, height: meta.height }; if (!(size.width > 64 && size.height > 64)) return null;
  const best = await sides(buffer, size, characterId, score), found = (side === 'left' || side === 'right') && best[side] ? { side, ...best[side] } : [best.left && { side: 'left', ...best.left }, best.right && { side: 'right', ...best.right }].filter(Boolean).sort((a, b) => b.score - a.score)[0];
  return found ? { size, side: found.side, box: found.box, score: Math.round(found.score * 100) / 100, ...(Number.isFinite(found.turn) ? { turn: found.turn } : {}) } : null;
}
// A selection for the picture editor: white where it may change, black elsewhere.
// A picture cut to another shape without squeezing it: null when its shape is already that one (within 2 %), else the largest
// part of that shape, centred on what draws the eye, made the given size.
export async function fitShape(buffer, width, height, known = null) {
  const meta = known ? { width: known[0] ?? known.width, height: known[1] ?? known.height } : await sharp(buffer).metadata();
  if (!(meta.width > 0 && meta.height > 0) || Math.abs(meta.width / meta.height - width / height) <= 0.02 * (width / height)) return null;
  if (!buffer) throw new Error('The picture is needed to cut it.');
  return sharp(buffer).resize({ width, height, fit: 'cover', position: sharp.strategy.attention }).png().toBuffer();
}
export const boxMask = (size, box) => sharp({ create: { width: size.width, height: size.height, channels: 3, background: '#000000' } })
  .composite([{ input: { create: { width: box.width, height: box.height, channels: 3, background: '#ffffff' } }, left: box.x, top: box.y }]).png().toBuffer();
// The part of a picture a close shot of the person in `box` shows, in the shape asked for, made as large as the card.
export async function closeOn(buffer, size, box, [width, height]) {
  const wide = Math.min(size.width, Math.round(box.width * 0.95)), tall = Math.min(size.height, Math.round(wide * height / width)), span = Math.min(wide, Math.round(tall * width / height));
  const left = Math.max(0, Math.min(size.width - span, Math.round(box.x + box.width / 2 - span / 2))), top = Math.max(0, Math.min(size.height - tall, Math.round(box.y - tall * 0.12)));
  return sharp(buffer).extract({ left, top, width: span, height: tall }).resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
}

// Which side the card's words put each of two people on: ['left', 'right'], ['right', 'left'], or null when they do not say.
// ("On the left, behind the island, Leo stands …; on the right, Jihu sits …" → Leo left, Jihu right.)
export function sidesTold(words, names) {
  const text = String(words || ''), plainName = name => /^[A-Za-z][A-Za-z0-9 .'-]*$/.test(name || ''), find = name => new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi');
  if (!names.every(plainName)) return null;
  const side = (name, other) => { let best = null, direct = null; const keep = (word, far) => { if (!best || far < best.far) best = { word: word.toLowerCase(), far }; }, clear = part => !/[.!?]/.test(part) && !find(other).test(part),
      // "Leo at screen left and Jihu …": a side joined to the name by "and", "while" or ";" belongs to the one before.
      joined = part => /\b(and|while|whereas|but)\b|;/i.test(part);
    for (const match of text.matchAll(find(name))) { const at = match.index, before = text.slice(Math.max(0, at - 90), at), after = text.slice(at + name.length, at + name.length + 45);
      const last = [...before.matchAll(/\b(left|right)\b/gi)].pop(); if (last && clear(before.slice(last.index)) && !joined(before.slice(last.index + last[0].length))) keep(last[1], before.length - last.index);
      const next = after.match(/\b(left|right)\b/i); if (next && clear(after.slice(0, next.index))) { if (next.index <= 20 && !joined(after.slice(0, next.index))) direct = direct || next[1].toLowerCase(); keep(next[1], next.index); } }
    // ("LEO IS AT SCREEN LEFT, JIHU IS AT SCREEN RIGHT": a side said right after the name is that name's, before any nearer one.)
    if (direct) return direct;
    return best?.word || null; };
  const found = [side(names[0], names[1]), side(names[1], names[0])];
  // Both on one side ("LEO AT SCREEN LEFT, near the left edge; JIHU beside him, just left of centre"): who stands nearer the middle
  // ("left of centre") is the one on the other side of the two.
  if (found[0] && found[0] === found[1]) { const inner = names.map(name => [...text.matchAll(find(name))].some(match => /\b(left|right) of (the )?(centre|center|middle)\b/i.test(text.slice(match.index, match.index + 80).split(/[.;]/)[0])));
    if (inner[0] !== inner[1]) { const outer = found[0], other = outer === 'left' ? 'right' : 'left'; return inner[0] ? [other, outer] : [outer, other]; } }
  return found[0] && found[1] && found[0] !== found[1] ? found : null;
}
