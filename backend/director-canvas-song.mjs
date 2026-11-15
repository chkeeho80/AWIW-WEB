// A song on the clock, for videos that are cut to it: how long it is, where its
// bars fall, where it is loud and quiet, and — when its lyrics are known and the
// app's lyric aligner is ready — when each line is sung. Nothing here changes
// the song; it is what an AI or a person goes by when cutting pictures to it.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { analyzeSong, songWaveform } from '../src/music-video-analysis.js';
import { runFfmpeg } from './film-audio.mjs';
import { probeClip } from './director-canvas-join.mjs';

const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const round = value => Math.round(value * 100) / 100;
export const SONG_CUT = Object.freeze({ min: 2, max: 15, slack: 0.06, lead: 2.5, tail: 3.5 });
const SONG_PAD = 1.5, SONG_ALIGN_CALLS = 20, SONG_HEARD = 0.5;
// Listening for a line that looks too long: stretches of this many seconds, this far apart; at most this many lines of a song.
const SONG_EAR = 3, SONG_EAR_STEP = 1.5, SONG_LONG = 1.6, SONG_EAR_LINES = 6;

const tagRow = row => /^\[[^\]]{1,40}\]$/u.test(row), median = list => { const sorted = [...list].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
const letters = text => String(text).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), pairs = text => { const run = letters(text); return Array.from({ length: Math.max(0, run.length - 1) }, (_, index) => run.slice(index, index + 2)); };
// How much of a written line is found in what was heard: the share of its letter pairs.
export function heardShare(line, heard) { const want = pairs(line), have = new Set(pairs(heard)); return want.length ? want.filter(pair => have.has(pair)).length / want.length : 0; }

