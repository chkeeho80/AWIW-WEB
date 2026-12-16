import { normalizeVideoColorTransform } from './comfy-video-color-transform.mjs';
import {VIDEO_EDIT_UPSCALE_DEFAULTS,normalizeVideoEditUpscale} from './edit-video-upscale.mjs';
import { normalizeSignaturePlacement } from './signature-stamp.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(400, message, 'video_edit_settings_invalid');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys, label) => {
  if (!object(value) || Object.keys(value).some(key => !keys.includes(key))) throw fail(`Invalid ${label}.`);
  return value;
};
const number = (value, fallback, min, max, label, integer = false) => {
  const result = value === undefined ? fallback : value;
  if (typeof result !== 'number' || !Number.isFinite(result) || result < min || result > max || integer && !Number.isInteger(result)) throw fail(`Choose ${label} between ${min} and ${max}.`);
  return Object.is(result, -0) ? 0 : result;
};
const bool = (value, fallback = false) => { if (value === undefined) return fallback; if (typeof value !== 'boolean') throw fail('Choose an enabled or disabled option.'); return value; };
const choice = (value, fallback, items, label) => { const result = value === undefined ? fallback : value; if (!items.includes(result)) throw fail(`Choose a supported ${label}.`); return result; };
const text = (value, fallback, maximum, label) => { const result = value === undefined ? fallback : value; if (typeof result !== 'string' || result.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(result)) throw fail(`Provide ${label} up to ${maximum} characters.`); return result; };
const color = (value, fallback) => { const result = value === undefined ? fallback : value; if (typeof result !== 'string' || !/^#[a-f0-9]{6}$/i.test(result)) throw fail('Choose a six-digit colour.'); return result.toUpperCase(); };
const font = value => { const result = text(value, 'default', 80, 'font identifier'); if (!/^[A-Za-z0-9_-]+$/.test(result)) throw fail('Choose a registered font identifier.'); return result; };
// "My signature" on a video: the same placement as a picture's stamp (anchor or x/y, width, angle, opacity, tone, halo).
const watermarkSignature = mark => {
  if (mark.signature === undefined || mark.signature === null) { if (mark.enabled && mark.type === 'signature') throw fail('Choose a saved signature for the video.'); return null; }
  try { return normalizeSignaturePlacement(mark.signature); } catch (problem) { throw fail(problem.message); }
};
const section = (value, keys, name) => value === undefined ? {} : exact(value, keys, name);

export const VIDEO_EDIT_LIMITS = Object.freeze({ uploadBytes: 2 * 1024 ** 3, chunkBytes: 1024 ** 2, imageBytes: 10 * 1024 ** 2, duration: 3600, maxSide: 4096, maxPixels: 4096 * 4096, srtCharacters: 64000, subtitleCues: 800, pendingJobs: 8 });
export const VIDEO_EDIT_DEFAULTS = Object.freeze({
  trim: { start: 0, end: null }, canvas: { width: null, height: null, fit: 'contain', background: '#000000' },
  crop: { x: 0, y: 0, width: 1, height: 1 }, letterbox: { enabled: false, size: 0.08, color: '#000000' },
  color: { brightness: 0, contrast: 1, saturation: 1, gamma: 1 }, colorTransform: null,
  title: { enabled: false, text: '', font: 'default', fontSize: 48, color: '#FFFFFF', x: 0.5, y: 0.1, backgroundOpacity: 0.5 },
  watermark: { enabled: false, type: 'text', text: '', imageSourceId: null, signature: null, width: 0.18, x: 0.95, y: 0.95, opacity: 0.75, font: 'default', fontSize: 28, color: '#FFFFFF' },
  subtitles: { enabled: false, srt: '', font: 'default', fontSize: 36, color: '#FFFFFF', margin: 0.06, outline: 2, position: null },
  audio: { muted: false, gainDb: 0, fadeIn: 0, fadeOut: 0 }, output: { format: 'mp4', quality: 'balanced', fps: null },
  upscale: VIDEO_EDIT_UPSCALE_DEFAULTS,
});

export function parseVideoEditSrt(value) {
  const source = text(value, '', VIDEO_EDIT_LIMITS.srtCharacters, 'SRT subtitles').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!source) return [];
  const time = part => { const match = /^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(part); if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) throw fail('Use SRT timestamps HH:MM:SS,mmm.'); return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000; };
  const cues = source.split(/\n[\t ]*\n/).map(block => {
    const lines = block.split('\n'); if (/^\d+$/.test(lines[0].trim())) lines.shift();
    const timing = /^\s*(\d{1,3}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{1,3}:\d{2}:\d{2}[,.]\d{3})\s*$/.exec(lines.shift() || '');
    if (!timing || !lines.length) throw fail('Each SRT cue needs a time range and subtitle text.');
    const start = time(timing[1]), end = time(timing[2]), content = lines.join('\n').trim();
    if (end <= start || end > VIDEO_EDIT_LIMITS.duration || !content || content.length > 1000 || lines.length > 8) throw fail('Use non-empty subtitle cues within one hour, with at most eight lines each.');
    return { start, end, text: content };
  });
  if (cues.length > VIDEO_EDIT_LIMITS.subtitleCues) throw fail(`Use up to ${VIDEO_EDIT_LIMITS.subtitleCues} subtitle cues.`);
  for (let index = 1; index < cues.length; index++) if (cues[index].start < cues[index - 1].start) throw fail('Put SRT cues in chronological order.');
  return cues;
}

