import { MUSIC_VIDEO_SUBTITLE_MATERIALS, MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS, createMusicVideoSubtitlePaperWash } from './music-video-subtitle-materials.js';
import { createMusicVideoLightTrailRenderer } from './music-video-subtitle-light-trails.js';
export { MUSIC_VIDEO_SUBTITLE_MATERIALS, MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS } from './music-video-subtitle-materials.js';

// One deterministic CPU rasterizer is used by the browser and native export.
// It consumes the same server-shaped RGBA glyph mask; no font re-shaping,
// random-number generator, elapsed wall clock or accumulated simulation exists.
export const MUSIC_VIDEO_SUBTITLE_EFFECT_ENGINE_VERSION = 'cpu-rgba-v1';
export const MUSIC_VIDEO_SUBTITLE_EFFECTS = Object.freeze([
  Object.freeze({ id: 'light', label: 'Light', color: '#FFE3A0' }),
  Object.freeze({ id: 'sand', label: 'Sand', color: '#D9BA83' }),
  Object.freeze({ id: 'embers', label: 'Embers', color: '#FF783D' }),
  Object.freeze({ id: 'ink', label: 'Ink', color: '#26232B' }),
  Object.freeze({ id: 'light-trails', label: 'Light trails', color: '#F6C66D' }),
]);
export const MUSIC_VIDEO_SUBTITLE_EFFECT_IDS = Object.freeze(['none', ...MUSIC_VIDEO_SUBTITLE_EFFECTS.map(effect => effect.id)]);
export const MUSIC_VIDEO_SUBTITLE_EFFECT_LIMITS = Object.freeze({ side: 4096, rasterPixels: 2097152, activePixels: 524288, particles: 4096 });
export const musicVideoSubtitleNeedsRaster = settings => Boolean(settings?.material && settings.material !== 'plain'
  || settings?.effects && (settings.effects.enter && settings.effects.enter !== 'none' || settings.effects.exit && settings.effects.exit !== 'none'));
export const musicVideoSubtitleNeedsFullFrame = settings => settings?.effects?.enter === 'light-trails' || settings?.effects?.exit === 'light-trails';
const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const smooth = (from, to, value) => { const at = clamp((value - from) / (to - from)); return at * at * (3 - 2 * at); };
const triangle = value => Math.abs((value - Math.floor(value)) * 2 - 1);
const mix = value => { let number = value >>> 0; number = Math.imul(number ^ number >>> 16, 0x7feb352d); number = Math.imul(number ^ number >>> 15, 0x846ca68b); return (number ^ number >>> 16) >>> 0; };
const unit = value => (value >>> 0) / 4294967295;
function record(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw fail(`Choose valid ${label}.`);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw fail(`Unknown ${label} option: ${key}.`);
}

export function normalizeMusicVideoSubtitleEffects(value = {}, { partial = false } = {}) {
  record(value, ['enter', 'exit', 'intensity', 'color'], 'subtitle effects');
  const result = {};
  for (const key of ['enter', 'exit']) if (!partial || own(value, key)) {
    const selected = own(value, key) ? value[key] : 'none';
    if (!MUSIC_VIDEO_SUBTITLE_EFFECT_IDS.includes(selected)) throw fail('Choose a registered subtitle effect.');
    result[key] = selected;
  }
  if (!partial || own(value, 'intensity')) {
    const intensity = own(value, 'intensity') ? value.intensity : 0.65;
    if (typeof intensity !== 'number' || !Number.isFinite(intensity) || intensity < 0 || intensity > 1) throw fail('Choose subtitle effect intensity from zero to one.');
    result.intensity = Math.round(intensity * 1000) / 1000;
  }
  if (own(value, 'color')) {
    if (typeof value.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(value.color)) throw fail('Choose a six-digit subtitle effect color.');
    result.color = value.color.toUpperCase();
  }
  return result;
}

