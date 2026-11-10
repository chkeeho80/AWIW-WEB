import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const fail = (status, message, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });
const check = signal => { if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : fail(499, 'Finding the lyric positions was stopped.'); };
const pause = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(done, ms);
  function done() { signal?.removeEventListener('abort', abort); resolve(); }
  function abort() { clearTimeout(timer); reject(signal.reason instanceof Error ? signal.reason : fail(499, 'Finding the lyric positions was stopped.')); }
  signal?.addEventListener('abort', abort, { once: true });
});
export const MUSIC_VIDEO_ASR_MODELS = ['qwen3-asr-0.6b', 'whisper-large-v3-turbo'];
export const LYRIC_WINDOW_SECONDS = 10;
const SECTION_LABELS = { intro: 'INTRO', verse: 'VERSE', prechorus: 'PRE-CHORUS', 'pre-chorus': 'PRE-CHORUS', chorus: 'CHORUS', hook: 'HOOK', bridge: 'BRIDGE',
  outro: 'OUTRO', interlude: 'INTERLUDE', instrumental: 'INSTRUMENTAL', break: 'BREAK', solo: 'SOLO', rap: 'RAP', drop: 'DROP', inst: 'INSTRUMENTAL' };
const NUMBERED = new Set(['VERSE', 'RAP']);

// Lyric text can carry [verse]/[chorus] tags. Lines keep their order and
// their section; untagged songs get one unnamed section.
export function parseRecordedLyrics(text = '') {
  const sections = [], lines = [], counts = new Map();
  let current = null;
  for (const raw of String(text).split(/\r?\n/u)) {
    const value = raw.trim(); if (!value) continue;
    const tag = /^\[([^\]]{1,40})\]$/u.exec(value);
    if (tag) {
      const key = tag[1].trim().toLowerCase().replace(/\s+\d+$/u, '').replace(/\s+/gu, '-');
      const base = SECTION_LABELS[key] || tag[1].trim().toUpperCase().slice(0, 24), count = (counts.get(base) || 0) + 1; counts.set(base, count);
      current = { kind: key, label: NUMBERED.has(base) ? `${base} ${count}` : base, lines: [] }; sections.push(current); continue;
    }
    if (!current) { current = { kind: 'lyrics', label: 'LYRICS', lines: [] }; sections.push(current); }
    current.lines.push(lines.length); lines.push({ text: value.slice(0, 400), section: sections.length - 1 });
  }
  return { sections, lines };
}

const normalized = value => [...String(value).toLowerCase().normalize('NFC')].filter(char => /[\p{L}\p{N}]/u.test(char));