export function normalizeVideoEditSettings(value = {}) {
  exact(value, Object.keys(VIDEO_EDIT_DEFAULTS), 'video editing settings');
  const trim = section(value.trim, ['start', 'end'], 'trim'), canvas = section(value.canvas, ['width', 'height', 'fit', 'background'], 'canvas');
  const crop = section(value.crop, ['x', 'y', 'width', 'height'], 'crop'), bars = section(value.letterbox, ['enabled', 'size', 'color'], 'letterbox');
  const grade = section(value.color, ['brightness', 'contrast', 'saturation', 'gamma'], 'colour');
  const title = section(value.title, ['enabled', 'text', 'font', 'fontSize', 'color', 'x', 'y', 'backgroundOpacity'], 'title');
  const mark = section(value.watermark, ['enabled', 'type', 'text', 'imageSourceId', 'signature', 'width', 'x', 'y', 'opacity', 'font', 'fontSize', 'color'], 'watermark');
  const subs = section(value.subtitles, ['enabled', 'srt', 'font', 'fontSize', 'color', 'margin', 'outline', 'position'], 'subtitles');
  const position = subs.position === undefined || subs.position === null ? null : exact(subs.position, ['x', 'y'], 'subtitle position');
  if (position && (position.x === undefined || position.y === undefined)) throw fail('Choose both subtitle position coordinates.');
  const audio = section(value.audio, ['muted', 'gainDb', 'fadeIn', 'fadeOut'], 'audio'), output = section(value.output, ['format', 'quality', 'fps'], 'output');
  const dimension = item => item === undefined || item === null ? null : number(item, null, 64, 4096, 'even output size', true);
  const result = {
    trim: { start: number(trim.start, 0, 0, 3599.99, 'trim start'), end: trim.end === undefined || trim.end === null ? null : number(trim.end, null, 0.01, 3600, 'trim end') },
    canvas: { width: dimension(canvas.width), height: dimension(canvas.height), fit: choice(canvas.fit, 'contain', ['contain', 'cover'], 'canvas fit'), background: color(canvas.background, '#000000') },
    crop: { x: number(crop.x, 0, 0, 0.99, 'crop left'), y: number(crop.y, 0, 0, 0.99, 'crop top'), width: number(crop.width, 1, 0.01, 1, 'crop width'), height: number(crop.height, 1, 0.01, 1, 'crop height') },
    letterbox: { enabled: bool(bars.enabled), size: number(bars.size, 0.08, 0, 0.45, 'letterbox height'), color: color(bars.color, '#000000') },
    color: { brightness: number(grade.brightness, 0, -0.5, 0.5, 'brightness'), contrast: number(grade.contrast, 1, 0.5, 2, 'contrast'), saturation: number(grade.saturation, 1, 0, 2, 'saturation'), gamma: number(grade.gamma, 1, 0.5, 2, 'gamma') },
    colorTransform: value.colorTransform === undefined || value.colorTransform === null ? null : normalizeVideoColorTransform(value.colorTransform) || null,
    title: { enabled: bool(title.enabled), text: text(title.text, '', 1000, 'title'), font: font(title.font), fontSize: number(title.fontSize, 48, 8, 256, 'title size', true), color: color(title.color, '#FFFFFF'), x: number(title.x, 0.5, 0, 1, 'title x'), y: number(title.y, 0.1, 0, 1, 'title y'), backgroundOpacity: number(title.backgroundOpacity, 0.5, 0, 1, 'title background') },
    watermark: { enabled: bool(mark.enabled), type: choice(mark.type, 'text', ['text', 'image', 'signature'], 'watermark type'), signature: watermarkSignature(mark), text: text(mark.text, '', 400, 'watermark'), imageSourceId: mark.imageSourceId === undefined || mark.imageSourceId === null ? null : text(mark.imageSourceId, '', 100, 'watermark image identifier'), width: number(mark.width, 0.18, 0.02, 1, 'watermark width'), x: number(mark.x, 0.95, 0, 1, 'watermark x'), y: number(mark.y, 0.95, 0, 1, 'watermark y'), opacity: number(mark.opacity, 0.75, 0, 1, 'watermark opacity'), font: font(mark.font), fontSize: number(mark.fontSize, 28, 8, 256, 'watermark size', true), color: color(mark.color, '#FFFFFF') },
    subtitles: { enabled: bool(subs.enabled), srt: text(subs.srt, '', VIDEO_EDIT_LIMITS.srtCharacters, 'SRT subtitles'), font: font(subs.font), fontSize: number(subs.fontSize, 36, 8, 256, 'subtitle size', true), color: color(subs.color, '#FFFFFF'), margin: number(subs.margin, 0.06, 0, 0.4, 'subtitle margin'), outline: number(subs.outline, 2, 0, 8, 'subtitle outline', true), position: position ? { x: number(position.x, 0.5, 0, 1, 'subtitle x'), y: number(position.y, 0.94, 0, 1, 'subtitle y') } : null },
    audio: { muted: bool(audio.muted), gainDb: number(audio.gainDb, 0, -60, 24, 'audio gain'), fadeIn: number(audio.fadeIn, 0, 0, 30, 'audio fade in'), fadeOut: number(audio.fadeOut, 0, 0, 30, 'audio fade out') },
    output: { format: choice(output.format, 'mp4', ['mp4', 'webm'], 'output format'), quality: choice(output.quality, 'balanced', ['balanced', 'high'], 'output quality'), fps: output.fps === undefined || output.fps === null ? null : number(output.fps, null, 1, 60, 'output FPS') },
    upscale: normalizeVideoEditUpscale(value.upscale),
  };
  if (result.trim.end !== null && result.trim.end <= result.trim.start) throw fail('The trim end must follow its start.');
  if ((result.canvas.width === null) !== (result.canvas.height === null) || result.canvas.width % 2 || result.canvas.height % 2) throw fail('Set both output dimensions to even numbers, or preserve the original size.');
  if (result.crop.x + result.crop.width > 1.000001 || result.crop.y + result.crop.height > 1.000001) throw fail('The crop must remain inside the input image.');
  parseVideoEditSrt(result.subtitles.srt);
  return result;
}

export function videoEditRange(settings, source) {
  const start = settings.trim.start, end = Math.min(settings.trim.end ?? source.duration, source.duration);
  if (!Number.isFinite(source.duration) || end <= start || start >= source.duration || end - start > VIDEO_EDIT_LIMITS.duration) throw fail('Choose a non-empty edit range within the original video.');
  return { start, end, duration: end - start };
}
