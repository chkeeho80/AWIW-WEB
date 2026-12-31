import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fail } from './app-error.mjs';
import { fileContentSignature } from './file-paths.mjs';
import { plainLyricLines, timeSongLyrics } from './song-lyrics.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

// When each lyric line of a song in Library › Music is sung. A person asks for it on a song (it runs the local lyric
// aligner, the same one Home's songs use); the result is kept in a small file of its own per song, tied to the song
// file and to the lyrics it was made from, so a changed file or changed lyrics simply read as "not timed yet".
const VERSION = 1, ID = /^[A-Za-z0-9._:-]{1,200}$/;
const digest = text => createHash('sha256').update(String(text)).digest('hex');
const round = value => Math.round(value * 1000) / 1000;

// The aligner reads three minutes at once: a longer song is handed to longLines({ path, text }), which times it stretch by stretch.
export function createMusicLyricTiming({ dataDir, lyrics, songWords, audioDuration, resolveAudio, longLines } = {}) {
  const root = path.join(dataDir, 'music-lyric-timing');
  const running = new Map(), failed = new Map();
  let queue = Promise.resolve(), closed = false;
  const fileOf = assetId => path.join(root, encodeURIComponent(assetId) + '.json');
  const valid = assetId => { if (typeof assetId !== 'string' || !ID.test(assetId)) throw fail(400, 'Choose a song from the library.'); return assetId; };

  async function profile() {
    try { const row = (await lyrics?.models?.())?.[0]; return { ready: row?.ready === true, limit: Number(row?.maxDurationSeconds) || 180 }; } catch { return { ready: false, limit: 180 }; }
  }
  async function ready() { return (await profile()).ready; }
  async function revision(assetId) {
    const resolved = await resolveAudio(assetId);
    if (typeof resolved?.path !== 'string') throw fail(409, 'The song file is not available.');
    return fileContentSignature(await stat(resolved.path, { bigint: true }));
  }
  async function stored(assetId) {
    try { const value = JSON.parse(await readFile(fileOf(assetId), 'utf8')); return value?.version === VERSION && value.assetId === assetId ? value : null; }
    catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
  }
  async function read(input) {
    const assetId = valid(input), aligner = await ready();
    if (running.has(assetId)) return { assetId, status: 'aligning', ready: aligner };
    const text = await songWords(assetId);
    if (!String(text || '').trim()) return { assetId, status: 'no-lyrics', ready: aligner };
    const record = await stored(assetId);
    if (record && record.lyricsDigest === digest(text)) {
      let current = false; try { current = record.fileRevision === await revision(assetId); } catch { /* the file is gone or moved: not current */ }
      if (current) return { assetId, status: 'timed', ready: aligner, duration: record.duration, lines: record.lines, unsung: record.unsung, modelId: record.modelId, alignedAt: record.alignedAt };
    }
    const note = failed.get(assetId);
    return { assetId, status: note ? 'failed' : 'none', ready: aligner, ...(note ? { note } : {}) };
  }
  async function longSong(assetId, text, duration) {
    const plain = plainLyricLines(text), found = await longLines({ path: (await resolveAudio(assetId)).path, text }), lines = []; let from = 0;
    for (const line of found.lines || []) {
      const at = plain.findIndex((row, index) => index >= from && row.text.slice(0, 200) === line.text); if (at < 0) continue;
      from = at + 1; lines.push({ ...plain[at], start: line.from, end: line.to });
    }
    return { timed: lines.length > 0, note: found.note, duration, lines, unsung: { length: plain.length - lines.length } };
  }
  async function align(assetId) {
    const text = await songWords(assetId), before = await revision(assetId), seconds = await audioDuration(assetId);
    const result = seconds > (await profile()).limit ? await longSong(assetId, text, seconds) : await timeSongLyrics({ lyrics, text, assetId, duration: () => seconds });
    if (!result.timed) throw fail(422, result.note || 'The lyrics could not be placed on this song.');
    if (await revision(assetId) !== before) throw fail(409, 'The song file changed while its lyrics were being placed.');
    const record = { version: VERSION, assetId, lyricsDigest: digest(text), fileRevision: before, duration: round(result.duration), modelId: lyrics?.models ? (await lyrics.models())[0]?.modelId : undefined,
      lines: result.lines.map(line => ({ text: line.text, section: line.section, start: round(line.start), end: round(line.end) })), unsung: result.unsung?.length || 0, alignedAt: new Date().toISOString() };
    await mkdir(root, { recursive: true });
    const file = fileOf(assetId), temporary = file + '.' + process.pid + '.tmp';
    await writeFile(temporary, JSON.stringify(record)); await replaceAtomicFile(temporary, file);
  }
  // Starts placing the lyrics of one song; songs asked for at the same time wait their turn.
  async function start(input) {
    const assetId = valid(input);
    if (closed) throw fail(503, 'Lyric timing is stopping.');
    if (running.has(assetId)) return read(assetId);
    if (!(await ready())) throw fail(409, 'The lyric alignment model is not ready. Prepare it in Model Hub first.', 'lyric-alignment-not-ready');
    if (!String(await songWords(assetId) || '').trim()) throw fail(409, 'This song has no lyrics to place.');
    failed.delete(assetId);
    const job = queue.then(() => closed ? undefined : align(assetId)).catch(error => { failed.set(assetId, String(error?.message || 'The lyrics could not be placed.').slice(0, 300)); })
      .finally(() => running.delete(assetId));
    running.set(assetId, job); queue = job;
    return read(assetId);
  }
  // A song removed from the library takes its timing with it.
  async function forget(input) { const assetId = valid(input); failed.delete(assetId); await rm(fileOf(assetId), { force: true }); }
  async function close() { closed = true; await queue; }
  return { read, start, forget, close };
}
