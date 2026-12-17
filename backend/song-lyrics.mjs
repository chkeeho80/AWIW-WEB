import path from 'node:path';

const fail = (status, message, code) => Object.assign(new Error(message), { status, statusCode: status, ...(code ? { code } : {}) });
const check = signal => { if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : fail(499, 'Finding the lyric positions was stopped.'); };
// The old ASR-window helper below is retained for reading historical evidence;
// it is never the automatic production path for lyric timing.
export const LYRIC_ASR_MODELS = ['qwen3-asr-0.6b', 'whisper-large-v3-turbo'];
export const LYRIC_WINDOW_SECONDS = 10;
export const LYRIC_ALIGNMENT_MODEL = 'qwen3-forced-aligner-0.6b';
export const LYRIC_ALIGNMENT_MODELS = Object.freeze([LYRIC_ALIGNMENT_MODEL]);
export const LYRIC_ALIGNMENT_VERSION = 'qwen3-forced-aligner-v1';
export const LYRIC_ALIGNMENT_LIMITS = Object.freeze({ duration: 180, lines: 3000, words: 20000, characters: 64000, lineCharacters: 2000 });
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

function alignmentLyrics(text) {
  const limits = LYRIC_ALIGNMENT_LIMITS;
  if (typeof text !== 'string' || !text.trim() || text.length > limits.characters || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw fail(400, 'Choose bounded original lyric text for alignment.');
  const parsed = parseRecordedLyrics(text), originals = text.split(/\r?\n/u).map(line => line.trim()).filter(line => line && !/^\[([^\]]{1,40})\]$/u.test(line));
  if (!parsed.lines.length || parsed.lines.length > limits.lines || originals.length !== parsed.lines.length || originals.some(line => line.length > limits.lineCharacters || !normalized(line).length)) throw fail(422, 'The original lyrics need non-empty lyric lines up to 2000 characters. Section tags are not sung words.');
  // The historical reader shortened long display lines. Alignment must preserve
  // every supplied word instead of silently aligning a truncated transcript.
  parsed.lines.forEach((line, index) => { line.text = originals[index]; });
  return parsed;
}

export function lyricAlignmentText(text) { return alignmentLyrics(text).lines.map(line => line.text).join('\n'); }

// Known text is matched in original order, never reconstructed from ASR prose.
// A token can be an entire Korean word or one syllable. Its actual timestamps
// are assigned as a whole; there is no character/time proportional division.
export function alignRecordedLyricsToWords(lyricsText, words, duration) {
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 3600) throw fail(422, 'Choose a valid original recording duration.');
  if (!Array.isArray(words) || !words.length || words.length > LYRIC_ALIGNMENT_LIMITS.words) throw fail(422, 'The aligner must return bounded word timestamps for the original lyrics.');
  const parsed = alignmentLyrics(lyricsText), characters = [], lineAt = [];
  parsed.lines.forEach((line, index) => { for (const char of normalized(line.text)) { characters.push(char); lineAt.push(index); } });
  const spans = parsed.lines.map(() => ({ start: null, end: null })), validated = []; let cursor = 0, prior = null;
  for (const word of words) {
    if (!word || typeof word !== 'object' || Array.isArray(word) || typeof word.text !== 'string' || word.text.length > 2000 || /[\x00-\x1f]/.test(word.text)
      || typeof word.start !== 'number' || !Number.isFinite(word.start) || typeof word.end !== 'number' || !Number.isFinite(word.end)
      || word.start < 0 || word.end < word.start || word.end > duration + .001) throw fail(422, 'The aligner returned invalid word timestamps. Existing lyric timing was preserved.');
    const start = round(word.start), end = round(word.end), chars = normalized(word.text);
    if (end > round(duration) || !chars.length || chars.some((char, at) => char !== characters[cursor + at]) || prior && start < prior.start) throw fail(422, 'Aligned words must cover the original lyrics exactly once in their original order. Existing timing was preserved.');
    for (let at = 0; at < chars.length; at++) {
      const span = spans[lineAt[cursor + at]];
      if (span.start === null) span.start = start;
      span.end = span.end === null ? end : Math.max(span.end, end);
    }
    cursor += chars.length; prior = { start, end }; validated.push({ text: word.text, start, end });
  }
  if (cursor !== characters.length || spans.some((span, index) => span.start === null || span.end <= span.start || index && (span.start < spans[index - 1].start || span.end < spans[index - 1].end))) throw fail(422, 'Some lyric lines are missing, out of order or collapsed in the alignment. Existing timing was preserved.');
  const lines = parsed.lines.map((line, index) => ({ text: line.text, section: line.section, ...spans[index], estimated: false }));
  const sections = parsed.sections.map((section, parsedIndex) => ({ parsedIndex, kind: section.kind, label: section.label, lines: section.lines,
    start: section.lines.length ? Math.max(0, lines[section.lines[0]].start - .5) : null }));
  for (let index = 0; index < sections.length; index++) {
    if (sections[index].start !== null) continue;
    const previous = sections.slice(0, index).reverse().find(row => row.lines.length);
    sections[index].start = index === 0 ? 0 : previous ? Math.min(duration, lines[previous.lines.at(-1)].end + .3) : 0;
  }
  if (sections.length && sections[0].start > 0 && sections[0].lines.length && sections[0].start < 1.5) sections[0].start = 0;
  if (sections.length && sections[0].start > 0) sections.unshift({ kind: 'intro', label: 'INTRO', lines: [], start: 0 });
  for (let index = 0; index < sections.length; index++) {
    sections[index].start = Math.max(index ? sections[index - 1].start : 0, sections[index].start);
    sections[index].end = index + 1 < sections.length ? Math.max(sections[index].start, sections[index + 1].start) : duration;
  }
  const kept = sections.filter(section => section.end - section.start > .5 || section.lines.length);
  return { words: validated, lines: lines.map(line => ({ ...line, section: kept.findIndex(row => row.parsedIndex === line.section) })),
    sections: kept.map(({ kind, label, start, end }) => ({ kind, label, start: round(start), end: round(end) })), coverage: 1,
    quality: { wordCount: validated.length, lineCount: lines.length, zeroDurationWords: validated.filter(word => word.start === word.end).length } };
}

