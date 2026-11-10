// Shared full-frame light-trail motion, promoted from the selected gold study.
// The material is supplied RGBA, never a replacement white subtitle or rim.
export const MUSIC_VIDEO_SUBTITLE_LIGHT_TRAILS_VERSION = 'full-frame-light-trails-v1';
const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => { const at = clamp(value); return at * at * (3 - 2 * at); };
const range = (a, b, value) => smooth((value - a) / (b - a));
const mix = value => { let number = value >>> 0; number = Math.imul(number ^ number >>> 16, 0x7feb352d); number = Math.imul(number ^ number >>> 15, 0x846ca68b); return (number ^ number >>> 16) >>> 0; };
const unit = value => (value >>> 0) / 4294967295;
const IVORY = [255, 247, 225], GOLD = [246, 198, 109], DEEP_GOLD = [195, 135, 61];
const point = (x, y) => ({ x, y });
function bezier(curve, at) {
  const a = 1 - at, aa = a * a, tt = at * at;
  return point(aa * a * curve[0].x + 3 * aa * at * curve[1].x + 3 * a * tt * curve[2].x + tt * at * curve[3].x,
    aa * a * curve[0].y + 3 * aa * at * curve[1].y + 3 * a * tt * curve[2].y + tt * at * curve[3].y);
}
function over(data, at, color, opacity) {
  const alpha = Math.round(Math.max(0, Math.min(255, opacity))); if (!alpha) return;
  const old = data[at + 3], inverse = 255 - alpha, next = alpha + Math.round(old * inverse / 255);
  for (let channel = 0; channel < 3; channel++) data[at + channel] = Math.round((color[channel] * alpha + data[at + channel] * old * inverse / 255) / next);
  data[at + 3] = next;
}
function disc(data, width, height, x, y, radius, color, alpha) {
  const r2 = radius * radius;
  for (let py = Math.max(0, Math.floor(y - radius)); py <= Math.min(height - 1, Math.ceil(y + radius)); py++) for (let px = Math.max(0, Math.floor(x - radius)); px <= Math.min(width - 1, Math.ceil(x + radius)); px++) {
    const d = (px + .5 - x) ** 2 + (py + .5 - y) ** 2;
    if (d < r2) over(data, (py * width + px) * 4, color, alpha * (1 - d / r2) ** 2);
  }
}
function segment(data, width, height, from, to, radius, color, alpha) {
  const dx = to.x - from.x, dy = to.y - from.y, length2 = dx * dx + dy * dy, r2 = radius * radius;
  for (let y = Math.max(0, Math.floor(Math.min(from.y, to.y) - radius)); y <= Math.min(height - 1, Math.ceil(Math.max(from.y, to.y) + radius)); y++) for (let x = Math.max(0, Math.floor(Math.min(from.x, to.x) - radius)); x <= Math.min(width - 1, Math.ceil(Math.max(from.x, to.x) + radius)); x++) {
    const at = length2 ? clamp(((x + .5 - from.x) * dx + (y + .5 - from.y) * dy) / length2) : 0;
    const distance = (x + .5 - from.x - at * dx) ** 2 + (y + .5 - from.y - at * dy) ** 2;
    if (distance < r2) over(data, (y * width + x) * 4, color, alpha * (1 - distance / r2) ** 2);
  }
}
function seedValue(value) {
  if (Number.isInteger(value) && value >= 0 && value <= 4294967295) return value >>> 0;
  let number = 2166136261;
  for (const char of String(value ?? 'dramatic-light-v1')) number = Math.imul(number ^ char.charCodeAt(0), 16777619);
  return number >>> 0;
}