export function musicVideoSubtitleTransitionTiming(cue) {
  const start = cue?.fadeStart ?? cue?.start, end = cue?.fadeEnd ?? cue?.end;
  const fadeIn = cue?.settings?.fadeIn ?? 0, fadeOut = cue?.settings?.fadeOut ?? 0;
  if (![start, end, fadeIn, fadeOut].every(Number.isFinite) || start < 0 || end <= start || fadeIn < 0 || fadeIn > 2 || fadeOut < 0 || fadeOut > 2) throw fail('Choose valid subtitle transition timing.');
  const total = fadeIn + fadeOut, duration = end - start, scale = total > duration ? duration / total : 1;
  return { start, end, fadeIn: fadeIn * scale, fadeOut: fadeOut * scale };
}

export function musicVideoSubtitleEffectPhase(cue, at) {
  if (!cue || !Number.isFinite(at) || at < cue.start || at >= cue.end) return { phase: 'hidden', progress: 0, effect: 'none' };
  const timing = musicVideoSubtitleTransitionTiming(cue), effects = normalizeMusicVideoSubtitleEffects(cue.settings?.effects);
  if (timing.fadeIn && at < timing.start + timing.fadeIn) return { phase: 'enter', progress: clamp((at - timing.start) / timing.fadeIn), effect: effects.enter };
  if (timing.fadeOut && at >= timing.end - timing.fadeOut) return { phase: 'exit', progress: clamp((at - timing.end + timing.fadeOut) / timing.fadeOut), effect: effects.exit };
  return { phase: 'hold', progress: 1, effect: 'none' };
}

export function musicVideoSubtitleEffectPadding({ fontSize } = {}) {
  if (typeof fontSize !== 'number' || !Number.isFinite(fontSize) || fontSize <= 0 || fontSize > 2048) throw fail('Choose a readable effect font size.');
  return Math.max(12, Math.ceil(fontSize * 2.5));
}

function seedNumber(value) {
  if (Number.isInteger(value) && value >= 0 && value <= 4294967295) return value >>> 0;
  if (typeof value !== 'string' || value.length > 2048) throw fail('Choose a bounded deterministic subtitle seed.');
  let result = 2166136261;
  for (let at = 0; at < value.length; at++) result = Math.imul(result ^ value.charCodeAt(at), 16777619);
  return result >>> 0;
}
const rgba = value => value instanceof Uint8Array || value instanceof Uint8ClampedArray;

export function prepareMusicVideoSubtitleEffectMask({ width, height, data, textBox, seed, signature } = {}) {
  const limits = MUSIC_VIDEO_SUBTITLE_EFFECT_LIMITS;
  if (![width, height].every(value => Number.isInteger(value) && value >= 1 && value <= limits.side) || width * height > limits.rasterPixels || !rgba(data) || data.length !== width * height * 4) throw fail('The subtitle effect mask exceeds its bounded RGBA canvas.');
  const source = new Uint8ClampedArray(data), pixels = [];
  let left = width, right = -1, top = height, bottom = -1;
  for (let at = 0; at < width * height; at++) if (source[at * 4 + 3]) {
    pixels.push(at); const x = at % width, y = Math.floor(at / width);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    if (pixels.length > limits.activePixels) throw fail('The subtitle glyph mask has too many active pixels. Reduce its size or text length.');
  }
  if (textBox === undefined) textBox = pixels.length ? { left, top, width: right - left + 1, height: bottom - top + 1 } : { left: 0, top: 0, width, height };
  record(textBox, ['left', 'top', 'width', 'height'], 'subtitle text box');
  if (!['left', 'top', 'width', 'height'].every(key => Number.isInteger(textBox[key])) || textBox.left < 0 || textBox.top < 0 || textBox.width < 1 || textBox.height < 1 || textBox.left + textBox.width > width || textBox.top + textBox.height > height) throw fail('The subtitle text box must be inside its mask.');
  const count = Math.min(limits.particles, Math.ceil(pixels.length / 5)), particles = new Uint32Array(count);
  for (let index = 0; index < count; index++) particles[index] = pixels[Math.floor(index * pixels.length / count)];
  return { engineVersion: MUSIC_VIDEO_SUBTITLE_EFFECT_ENGINE_VERSION, width, height, data: source, textBox: { ...textBox },
    bounds: pixels.length ? { left, right, top, bottom } : null, pixels: Uint32Array.from(pixels), particles, seed: seedNumber(seed ?? signature ?? 0) };
}