export function lyricAlignmentQuality(value, measured) {
  const result = { method: typeof value?.method === 'string' && /^[a-z0-9._+-]{1,100}$/i.test(value.method) ? value.method : 'known-lyrics-forced-alignment',
    ...measured, automatic: true };
  for (const key of ['suffixRetryCount', 'edgeRefinementCount']) {
    const count = value?.[key] ?? 0;
    if (!Number.isSafeInteger(count) || count < 0 || count > LYRIC_ALIGNMENT_LIMITS.words) throw fail(422, 'The aligner returned invalid recovery metadata.');
    result[key] = count;
  }
  const repairKeys = ['asrRepairCount', 'repairModelId', 'repairMethod'];
  if (repairKeys.some(key => value && Object.prototype.hasOwnProperty.call(value, key))) {
    const count = value?.asrRepairCount, model = value?.repairModelId, method = value?.repairMethod;
    if (!Number.isSafeInteger(count) || count < 0 || count > 8 || model !== undefined && model !== 'whisper-large-v3-turbo'
      || method !== undefined && method !== 'asr-word-timestamps' || (model === undefined) !== (method === undefined)
      || count > 0 && (model === undefined || method === undefined)) throw fail(422, 'The aligner returned invalid measured-word repair metadata.');
    result.asrRepairCount = count;
    if (model !== undefined) { result.repairModelId = model; result.repairMethod = method; }
  }
  return result;
}

export function createSongLyrics({ resolveAudioFile, aligner } = {}) {
  const configured = () => typeof resolveAudioFile === 'function' && typeof aligner?.inspect === 'function' && typeof aligner?.alignLyrics === 'function';
  async function models() {
    let profile = null;
    try { const value = await aligner?.inspect?.(); profile = value?.aligner || value; } catch {}
    const correct = (profile?.modelId || profile?.id) === LYRIC_ALIGNMENT_MODEL, ready = configured() && correct && profile?.ready === true;
    const maximum = profile?.maxDurationSeconds;
    return [{ modelId: LYRIC_ALIGNMENT_MODEL, ready, modelReady: correct && (profile?.modelReady === true || profile?.ready === true),
      runtimeReady: configured() && (profile?.runtimeReady === true || profile?.ready === true), bundleId: LYRIC_ALIGNMENT_MODEL,
      reason: ready ? null : typeof profile?.reason === 'string' ? profile.reason.slice(0, 300) : 'Prepare the local lyric alignment model in Model Hub.',
      nextAction: ready ? null : { type: 'model-hub', bundleId: LYRIC_ALIGNMENT_MODEL },
      maxDurationSeconds: Number.isFinite(maximum) && maximum > 0 && maximum <= 3600 ? maximum : LYRIC_ALIGNMENT_LIMITS.duration }];
  }
  async function align({ assetId, duration, text, modelId = LYRIC_ALIGNMENT_MODEL, language, signal, onProgress = () => {} }) {
    check(signal);
    if (!LYRIC_ALIGNMENT_MODELS.includes(modelId)) throw fail(400, 'Choose the supported local forced alignment model.');
    const profile = (await models())[0]; check(signal);
    if (!profile.ready) throw fail(409, 'The lyric alignment model is not ready. Prepare it in Model Hub first.', 'lyric-alignment-not-ready');
    if (!Number.isFinite(duration) || duration <= 0 || duration > profile.maxDurationSeconds) throw fail(413, `Lyric alignment currently supports recordings up to ${profile.maxDurationSeconds} seconds. Existing timing was preserved.`, 'lyric-alignment-duration');
    const plainText = lyricAlignmentText(text), resolved = await resolveAudioFile(assetId); check(signal); await resolved?.assertCurrent?.(); check(signal);
    if (typeof resolved?.path !== 'string' || !path.isAbsolute(resolved.path)) throw fail(409, 'The original song file is not available for alignment.');
    const result = await aligner.alignLyrics({ inputPath: resolved.path, text: plainText, language: language || lyricLanguage(text), modelId }, { signal, onProgress });
    check(signal); await resolved.assertCurrent?.(); check(signal);
    if (result?.modelId !== modelId || result?.timingBasis !== 'forced-alignment' || result?.alignmentVersion !== LYRIC_ALIGNMENT_VERSION
      || !Number.isFinite(result.duration) || Math.abs(result.duration - duration) > .1) throw fail(422, 'The aligner returned a different recording or timing contract. Existing timing was preserved.');
    const aligned = alignRecordedLyricsToWords(text, result.words, duration);
    return { ...aligned, quality: lyricAlignmentQuality(result.quality, aligned.quality), duration: round(duration), modelId,
      language: language || lyricLanguage(text), timingBasis: 'forced-alignment', alignmentVersion: LYRIC_ALIGNMENT_VERSION };
  }
  return { get ready() { return configured(); }, models, align };
}

