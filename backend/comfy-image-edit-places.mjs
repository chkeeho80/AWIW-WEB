// The parts of a person a hand can point at in a picture: SAM 3.1 is asked for each by its word in one job, and its answers
// are cleaned into parts that do not overlap. Everything else in a picture is picked by pressing on it (a point, not a word).
import sharp from 'sharp';

export const PLACE_WORDS = Object.freeze(['person', 'hair', 'face', 'eyes', 'neck', 'hands', 'jacket', 'shirt', 'dress', 'pants', 'shoes', 'hat', 'glasses']);
/** From the smallest to the largest: where two could be meant, the smaller one is. */
export const PLACE_NAMES = Object.freeze(['glasses', 'eyes', 'hat', 'hair', 'face', 'shoes', 'bottom', 'top', 'body', 'bg']);
const LONG = 640;

const box = (map, w, h, radius, found) => {
  // A square brush, one direction after the other: `found` 1 grows what is there, 0 shrinks it.
  const pass = (from, step, line, count) => {
    const to = new Uint8Array(from.length);
    for (let row = 0; row < count; row++) {
      const start = step === 1 ? row * w : row; let last = -Infinity;
      for (let i = 0; i < line; i++) { if (from[start + i * step] === found) last = i; to[start + i * step] = i - last <= radius ? found : 1 - found; }
      last = Infinity;
      for (let i = line - 1; i >= 0; i--) { if (from[start + i * step] === found) last = i; if (last - i <= radius) to[start + i * step] = found; }
    }
    return to;
  };
  return radius < 1 ? map : pass(pass(map, 1, w, h), w, h, w);
};
/** Touching areas of one value: how large each is, where it lies, and whether it reaches the edge of the picture. */
function areas(map, w, h, value) {
  const seen = new Uint8Array(map.length), found = [];
  for (let first = 0; first < map.length; first++) if (map[first] === value && !seen[first]) {
    const cells = [first]; seen[first] = 1; let left = w, top = h, right = 0, bottom = 0;
    for (let n = 0; n < cells.length; n++) {
      const i = cells[n], x = i % w, y = (i - x) / w;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (const next of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y ? i - w : -1, y < h - 1 ? i + w : -1]) if (next >= 0 && map[next] === value && !seen[next]) { seen[next] = 1; cells.push(next); }
    }
    found.push({ cells, left, top, right, bottom, edge: !left || !top || right === w - 1 || bottom === h - 1 });
  }
  return found;
}
/** Loose specks go, and holes inside are filled: SAM leaves the lips and brows out of a face. */
function clean(map, w, h) {
  const out = map.slice(), parts = areas(out, w, h, 1), most = Math.max(0, ...parts.map(part => part.cells.length));
  for (const part of parts) if (part.cells.length < Math.max(6, most * .06)) for (const i of part.cells) out[i] = 0;
  for (const hole of areas(out, w, h, 0)) if (!hole.edge && hole.cells.length < most * .12) for (const i of hole.cells) out[i] = 1;
  return out;
}
const without = (map, ...others) => map.map((on, i) => on && !others.some(other => other[i]) ? 1 : 0);
/** Eyes are too small to point at: each pair becomes one band across it, with room around for glasses. */
function band(map, w, h) {
  const out = new Uint8Array(map.length), eyes = areas(map, w, h, 1).sort((a, b) => a.left - b.left), done = new Set();
  for (const eye of eyes) if (!done.has(eye)) {
    const wide = eye.right - eye.left + 1, tall = eye.bottom - eye.top + 1;
    const pair = eyes.find(other => other !== eye && !done.has(other) && other.left > eye.right && other.left - eye.right < wide * 3 && Math.abs(other.top - eye.top) < Math.max(wide, tall) * 1.2);
    done.add(eye); if (pair) done.add(pair);
    const room = Math.max(3, Math.round(wide * .55)), both = pair || eye;
    for (let y = Math.max(0, Math.min(eye.top, both.top) - room); y <= Math.min(h - 1, Math.max(eye.bottom, both.bottom) + room); y++)
      out.fill(1, y * w + Math.max(0, eye.left - room), y * w + Math.min(w, both.right + room + 1));
  }
  return out;
}

/** The picture with clothes painted over in one flat green, a little past their edge, so that nothing of them is left to copy. The outline of
 * an open jacket alone brings the jacket back, so a top is covered from side to side; trousers keep their legs.
 * @param {{name:string,png:Buffer}[]} parts */
