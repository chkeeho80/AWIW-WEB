import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeMusicVideoSubtitlePlan, musicVideoSubtitleStyle, musicVideoSubtitleFadeTiming } from '../src/music-video-subtitles.js';
import { musicVideoSubtitleNeedsRaster } from '../src/music-video-subtitle-effects.js';
import { escapeVideoFilterPath, readVideoEditFontInfo } from './edit-video-media.mjs';

const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const literal = value => value.replaceAll('\\', '\\\u2060').replaceAll('{', '\\{').replaceAll('}', '\\}').replaceAll('\n', '\\N');
const colour = value => `&H00${value.slice(5, 7)}${value.slice(3, 5)}${value.slice(1, 3)}`;
const stamp = cs => `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;

function enabledCues(plan) {
  if (plan.version === 1 && plan.settings.mode !== 'burn') return [];
  return plan.cues.map(cue => ({ ...cue, settings: plan.version === 2 ? cue.settings : plan.settings }))
    // Materials and motion use the shared RGBA raster route. Rendering the
    // same cue with ASS as well would put a second plain white caption on top.
    .filter(cue => !musicVideoSubtitleNeedsRaster(cue.settings));
}
function fontMap(font, fonts) {
  const values = fonts === undefined ? font ? [font] : [] : fonts;
  if (!Array.isArray(values) || values.length > 4) throw fail('Choose the registered subtitle fonts.');
  const result = new Map();
  for (const face of values) {
    if (!face || !['pretendard', 'maruburi', 'suite', 'kimjungchul'].includes(face.id) || result.has(face.id) || typeof face.family !== 'string' || !face.family.trim() || face.family.length > 80 || /[\x00-\x1f\x7f,='\\]/.test(face.family)) throw fail('The registered subtitle font is unavailable.');
    const assScale = face.assScale ?? 1;
    if (typeof assScale !== 'number' || !Number.isFinite(assScale) || assScale < 0.5 || assScale > 3) throw fail('The registered subtitle font metrics are invalid.');
    result.set(face.id, { ...face, assScale });
  }
  return result;
}

function fadeTag(cue, from, to) {
  const fade = musicVideoSubtitleFadeTiming(cue);
  if (!fade.fadeIn && !fade.fadeOut) return '';
  const begin = from / 100, end = to / 100, length = Math.round((end - begin) * 1000);
  const alpha = at => Math.round(255 * (1 - Math.max(0, Math.min(1, fade.fadeIn ? (at - fade.start) / fade.fadeIn : 1, fade.fadeOut ? (fade.end - at) / fade.fadeOut : 1))));
  const inEnd = fade.start + fade.fadeIn, outStart = fade.end - fade.fadeOut;
  const peak = end <= inEnd ? alpha(end) : begin >= outStart ? alpha(begin) : 0;
  const relative = at => Math.max(0, Math.min(length, Math.round((at - begin) * 1000)));
  // ASS's seven-argument fade supports a clipped ramp's initial/final alpha.
  // Using the visible run, not the cut, avoids a fresh fade at every scene.
  // https://aegisub.org/docs/latest/ass_tags/#fade-complex
  return `\\fade(${alpha(begin)},${peak},${alpha(end)},${relative(fade.start)},${relative(inEnd)},${relative(outStart)},${relative(fade.end)})`;
}

// Faces are trusted registry results, never API-supplied family names/paths.
export function musicVideoSubtitleAss({ plan: input, width, height, font, fonts }) {
  const plan = normalizeMusicVideoSubtitlePlan(input);
  const cues = enabledCues(plan);
  if (!cues.length) return null;
  const faces = fontMap(font, fonts), styles = new Map();
  const events = cues.flatMap(cue => {
    const from = Math.round(cue.start * 100), to = Math.round(cue.end * 100);
    if (to <= from) return [];
    const face = faces.get(cue.settings.fontId);
    if (!face) throw fail('The registered subtitle font is unavailable.');
    const style = musicVideoSubtitleStyle(cue.settings, { width, height });
    const key = JSON.stringify([face.id, cue.settings.preset, cue.settings.fontSize, cue.settings.position, cue.settings.placement]);
    if (!styles.has(key)) {
      const name = styles.size ? `Lyrics${styles.size + 1}` : 'Lyrics', margin = Math.round((width - style.maxWidth) / 2), primary = colour(style.color);
      const record = `Style: ${name},${face.family},${Math.round(style.fontSize * face.assScale * 1000) / 1000},${primary},${primary},${colour(style.outlineColor)},${colour(style.shadowColor)},0,0,0,0,100,100,${style.letterSpacing},0,1,${style.outline},${style.shadow},${style.alignment},${margin},${margin},0,1`;
      styles.set(key, { name, record });
    }
    const position = `{\\an${style.alignment}\\pos(${style.position.x},${style.position.y})${fadeTag(cue, from, to)}}`;
    return [`Dialogue: 0,${stamp(from)},${stamp(to)},${styles.get(key).name},,0,0,0,,${position}${literal(cue.text)}`];
  });
  if (!events.length) return null;
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${width}\nPlayResY: ${height}\nScaledBorderAndShadow: yes\nYCbCr Matrix: None\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n${[...styles.values()].map(style => style.record).join('\n')}\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join('\n')}\n`;
}