// When each line of the words is sung. The aligner places the whole text or nothing: one line it cannot make out fails
// all of them. So when the whole does not go, the lines are placed lot by lot — as many from the front as go together,
// then on from where the last of them begins; a line that will not go with its neighbours is left as a gap and the lines
// after it are tried from where the rhythm of the song puts them. What is still not placed is not called "not sung" on
// a guess: a gap between placed lines is timed from the lines around it, and the lines after the last placed one are
// listened for (hear) — heard, they are timed from the rhythm and marked "about"; not heard, the song ended before them.
async function timeLines({ ffmpegPath, input, folder, text, seconds, align, hear, signal }) {
  const rows = text.split(/\r?\n/u).map(row => row.trim()).filter(Boolean), sung = rows.filter(row => !tagRow(row)), total = sung.length, inside = value => round(Math.min(seconds, Math.max(0, value)));
  const words = (from, to) => { const kept = []; let n = 0; for (const row of rows) { if (tagRow(row)) { if (n >= from && n < to) kept.push(row); continue; } if (n >= from && n < to) kept.push(row); n += 1; } while (kept.length && tagRow(kept.at(-1))) kept.pop(); return kept.join('\n'); };
  // A stretch of the song as a file of its own: for the aligner with a little silence after it (a last syllable it places
  // a few hundredths of a second past the end is otherwise thrown out, and with it every line), for the ear as it is.
  let files = 0; const piece = async (from, kind = 'flac', length = 0) => { const out = join(folder, `piece-${files += 1}.${kind}`);
    await runFfmpeg(ffmpegPath, ['-y', ...(from > 0 ? ['-ss', String(round(from))] : []), '-i', input, ...(length > 0 ? ['-t', String(round(length))] : []), '-vn', '-ac', '1', '-af', kind === 'flac' ? `aresample=16000,apad=pad_len=${Math.round(SONG_PAD * 16000)}` : 'aresample=16000', '-c:a', kind === 'flac' ? 'flac' : 'pcm_s16le', out], { signal }); return out; };
  const at = new Array(total).fill(null); let calls = 0, why = null, sections = null, first = 0, start = 0;
  const attempt = async (file, from, count) => { calls += 1; try { return await align({ inputPath: file, text: words(from, from + count), duration: seconds - start + SONG_PAD, signal }); } catch (error) { if (signal?.aborted) throw error; why ||= error; return null; } };
  const rhythm = () => { const steps = [], lengths = []; at.forEach((line, index) => { if (!line || line.about) return; lengths.push(line.to - line.from); const before = at[index - 1]; if (before && !before.about && line.from - before.from < 20) steps.push(line.from - before.from); }); return { step: median(steps), length: median(lengths) }; };
  while (first < total && calls < SONG_ALIGN_CALLS && start < seconds - 2) {
    const file = await piece(start), left = total - first; let timed = null, count = left;
    for (; count >= 1 && calls < SONG_ALIGN_CALLS; count = count > 1 ? Math.ceil(count / 2) : 0) { timed = await attempt(file, first, count); if (timed) break; }
    const got = timed ? timed.lines.slice(0, count).map(line => ({ from: inside(line.start + start), to: inside(line.end + start) })) : [];
    if (timed && !first && count === total) sections = timed.sections || [];
    if (timed && count === left) { got.forEach((line, index) => { at[first + index] = line; }); first = total; break; }
    // Fewer than all: the last one placed lies at the edge of what was asked — its beginning holds, its end does not. It is placed again, first of the next lot.
    if (got.length >= 2) { got.slice(0, -1).forEach((line, index) => { at[first + index] = line; }); first += got.length - 1; start = Math.max(0, got.at(-1).from - 0.3); continue; }
    // One line alone, or not even that: the line that will not go is left as a gap, and the next lot begins where the rhythm puts the line after it.
    const { length } = rhythm(); if (got.length) { at[first] = { from: got[0].from, to: round(Math.min(got[0].to, got[0].from + (length || 6) * 1.4)) }; first += 2; } else first += 1;
    const { step } = rhythm(), last = at.findLastIndex(Boolean); if (!(step > 0) || last < 0) break;
    start = Math.max(start + 0.5, at[last].from + (first - last) * step - Math.min(2, step * 0.35));
  }
  const real = at.map(Boolean), firstReal = real.indexOf(true), lastReal = real.lastIndexOf(true); if (lastReal < 0) throw why || new Error('The lines could not be timed.');
  const { step, length } = rhythm(), same = index => { const twin = sung.findIndex((row, other) => real[other] && letters(row) === letters(sung[index])); return twin >= 0 ? at[twin].to - at[twin].from : length || 4; };
  const notSung = [], untimed = []; let heardRest = false;
  if (step > 0) {
    // A gap between placed lines: the lines on both sides say where it lies.
    for (let index = firstReal + 1; index < lastReal; index += 1) { if (real[index]) continue; let before = index - 1; while (!real[before]) before -= 1; let after = index + 1; while (!real[after]) after += 1;
      const from = at[before].from + (index - before) * (at[after].from - at[before].from) / (after - before); at[index] = { from: inside(from), to: inside(Math.min(from + same(index), at[after].from - 0.1)), about: true }; }
    // Lines before the first placed one: counted back along the rhythm, as far as the song goes.
    for (let index = firstReal - 1; index >= 0; index -= 1) { const from = at[firstReal].from - (firstReal - index) * step; if (from < 0) { untimed.unshift(sung[index]); continue; } at[index] = { from: inside(from), to: inside(from + same(index)), about: true }; }
    // Lines after the last placed one: they are in the recording only if they are heard there.
    const rest = Array.from({ length: total - 1 - lastReal }, (_, order) => lastReal + 1 + order);
    if (rest.length) { const open = Math.min(at[lastReal].to, at[lastReal].from + (length || 6) * 1.4); at[lastReal].to = round(open);
      let heard = null; if (typeof hear === 'function' && open < seconds - 1) try { heard = await hear({ inputPath: await piece(Math.max(0, open - 0.5), 'wav'), text: rest.map(index => sung[index]).join(' '), signal }); } catch (error) { if (signal?.aborted) throw error; }
      if (typeof heard !== 'string') untimed.push(...rest.map(index => sung[index]));
      else { let reach = -1; rest.forEach((index, order) => { if (heardShare(sung[index], heard) >= SONG_HEARD) reach = order; }); heardRest = reach >= 0;
        rest.forEach((index, order) => { const from = at[lastReal].from + (index - lastReal) * step; if (order > reach) notSung.push(sung[index]); else if (from > seconds - 1) untimed.push(sung[index]); else at[index] = { from: inside(from), to: inside(from + same(index)), about: true }; }); } }
  } else for (let index = 0; index < total; index += 1) if (!real[index]) untimed.push(sung[index]);
  // No line runs into the one after it.
  let before = null; for (const line of at) { if (!line) continue; if (before && before.to > line.from - 0.05) before.to = round(Math.max(before.from + 0.2, line.from - 0.05)); before = line; }
  // The ear checks the clock. The aligner must put every word somewhere, so a line that follows a stretch of sounds nobody wrote
  // (an ad-lib, a held note, the band alone) is stretched back over it: it then begins seconds too early and lasts far too long.
  // Such a line shows by its length — much longer than the same words sung elsewhere in the song, or than lines of its size —
  // and is listened for, a few seconds at a time, from where it was put: it begins where its first words are first heard.
  const moved = [];
  if (typeof hear === 'function') { const perLetter = median(at.map((line, index) => line && !line.about ? (line.to - line.from) / Math.max(4, letters(sung[index]).length) : null).filter(value => value > 0));
    for (let index = 0; index < total && moved.length < SONG_EAR_LINES; index += 1) { const line = at[index]; if (!line || line.about) continue;
      const twins = sung.map((row, other) => other !== index && at[other] && !at[other].about && letters(row) === letters(sung[index]) ? at[other].to - at[other].from : null).filter(value => value > 0);
      const usual = twins.length ? Math.min(...twins) : perLetter * Math.max(4, letters(sung[index]).length); if (!(usual > 0) || line.to - line.from < Math.max(usual * SONG_LONG, usual + 2.5)) continue;
      const head = sung[index].slice(0, Math.max(4, Math.ceil(sung[index].length / 2))); let found = null, tries = 0;
      for (let from = line.from; from < line.to - 1 && tries < 5; from += SONG_EAR_STEP, tries += 1) { let heard = null; try { heard = await hear({ inputPath: await piece(from, 'wav', SONG_EAR), text: sung[index], signal }); } catch (error) { if (signal?.aborted) throw error; }
        if (typeof heard !== 'string') break; if (heardShare(head, heard) >= SONG_HEARD) { found = { from, first: tries === 0 }; break; } }
      // Heard in a stretch but not in the one before it: its first words end in the part the two do not share (taken as the middle of that part).
      if (found && !found.first) { const begins = inside(Math.max(found.from, found.from + SONG_EAR - SONG_EAR_STEP / 2 - usual / 2)); moved.push({ text: sung[index].slice(0, 80), was: line.from, from: begins }); line.from = begins; line.to = inside(Math.min(line.to, begins + usual * 1.25)); line.about = true; }
      else if (found) line.to = inside(Math.min(line.to, line.from + usual * 1.25)); } }
  const lines = at.map((line, index) => line ? { from: line.from, to: line.to, text: sung[index].slice(0, 200), ...(line.about ? { about: true } : {}) } : null).filter(Boolean), guessed = lines.filter(line => line.about).length;
  // The parts of the song: as the aligner tells them when it placed the whole; otherwise from the [tags] and where their first lines are sung.
  const parts = () => { if (sections) return sections.map(part => ({ from: inside(part.start), to: inside(part.end), name: String(part.label || '').slice(0, 40) })).filter(part => part.to > part.from).slice(0, 60);
    const marks = []; let n = 0, label = null; for (const row of rows) { if (tagRow(row)) { label = row.slice(1, -1).trim().toUpperCase(); continue; } if (label !== null && at[n]) { marks.push({ from: Math.max(0, round(at[n].from - 0.4)), label }); label = null; } n += 1; }
    const many = {}, seen = {}; for (const mark of marks) many[mark.label] = (many[mark.label] || 0) + 1;
    const end = lines.at(-1).to, close = seconds - end > 4 ? round(end + 0.4) : seconds, out = marks.map((mark, index) => ({ from: mark.from, to: index + 1 < marks.length ? marks[index + 1].from : close, name: (many[mark.label] > 1 ? `${mark.label} ${seen[mark.label] = (seen[mark.label] || 0) + 1}` : mark.label).slice(0, 40) }));
    if (out.length && out[0].from > 1) out.unshift({ from: 0, to: out[0].from, name: 'INTRO' }); if (out.length && close < seconds) out.push({ from: close, to: seconds, name: 'OUTRO' });
    return out.filter(part => part.to > part.from).slice(0, 60); };
  const song = { timing: guessed || untimed.length ? 'partly measured' : 'measured', lines: lines.slice(0, 400), parts: parts() }, notes = [];
  if (moved.length) notes.push(`${moved.length} of the ${total} lines had been put too early (over sounds that are not words) and were moved to where they are heard: ${moved.map(row => `"${row.text}" ${row.was} → ${row.from}`).join('; ')}.`);
  if (guessed - moved.length > 0) notes.push(`${guessed} of the ${total} lines could not be timed exactly: their times are worked out from the rhythm of the lines around them and marked "about": true — right to within about a second.${heardRest ? ' The ones after the last timed line were listened for and are heard in the recording.' : ''}`);
  if (notSung.length) { song.notSung = notSung.map(row => row.slice(0, 200)).slice(0, 40); notes.push(`The last ${notSung.length} of the ${total} lines are not in this recording: the song ends before its words do. The lines under "notSung" are not sung.`); }
  if (untimed.length) { song.untimed = untimed.map(row => row.slice(0, 200)).slice(0, 40); notes.push(`${untimed.length} of the ${total} lines (under "untimed") could not be timed, and whether they are sung could not be checked.`); }
  if (notes.length) song.note = notes.join(' ').slice(0, 600); if (why && notes.length) song.alignError = String(why.message || why).trim().slice(-300);
  return song;
}