function blend(data, at, red, green, blue, alpha) {
  alpha = Math.round(clamp(alpha, 0, 255)); if (!alpha) return;
  const prior = data[at + 3], inverse = 255 - alpha, next = alpha + Math.round(prior * inverse / 255);
  data[at] = Math.round((red * alpha + data[at] * prior * inverse / 255) / next);
  data[at + 1] = Math.round((green * alpha + data[at + 1] * prior * inverse / 255) / next);
  data[at + 2] = Math.round((blue * alpha + data[at + 2] * prior * inverse / 255) / next);
  data[at + 3] = next;
}
function disc(data, width, height, x, y, radius, color, alpha, soft = true) {
  const radius2 = radius * radius;
  for (let py = Math.max(0, Math.floor(y - radius)); py <= Math.min(height - 1, Math.ceil(y + radius)); py++) for (let px = Math.max(0, Math.floor(x - radius)); px <= Math.min(width - 1, Math.ceil(x + radius)); px++) {
    const distance = (px + 0.5 - x) ** 2 + (py + 0.5 - y) ** 2;
    if (distance < radius2) blend(data, (py * width + px) * 4, ...color, alpha * (soft ? (1 - distance / radius2) ** 2 : 1));
  }
}

function renderLocalMusicVideoSubtitleEffectFrame({ mask, cue, at, settings, output } = {}) {
  if (!mask || mask.engineVersion !== MUSIC_VIDEO_SUBTITLE_EFFECT_ENGINE_VERSION || !rgba(mask.data) || !(mask.pixels instanceof Uint32Array) || !(mask.particles instanceof Uint32Array)) throw fail('Prepare a bounded subtitle mask before rendering.');
  const { width, height, data: source, textBox } = mask;
  if (output !== undefined && (!rgba(output) || output.length !== source.length || output.buffer === source.buffer)) throw fail('Choose a separate RGBA output buffer of the mask size.');
  const data = output ?? new Uint8ClampedArray(source.length); data.fill(0);
  const selected = settings ?? cue?.settings ?? {}, phase = musicVideoSubtitleEffectPhase(cue ? { ...cue, settings: selected } : cue, at), result = { width, height, data };
  if (phase.phase === 'hidden') return result;
  const effects = normalizeMusicVideoSubtitleEffects(selected.effects);
  if (phase.phase === 'hold') { data.set(source); return result; }
  const settle = phase.phase === 'enter' ? phase.progress : 1 - phase.progress;
  if (phase.effect === 'none' || effects.intensity === 0) {
    for (const pixel of mask.pixels) { const offset = pixel * 4, alpha = Math.round(source[offset + 3] * settle); if (!alpha) continue; data[offset] = source[offset]; data[offset + 1] = source[offset + 1]; data[offset + 2] = source[offset + 2]; data[offset + 3] = alpha; }
    return result;
  }
  // The final part of an entrance (and first part of an exit) is already the
  // exact glyph, rather than an approximation made from sparse particles.
  if (settle >= 0.82) { data.set(source); return result; }
  const progress = settle / 0.82, movement = 1 - progress, intensity = effects.intensity;
  const colorHex = effects.color || MUSIC_VIDEO_SUBTITLE_EFFECTS.find(effect => effect.id === phase.effect).color;
  const color = [1, 3, 5].map(offset => Number.parseInt(colorHex.slice(offset, offset + 2), 16));
  const reveal = smooth(0.12, 1, progress), entering = phase.phase === 'enter';
  // Grain, a burning front, and wicking blot patches have different spatial
  // structures. They are not merely recolored copies of the same particles.
  for (const pixel of mask.pixels) {
    const offset = pixel * 4, x = pixel % width, y = Math.floor(pixel / width), random = unit(mix(pixel ^ mask.seed));
    let alpha = smooth(0.4, 1, progress), tint = 0;
    if (phase.effect === 'sand') alpha = smooth(random * 0.8, random * 0.8 + 0.2, reveal);
    if (phase.effect === 'embers') {
      const threshold = clamp((x - textBox.left) / textBox.width) * 0.6 + random * 0.2;
      alpha = smooth(threshold, threshold + 0.2, reveal); tint = clamp(1 - Math.abs(reveal - threshold - 0.1) * 12) * movement;
    }
    if (phase.effect === 'ink') {
      const patch = unit(mix(Math.floor(x / 5) ^ Math.imul(Math.floor(y / 5), 65537) ^ mask.seed));
      const threshold = patch * 0.55 + clamp((y - textBox.top) / textBox.height) * 0.25;
      alpha = smooth(threshold, threshold + 0.2, reveal); tint = movement * 0.75;
    }
    const opacity = Math.round(source[offset + 3] * alpha); if (!opacity) continue;
    data[offset] = Math.round(source[offset] * (1 - tint) + color[0] * tint);
    data[offset + 1] = Math.round(source[offset + 1] * (1 - tint) + color[1] * tint);
    data[offset + 2] = Math.round(source[offset + 2] * (1 - tint) + color[2] * tint);
    data[offset + 3] = opacity;
  }
  const paddingX = Math.max(0, Math.min(textBox.left, width - textBox.left - textBox.width) - 8) * 0.8;
  const paddingY = Math.max(0, Math.min(textBox.top, height - textBox.top - textBox.height) - 8) * 0.8;
  const life = entering ? smooth(0, 0.12, phase.progress) : 1 - smooth(0.75, 1, phase.progress);
  const strength = life * (1 - smooth(0.65, 1, progress));
  const particleCount = Math.ceil(mask.particles.length * (0.3 + intensity * 0.7));
  for (let index = 0; index < particleCount; index++) {
    const pixel = mask.particles[Math.floor(index * mask.particles.length / particleCount)], tx = pixel % width + 0.5, ty = Math.floor(pixel / width) + 0.5;
    const random = mix(pixel ^ mask.seed), a = unit(random), b = unit(mix(random)), c = unit(mix(random ^ 0x9e3779b9));
    const scale = 0.2 + intensity * 0.8, drift = movement * scale;
    let x = tx, y = ty, radius = 1;
    if (phase.effect === 'light') {
      x += (a * 2 - 1) * paddingX * drift + (triangle(progress * 2 + c) - 0.5) * paddingX * movement * 0.3;
      y += (b * 2 - 1) * paddingY * drift; radius = 1.4 + b * 2.4;
      disc(data, width, height, x, y, radius + 1.5, color, 125 * strength, true);
      disc(data, width, height, x, y, 0.8 + b * 0.6, [255, 248, 220], 235 * strength, true);
    } else if (phase.effect === 'sand') {
      x += (entering ? -(0.2 + a * 0.8) : a * 0.9) * paddingX * drift;
      y += (entering ? -b : 0.25 + b * 0.75) * paddingY * drift * movement;
      disc(data, width, height, x, y, 0.65 + b * 0.7, color, (100 + c * 145) * strength, false);
    } else if (phase.effect === 'embers') {
      x += (a * 2 - 1) * paddingX * drift * 0.6 + (triangle(progress * 3 + b) - 0.5) * paddingX * drift * 0.35;
      y += (entering ? 1 : -1) * (0.25 + b * 0.75) * paddingY * drift;
      radius = 1 + b * 1.7;
      disc(data, width, height, x, y, radius + 1, color, 150 * strength, true);
      disc(data, width, height, x, y - movement * (1 + c * 3), 0.8, [255, 218, 125], 240 * strength, false);
    } else {
      x += (a * 2 - 1) * paddingX * drift * 0.35;
      y += (entering ? -1 : 1) * b * paddingY * drift;
      radius = 1.3 + b * 3.2;
      disc(data, width, height, x, y, radius, color, 190 * strength, true);
      if (!entering) disc(data, width, height, x, y - movement * radius * 1.8, radius * 0.65, color, 125 * strength, true);
    }
  }
  return result;
}

