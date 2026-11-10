import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import { normalizeMusicVideoSubtitlePlan, normalizeMusicVideoSubtitleSettings, musicVideoSubtitleStyle, musicVideoSubtitleAt } from '../src/music-video-subtitles.js';
import { MUSIC_VIDEO_SUBTITLE_EFFECT_ENGINE_VERSION, prepareMusicVideoSubtitleEffectMask, renderMusicVideoSubtitleEffectFrame, musicVideoSubtitleEffectPadding, musicVideoSubtitleNeedsRaster, musicVideoSubtitleNeedsFullFrame } from '../src/music-video-subtitle-effects.js';
import { materializeMusicVideoSubtitleMask } from '../src/music-video-subtitle-materials.js';
import { resolveMusicVideoSubtitleFont } from './music-video-subtitle-fonts.mjs';

const require = createRequire(import.meta.url);
export const MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION = `${MUSIC_VIDEO_SUBTITLE_EFFECT_ENGINE_VERSION}:pango-glyph-v2:materials-light-trails-v1`;
export const MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS = Object.freeze({ maskPixels: 2_097_152, maskSide: 4096, retainedMaskBytes: 128 * 1024 ** 2, overlayPixels: 8_294_400, frames: 60_000 });
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const hash = value => createHash('sha256').update(value).digest('hex');
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const xml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
const rgb = value => [1, 3, 5].map(offset => parseInt(value.slice(offset, offset + 2), 16));
const active = musicVideoSubtitleNeedsRaster;