export async function coverParts(picture, parts) {
  const { width, height } = await sharp(picture).metadata(), scale = Math.min(1, LONG / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale)), over = new Uint8Array(w * h);
  for (const { name, png } of parts) {
    const map = Uint8Array.from(await sharp(png).resize(w, h, { fit: 'fill' }).removeAlpha().extractChannel(0).raw().toBuffer(), value => value > 127 ? 1 : 0);
    if (name === 'bottom') map.forEach((on, i) => { if (on) over[i] = 1; });
    else for (const { cells } of areas(map, w, h, 1)) {
      const rows = new Map();
      for (const i of cells) { const y = Math.floor(i / w), row = rows.get(y); if (row) { row[0] = Math.min(row[0], i); row[1] = Math.max(row[1], i); } else rows.set(y, [i, i]); }
      for (const [from, to] of rows.values()) over.fill(1, from, to + 1);
    }
  }
  const alpha = await sharp(Buffer.from(box(over, w, h, 5, 1).map(on => on * 255)), { raw: { width: w, height: h, channels: 1 } }).resize(width, height, { fit: 'fill', kernel: 'cubic' }).threshold(128).extractChannel(0).raw().toBuffer();
  const flat = await sharp({ create: { width, height, channels: 3, background: '#00c850' } }).joinChannel(alpha, { raw: { width, height, channels: 1 } }).png().toBuffer();
  return sharp(picture).composite([{ input: flat }]).removeAlpha().png().toBuffer();
}
/** Only these parts of the picture, on white: shown the whole person, the model takes the trousers and the shoes along with the top. */
export async function cutOutParts(picture, parts) {
  const { data, info } = await sharp(picture).flatten({ background: '#ffffff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }), { width, height, channels } = info;
  const on = new Uint8Array(width * height);
  for (const { png } of parts) (await sharp(png).resize(width, height, { fit: 'fill' }).removeAlpha().extractChannel(0).raw().toBuffer()).forEach((value, i) => { if (value > 127) on[i] = 1; });
  let left = width, top = height, right = 0, bottom = 0;
  on.forEach((shown, i) => {
    if (!shown) { data.fill(255, i * channels, (i + 1) * channels); return; }
    const x = i % width, y = Math.floor(i / width); left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  });
  if (right < left) return picture;
  const box = { left, top, width: right - left + 1, height: bottom - top + 1 }, edge = Math.round(Math.max(box.width, box.height) * .06);
  return sharp(await sharp(data, { raw: { width, height, channels } }).extract(box).png().toBuffer()).extend({ top: edge, bottom: edge, left: edge, right: edge, background: '#ffffff' }).png().toBuffer();
}

/** @param {Buffer[]} pictures one mask for each of PLACE_WORDS, in that order. @returns the parts found, as PNG masks in the picture's size. */
export async function readPlaces(pictures, { width, height }) {
  const scale = Math.min(1, LONG / Math.max(width, height)), w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const raw = {};
  for (const [n, word] of PLACE_WORDS.entries()) {
    const pixels = await sharp(pictures[n]).resize(w, h, { fit: 'fill' }).removeAlpha().extractChannel(0).raw().toBuffer();
    raw[word] = clean(Uint8Array.from(pixels, value => value > 127 ? 1 : 0), w, h);
  }
  const { person, hair, face, neck, hands, hat, glasses, shoes, pants } = raw, size = map => map.reduce((sum, on) => sum + on, 0);
  if (size(person) < w * h * .004 || !size(face) && !size(hair) && !size(raw.shirt) && !size(raw.dress)) return [];
  const eyes = band(raw.eyes, w, h), worn = raw.shirt.map((on, i) => (on || raw.jacket[i] || raw.dress[i]) && !pants[i] ? 1 : 0), reach = Math.round(LONG * .035);
  // One word for clothes finds only some of them, so they are asked for piece by piece. What shows between the two sides of an open jacket belongs to it.
  const closed = box(box(worn, w, h, reach, 1), w, h, reach, 0).map((on, i) => worn[i] || on && person[i] ? 1 : 0);
  // Threads left along the edge of the trousers and the fingers go: what is thinner than the brush does not come back.
  const rough = without(closed, hair, face, neck, hands, shoes, hat, pants), solid = box(box(rough, w, h, 2, 0), w, h, 4, 1);
  const top = clean(rough.map((on, i) => on && solid[i] ? 1 : 0), w, h), two = size(pants) >= w * h * .002;
  const parts = { glasses, eyes: size(glasses) ? new Uint8Array(w * h) : eyes, hat, hair: without(hair, hat, glasses), face: without(face, hair, eyes, glasses, hat), shoes,
    [two ? 'top' : 'body']: top, bottom: without(pants, hands, shoes), bg: person.map((on, i) => on || hair[i] || hat[i] ? 0 : 1) };
  const found = [];
  for (const name of PLACE_NAMES) if (parts[name] && size(parts[name]) >= Math.max(12, w * h * .00025))
    found.push({ name, png: await sharp(Buffer.from(parts[name].map(on => on * 255)), { raw: { width: w, height: h, channels: 1 } }).resize(width, height, { fit: 'fill', kernel: 'cubic' }).png().toBuffer() });
  return found;
}
