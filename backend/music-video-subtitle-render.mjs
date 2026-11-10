import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeMusicVideoSubtitlePlan, musicVideoSubtitleStyle } from '../src/music-video-subtitles.js';
import { escapeVideoFilterPath, readVideoEditFontInfo } from './edit-video-media.mjs';

const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const literal = value => value.replaceAll('\\', '\\\u2060').replaceAll('{', '\\{').replaceAll('}', '\\}').replaceAll('\n', '\\N');
const colour = value => `&H00${value.slice(5, 7)}${value.slice(3, 5)}${value.slice(1, 3)}`;
const stamp = cs => `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;

// The face is a trusted registry result, never an API-supplied family/path.
export function musicVideoSubtitleAss({ plan: input, width, height, font }) {
  const plan = normalizeMusicVideoSubtitlePlan(input);
  if (plan.settings.mode !== 'burn') return null;
  if (!font || font.id !== plan.settings.fontId || typeof font.family !== 'string' || !font.family.trim() || /[\x00-\x1f\x7f,='\\]/.test(font.family)) throw fail('The registered subtitle font is unavailable.');
  const style = musicVideoSubtitleStyle(plan.settings, { width, height });
  const assScale = font.assScale ?? 1;
  if (typeof assScale !== 'number' || !Number.isFinite(assScale) || assScale < 0.5 || assScale > 3) throw fail('The registered subtitle font metrics are invalid.');
  const position = `{\\an${style.alignment}\\pos(${style.position.x},${style.position.y})}`;
  const events = plan.cues.flatMap(cue => {
    const from = Math.round(cue.start * 100), to = Math.round(cue.end * 100);
    return to <= from ? [] : [`Dialogue: 0,${stamp(from)},${stamp(to)},Lyrics,,0,0,0,,${position}${literal(cue.text)}`];
  });
  if (!events.length) return null;
  const margin = Math.round((width - style.maxWidth) / 2), primary = colour(style.color);
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${width}\nPlayResY: ${height}\nScaledBorderAndShadow: yes\nYCbCr Matrix: None\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Lyrics,${font.family},${Math.round(style.fontSize * assScale * 1000) / 1000},${primary},${primary},${colour(style.outlineColor)},${colour(style.shadowColor)},0,0,0,0,100,100,${style.letterSpacing},0,1,${style.outline},${style.shadow},${style.alignment},${margin},${margin},0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join('\n')}\n`;
}

export async function prepareMusicVideoSubtitleRender({ plan: input, width, height, scratchDirectory, font }) {
  const plan = normalizeMusicVideoSubtitlePlan(input);
  if (plan.settings.mode !== 'burn' || !plan.cues.length) return null;
  if (typeof scratchDirectory !== 'string' || !path.isAbsolute(scratchDirectory) || typeof font?.path !== 'string' || !path.isAbsolute(font.path) || typeof font.fontsDirectory !== 'string' || !path.isAbsolute(font.fontsDirectory) || !/^[a-f\d]{64}$/i.test(font.sha256 || '')) throw fail('The registered subtitle render resources are unavailable.');
  const [scratch, fontDirectory, fontFile] = await Promise.all([fs.realpath(scratchDirectory), fs.realpath(font.fontsDirectory), fs.realpath(font.path)]);
  const relative = path.relative(fontDirectory, fontFile);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !(await fs.stat(scratch)).isDirectory()) throw fail('The registered subtitle render resources are unavailable.');
  const bytes = await fs.readFile(fontFile);
  if (bytes.length > 32 * 1024 ** 2 || createHash('sha256').update(bytes).digest('hex') !== font.sha256.toLowerCase()) throw fail('The registered subtitle font changed. Restore the bundled font before rendering.');
  const metrics = await readVideoEditFontInfo(fontFile);
  // Keep the registry's Windows family (name ID 1). The typographic family
  // (name ID 16) can name a whole weight collection and miss this static face.
  const document = musicVideoSubtitleAss({ plan, width, height, font: { ...font, assScale: metrics.assScale } });
  if (!document) return null;
  const assFile = path.join(scratch, 'music-video-subtitles.ass');
  await fs.writeFile(assFile, document, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  return {
    filter: `subtitles=filename='${escapeVideoFilterPath(assFile)}':charenc=UTF-8:fontsdir='${escapeVideoFilterPath(fontDirectory)}'`,
    assFile, cueDigest: createHash('sha256').update(JSON.stringify({ plan, width, height, fontSha256: font.sha256.toLowerCase() })).digest('hex'),
  };
}
