import { normalizeMusicVideoSubtitleEffects, musicVideoSubtitleTransitionTiming } from './music-video-subtitle-effects.js';
import { MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS } from './music-video-subtitle-materials.js';

// Shared by the MV player, downloadable sidecars and the native renderer.
// Cue times are whole milliseconds expressed in seconds, on the source-song clock.
export const MUSIC_VIDEO_SUBTITLE_FONTS = Object.freeze(['pretendard', 'maruburi', 'suite', 'kimjungchul']);
export const MUSIC_VIDEO_SUBTITLE_PRESETS = Object.freeze(['clean', 'cinema', 'stage']);
export const MUSIC_VIDEO_SUBTITLE_LIMITS = Object.freeze({ cues: 3000, events: 12000, scenes: 96, cueCharacters: 2000, characters: 200000, eventCharacters: 1000000, duration: 86400 });
const SETTING_KEYS = ['mode', 'fontId', 'preset', 'fontSize', 'position', 'placement', 'fadeIn', 'fadeOut', 'effects', 'material'];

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
function checkedCues(value, version = 1) {
  const expanded = version !== 1;
  if (!Array.isArray(value) || value.length > (expanded ? MUSIC_VIDEO_SUBTITLE_LIMITS.events : MUSIC_VIDEO_SUBTITLE_LIMITS.cues)) throw fail('The timed subtitle event count exceeds its limit.');
  let end = 0, characters = 0;
  return value.map(cue => {
    const perScene = version === 2 || version === 'mixed' && cue && typeof cue === 'object' && own(cue, 'sceneId');
    object(cue, ['start', 'end', 'text', ...(perScene ? ['sceneId', 'settings', 'fadeStart', 'fadeEnd'] : [])], 'subtitle cue');
    const start = time(cue.start, 'start'), to = time(cue.end, 'end'), content = text(cue.text);
    if (start < 0 || to <= start || start < end || !content) throw fail('Subtitle cues must be non-empty, ordered and non-overlapping.');
    end = to; characters += content.length;
    if (characters > (expanded ? MUSIC_VIDEO_SUBTITLE_LIMITS.eventCharacters : MUSIC_VIDEO_SUBTITLE_LIMITS.characters)) throw fail('The subtitle text exceeds its size limit.');
    if (!perScene) return { start: seconds(start), end: seconds(to), text: content };
    if (typeof cue.sceneId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(cue.sceneId)) throw fail('Choose an existing subtitle scene.');
    const settings = normalizeMusicVideoSubtitleSettings(cue.settings), fadeStart = time(cue.fadeStart, 'fade start'), fadeEnd = time(cue.fadeEnd, 'fade end');
    if (settings.mode !== 'burn' || fadeStart < 0 || fadeStart > start || fadeEnd < to || fadeEnd <= fadeStart) throw fail('Subtitle fade timing must contain its enabled scene segment.');
    return { start: seconds(start), end: seconds(to), text: content, sceneId: cue.sceneId, settings, fadeStart: seconds(fadeStart), fadeEnd: seconds(fadeEnd) };
  });
}