export function lyricLanguage(text = '') {
  const value = String(text);
  if (/[가-힣]/u.test(value)) return 'Korean';
  if (/[぀-ヿ]/u.test(value)) return 'Japanese';
  if (/[一-鿿]/u.test(value)) return 'Chinese';
  if (/[a-z]/iu.test(value)) return 'English';
  return '';
}

// The lyrics without their last sections, for a song that ended before them.
export function lyricsWithoutLastSections(text, drop) {
  const blocks = []; let current = null;
  for (const raw of String(text).split(/\r?\n/u)) {
    const value = raw.trim(); if (!value) continue;
    if (/^\[[^\]]{1,40}\]$/u.test(value) || !current) { current = []; blocks.push(current); }
    current.push(value);
  }
  return blocks.length - drop < 1 ? '' : blocks.slice(0, blocks.length - drop).map(block => block.join('\n')).join('\n\n');
}
// Lyric lines with the section each one is sung in ([Verse], [Chorus] ...).
export function plainLyricLines(text = '') {
  const lines = []; let section = '';
  for (const raw of String(text).split(/\r?\n/u)) {
    const value = raw.trim(); if (!value) continue;
    const tag = /^\[([^\]]{1,40})\]$/u.exec(value);
    if (tag) { section = tag[1].trim().toUpperCase(); continue; }
    lines.push({ text: value, section });
  }
  return lines;
}

// Each sung line gets its time, and each word in it the time it is sung (Home's songs and Library › Music).
// When the song ended before its last sections were sung, the aligner
// cannot place those lines; it is tried again without the last section,
// then up to three, so the lines that were sung still get their times.
export async function timeSongLyrics({ lyrics, text: raw, assetId, duration: measure, signal, stopped = () => check(signal) }) {
  const text = String(raw || '').trim(), plain = plainLyricLines(text);
  let note = '';
  try {
    const duration = await measure();
    for (let drop = 0; drop <= 3; drop++) {
      const sung = drop ? lyricsWithoutLastSections(text, drop) : text;
      if (!sung) break;
      stopped();
      try {
        const aligned = await lyrics.align({ assetId, duration, text: sung, signal });
        const lines = aligned.lines.map(line => ({ text: line.text, section: aligned.sections?.[line.section]?.label || '', start: line.start, end: line.end, words: [] }));
        for (const word of aligned.words || []) {
          const middle = (word.start + word.end) / 2;
          const line = lines.find(row => middle >= row.start - .05 && middle <= row.end + .05) || lines.findLast(row => row.start <= middle) || lines[0];
          line?.words.push({ text: word.text, start: word.start, end: word.end });
        }
        return { text, lines, timed: true, duration, ...(drop ? { unsung: plain.slice(lines.length) } : {}) };
      } catch (error) {
        note = String(error?.message || '').slice(0, 300);
        if (error?.code === 'lyric-alignment-not-ready' || signal?.aborted) break;
      }
    }
  } catch (error) { note = String(error?.message || '').slice(0, 300); }
  return { text, lines: plain, timed: false, note };
}