// input: the song as a file. folder: a place for working files. align: ({ inputPath, text, duration, signal }) →
// { lines: [{ text, start, end }], sections: [{ label, start, end }] }, or absent when lyrics cannot be aligned here.
// hear: ({ inputPath, text, signal }) → what is sung in that file, written down — or null/absent when it cannot be listened to here.
// Where a voice is heard in the voice track of a song (the band taken out): stretches of at least a second and a half,
// as [from, to] in seconds. A frame is voice when it is within 24 dB of the loudest tenth of the track.
async function voicedStretches(ffmpegPath, voice, folder, signal) {
  const pcm = join(folder, 'voice.f32'); await runFfmpeg(ffmpegPath, ['-y', '-i', voice, '-vn', '-ac', '1', '-ar', '8000', '-f', 'f32le', pcm], { signal });
  const bytes = await readFile(pcm), x = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + Math.floor(bytes.length / 4) * 4)), hop = 800, db = [];
  for (let at = 0; at + hop <= x.length; at += hop) { let sum = 0; for (let i = at; i < at + hop; i++) sum += x[i] * x[i]; db.push(10 * Math.log10(sum / hop + 1e-12)); }
  const loud = [...db].sort((a, b) => b - a)[Math.floor(db.length * 0.1)] ?? -60, on = db.map(value => value > loud - 24), out = [];
  for (let i = 0; i < on.length;) { if (!on[i]) { i++; continue; } let j = i; while (j < on.length && (on[j] || on.slice(j, j + 4).some(Boolean))) j++; if ((j - i) * 0.1 >= 1.5) out.push([round(i * 0.1), round(j * 0.1)]); i = j + 1; }
  return out;
}
// Singing the written lyrics do not account for — the model repeats a chorus, adds a line or an ad-lib: each stretch of
// voice that no placed line covers is listened to and written down as a line of its own, marked "heard" (not written).
async function unwrittenLines({ ffmpegPath, voice, folder, lines, seconds, hear, signal, limit = 8 }) {
  const stretches = await voicedStretches(ffmpegPath, voice, folder, signal), covered = (from, to) => lines.some(line => line.from < to - 0.4 && line.to > from + 0.4), found = [];
  let n = 0;
  for (const [from, to] of stretches) { if (found.length >= limit) break;
    // (A long stretch is split into pieces about as long as a sung line, so each is written down by itself.)
    for (let at = from; at < to - 1 && found.length < limit; at += 6) { const end = Math.min(to, at + 6); if (covered(at, end)) continue;
      const file = join(folder, `unwritten-${n += 1}.wav`); await runFfmpeg(ffmpegPath, ['-y', '-ss', String(at), '-i', voice, '-t', String(round(end - at)), '-vn', '-ac', '1', '-ar', '16000', file], { signal });
      const text = String(await hear({ inputPath: file, text: lines.map(line => line.text).join(' '), signal }) || '').replace(/\s+/g, ' ').trim();
      if (text && /[\p{L}]/u.test(text)) found.push({ from: round(at), to: round(Math.min(seconds, end)), text: text.slice(0, 200), heard: true }); } }
  return found;
}
export async function measureSong({ ffmpegPath, input, folder, lyrics = '', align, hear, voice = null, signal }) {
  const { seconds } = await probeClip(ffmpegPath, input, { signal }); if (!(seconds > 0)) throw fail(422, 'This sound could not be read as a song.');
  const song = { seconds: round(seconds) };
  try { const pcm = join(folder, 'song.f32'); await runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '11025', '-f', 'f32le', pcm], { signal });
    const bytes = await readFile(pcm), samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + Math.floor(bytes.length / 4) * 4));
    // The shape of the song for drawing it on its timeline: about forty loudness values a second.
    song.wave = songWaveform(samples, Math.max(240, Math.min(6000, Math.round(seconds * 40))));
    const beat = analyzeSong(samples, 11025, { duration: seconds });
    if (Number.isFinite(beat.bpm) && beat.downbeats.length) { song.bpm = Math.round(beat.bpm); song.bars = beat.downbeats.map(round).filter(time => time >= 0 && time <= seconds).slice(0, 600);
      song.energy = beat.sections.map(part => ({ from: round(part.start), to: round(part.end), level: part.kind })).slice(0, 60); } }
  catch (error) { if (signal?.aborted) throw error; }
  const text = String(lyrics || '').trim();
  if (!text) song.timing = 'no lyrics';
  else if (typeof align !== 'function') { song.timing = 'not measured'; song.note = 'The lyric aligner is not available here: when each line is sung is not known.'; }
  // With the voice alone (the band taken out, when the lip-sync component can do it) the lines are placed on what is sung, not
  // on a mix where drums and brass cover the words.
  else try { Object.assign(song, await timeLines({ ffmpegPath, input: voice || input, folder, text, seconds, align, hear, signal })); if (voice) song.onVoice = true; }
  catch (error) { if (signal?.aborted) throw error; song.timing = 'not measured'; song.note = String(error?.message || 'The lines could not be timed.').trim().slice(-240); }
  if (voice && typeof hear === 'function' && Array.isArray(song.lines)) try { const extra = await unwrittenLines({ ffmpegPath, voice, folder, lines: song.lines, seconds, hear, signal });
    if (extra.length) { song.lines = [...song.lines, ...extra].sort((one, two) => one.from - two.from); song.unwritten = extra.length;
      song.note = [song.note, `${extra.length} stretch${extra.length > 1 ? 'es' : ''} of singing not in the written lyrics ${extra.length > 1 ? 'were' : 'was'} heard and written down as lines marked "heard".`].filter(Boolean).join(' '); } }
  catch (error) { if (signal?.aborted) throw error; }
  return song;
}