function normalizeSettings(value, partial) {
  object(value, SETTING_KEYS, 'subtitle');
  const result = {};
  for (const [key, choices, fallback, label] of [
    ['mode', ['off', 'burn'], 'off', 'subtitle mode'], ['fontId', MUSIC_VIDEO_SUBTITLE_FONTS, 'pretendard', 'subtitle font'],
    ['preset', MUSIC_VIDEO_SUBTITLE_PRESETS, 'clean', 'subtitle style'], ['position', ['bottom', 'center', 'top', 'custom'], 'bottom', 'subtitle position'],
  ]) if (!partial || own(value, key)) {
    if (partial && value[key] === undefined) throw fail(`Choose a supported ${label}.`);
    result[key] = option(value[key], choices, fallback, label);
  }
  for (const [key, min, max, fallback, precision] of [['fontSize', 24, 80, 44, 10], ['fadeIn', 0, 2, 0, 1000], ['fadeOut', 0, 2, 0, 1000]]) if (!partial || own(value, key)) {
    const number = own(value, key) ? value[key] : fallback;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < min || number > max) throw fail(`Choose a subtitle ${key} from ${min} to ${max}.`);
    result[key] = Math.round(number * precision) / precision;
  }
  if (!partial || own(value, 'placement')) {
    const placement = own(value, 'placement') ? value.placement : { x: 0.5, y: 0.9 };
    object(placement, ['x', 'y'], 'subtitle placement');
    if (!['x', 'y'].every(key => typeof placement[key] === 'number' && Number.isFinite(placement[key]) && placement[key] >= 0.05 && placement[key] <= 0.95)) throw fail('Place subtitles within the 5% to 95% video safe area.');
    result.placement = { x: Math.round(placement.x * 10000) / 10000, y: Math.round(placement.y * 10000) / 10000 };
  }
  if (own(value, 'effects')) {
    const effects = normalizeMusicVideoSubtitleEffects(value.effects, { partial });
    // No active effect means exactly the historical eight-field settings.
    // A scene's explicit "none" must remain so it can suppress inheritance.
    if (partial || effects.enter !== 'none' || effects.exit !== 'none') result.effects = effects;
  }
  if (own(value, 'material')) {
    if (!MUSIC_VIDEO_SUBTITLE_MATERIAL_IDS.includes(value.material)) throw fail('Choose a registered subtitle material.');
    if (partial || value.material !== 'plain') result.material = value.material;
  }
  // Fixed ordering gives the browser and native cache the same canonical value.
  return Object.fromEntries(SETTING_KEYS.filter(key => own(result, key)).map(key => [key, result[key]]));
}
export const normalizeMusicVideoSubtitleSettings = (value = {}) => normalizeSettings(value, false);
export const normalizeMusicVideoSceneSubtitleSettings = (value = {}) => normalizeSettings(value, true);
export const resolveMusicVideoSubtitleSettings = (common, override) => {
  const base = normalizeMusicVideoSubtitleSettings(common), selected = normalizeMusicVideoSceneSubtitleSettings(override ?? {}), merged = { ...base, ...selected };
  if (base.effects || selected.effects) merged.effects = { ...base.effects, ...selected.effects };
  return normalizeMusicVideoSubtitleSettings(merged);
};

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
  if (![1, 2].includes(value.version)) throw fail('Choose a supported subtitle plan version.');
  if (typeof value.sourceRevision !== 'string' || !value.sourceRevision.trim() || value.sourceRevision.length > 256 || /[\x00-\x1f\x7f]/.test(value.sourceRevision)) throw fail('Subtitle timings must identify their source revision.');
  const normalized = normalizeMusicVideoSubtitleSettings(value.settings);
  // Existing V1 assembly identities contain exactly these five settings.
  // Virtual V2 defaults must not invalidate an unchanged completed MP4.
  const legacy = value.version === 1 && !normalized.effects && !normalized.material && !['placement', 'fadeIn', 'fadeOut'].some(key => value.settings && own(value.settings, key));
  const settings = legacy ? Object.fromEntries(['mode', 'fontId', 'preset', 'fontSize', 'position'].map(key => [key, normalized[key]])) : normalized;
  return { version: value.version, settings, sourceRevision: value.sourceRevision, cues: checkedCues(value.cues, value.version) };
}

