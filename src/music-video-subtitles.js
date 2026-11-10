// Shared by the MV player, downloadable sidecars and the native renderer.
// Cue times are whole milliseconds expressed in seconds, on the source-song clock.
export const MUSIC_VIDEO_SUBTITLE_FONTS = Object.freeze(['pretendard', 'maruburi', 'suite']);
export const MUSIC_VIDEO_SUBTITLE_PRESETS = Object.freeze(['clean', 'cinema', 'stage']);
export const MUSIC_VIDEO_SUBTITLE_LIMITS = Object.freeze({ cues: 3000, cueCharacters: 2000, characters: 200000, duration: 86400 });

const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
function object(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw fail(`Choose valid ${label}.`);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw fail(`Unknown ${label} option: ${key}.`);
  return value;
}
function option(value, allowed, fallback, label) {
  if (value === undefined) return fallback;
  if (!allowed.includes(value)) throw fail(`Choose a supported ${label}.`);
  return value;
}
const milliseconds = value => Math.round(value * 1000);
const seconds = value => value / 1000;
function text(value) {
  if (typeof value !== 'string' || value.length > MUSIC_VIDEO_SUBTITLE_LIMITS.cueCharacters) throw fail('A lyric line must contain at most 2000 characters.');
  // A lyric is plain text. Empty blocks and control characters cannot introduce
  // extra SRT/VTT cues or ASS event records; deliberate line breaks remain.
  return value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replaceAll('\t', ' ')
    .split('\n').map(line => line.trim()).filter(Boolean).join('\n');
}
function time(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MUSIC_VIDEO_SUBTITLE_LIMITS.duration) throw fail(`Choose a valid subtitle ${label}.`);
  return milliseconds(value);
}
function checkedCues(value) {
  if (!Array.isArray(value) || value.length > MUSIC_VIDEO_SUBTITLE_LIMITS.cues) throw fail('Choose at most 3000 timed lyric lines.');
  let end = 0, characters = 0;
  return value.map(cue => {
    object(cue, ['start', 'end', 'text'], 'subtitle cue');
    const start = time(cue.start, 'start'), to = time(cue.end, 'end'), content = text(cue.text);
    if (start < 0 || to <= start || start < end || !content) throw fail('Subtitle cues must be non-empty, ordered and non-overlapping.');
    end = to; characters += content.length;
    if (characters > MUSIC_VIDEO_SUBTITLE_LIMITS.characters) throw fail('The subtitle text exceeds its size limit.');
    return { start: seconds(start), end: seconds(to), text: content };
  });
}

export function normalizeMusicVideoSubtitleSettings(value = {}) {
  object(value, ['mode', 'fontId', 'preset', 'fontSize', 'position'], 'subtitle');
  const fontSize = own(value, 'fontSize') ? value.fontSize : 44;
  if (typeof fontSize !== 'number' || !Number.isFinite(fontSize) || fontSize < 24 || fontSize > 80) throw fail('Choose a subtitle size from 24 to 80.');
  return {
    mode: option(value.mode, ['off', 'burn'], 'off', 'subtitle mode'),
    fontId: option(value.fontId, MUSIC_VIDEO_SUBTITLE_FONTS, 'pretendard', 'subtitle font'),
    preset: option(value.preset, MUSIC_VIDEO_SUBTITLE_PRESETS, 'clean', 'subtitle style'),
    fontSize: Math.round(fontSize * 10) / 10,
    position: option(value.position, ['bottom', 'center', 'top'], 'bottom', 'subtitle position'),
  };
}

export function musicVideoSubtitleCues({ lines, duration }) {
  const until = time(duration, 'duration');
  if (until <= 0 || !Array.isArray(lines) || lines.length > MUSIC_VIDEO_SUBTITLE_LIMITS.cues) throw fail('Choose timed lyrics and a readable song duration.');
  let characters = 0;
  const rows = lines.flatMap((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) throw fail('Choose valid timed lyric lines.');
    const start = time(line.start, 'start'), end = time(line.end, 'end'), content = text(line.text);
    if (end < start) throw fail('A lyric line ends before it starts.');
    characters += content.length;
    if (characters > MUSIC_VIDEO_SUBTITLE_LIMITS.characters) throw fail('The subtitle text exceeds its size limit.');
    // This is the established MV preview lead-in/minimum display rule.
    const from = Math.max(0, start - 100), to = Math.min(until, Math.max(end, start + 1500));
    return !content || to <= from ? [] : [{ start: from, end: to, text: content, index }];
  }).sort((a, b) => a.start - b.start || a.index - b.index);
  const grouped = [];
  for (const row of rows) {
    const previous = grouped.at(-1);
    if (previous?.start === row.start) {
      previous.text += '\n' + row.text; previous.end = Math.max(previous.end, row.end);
      if (previous.text.length > MUSIC_VIDEO_SUBTITLE_LIMITS.cueCharacters) throw fail('Simultaneous lyric lines exceed the subtitle size limit.');
    } else grouped.push({ start: row.start, end: row.end, text: row.text });
  }
  // A player and a sidecar should never disagree about which overlapping line
  // wins. The next line starts on time and the preceding line ends there.
  return grouped.map((row, index) => ({ start: seconds(row.start), end: seconds(Math.min(row.end, grouped[index + 1]?.start ?? until)), text: row.text }));
}