export async function prepareMusicVideoSubtitleRender({ plan: input, width, height, scratchDirectory, font, fonts }) {
  const plan = normalizeMusicVideoSubtitlePlan(input);
  const cues = enabledCues(plan);
  if (!cues.length) return null;
  if (typeof scratchDirectory !== 'string' || !path.isAbsolute(scratchDirectory)) throw fail('The registered subtitle render resources are unavailable.');
  const scratch = await fs.realpath(scratchDirectory), faces = fontMap(font, fonts), used = [...new Set(cues.map(cue => cue.settings.fontId))].sort(), verified = [];
  if (!(await fs.stat(scratch)).isDirectory()) throw fail('The registered subtitle render resources are unavailable.');
  let fontDirectory;
  for (const id of used) {
    const face = faces.get(id);
    if (typeof face?.path !== 'string' || !path.isAbsolute(face.path) || typeof face.fontsDirectory !== 'string' || !path.isAbsolute(face.fontsDirectory) || !/^[a-f\d]{64}$/i.test(face.sha256 || '')) throw fail('The registered subtitle render resources are unavailable.');
    const [directory, fontFile] = await Promise.all([fs.realpath(face.fontsDirectory), fs.realpath(face.path)]), relative = path.relative(directory, fontFile);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || fontDirectory && directory !== fontDirectory) throw fail('The registered subtitle render resources are unavailable.');
    fontDirectory = directory;
    const bytes = await fs.readFile(fontFile);
    if (bytes.length > 32 * 1024 ** 2 || createHash('sha256').update(bytes).digest('hex') !== face.sha256.toLowerCase()) throw fail('The registered subtitle font changed. Restore the bundled font before rendering.');
    const metrics = await readVideoEditFontInfo(fontFile);
    // Preserve the exact registered static face (name ID 1), not its weightless
    // typographic family (name ID 16), while using the verified file's metrics.
    verified.push({ ...face, assScale: metrics.assScale });
  }
  const document = musicVideoSubtitleAss({ plan, width, height, fonts: verified });
  if (!document) return null;
  const assFile = path.join(scratch, 'music-video-subtitles.ass');
  await fs.writeFile(assFile, document, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  return {
    filter: `subtitles=filename='${escapeVideoFilterPath(assFile)}':charenc=UTF-8:fontsdir='${escapeVideoFilterPath(fontDirectory)}'`,
    assFile, cueDigest: createHash('sha256').update(JSON.stringify({ plan, width, height, fonts: verified.map(face => ({ id: face.id, sha256: face.sha256.toLowerCase() })) })).digest('hex'),
  };
}