// A song with videos cut to it is laid out as a timeline: the song card is stretched to its length and every cut's cards
// stand right under the stretch of the song they belong to. `cuts`: [{ at, seconds }] sorted by at. Returns how many
// pixels a second takes and, for each cut, where its column begins (relative to the left edge of the song card) and
// which lane it stands in when two cuts are too short to stand side by side.
export const SONG_LAYOUT = Object.freeze({ column: 400, minScale: 24, maxScale: 110, minWidth: 900, maxWidth: 30000 });
export function layoutSong(seconds, cuts) {
  const slots = cuts.map((cut, index) => (cuts[index + 1] ? cuts[index + 1].at : Math.max(seconds, cut.at + 2)) - cut.at).filter(slot => slot > 0.2), shortest = slots.length ? Math.min(...slots) : seconds;
  let scale = Math.max(SONG_LAYOUT.minScale, Math.min(SONG_LAYOUT.maxScale, SONG_LAYOUT.column / shortest));
  scale = Math.max(SONG_LAYOUT.minWidth / seconds, Math.min(SONG_LAYOUT.maxWidth / seconds, scale));
  const ends = [], columns = cuts.map(cut => { const x = Math.round(cut.at * scale); let lane = ends.findIndex(end => x >= end); if (lane < 0) lane = ends.length; ends[lane] = x + SONG_LAYOUT.column; return { x, lane }; });
  return { scale, width: Math.round(seconds * scale), columns };
}

