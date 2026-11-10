// Shared, deterministic stroke materials. The actual trusted font is shaped
// once by the backend; browser and exporter consume these same RGBA bytes.
export const MUSIC_VIDEO_SUBTITLE_MATERIAL_VERSION = 'stroke-material-v1';
export const MUSIC_VIDEO_SUBTITLE_MATERIALS = Object.freeze([
  Object.freeze({ id: 'plain', label: 'Plain' }),
  Object.freeze({ id: 'gold', label: 'Champagne gold' }),
  Object.freeze({ id: 'ink-paper', label: 'Ink on paper' }),
]);
export const MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS = Object.freeze(MUSIC_VIDEO_SUBTITLE_MATERIALS.map(item => item.id));
const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const mix = value => { let number = value >>> 0; number = Math.imul(number ^ number >>> 16, 0x7feb352d); number = Math.imul(number ^ number >>> 15, 0x846ca68b); return (number ^ number >>> 16) >>> 0; };
const random = (x, y, salt = 0) => mix(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ salt) / 4294967295;
function noise(x, y, scale, salt) {
  x /= scale; y /= scale;
  const ax = Math.floor(x), ay = Math.floor(y), tx = x - ax, ty = y - ay;
  return (random(ax, ay, salt) * (1 - tx) + random(ax + 1, ay, salt) * tx) * (1 - ty)
    + (random(ax, ay + 1, salt) * (1 - tx) + random(ax + 1, ay + 1, salt) * tx) * ty;
}
function check(mask) {
  if (!mask || ![mask.width, mask.height].every(value => Number.isInteger(value) && value > 0 && value <= 4096) || mask.width * mask.height > 2097152
    || !(mask.data instanceof Uint8Array || mask.data instanceof Uint8ClampedArray) || mask.data.length !== mask.width * mask.height * 4) throw fail('Choose a bounded RGBA subtitle material mask.');
}
function gradient(at) {
  const stops = [[0, [234, 211, 159]], [.23, [162, 119, 58]], [.42, [255, 244, 210]], [.54, [239, 210, 151]], [.72, [169, 126, 64]], [1, [229, 190, 119]]];
  for (let index = 1; index < stops.length; index++) if (at <= stops[index][0]) {
    const [a, ca] = stops[index - 1], [b, cb] = stops[index], amount = clamp((at - a) / (b - a));
    return ca.map((value, channel) => value * (1 - amount) + cb[channel] * amount);
  }
  return stops.at(-1)[1];
}
function blurAlpha(source, width, height, sigma) {
  const radius = Math.ceil(sigma * 3), weights = [], temporary = new Float32Array(width * height), result = new Float32Array(width * height);
  let sum = 0;
  for (let at = -radius; at <= radius; at++) { const weight = Math.exp(-(at * at) / (2 * sigma * sigma)); weights.push(weight); sum += weight; }
  for (let at = 0; at < weights.length; at++) weights[at] /= sum;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let value = 0;
    for (let dx = -radius; dx <= radius; dx++) if (x + dx >= 0 && x + dx < width) value += source[(y * width + x + dx) * 4 + 3] * weights[dx + radius];
    temporary[y * width + x] = value;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let value = 0;
    for (let dy = -radius; dy <= radius; dy++) if (y + dy >= 0 && y + dy < height) value += temporary[(y + dy) * width + x] * weights[dy + radius];
    result[y * width + x] = value;
  }
  return result;
}

export function materializeMusicVideoSubtitleMask(mask, material = 'plain') {
  check(mask);
  if (!MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS.includes(material)) throw fail('Choose a registered subtitle material.');
  const { width, height, data: source } = mask;
  if (material === 'plain') return { ...mask, data: new Uint8ClampedArray(source) };
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (source[(y * width + x) * 4 + 3]) { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const core = new Uint8ClampedArray(source.length);
  if (right < left) return { ...mask, data: core };
  const alpha = (x, y) => x < 0 || y < 0 || x >= width || y >= height ? 0 : source[(y * width + x) * 4 + 3] / 255;
  for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
    const at = (y * width + x) * 4, coverage = source[at + 3]; if (!coverage) continue;
    const tx = x - left, ty = y - top;
    if (material === 'gold') {
      const color = gradient(ty / Math.max(1, bottom - top)), grain = (noise(tx, ty, 12, 93) - .5) * 12 + (random(tx, ty, 19) - .5) * 6;
      const edge = (alpha(x - 1, y) - alpha(x + 1, y)) * 14 + (alpha(x, y - 1) - alpha(x, y + 1)) * 23;
      for (let channel = 0; channel < 3; channel++) core[at + channel] = clamp(Math.round(color[channel] + grain + edge), 0, 255);
      core[at + 3] = coverage;
    } else {
      const load = .86 + noise(tx, ty, 14, 37) * .14, pore = random(tx, ty, 113) > .993 && coverage > 240 ? .28 : 1, grain = (noise(tx * .5, ty, 7, 11) - .5) * 8;
      core[at] = 24 + grain; core[at + 1] = 28 + grain; core[at + 2] = 33 + grain; core[at + 3] = Math.round(coverage * load * pore);
    }
  }
  const blurred = blurAlpha(core, width, height, material === 'gold' ? 1.2 : .45), halo = material === 'gold' ? [227, 188, 114] : [28, 32, 39], data = new Uint8ClampedArray(source.length);
  for (let pixel = 0; pixel < width * height; pixel++) {
    const at = pixel * 4, underneath = Math.round(blurred[pixel] * .1), foreground = core[at + 3], inverse = 255 - foreground;
    const result = foreground + Math.round(underneath * inverse / 255); if (!result) continue;
    for (let channel = 0; channel < 3; channel++) data[at + channel] = Math.round((core[at + channel] * foreground + halo[channel] * underneath * inverse / 255) / result);
    data[at + 3] = result;
  }
  return { ...mask, data };
}

export function createMusicVideoSubtitlePaperWash(mask) {
  check(mask);
  const { width, height } = mask, box = mask.textBox || { left: 0, top: 0, width, height }, result = new Uint8ClampedArray(width * height * 4);
  const centerX = box.left + box.width / 2, centerY = box.top + box.height / 2;
  const horizontal = box.width / 2 + Math.min(box.left, width - box.left - box.width) * .7;
  const vertical = box.height / 2 + Math.min(box.top, height - box.top - box.height) * .4;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const envelope = Math.exp(-(((x - centerX) / Math.max(1, horizontal)) ** 10 + ((y - centerY) / Math.max(1, vertical)) ** 4));
    const alpha = Math.round(208 * envelope); if (!alpha) continue;
    const at = (y * width + x) * 4, grain = (random(x, y, 97) - .5) * 1.6;
    result[at] = 245 + grain; result[at + 1] = 239 + grain; result[at + 2] = 222 + grain; result[at + 3] = alpha;
  }
  return result;
}