export function buildMusicVideoSubtitlePlan({ lines, duration, settings, scenes, sceneSubtitles = {}, sourceRevision, sidecar = false }) {
  if (typeof sidecar !== 'boolean') throw fail('Choose whether to export a subtitle sidecar.');
  const common = normalizeMusicVideoSubtitleSettings(settings), base = musicVideoSubtitleCues({ lines, duration }), until = time(duration, 'duration');
  if (scenes !== undefined && (!Array.isArray(scenes) || scenes.length > MUSIC_VIDEO_SUBTITLE_LIMITS.scenes)) throw fail('Choose at most 96 subtitle scenes.');
  const ids = new Set(); let prior = 0;
  const ranges = (scenes?.length ? scenes : [{ id: 'whole-song', start: 0, end: duration }]).map(scene => {
    if (!scene || typeof scene !== 'object' || typeof scene.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(scene.id) || ids.has(scene.id)) throw fail('Choose each subtitle scene once.');
    const start = time(scene.start, 'scene start'), end = time(scene.end, 'scene end');
    if (start < prior || end <= start || end > until || start < 0) throw fail('Subtitle scenes must be ordered, non-overlapping and inside the song.');
    ids.add(scene.id); prior = end;
    return { id: scene.id, start, end };
  });
  object(sceneSubtitles, [...ids], 'scene subtitles');
  const resolved = new Map(ranges.map(scene => [scene.id, resolveMusicVideoSubtitleSettings(sidecar ? { ...common, mode: 'burn' } : common, own(sceneSubtitles, scene.id) ? sceneSubtitles[scene.id] : undefined)]));
  const cues = [];
  for (const line of base) {
    const from = milliseconds(line.start), to = milliseconds(line.end), segments = [];
    for (const scene of ranges) {
      const selected = resolved.get(scene.id), start = Math.max(from, scene.start), end = Math.min(to, scene.end);
      if (selected.mode !== 'burn' || end <= start) continue;
      segments.push({ start: seconds(start), end: seconds(end), text: line.text, sceneId: scene.id, settings: selected });
    }
    // A cut only divides the styling. It does not restart a lyric's fade.
    // A hidden scene or timeline gap starts another visible run instead.
    for (let index = 0; index < segments.length;) {
      let end = index + 1;
      while (end < segments.length && milliseconds(segments[end - 1].end) === milliseconds(segments[end].start)) end++;
      for (let row = index; row < end; row++) cues.push({ ...segments[row], fadeStart: segments[index].start, fadeEnd: segments[end - 1].end });
      index = end;
    }
    if (cues.length > MUSIC_VIDEO_SUBTITLE_LIMITS.events) throw fail('The timed subtitle event count exceeds its limit.');
  }
  return normalizeMusicVideoSubtitlePlan({ version: 2, settings: common, sourceRevision, cues });
}

export function musicVideoSubtitleFadeTiming(cue) {
  return musicVideoSubtitleTransitionTiming({ ...cue, settings: normalizeMusicVideoSubtitleSettings(cue.settings) });
}

export function musicVideoSubtitleOpacity(cue, at) {
  if (!cue || !Number.isFinite(at) || at < cue.start || at >= cue.end) return 0;
  const fade = musicVideoSubtitleFadeTiming(cue);
  return Math.max(0, Math.min(1, fade.fadeIn ? (at - fade.start) / fade.fadeIn : 1, fade.fadeOut ? (fade.end - at) / fade.fadeOut : 1));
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
  const rows = [], separator = format === 'srt' ? ',' : '.';
  for (const cue of checkedCues(cues, 'mixed')) {
    const previous = rows.at(-1);
    if (previous?.text === cue.text && milliseconds(previous.end) === milliseconds(cue.start)) previous.end = cue.end;
    else rows.push({ start: cue.start, end: cue.end, text: cue.text });
  }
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
  const custom = settings.position === 'custom', anchor = custom ? 'center' : settings.position, y = custom ? settings.placement.y : { bottom: 0.9, center: 0.5, top: 0.1 }[anchor];
  return {
    fontId: settings.fontId, fontSize, color: preset.color, outlineColor: '#111111', outline, shadowColor: '#000000', shadow, letterSpacing,
    fontWeight: 400, textAlign: 'center', alignment: { bottom: 2, center: 5, top: 8 }[anchor], anchor,
    position: { x: round(width * (custom ? settings.placement.x : 0.5)), y: round(height * y) }, maxWidth: round(width * 0.84), lineHeight: 1.35,
    css: { color: preset.color, fontSize: `${fontSize}px`, letterSpacing: `${letterSpacing}px`, fontWeight: 400, textAlign: 'center', whiteSpace: 'pre-line', lineHeight: 1.35,
      WebkitTextStroke: `${round(outline * 2)}px #111111`, paintOrder: 'stroke fill', textShadow: `${shadow}px ${shadow}px 0 #000000` },
  };
}