const lightRenderers = new WeakMap(), paperWashes = new WeakMap();

export function musicVideoSubtitleEffectFrameGeometry({ mask, settings, canvas } = {}) {
  if (!mask || ![mask.width, mask.height].every(value => Number.isInteger(value) && value > 0 && value <= 4096)) throw fail('Prepare a bounded subtitle mask before rendering.');
  const fullFrame = musicVideoSubtitleNeedsFullFrame(settings);
  if (!fullFrame) return { width: mask.width, height: mask.height, fullFrame: false };
  if (!canvas || ![canvas.width, canvas.height].every(value => Number.isInteger(value) && value >= 2 && value <= 4096) || canvas.width * canvas.height > 8294400) throw Object.assign(new Error('Full-frame light trails support video canvases up to 4K.'), { statusCode: 413 });
  return { width: canvas.width, height: canvas.height, fullFrame: true };
}

function copySprite(target, width, height, source, sourceWidth, sourceHeight, left, top) {
  for (let sy = Math.max(0, -top); sy < Math.min(sourceHeight, height - top); sy++) {
    const sx = Math.max(0, -left), count = Math.min(sourceWidth - sx, width - Math.max(0, left));
    if (count > 0) target.set(source.subarray((sy * sourceWidth + sx) * 4, (sy * sourceWidth + sx + count) * 4), ((top + sy) * width + Math.max(0, left)) * 4);
  }
}
function underPaper(target, width, height, mask, left, top, opacity) {
  let paper = paperWashes.get(mask); if (!paper) { paper = createMusicVideoSubtitlePaperWash(mask); paperWashes.set(mask, paper); }
  for (let sy = Math.max(0, -top); sy < Math.min(mask.height, height - top); sy++) for (let sx = Math.max(0, -left); sx < Math.min(mask.width, width - left); sx++) {
    const at = ((top + sy) * width + left + sx) * 4, from = (sy * mask.width + sx) * 4;
    const front = target[at + 3], back = Math.round(paper[from + 3] * opacity), inverse = 255 - front, combined = front + Math.round(back * inverse / 255);
    if (!combined) continue;
    for (let channel = 0; channel < 3; channel++) target[at + channel] = Math.round((target[at + channel] * front + paper[from + channel] * back * inverse / 255) / combined);
    target[at + 3] = combined;
  }
}