async function trustedFont(face, id) {
  const trusted = await resolveMusicVideoSubtitleFont(id);
  if (face && (face.id !== id || typeof face.path !== 'string' || !path.isAbsolute(face.path) || !samePath(path.resolve(face.path), path.resolve(trusted.path))
    || face.family !== trusted.family || face.sha256 !== trusted.sha256)) throw fail('Use the registered subtitle font file.');
  return trusted;
}
function geometry(width, height) {
  if (![width, height].every(value => Number.isInteger(value) && value >= 2 && value <= 7680) || width * height > 33_177_600) throw fail('Choose subtitle effect dimensions up to 8K.');
}
function maskKey(cue, settings, width, height, fontSha256) {
  const style = musicVideoSubtitleStyle(settings, { width, height });
  // Placement, scene/cut IDs, run timing and intensity do not change glyphs.
  // The API and native exporter must compile the identical particle seed even
  // when the editor's current draft has not been persisted yet.
  return JSON.stringify({ renderer: MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION, text: cue.text, fontSha256, width, height,
    fontSize: style.fontSize, maxWidth: style.maxWidth, color: style.color, outline: style.outline, outlineColor: style.outlineColor,
    shadow: style.shadow, shadowColor: style.shadowColor, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
    ...(settings.material ? { material: settings.material } : {}) });
}
function over(target, at, color, alpha) {
  if (!alpha) return;
  const source = alpha / 255, previous = target[at + 3] / 255, result = source + previous * (1 - source);
  for (let channel = 0; channel < 3; channel++) target[at + channel] = Math.round((color[channel] * source + target[at + channel] * previous * (1 - source)) / result);
  target[at + 3] = Math.round(result * 255);
}
async function glyphMask({ cue, width, height, font }) {
  geometry(width, height);
  if (!cue || typeof cue.text !== 'string' || !cue.text.trim() || cue.text.length > 2000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(cue.text)) throw fail('Choose a non-empty lyric line up to 2000 characters.');
  const settings = normalizeMusicVideoSubtitleSettings(cue.settings), style = musicVideoSubtitleStyle(settings, { width, height }), material = settings.material || 'plain', artistic = material !== 'plain';
  const padding = musicVideoSubtitleEffectPadding({ fontSize: style.fontSize });
  const markup = `<span foreground="${artistic ? '#FFFFFF' : style.color}" letter_spacing="${Math.round(style.letterSpacing * 1024)}" line_height="${Math.round(style.fontSize * style.lineHeight * 1024)}" fallback="false">${xml(cue.text)}</span>`;
  let result;
  try {
    result = await sharp({ text: { text: markup, font: `${font.family} ${style.fontSize}`, fontfile: font.path,
      width: Math.max(1, Math.floor(style.maxWidth)), align: 'centre', wrap: 'word-char', dpi: 72, rgba: true }, limitInputPixels: MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS.maskPixels }).raw().toBuffer({ resolveWithObject: true });
  } catch { throw fail('This subtitle effect mask could not be rendered. Try shorter lyrics or a smaller subtitle size.', 422); }
  const ink = result.info, spriteWidth = ink.width + padding * 2, spriteHeight = ink.height + padding * 2;
  if (ink.channels !== 4 || spriteWidth > MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS.maskSide || spriteHeight > MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS.maskSide
    || spriteWidth * spriteHeight > MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS.maskPixels) throw fail('This experimental effect mask is too large. Use shorter lyrics or a smaller subtitle size.', 413);
  const pixels = spriteWidth * spriteHeight, fill = new Uint8Array(pixels), stroke = new Uint8Array(pixels), data = new Uint8ClampedArray(pixels * 4);
  const radius = artistic ? 0 : Math.ceil(style.outline), offsets = [];
  if (!artistic) for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    const coverage = Math.min(1, Math.max(0, style.outline + 1 - Math.hypot(dx, dy)));
    if (coverage) offsets.push({ dx, dy, coverage });
  }
  for (let y = 0; y < ink.height; y++) for (let x = 0; x < ink.width; x++) {
    const alpha = result.data[(y * ink.width + x) * 4 + 3]; if (!alpha) continue;
    const sx = x + padding, sy = y + padding; fill[sy * spriteWidth + sx] = alpha;
    for (const offset of offsets) {
      const index = (sy + offset.dy) * spriteWidth + sx + offset.dx;
      stroke[index] = Math.max(stroke[index], Math.round(alpha * offset.coverage));
    }
  }
  const shadow = artistic ? 0 : Math.round(style.shadow), shadowColor = rgb(style.shadowColor), outlineColor = rgb(style.outlineColor), fillColor = artistic ? [255, 255, 255] : rgb(style.color);
  if (shadow) for (let y = 0; y < spriteHeight - shadow; y++) for (let x = 0; x < spriteWidth - shadow; x++) over(data, ((y + shadow) * spriteWidth + x + shadow) * 4, shadowColor, stroke[y * spriteWidth + x]);
  for (let index = 0; index < pixels; index++) { over(data, index * 4, outlineColor, stroke[index]); over(data, index * 4, fillColor, fill[index]); }
  const resultMask = { width: spriteWidth, height: spriteHeight, data, textBox: { left: padding, top: padding, width: ink.width, height: ink.height } };
  const colored = artistic ? materializeMusicVideoSubtitleMask(resultMask, material) : resultMask;
  return { ...colored, signature: createHash('sha256').update(maskKey(cue, settings, width, height, font.sha256)).update(colored.data).digest('hex') };
}

export async function createMusicVideoSubtitleEffectMask({ cue, width, height, font }) {
  const settings = normalizeMusicVideoSubtitleSettings(cue?.settings), face = await trustedFont(font, settings.fontId);
  return glyphMask({ cue, width, height, font: face });
}
function placement(mask, settings, width, height) {
  const style = musicVideoSubtitleStyle(settings, { width, height });
  return { left: Math.round(style.position.x - mask.textBox.width / 2 - mask.textBox.left),
    top: Math.round(style.position.y - (style.anchor === 'bottom' ? mask.textBox.height : style.anchor === 'center' ? mask.textBox.height / 2 : 0) - mask.textBox.top) };
}
function composite(target, width, height, sprite, left, top) {
  const fromX = Math.max(0, left), fromY = Math.max(0, top), toX = Math.min(width, left + sprite.width), toY = Math.min(height, top + sprite.height);
  for (let y = fromY; y < toY; y++) {
    const start = ((y - top) * sprite.width + fromX - left) * 4, length = (toX - fromX) * 4;
    if (length > 0) target.set(sprite.data.subarray(start, start + length), (y * width + fromX) * 4);
  }
}