// The bar line nearest to a moment of the song, when one is near enough.
export function nearestBar(song, time, within = 0.75) { let best = null; for (const bar of song?.bars || []) if (Math.abs(bar - time) <= within && (best === null || Math.abs(bar - time) < Math.abs(best - time))) best = bar; return best; }

// A cut list against its song: the cuts follow one another without a gap from the first second to the last, each
// is a length a video can be, and no sung line is cut through. cuts: [{ title, at, seconds, sing }], in any order.
export function lintSongCuts(cuts, song) {
  const problems = [], list = cuts.filter(cut => Number.isFinite(cut.at)).sort((a, b) => a.at - b.at), name = cut => cut.title || `the cut at ${cut.at}`;
  if (!list.length) return ['No video card says where in the song it sits ("at").'];
  if (list[0].at > SONG_CUT.slack) problems.push(`The first cut starts at ${list[0].at}, not at 0: the song has no picture before it.`);
  list.forEach((cut, index) => { const next = list[index + 1], until = next ? next.at : song.seconds, slot = round(until - cut.at);
    if (slot < SONG_CUT.min - SONG_CUT.slack) problems.push(`${name(cut)} lasts ${slot} s until the next cut: a video is at least ${SONG_CUT.min} s.`);
    if (slot > SONG_CUT.max + SONG_CUT.slack) problems.push(`${name(cut)} lasts ${slot} s until the next cut: a video is at most ${SONG_CUT.max} s — cut it in two.`);
    if (Number.isFinite(cut.seconds) && cut.seconds + SONG_CUT.slack < Math.min(slot, SONG_CUT.max)) problems.push(`${name(cut)} is ${cut.seconds} s long but has to fill ${slot} s: set "seconds" to ${Math.min(SONG_CUT.max, Math.ceil(slot - SONG_CUT.slack))}.`);
    if (next) for (const line of song.lines || []) if (line.from + (line.about ? 1 : 0.25) < next.at && line.to - (line.about ? 1 : 0.25) > next.at) { problems.push(`The cut at ${next.at} falls inside the sung line "${line.text.slice(0, 40)}" (${line.from}–${line.to}): cut before or after the line.`); break; } });
  // Where the singer sings, there are words to sing: a performance cut holds lines and little else.
  if (song.lines?.length) { let running = 0; list.forEach((cut, index) => { const until = list[index + 1] ? list[index + 1].at : song.seconds, sung = song.lines.filter(line => line.to - 0.25 > cut.at && line.from + 0.25 < until);
    running = cut.sing ? running + 1 : 0; if (running === 3) problems.push(`${name(cut)} is the third performance cut running: put an image cut between, or make one of the three an image cut.`);
    if (!cut.sing) return;
    if (!sung.length) { problems.push(`${name(cut)} is a performance cut, but no line is sung between ${cut.at} and ${round(until)}: make it an image cut ("sing" left out).`); return; }
    const lead = round(sung[0].from - cut.at), tail = round(until - sung.at(-1).to);
    if (lead > SONG_CUT.lead) problems.push(`${name(cut)} begins ${lead} s before its first line ("${sung[0].text.slice(0, 30)}" at ${sung[0].from}): the singer would stand there with nothing to sing. Begin it nearer the line and give the seconds before to an image cut.`);
    if (tail > SONG_CUT.tail) problems.push(`${name(cut)} goes on ${tail} s after its last line ("${sung.at(-1).text.slice(0, 30)}" ends at ${sung.at(-1).to}): end it nearer the line and give the seconds after to an image cut.`); }); }
  const end = list.at(-1).at + (Number.isFinite(list.at(-1).seconds) ? list.at(-1).seconds : SONG_CUT.max);
  if (end + SONG_CUT.slack < song.seconds && song.seconds - list.at(-1).at > SONG_CUT.max) problems.push(`The last cut ends at ${round(end)} but the song is ${song.seconds} s long: the end has no picture.`);
  return problems.slice(0, 12);
}