function createLightRenderer({ width, height, mask, placement = { left: 0, top: 0 }, duration = 10, formationStart = 0, formationEnd = 4, holdEnd = 8, seed, intensity = .65, color } = {}) {
  if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 4096) || width * height > 8294400) throw Object.assign(new Error('Full-frame light trails support video canvases up to 4K.'), { statusCode: 413 });
  if (!mask || ![mask.width, mask.height].every(value => Number.isInteger(value) && value > 0) || mask.width * mask.height > 2097152 || !(mask.data instanceof Uint8Array || mask.data instanceof Uint8ClampedArray) || mask.data.length !== mask.width * mask.height * 4) throw new Error('Choose a readable RGBA glyph mask.');
  if (![duration, formationStart, formationEnd, holdEnd].every(Number.isFinite) || formationStart < 0 || formationEnd <= formationStart || holdEnd < formationEnd || duration <= holdEnd) throw new Error('Choose ordered artistic timing.');
  if (![placement.left, placement.top].every(Number.isFinite) || placement.left < -mask.width || placement.left > width + mask.width || placement.top < -mask.height || placement.top > height + mask.height) throw Object.assign(new Error('Choose a bounded subtitle placement.'), { statusCode: 400 });
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1 || color !== undefined && (typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color))) throw Object.assign(new Error('Choose valid light-trail intensity and color.'), { statusCode: 400 });
  const trailGold = color ? [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16)) : GOLD;
  const trailIvory = color ? trailGold.map(value => Math.round(value * .18 + 255 * .82)) : IVORY;
  const trailDeep = color ? trailGold.map(value => Math.round(value * .65)) : DEEP_GOLD;
  const luminosity = (.4 + intensity * .9) / .985;
  const textBox = mask.textBox || { left: 0, top: 0, width: mask.width, height: mask.height };
  if (![textBox.left, textBox.top, textBox.width, textBox.height].every(Number.isFinite) || textBox.left < 0 || textBox.top < 0 || textBox.width <= 0 || textBox.height <= 0 || textBox.left + textBox.width > mask.width || textBox.top + textBox.height > mask.height) throw new Error('Choose a text box inside the mask.');
  const source = new Uint8ClampedArray(mask.data), seedNumber = seedValue(seed);
  const offsetX = Math.round(placement.left), offsetY = Math.round(placement.top);
  // Copy even transparent pixels' RGB bytes. Holding the material is a literal
  // blit, with no blending, tinting, grain animation, outline or extra bloom.
  function copySettled(data) {
    for (let sourceY = 0; sourceY < mask.height; sourceY++) {
      const y = offsetY + sourceY; if (y < 0 || y >= height) continue;
      const sourceX = Math.max(0, -offsetX), count = Math.min(mask.width - sourceX, width - Math.max(0, offsetX));
      if (count > 0) data.set(source.subarray((sourceY * mask.width + sourceX) * 4, (sourceY * mask.width + sourceX + count) * 4), (y * width + Math.max(0, offsetX)) * 4);
    }
  }
  const pixels = [];
  let left = mask.width, right = 0, top = mask.height, bottom = 0;
  for (let at = 0; at < mask.width * mask.height; at++) if (source[at * 4 + 3]) {
    pixels.push(at); const x = at % mask.width, y = Math.floor(at / mask.width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (!pixels.length || pixels.length > 524288) throw new Error('Choose a non-empty, bounded glyph mask.');
  let tile = 5, groups;
  do {
    const buckets = new Map();
    for (const pixel of pixels) {
      const x = pixel % mask.width, y = Math.floor(pixel / mask.width), key = `${Math.floor(x / tile)},${Math.floor(y / tile)}`;
      let group = buckets.get(key); if (!group) { group = { pixels: [], x: 0, y: 0, weight: 0 }; buckets.set(key, group); }
      const alpha = source[pixel * 4 + 3]; group.pixels.push(pixel); group.x += x * alpha; group.y += y * alpha; group.weight += alpha;
    }
    groups = [...buckets.values()].map(group => ({ ...group, x: group.x / group.weight, y: group.y / group.weight }));
    if (groups.length > 900) tile++;
  } while (groups.length > 900);
  groups.sort((a, b) => a.x - b.x || a.y - b.y);
  const heroCount = Math.max(1, Math.round(Math.min(18, Math.max(6, Math.floor(groups.length / 12))) * Math.min(1, (.25 + intensity * .75) / .7375))), heroes = new Set();
  for (let index = 0; index < heroCount; index++) heroes.add(Math.round(index * (groups.length - 1) / Math.max(1, heroCount - 1)));
  const window = formationEnd - formationStart, firstArrival = formationStart + window * .29, lastArrival = formationEnd - .14;
  for (const [index, group] of groups.entries()) {
    const random = mix(seedNumber ^ Math.imul(index + 1, 198491317)), a = unit(random), b = unit(mix(random)), c = unit(mix(random ^ 0x9e3779b9));
    const normalizedX = (group.x - left) / Math.max(1, right - left), target = point(offsetX + group.x, offsetY + group.y);
    group.random = random; group.a = a; group.b = b; group.c = c; group.target = target; group.hero = heroes.has(index);
    group.depth = (group.hero ? 1.3 + b * .7 : .25 + b * .55) * (.8 + intensity * .3);
    group.arrival = firstArrival + normalizedX * (lastArrival - firstArrival) + (a - .5) * .13;
    group.arrival = Math.min(formationEnd - .06, Math.max(firstArrival - .06, group.arrival));
    const flight = group.hero ? 1.8 + c * .55 : 1.15 + c * .75;
    group.begin = Math.max(formationStart + a * .08, group.arrival - flight);
    const lane = index % 5;
    let origin, control1, control2;
    if (lane <= 1) {
      origin = point(-width * (.05 + a * .08), height * (.08 + b * .84));
      control1 = point(width * (.12 + c * .22), height * (lane ? .95 : .03));
      control2 = point(target.x - width * (.08 + b * .12), target.y + height * (lane ? .15 : -.16));
    } else if (lane === 2) {
      origin = point(width * (1.05 + a * .08), height * (.05 + b * .9));
      control1 = point(width * (.65 + c * .2), height * .02);
      control2 = point(target.x + width * .16, target.y - height * .17);
    } else if (lane === 3) {
      origin = point(width * (.08 + a * .84), -height * .1);
      control1 = point(width * (.18 + b * .6), height * .15);
      control2 = point(target.x - width * .08, target.y - height * .19);
    } else {
      origin = point(width * (.08 + a * .84), height * 1.12);
      control1 = point(width * (.2 + b * .65), height * .82);
      control2 = point(target.x + width * .11, target.y + height * .2);
    }
    group.curve = [origin, control1, control2, target];
    group.departure = holdEnd + (normalizedX * .23 + a * .12) * (duration - holdEnd);
    const exit = point(width * (.8 + c * .35), -height * (.08 + b * .08));
    if (index % 4 === 0) { exit.x = -width * .12; exit.y = height * (.08 + a * .8); }
    group.exitCurve = [target, point(target.x + width * (.05 + a * .12), target.y - height * .16), point(width * (.65 + b * .3), height * (.12 + c * .25)), exit];
    group.edge = group.pixels.filter((pixel, at) => at % 5 === 0 && (pixel % mask.width === 0 || source[(pixel - 1) * 4 + 3] < 32 || source[(pixel + 1) * 4 + 3] < 32 || source[(pixel - mask.width) * 4 + 3] < 32 || source[(pixel + mask.width) * 4 + 3] < 32));
  }

  function states(at) {
    return groups.map(group => {
      if (at < group.begin) return null;
      if (at < group.arrival) {
        const p = clamp((at - group.begin) / (group.arrival - group.begin)), travel = 1 - (1 - p) ** 2.1;
        return { group, phase: 'forming', p, travel, location: bezier(group.curve, travel), curve: group.curve,
          glyphAlpha: range(.84, .998, p), glyphScale: .72 + .28 * range(.82, .995, p), light: range(0, .12, p) * (1 - range(.84, 1, p)) };
      }
      if (at < group.departure) return { group, phase: 'settled', p: 1, travel: 1, location: group.target, glyphAlpha: 1, glyphScale: 1, light: 0 };
      const p = clamp((at - group.departure) / (duration - .035 - group.departure)), travel = p ** 1.55;
      return { group, phase: 'departing', p, travel, location: bezier(group.exitCurve, travel), curve: group.exitCurve,
        glyphAlpha: 1 - range(.015, .28, p), glyphScale: 1 - .4 * range(.08, .35, p), light: range(0, .12, p) * (1 - range(.72, 1, p)) };
    }).filter(Boolean);
  }
  function drawTrail(data, state) {
    const { group, curve, travel, light } = state; if (!curve || light <= 0) return;
    const hero = group.hero;
    // Most actual glyph grains do not add separate far-field decorations.
    // A sparse subset supports the 18 hero lights instead of becoming snow.
    if (!hero && group.a > .1 + intensity * .277) return;
    const tail = hero ? .3 + group.c * .15 : .012 + group.c * .018;
    const from = Math.max(0, travel - tail), pieces = hero ? 32 : 2, depth = group.depth;
    let previous = bezier(curve, from);
    for (let index = 1; index <= pieces; index++) {
      const ratio = index / pieces, value = from + (travel - from) * ratio, next = bezier(curve, value);
      const opacity = light * ratio ** 1.6 * (hero ? .95 : .3) * luminosity;
      if (hero) segment(data, width, height, previous, next, (2.5 + ratio * 1.6) * depth, trailDeep, 40 * opacity);
      segment(data, width, height, previous, next, (hero ? 1.0 : .45) * depth, trailGold, (hero ? 230 : 95) * opacity);
      if (hero && ratio > .38) segment(data, width, height, previous, next, .5 * depth, trailIvory, 230 * opacity);
      previous = next;
    }
    const { x, y } = state.location;
    if (hero) {
      disc(data, width, height, x, y, 8 + group.b * 7, trailGold, 52 * light * luminosity);
      disc(data, width, height, x, y, 2.2 * depth, trailGold, 175 * light * luminosity);
      disc(data, width, height, x, y, .9 * depth, trailIvory, 255 * light * luminosity);
      if (group.c > .72) segment(data, width, height, point(x - 9 * depth, y), point(x + 9 * depth, y), .55, trailIvory, 70 * light * luminosity);
    } else disc(data, width, height, x, y, .75 + depth * .5, trailGold, 155 * light * depth * luminosity);
  }
  function drawGlyph(data, state) {
    if (!state.glyphAlpha) return;
    const { group, location, glyphScale, glyphAlpha } = state;
    for (const pixel of group.pixels) {
      const x = Math.round(location.x + (pixel % mask.width - group.x) * glyphScale), y = Math.round(location.y + (Math.floor(pixel / mask.width) - group.y) * glyphScale);
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const sourceAt = pixel * 4;
      // Actual material pixels are already present in arriving fragments;
      // only departing fragments turn into luminous ivory motes.
      const restore = state.phase === 'settled' || state.phase === 'forming' ? 1 : 1 - range(0, .10, state.p);
      const brightness = Math.max(source[sourceAt], source[sourceAt + 1], source[sourceAt + 2]);
      const alpha = source[sourceAt + 3] * glyphAlpha * (brightness < 90 ? restore : 1);
      const color = [0, 1, 2].map(channel => trailIvory[channel] * (1 - restore) + source[sourceAt + channel] * restore);
      over(data, (y * width + x) * 4, color, alpha);
    }
  }
  return {
    stats: { renderer: MUSIC_VIDEO_SUBTITLE_LIGHT_TRAILS_VERSION, width, height, duration, formationStart, formationEnd, holdEnd, seed: seedNumber,
      fragmentCount: groups.length, heroCount: heroes.size, activeGlyphPixels: pixels.length, tileSize: tile,
      target: { left: offsetX + left, top: offsetY + top, right: offsetX + right, bottom: offsetY + bottom },
      sourceRect: { left: offsetX, top: offsetY, width: mask.width, height: mask.height },
      material: 'Provided RGBA gold texture; exact settled blit, no replacement fill or added rim', holdByteExact: true,
      timing: 'artistic whole-line formation; no word or phoneme synchronization', deterministic: true, sourceMaskPreserved: true },
    render(at, output) {
      const data = output ?? new Uint8ClampedArray(width * height * 4);
      if (!(data instanceof Uint8Array || data instanceof Uint8ClampedArray) || data.length !== width * height * 4 || data.buffer === source.buffer) throw Object.assign(new Error('Choose a separate full-frame RGBA output buffer.'), { statusCode: 400 });
      data.fill(0);
      if (!Number.isFinite(at) || at < formationStart || at >= duration) return data;
      if (at >= formationEnd && at <= holdEnd) { copySettled(data); return data; }
      const active = states(at);
      for (const state of active) drawTrail(data, state);
      for (const state of active) drawGlyph(data, state);
      return data;
    },
  };
}

export function createMusicVideoLightTrailRenderer(options) {
  const engine = createLightRenderer({ ...options, duration: 10, formationStart: 0, formationEnd: 4, holdEnd: 8 });
  return {
    stats: engine.stats,
    render({ phase, progress = 0, output } = {}) {
      const at = phase === 'enter' ? clamp(progress) * 4 : phase === 'exit' ? 8 + clamp(progress) * 2 : phase === 'hold' ? 6 : -1;
      return engine.render(at, output);
    },
  };
}