export async function prepareMusicVideoSubtitleEffectOverlay({ plan: input, width, height, fps, duration, scratchDirectory, fonts,
  ffmpegPath = require('ffmpeg-static'), signal, spawnProcess = spawn, onProgress = () => {}, processTimeoutMs = 600_000 }) {
  const plan = normalizeMusicVideoSubtitlePlan(input);
  const cues = plan.cues.map(cue => ({ ...cue, settings: plan.version === 2 ? cue.settings : normalizeMusicVideoSubtitleSettings(plan.settings) })).filter(cue => cue.settings.mode === 'burn' && active(cue.settings));
  if (!cues.length) return null;
  geometry(width, height);
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 1 || fps > 120 || typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 86400) throw fail('Choose a valid effect frame rate and duration.');
  const frameCount = Math.ceil(duration * fps - 1e-8);
  if (frameCount > MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS.frames) throw fail('This experimental effect export exceeds 60000 frames. Use a shorter video.', 413);
  if (typeof scratchDirectory !== 'string' || !path.isAbsolute(scratchDirectory) || typeof ffmpegPath !== 'string' || !path.isAbsolute(ffmpegPath)
    || !Number.isFinite(processTimeoutMs) || processTimeoutMs < 100 || processTimeoutMs > 600_000 || typeof spawnProcess !== 'function') throw fail('Use the application subtitle effect renderer.');
  signal?.throwIfAborted();
  const scratchStat = await fs.lstat(scratchDirectory), scratch = await fs.realpath(scratchDirectory);
  if (!scratchStat.isDirectory() || scratchStat.isSymbolicLink() || !samePath(scratch, path.resolve(scratchDirectory))) throw fail('Use a private subtitle effect scratch folder.');
  if (!Array.isArray(fonts) || fonts.length > 4) throw fail('Use the registered subtitle fonts.');
  const faces = new Map();
  for (const face of fonts) { if (faces.has(face?.id)) throw fail('Choose each registered subtitle font once.'); faces.set(face?.id, face); }
  const verified = new Map();
  for (const id of [...new Set(cues.map(cue => cue.settings.fontId))].sort()) {
    if (!faces.has(id)) throw fail('The registered effect font is unavailable.');
    verified.set(id, await trustedFont(faces.get(id), id));
  }
  const masks = new Map(), events = []; let retainedBytes = 0;
  let left = width, top = height, right = 0, bottom = 0;
  for (const cue of cues) {
    signal?.throwIfAborted();
    const face = verified.get(cue.settings.fontId), key = maskKey(cue, cue.settings, width, height, face.sha256);
    let mask = masks.get(key);
    if (!mask) {
      const image = await glyphMask({ cue, width, height, font: face });
      retainedBytes += image.data.byteLength * (cue.settings.material === 'ink-paper' ? 4 : musicVideoSubtitleNeedsFullFrame(cue.settings) ? 3 : 2);
      if (retainedBytes > MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS.retainedMaskBytes) throw fail('This effect export contains too many large subtitle masks. Use a shorter video or smaller subtitles.', 413);
      mask = prepareMusicVideoSubtitleEffectMask(image); masks.set(key, mask);
    }
    const point = placement(mask, cue.settings, width, height);
    const fullFrame = musicVideoSubtitleNeedsFullFrame(cue.settings);
    if (fullFrame) { left = 0; top = 0; right = width; bottom = height; }
    else {
      left = Math.min(left, Math.max(0, point.left)); top = Math.min(top, Math.max(0, point.top));
      right = Math.max(right, Math.min(width, point.left + mask.width)); bottom = Math.max(bottom, Math.min(height, point.top + mask.height));
    }
    events.push({ ...cue, mask, point, fullFrame });
  }
  // Native YUV420 overlays align chroma at two-pixel boundaries. Expand the
  // transparent ROI rather than rounding individual glyph positions, so the
  // browser and native exporter keep the same exact caption coordinates.
  left = Math.floor(left / 2) * 2; top = Math.floor(top / 2) * 2;
  right = Math.min(width, Math.ceil(right / 2) * 2); bottom = Math.min(height, Math.ceil(bottom / 2) * 2);
  const overlayWidth = right - left, overlayHeight = bottom - top;
  if (overlayWidth < 1 || overlayHeight < 1 || overlayWidth * overlayHeight > MUSIC_VIDEO_SUBTITLE_EFFECT_RENDER_LIMITS.overlayPixels) throw fail('The subtitle effect area exceeds the experimental 4K pixel budget.', 413);
  const overlayPath = path.join(scratch, 'music-video-subtitle-effects.mov');
  try { await fs.lstat(overlayPath); throw fail('This subtitle effect output already exists.', 409); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const args = ['-hide_banner', '-v', 'error', '-nostdin', '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', `${overlayWidth}x${overlayHeight}`,
    '-framerate', String(fps), '-i', 'pipe:0', '-an', '-c:v', 'qtrle', '-pix_fmt', 'argb', '-threads', '2', '-n', overlayPath];
  const child = spawnProcess(ffmpegPath, args, { shell: false, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let stderr = '', processError, exitCode, timeout;
  const completed = new Promise(resolve => { child.once('error', error => { processError = error; }); child.once('close', code => { exitCode = code; resolve(); }); });
  child.stderr.on('data', value => { stderr = (stderr + value.toString('utf8')).slice(-16_384); });
  child.stdin.on('error', error => { processError ||= error; });
  const abort = () => child.kill('SIGKILL');
  signal?.addEventListener('abort', abort, { once: true });
  timeout = setTimeout(() => { processError = fail('Subtitle effect encoding timed out.', 504); abort(); }, processTimeoutMs);
  const frame = new Uint8ClampedArray(overlayWidth * overlayHeight * 4); let output;
  try {
    for (let index = 0; index < frameCount; index++) {
      signal?.throwIfAborted(); if (processError) throw processError;
      frame.fill(0);
      const at = index / fps, event = musicVideoSubtitleAt(events, at);
      if (event) {
        if (event.fullFrame) renderMusicVideoSubtitleEffectFrame({ mask: event.mask, cue: event, at, output: frame, canvas: { width, height }, placement: event.point });
        else {
          if (output?.length !== event.mask.data.length) output = new Uint8ClampedArray(event.mask.data.length);
          const sprite = renderMusicVideoSubtitleEffectFrame({ mask: event.mask, cue: event, at, output });
          composite(frame, overlayWidth, overlayHeight, sprite, event.point.left - left, event.point.top - top);
        }
      }
      // Await the write callback: reusing a mutable frame while a queued write
      // still references it produces duplicated/corrupted overlay frames.
      await new Promise((resolve, reject) => child.stdin.write(Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength), error => error ? reject(error) : resolve()));
      if (index % Math.max(1, Math.round(fps)) === 0 || index === frameCount - 1) await onProgress({ stage: 'rendering-subtitle-effects', frame: index + 1, frames: frameCount });
    }
    child.stdin.end(); await completed;
    signal?.throwIfAborted();
    if (processError || exitCode !== 0) throw processError || fail('Subtitle effect encoding failed. ' + stderr.trim().slice(-1600), 422);
  } catch (error) {
    abort(); child.stdin.destroy(); await completed;
    signal?.throwIfAborted(); throw processError?.statusCode ? processError : error;
  } finally { clearTimeout(timeout); signal?.removeEventListener('abort', abort); }
  const info = await fs.lstat(overlayPath);
  if (!info.isFile() || info.isSymbolicLink() || !info.size) throw fail('The subtitle effect overlay could not be verified.', 422);
  const fontHashes = [...verified.values()].map(({ id, sha256 }) => ({ id, sha256 }));
  return { overlayPath, left, top, width: overlayWidth, height: overlayHeight, frameCount, fonts: fontHashes,
    cueDigest: hash(JSON.stringify({ rendererVersion: MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION, plan, width, height, fps, duration, fonts: fontHashes })), rendererVersion: MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION };
}