export function renderMusicVideoSubtitleEffectFrame({ mask, cue, at, settings, output, canvas, placement } = {}) {
  const selected = settings ?? cue?.settings ?? {}, geometry = musicVideoSubtitleEffectFrameGeometry({ mask, settings: selected, canvas });
  const phase = musicVideoSubtitleEffectPhase(cue ? { ...cue, settings: selected } : cue, at);
  let result;
  if (!geometry.fullFrame) result = renderLocalMusicVideoSubtitleEffectFrame({ mask, cue, at, settings: selected, output });
  else {
    if (!placement || ![placement.left, placement.top].every(Number.isFinite)) throw fail('Choose a full-frame subtitle placement.');
    const left = Math.round(placement.left), top = Math.round(placement.top), data = output ?? new Uint8ClampedArray(geometry.width * geometry.height * 4);
    if (!rgba(data) || data.length !== geometry.width * geometry.height * 4 || data.buffer === mask.data.buffer) throw fail('Choose a separate full-frame RGBA output buffer.');
    data.fill(0);
    if (phase.phase !== 'hidden') {
      const effects = normalizeMusicVideoSubtitleEffects(selected.effects);
      if (phase.effect === 'light-trails' && effects.intensity > 0) {
        const key = JSON.stringify([geometry.width, geometry.height, left, top, mask.seed, effects.intensity, effects.color]);
        let cached = lightRenderers.get(mask);
        if (cached?.key !== key) {
          cached = { key, renderer: createMusicVideoLightTrailRenderer({ width: geometry.width, height: geometry.height, mask, placement: { left, top }, seed: mask.seed, intensity: effects.intensity, color: effects.color }) };
          lightRenderers.set(mask, cached);
        }
        cached.renderer.render({ phase: phase.phase, progress: phase.progress, output: data });
      } else {
        const sprite = renderLocalMusicVideoSubtitleEffectFrame({ mask, cue, at, settings: selected });
        copySprite(data, geometry.width, geometry.height, sprite.data, sprite.width, sprite.height, left, top);
      }
    }
    result = { ...geometry, data };
  }
  if (selected.material === 'ink-paper' && phase.phase !== 'hidden') {
    const opacity = phase.phase === 'enter' ? phase.progress : phase.phase === 'exit' ? 1 - phase.progress : 1;
    underPaper(result.data, result.width, result.height, mask, geometry.fullFrame ? Math.round(placement.left) : 0, geometry.fullFrame ? Math.round(placement.top) : 0, opacity);
  }
  return { ...result, fullFrame: geometry.fullFrame };
}