export function normalizeMusicVideoSubtitlePlan(value) {
  object(value, ['version', 'settings', 'cues', 'sourceRevision'], 'subtitle plan');
  if (value.version !== 1) throw fail('Choose a supported subtitle plan version.');
  if (typeof value.sourceRevision !== 'string' || !value.sourceRevision.trim() || value.sourceRevision.length > 256 || /[\x00-\x1f\x7f]/.test(value.sourceRevision)) throw fail('Subtitle timings must identify their source revision.');
  return { version: 1, settings: normalizeMusicVideoSubtitleSettings(value.settings), cues: checkedCues(value.cues), sourceRevision: value.sourceRevision };
}

export function musicVideoSubtitleAt(cues, at) {
  if (!Array.isArray(cues) || typeof at !== 'number' || !Number.isFinite(at)) return null;
  // Cues are normalized once; use their half-open boundaries without rounding
  // the playback clock so the exact end never remains visible for another ms.
  let low = 0, high = cues.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1, cue = cues[middle];
    if (at < cue.start) high = middle - 1;
    else if (at >= cue.end) low = middle + 1;
    else return cue;
  }
  return null;
}

export function serializeMusicVideoSubtitles(cues, format) {
  if (!['srt', 'vtt'].includes(format)) throw fail('Choose SRT or WebVTT subtitles.');
  const rows = checkedCues(cues), separator = format === 'srt' ? ',' : '.';
  const stamp = value => {
    const ms = milliseconds(value);
    return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}${separator}${String(ms % 1000).padStart(3, '0')}`;
  };
  // WebVTT requires character references. SubRip decoders do not consistently
  // decode those references, so its plain text keeps the supplied characters.
  const literal = format === 'vtt' ? value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') : value => value;
  const blocks = rows.map((cue, index) => `${format === 'srt' ? `${index + 1}\n` : ''}${stamp(cue.start)} --> ${stamp(cue.end)}\n${literal(cue.text)}`).join('\n\n');
  return `${format === 'vtt' ? 'WEBVTT\n\n' : ''}${blocks}${blocks ? '\n' : ''}`;
}

export function musicVideoSubtitleStyle(value, { width, height }) {
  const settings = normalizeMusicVideoSubtitleSettings(value);
  if (![width, height].every(number => Number.isInteger(number) && number >= 2 && number <= 16384)) throw fail('Choose valid subtitle canvas dimensions.');
  const scale = height / 1080;
  const presets = {
    clean: { color: '#FFFFFF', outline: 2, shadow: 1, letterSpacing: 0 },
    cinema: { color: '#FFF7E8', outline: 1.5, shadow: 1.5, letterSpacing: 0.5 },
    stage: { color: '#FFFFFF', outline: 3, shadow: 1.5, letterSpacing: 0.2 },
  };
  const preset = presets[settings.preset], round = number => Math.round(number * 1000) / 1000;
  const fontSize = round(settings.fontSize * scale), outline = round(preset.outline * scale), shadow = round(preset.shadow * scale), letterSpacing = round(preset.letterSpacing * scale);
  const anchor = settings.position, y = { bottom: 0.9, center: 0.5, top: 0.1 }[anchor];
  return {
    fontId: settings.fontId, fontSize, color: preset.color, outlineColor: '#111111', outline, shadowColor: '#000000', shadow, letterSpacing,
    fontWeight: 400, textAlign: 'center', alignment: { bottom: 2, center: 5, top: 8 }[anchor], anchor,
    position: { x: round(width / 2), y: round(height * y) }, maxWidth: round(width * 0.84), lineHeight: 1.35,
    css: { color: preset.color, fontSize: `${fontSize}px`, letterSpacing: `${letterSpacing}px`, fontWeight: 400, textAlign: 'center', whiteSpace: 'pre-line', lineHeight: 1.35,
      WebkitTextStroke: `${round(outline * 2)}px #111111`, paintOrder: 'stroke fill', textShadow: `${shadow}px ${shadow}px 0 #000000` },
  };
}
