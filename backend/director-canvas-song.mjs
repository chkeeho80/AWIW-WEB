// A song on the clock, for videos that are cut to it: how long it is, where its
// bars fall, where it is loud and quiet, and — when its lyrics are known and the
// app's lyric aligner is ready — when each line is sung. Nothing here changes
// the song; it is what an AI or a person goes by when cutting pictures to it.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { analyzeSong } from '../src/music-video-analysis.js';
import { runFfmpeg } from './film-audio.mjs';
import { probeClip } from './director-canvas-join.mjs';

const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const round = value => Math.round(value * 100) / 100;
export const SONG_CUT = Object.freeze({ min: 2, max: 15, slack: 0.06 });
const SONG_PAD = 1.5, SONG_LINE_TRIES = 8;

// input: the song as a file. folder: a place for working files. align: ({ inputPath, text, duration, signal }) →
// { lines: [{ text, start, end }], sections: [{ label, start, end }] }, or absent when lyrics cannot be aligned here.
export async function measureSong({ ffmpegPath, input, folder, lyrics = '', align, signal }) {
  const { seconds } = await probeClip(ffmpegPath, input, { signal }); if (!(seconds > 0)) throw fail(422, 'This sound could not be read as a song.');
  const song = { seconds: round(seconds) };
  try { const pcm = join(folder, 'song.f32'); await runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '11025', '-f', 'f32le', pcm], { signal });
    const bytes = await readFile(pcm), samples = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + Math.floor(bytes.length / 4) * 4));
    const beat = analyzeSong(samples, 11025, { duration: seconds });
    if (Number.isFinite(beat.bpm) && beat.downbeats.length) { song.bpm = Math.round(beat.bpm); song.bars = beat.downbeats.map(round).filter(time => time >= 0 && time <= seconds).slice(0, 600);
      song.energy = beat.sections.map(part => ({ from: round(part.start), to: round(part.end), level: part.kind })).slice(0, 60); } }
  catch (error) { if (signal?.aborted) throw error; }
  const text = String(lyrics || '').trim();
  if (!text) song.timing = 'no lyrics';
  else if (typeof align !== 'function') { song.timing = 'not measured'; song.note = 'The lyric aligner is not available here: when each line is sung is not known.'; }
  // The aligner is handed the song with a little silence after it: a last syllable it places a few hundredths of a second
  // past the end of the recording is otherwise thrown out as an invalid time, and with it every line.
  // A song made to a length often ends before its words do. The aligner then has words left over with nowhere to put them
  // and fails as a whole — so when all the lines cannot be placed, the last line is left off and it is tried again, until
  // what is asked for is what is really sung. The lines that were left off are told, not hidden.
  else try { const padded = join(folder, 'song-for-lines.flac'); await runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-af', `aresample=16000,apad=pad_len=${Math.round(SONG_PAD * 16000)}`, '-c:a', 'flac', padded], { signal });
    const rows = text.split(/\r?\n/u).map(row => row.trim()).filter(Boolean), tag = row => /^\[[^\]]{1,40}\]$/u.test(row), sung = rows.filter(row => !tag(row)), inside = value => round(Math.min(seconds, Math.max(0, value)));
    const first = count => { const kept = []; let lines = 0; for (const row of rows) { if (tag(row)) { if (lines < count) kept.push(row); continue; } if (lines < count) kept.push(row); lines += 1; } while (kept.length && tag(kept.at(-1))) kept.pop(); return kept.join('\n'); };
    let timed = null, kept = sung.length, why = null;
    for (let tries = 0; kept >= 1 && tries < SONG_LINE_TRIES; tries += 1, kept -= 1) { try { timed = await align({ inputPath: padded, text: first(kept), duration: seconds + SONG_PAD, signal }); break; } catch (error) { if (signal?.aborted) throw error; why ||= error; } }
    if (!timed) throw why || new Error('The lines could not be timed.');
    song.timing = 'measured'; song.lines = timed.lines.map(line => ({ from: inside(line.start), to: inside(line.end), text: String(line.text).slice(0, 200) })).slice(0, 400);
    song.parts = (timed.sections || []).map(part => ({ from: inside(part.start), to: inside(part.end), name: String(part.label || '').slice(0, 40) })).filter(part => part.to > part.from).slice(0, 60);
    if (kept < sung.length) { song.notSung = sung.slice(kept).map(row => row.slice(0, 200)).slice(0, 40); song.note = `Only the first ${kept} of the ${sung.length} lines are in this recording: the song ends before its words do. The lines under "notSung" are not sung.`; } }
  catch (error) { if (signal?.aborted) throw error; song.timing = 'not measured'; song.note = String(error?.message || 'The lines could not be timed.').slice(0, 240); }
  return song;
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
    if (next) for (const line of song.lines || []) if (line.from + 0.25 < next.at && line.to - 0.25 > next.at) { problems.push(`The cut at ${next.at} falls inside the sung line "${line.text.slice(0, 40)}" (${line.from}–${line.to}): cut before or after the line.`); break; } });
  const end = list.at(-1).at + (Number.isFinite(list.at(-1).seconds) ? list.at(-1).seconds : SONG_CUT.max);
  if (end + SONG_CUT.slack < song.seconds && song.seconds - list.at(-1).at > SONG_CUT.max) problems.push(`The last cut ends at ${round(end)} but the song is ${song.seconds} s long: the end has no picture.`);
  return problems.slice(0, 12);
}