// Each window's transcript is spread evenly over that window. A semi-global
// character alignment then dates every recorded lyric character it can match,
// keeping the recorded order (repeated choruses stay in sequence).
export function alignLyricsToWindows(lyricsText, windows, duration) {
  const parsed = parseRecordedLyrics(lyricsText), stream = [];
  windows.forEach((window, windowIndex) => { const chars = normalized(window.text || ''); chars.forEach((char, index) => stream.push({ char, window: windowIndex, index, count: chars.length })); });
  const lyric = [];
  parsed.lines.forEach((line, index) => { for (const char of normalized(line.text)) lyric.push({ char, line: index }); });
  const rows = lyric.length, cols = stream.length;
  const matchedTime = new Array(rows).fill(null);
  if (rows && cols) {
    const MATCH = 3, MISMATCH = -1, GAP_LYRIC = -1, GAP_STREAM = -1, width = cols + 1;
    const score = new Int32Array((rows + 1) * width), move = new Uint8Array((rows + 1) * width);
    for (let i = 1; i <= rows; i++) { score[i * width] = score[(i - 1) * width] + GAP_LYRIC; move[i * width] = 2; }
    for (let j = 1; j <= cols; j++) { score[j] = 0; move[j] = 3; } // leading stream text is free
    for (let i = 1; i <= rows; i++) for (let j = 1; j <= cols; j++) {
      const diagonal = score[(i - 1) * width + j - 1] + (lyric[i - 1].char === stream[j - 1].char ? MATCH : MISMATCH);
      const up = score[(i - 1) * width + j] + GAP_LYRIC, left = score[i * width + j - 1] + (i === rows ? 0 : GAP_STREAM);
      if (diagonal >= up && diagonal >= left) { score[i * width + j] = diagonal; move[i * width + j] = 1; }
      else if (up >= left) { score[i * width + j] = up; move[i * width + j] = 2; }
      else { score[i * width + j] = left; move[i * width + j] = 3; }
    }
    let i = rows, j = cols;
    while (i > 0 && j >= 0) {
      const step = move[i * width + j];
      if (step === 1) { if (lyric[i - 1].char === stream[j - 1].char) matchedTime[i - 1] = j - 1; i--; j--; }
      else if (step === 2 || j === 0) i--;
      else j--;
    }
  }
  // A window rarely holds singing from edge to edge. When a lyric line runs
  // on into the next window, this window's words sit at its end; when the line
  // came from the previous window, they sit at its start. Their span follows
  // the song's typical singing rate.
  const matchedIn = windows.map(() => []);
  matchedTime.forEach((at, lyricIndex) => { if (at !== null) matchedIn[stream[at].window].push(lyricIndex); });
  const full = windows.map((window, index) => matchedIn[index].length ? matchedIn[index].length / Math.max(0.5, window.end - window.start) : 0).filter(rate => rate > 0).sort((x, y) => x - y);
  const rate = Math.max(1.5, full.length ? full[Math.floor(full.length * 0.75)] : 3);
  const placement = windows.map((window, index) => {
    const own = matchedIn[index], length = window.end - window.start, count = stream.filter(row => row.window === index).length;
    if (!own.length || !count) return { start: window.start, span: length };
    const first = own[0], last = own.at(-1), previous = matchedIn.slice(0, index).reverse().find(list => list.length)?.at(-1), next = matchedIn.slice(index + 1).find(list => list.length)?.[0];
    const fromBefore = previous !== undefined && lyric[previous].line === lyric[first].line && index > 0 && matchedIn[index - 1].length;
    const intoAfter = next !== undefined && lyric[next].line === lyric[last].line && index + 1 < windows.length && matchedIn[index + 1].length;
    const span = Math.min(length, Math.max(1, count / rate));
    if (intoAfter && !fromBefore) return { start: window.end - span, span };
    if (fromBefore && !intoAfter) return { start: window.start, span };
    if (fromBefore && intoAfter) return { start: window.start, span: length };
    return { start: window.start + (length - span) / 2, span };
  });
  for (let index = 0; index < matchedTime.length; index++) if (matchedTime[index] !== null) {
    const row = stream[matchedTime[index]], place = placement[row.window];
    matchedTime[index] = place.start + (row.index + 0.5) / row.count * place.span;
  }
  const lines = parsed.lines.map((line, index) => {
    const times = lyric.map((char, at) => char.line === index ? matchedTime[at] : null).filter(value => value !== null);
    const total = lyric.filter(char => char.line === index).length;
    return { text: line.text, section: line.section, start: times.length ? times[0] : null, end: times.length ? times.at(-1) : null,
      matched: total ? times.length / total : 0 };
  });
  // A line counts as placed when enough of it matched. Unplaced lines are
  // interpolated between their placed neighbours so every line has a time.
  const placed = lines.map(line => line.matched >= 0.3 && line.start !== null);
  for (let index = 0; index < lines.length; index++) {
    if (placed[index]) continue;
    let before = index - 1; while (before >= 0 && !placed[before]) before--;
    let after = index + 1; while (after < lines.length && !placed[after]) after++;
    const from = before >= 0 ? lines[before].end : 0, to = after < lines.length ? lines[after].start : duration;
    const gap = after - before, slot = (to - from) / gap, offset = index - before;
    lines[index].start = from + slot * (offset - 1) + slot * 0.1; lines[index].end = from + slot * offset; lines[index].estimated = true;
  }
  for (const line of lines) { line.start = Math.max(0, Math.min(duration, line.start)); line.end = Math.max(line.start, Math.min(duration, line.end + 0.4)); }
  // Sections start a little before their first sung line. Sections without
  // lyrics (an [intro], an instrumental break) fill the gap between neighbours.
  const sections = parsed.sections.map((section, parsedIndex) => ({ parsedIndex, kind: section.kind, label: section.label, lines: section.lines, start: section.lines.length ? Math.max(0, lines[section.lines[0]].start - 0.5) : null }));
  for (let index = 0; index < sections.length; index++) {
    if (sections[index].start !== null) continue;
    const previous = sections.slice(0, index).reverse().find(row => row.lines.length);
    sections[index].start = index === 0 ? 0 : previous ? Math.min(duration, lines[previous.lines.at(-1)].end + 0.3) : 0;
  }
  if (sections.length && sections[0].start > 0 && sections[0].lines.length && sections[0].start < 1.5) sections[0].start = 0;
  if (sections.length && sections[0].start > 0) sections.unshift({ kind: 'intro', label: 'INTRO', lines: [], start: 0 });
  for (let index = 0; index < sections.length; index++) {
    sections[index].start = Math.max(index ? sections[index - 1].start : 0, sections[index].start);
    sections[index].end = index + 1 < sections.length ? Math.max(sections[index].start, sections[index + 1].start) : duration;
  }
  const kept = sections.filter(section => section.end - section.start > 0.5 || section.lines.length);
  const coverage = lyric.length ? matchedTime.filter(value => value !== null).length / lyric.length : 0;
  return { lines: lines.map(({ text, section, start, end, estimated }) => ({ text, section: kept.findIndex(row => row.parsedIndex === section), start: round(start), end: round(end), ...(estimated ? { estimated: true } : {}) })),
    sections: kept.map(({ kind, label, start, end }) => ({ kind, label, start: round(start), end: round(end) })), coverage: round(coverage) };
}
const round = value => Math.round(value * 1000) / 1000;

export function createMusicVideoLyrics({ resolveAudioFile, voice, ffmpegPath, spawnProcess = spawn, pollMs = 500, timeoutMs = 120000 } = {}) {
  const isReady = () => typeof resolveAudioFile === 'function' && ['putSource', 'submit', 'get'].every(key => typeof voice?.[key] === 'function');
  async function models() {
    let catalog = null; try { catalog = typeof voice?.catalog === 'function' ? await voice.catalog() : null; } catch {}
    return MUSIC_VIDEO_ASR_MODELS.map(modelId => { const profile = modelId === 'whisper-large-v3-turbo' ? catalog?.whisper : catalog?.stt || catalog?.asr;
      return { modelId, ready: profile?.ready === true && (profile.modelId === modelId || profile.id === modelId) }; });
  }
  function decode(file, start, length, signal) {
    const binary = ffmpegPath || require('ffmpeg-static');
    const args = ['-v', 'error', '-nostdin', '-ss', String(start), '-t', String(length), '-i', file, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-f', 'wav', 'pipe:1'];
    return new Promise((resolve, reject) => {
      let child; const chunks = []; let settled = false;
      const finish = (error, value) => { if (settled) return; settled = true; signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(value); };
      const abort = () => { child?.kill('SIGKILL'); finish(fail(499, 'Finding the lyric positions was stopped.')); };
      signal?.addEventListener('abort', abort, { once: true });
      try { child = spawnProcess(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); } catch { finish(fail(503, 'The song could not be decoded for lyric positions.')); return; }
      child.stdout.on('data', chunk => chunks.push(chunk)); child.stderr.on('data', () => {});
      child.on('error', () => finish(fail(503, 'The song could not be decoded for lyric positions.')));
      child.on('close', code => finish(code === 0 ? null : fail(422, 'The song could not be decoded for lyric positions.'), Buffer.concat(chunks)));
    });
  }
  async function transcribeWindow(bytes, settings, signal) {
    const source = await voice.putSource({ name: `Music-video-lyrics-${Date.now()}.wav`, dataUrl: 'data:audio/wav;base64,' + bytes.toString('base64') });
    check(signal);
    let run = await voice.submit({ kind: 'stt', sourceId: source.id, settings });
    const began = Date.now();
    while (!['complete', 'failed', 'canceled', 'error', 'interrupted'].includes(run.status)) {
      if (Date.now() - began > timeoutMs) throw fail(504, 'A lyric transcription took too long.');
      await pause(pollMs, signal); run = await voice.get(run.id);
    }
    if (run.status !== 'complete' || typeof run.result?.text !== 'string') throw fail(422, run.error?.message || run.error || 'A lyric transcription did not complete.');
    return run.result.text.slice(0, 4000);
  }
  // Fixed windows across the whole song, one local transcription each.
  async function transcribe({ assetId, duration, modelId = 'qwen3-asr-0.6b', language, windowSeconds = LYRIC_WINDOW_SECONDS, signal, onProgress = () => {} }) {
    if (!isReady()) throw fail(503, 'Lyric positions need the local Voice transcription owner.');
    if (!MUSIC_VIDEO_ASR_MODELS.includes(modelId)) throw fail(400, 'Choose an installed transcription model.');
    if (!(await models()).some(row => row.modelId === modelId && row.ready)) throw fail(409, 'The selected transcription model is not ready. Prepare it in Voice first.', 'music-video-asr-not-ready');
    const resolved = await resolveAudioFile(assetId); await resolved?.assertCurrent?.();
    if (typeof resolved?.path !== 'string' || !path.isAbsolute(resolved.path)) throw fail(409, 'The song file is not available.');
    const windows = [], total = Math.ceil(duration / windowSeconds - 1e-6);
    for (let index = 0; index < total; index++) {
      check(signal);
      const start = index * windowSeconds, end = Math.min(duration, start + windowSeconds);
      await onProgress({ completed: index, total });
      if (end - start < 0.5) { windows.push({ start, end, text: '' }); continue; }
      const bytes = await decode(resolved.path, start, end - start, signal); check(signal);
      const text = await transcribeWindow(bytes, { modelId, ...(language ? { language } : {}) }, signal);
      windows.push({ start: round(start), end: round(end), text: text.trim() });
    }
    await onProgress({ completed: total, total });
    return windows;
  }
  return { get ready() { return isReady(); }, models, transcribe };
}

export function lyricLanguage(text = '') {
  const value = String(text);
  if (/[가-힣]/u.test(value)) return 'Korean';
  if (/[぀-ヿ]/u.test(value)) return 'Japanese';
  if (/[一-鿿]/u.test(value)) return 'Chinese';
  if (/[a-z]/iu.test(value)) return 'English';
  return '';
}
