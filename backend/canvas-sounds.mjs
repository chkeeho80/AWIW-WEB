// The sounds of a canvas: songs and the lines sung in them, voices, what is said in a video, and the songs, sounds and speech its
// cards make.
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fail } from './app-error.mjs';
import { chosenTake } from './canvas-direct.mjs';
import { binding, fileIndex, mark, sourceId, stopped } from './canvas-jobs.mjs';
import { canvasMedia, canvasPlaceLine, ID, words } from './canvas-layout.mjs';
import { judgeSound, soundtrack } from './director-canvas-frames.mjs';
import { probeClip, runFfmpeg, soundSamples } from './director-canvas-join.mjs';
import { measureSong } from './director-canvas-song.mjs';
import { SOUND_MUSIC_BELOW, soundCourse, soundFlatness } from './director-canvas-sound-measure.mjs';
import { voiceRunMoved, waitForJob } from './job-wait.mjs';
import { mimeTypesFor } from './media-types.mjs';
import { isObject as plain } from './plain-values.mjs';
import { isSong } from '../shared/canvas-short.js';
import { lineLanguage } from '../shared/spoken-lines.js';

const AUDIO_EXT = bytes => bytes.subarray(0, 4).toString('latin1') === 'fLaC' ? 'flac' : bytes.subarray(0, 4).toString('latin1') === 'RIFF' ? 'wav' : bytes.subarray(0, 4).toString('latin1') === 'OggS' ? 'ogg' : 'mp3';
// A song the canvas made or was handed as a file goes to the video engine as the file itself, named for what it really is
// (the engine's reference store takes an uploaded file or a library item, not "what that job made").
export const AUDIO_MIME = mimeTypesFor(['flac', 'wav', 'ogg', 'mp3']);

export function createCanvasSounds({ owned, update, files, jobs, directory, pollMs, lipsync, voice, readSpeech, songLines, songHeard, songWords, songLength, musicGenerate, musicJob, videoSource, assetOf, characterAssets }) {
  const { bytesOf, filePath, fromVideo, heldBytes, inFolder, keepFile } = files, { once, stopPrompt, wait } = jobs;
  async function songUpload(board, item) { const bytes = await bytesOf(board, item), kind = AUDIO_EXT(bytes); return { dataUrl: `data:${AUDIO_MIME[kind]};base64,${bytes.toString('base64')}`, name: (item.fileId && board.files[item.fileId].name) || 'Canvas song.' + kind }; }
  // A character's own voice, kept from a canvas: every video of theirs speaks with it from then on.
  const voiceRoot = join(directory, 'voices');
  async function ownVoice(characterId) { if (!ID.test(characterId || '')) return null;
    for (const kind of ['wav', 'mp3', 'flac', 'ogg']) { const path = join(voiceRoot, `${characterId}.${kind}`), info = await stat(path).catch(() => null); if (info?.isFile()) return { path, kind, stamp: Math.round(info.mtimeMs) }; }
    return null; }
  async function own(id, body) { const board = owned(id), characterId = String(body?.characterId || '');
    if (typeof characterAssets !== 'function') throw fail(503, 'Characters cannot be changed from the canvas here.');
    if (!ID.test(characterId)) throw fail(400, 'Choose the character.');
    const change = {};
    // Their own voice: a few seconds of them speaking, from a sound card (an added file or a made line) — kept with the canvases.
    // From a video card as well: a short video of them saying a line, made by the video model in its own voice (how Leo's voice was
    // found — three such videos, one picked by ear); its sound is taken out and kept.
    if (body?.voice !== undefined) { const node = board.nodes.find(row => row.id === body.voice?.nodeId), item = node && (node.kind === 'audio' && node.mode !== 'music' || node.kind === 'video' && node.mode !== 'join') ? canvasMedia(board, node) : null;
      if (!item) throw fail(400, 'Choose a sound or video card that holds the voice.');
      const bytes = node.kind === 'video' ? (await fromVideo(board, item, 'voice.wav', (ffmpeg, input, output) => runFfmpeg(ffmpeg, ['-i', input, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', output])).catch(() => { throw fail(409, 'This video has no sound to keep as a voice.'); })).bytes : await heldBytes(board, item);
      if (!Buffer.isBuffer(bytes) || bytes.length < 1000 || bytes.length > 16 * 1024 ** 2) throw fail(400, 'The voice sample cannot be used.');
      await mkdir(voiceRoot, { recursive: true }); for (const kind of Object.keys(AUDIO_MIME)) await rm(join(voiceRoot, `${characterId}.${kind}`), { force: true });
      await writeFile(join(voiceRoot, `${characterId}.${AUDIO_EXT(bytes)}`), bytes, { mode: 0o600 }); change.voice = { text: words(body.voice.text, 300).replace(/[\r\n]+/g, ' ').trim() }; }
    if (!Object.keys(change).length) throw fail(400, 'Say what to keep: a voice.');
    return { character: await characterAssets(characterId, change) }; }
  // A line of a song is put where it is sung — by hand (dragged along the song) or by an AI: the same step either way.
  // The lines beside it give way: none begins before the one before it, and none runs into the next.
  async function line(id, body) { const board = owned(id); if (!plain(body) || !board.songs?.[body.nodeId]) throw fail(400, 'Choose a line of a song on this canvas.');
    await update(id, next => { const problem = canvasPlaceLine(next.songs?.[body.nodeId], body.index, Number(body.from), Number(body.to)); if (problem) throw fail(400, problem); }); return { song: owned(id).songs[body.nodeId] }; }
  /** A stretch of a sound, handed to the video engine. */
  const stretchFor = (board, item, from, to) => once(`sung:${board.environmentId}:${item.key}:${from}:${to}`, async () => sourceId(await videoSource(board.environmentId, { ...(item.assetId ? { assetId: item.assetId } : await songUpload(board, item)), mediaType: 'audio', trimStart: from, trimEnd: to })));
  /** A character's own voice, handed to the video engine. */
  const ownVoiceFor = (env, item) => once(`${item.key}:${env}`, async () => sourceId(await videoSource(env, { dataUrl: `data:${AUDIO_MIME[item.ownVoice.kind]};base64,` + (await readFile(item.ownVoice.path)).toString('base64'), mediaType: 'audio', name: `Character voice.${item.ownVoice.kind}` })));
  const measuring = new Map(), retimed = new Set();
  /** The words a song card's song was made with. */
  const songText = (board, node) => ((chosenTake(board, node.id)?.settings || node.settings)?.lyrics || '').trim();
  // (Asked for twice at once — by the card that just made the song and by an AI about to plan with it — it is measured once.)
  function measure(id, nodeId, signal) {
    const board = owned(id), node = board.nodes.find(row => row.id === nodeId), item = node?.kind === 'audio' && node.mode === 'music' ? canvasMedia(board, node) : null;
    // (A song whose lines could not be timed is tried once more in each run of the app: the aligner may not have been ready.
    // So is one measured before songs were drawn: it has no shape to draw yet; and one timed on a voice not known to be its own.)
    if (!item) return Promise.resolve(null);
    const known = board.songs?.[nodeId]?.key === item.key ? board.songs[nodeId] : null, again = known && (known.timing === 'not measured' || known.timing === 'no lyrics' && (songText(board, node) || isSong(board.short)) || !Array.isArray(known.wave) || known.onVoice && node.vocalsFor !== item.key) && !retimed.has(`${id}:${nodeId}:${item.key}`);
    if (known && !again) return Promise.resolve(known); if (again) retimed.add(`${id}:${nodeId}:${item.key}`);
    const key = `${id}:${nodeId}:${item.key}`; if (!measuring.has(key)) measuring.set(key, measureNow(id, node, item, signal).finally(() => measuring.delete(key))); return measuring.get(key);
  }
  async function measureNow(id, node, item, signal) {
    const board = owned(id), nodeId = node.id;
    return inFolder(board, async ({ folder, ffmpegPath: ffmpeg, put }) => { const input = await put(item, bytes => 'song.' + AUDIO_EXT(bytes));
      // The words of a song from the library are the ones it was made with.
      const lyrics = songText(board, node) || (item.assetId && typeof songWords === 'function' ? await Promise.resolve(songWords(item.assetId)).catch(() => '') : '') || '';
      // The voice alone, when the lip-sync component is there to take the band out (kept with the song card for lip sync too).
      let sung = null, apart = ''; const listen = !lyrics; if ((lyrics || listen) && (await lipsync?.status().catch(() => null))?.ready) try { const fileId = await vocalsOf(id, nodeId, signal), file = owned(id).files[fileId];
        if (file) sung = filePath(owned(id), fileId); } catch (error) { if (signal?.aborted) throw error; apart = String(error?.message || error).slice(0, 300); }
      let late = false; const hear = typeof voice?.putSource === 'function' ? args => songHear({ ...args, late: () => { late = true; } }) : undefined;
      const song = await measureSong({ ffmpegPath: ffmpeg, input, folder, lyrics, voice: sung, listen: listen && (Boolean(sung) || isSong(board.short)), align: typeof songLines === 'function' ? songLines : undefined, hear, hearAll: songHeard, signal });
      if (late) song.unheard = true; // the screen says part of the song was not listened to (the transcriber stood still)
      if (apart) song.note = [song.note, 'The voice could not be taken out of the song, so the lines were placed on the whole mix: ' + apart].filter(Boolean).join(' ');
      await update(id, next => { if (next.nodes.some(row => row.id === nodeId)) next.songs = { ...(next.songs || {}), [nodeId]: { key: item.key, ...song } }; });
      return owned(id).songs?.[nodeId] || null; });
  }
  // A transcription run, waited on until it is over; null when, once started, it stood still (no change in its phase or progress) for
  // five minutes — it is then cancelled and late() is called, so the card can say what was not listened to.
  async function transcribed(run, signal, late) {
    if (!['queued', 'running'].includes(run?.status)) return run;
    const tooLong = Symbol('too long');
    try {
      return await waitForJob({ read: () => voice.get(run.id), signal, intervalMs: Math.max(250, pollMs), timeoutMs: 5 * 60000, sleepFirst: true, progress: voiceRunMoved,
        done: row => !['queued', 'running'].includes(row?.status), cancel: () => voice.cancel?.(run.id), timedOut: () => Object.assign(new Error('Too long.'), { [tooLong]: true }) });
    } catch (error) { if (error?.[tooLong]) { late?.(); return null; } throw error; }
  }
  // What is sung in a stretch of a song, written down by the app's transcriber — null when it cannot be listened to.
  async function songHear({ inputPath, text, signal, late }) {
    try { const source = await voice.putSource({ name: 'canvas-song-check.wav', dataUrl: 'data:audio/wav;base64,' + (await readFile(inputPath)).toString('base64') });
      const run = await transcribed(await voice.submit({ kind: 'stt', settings: { language: text ? lineLanguage(text) : 'Auto' }, sourceId: source?.id || source?.source?.id }), signal, late);
      return run?.status === 'complete' && typeof run.result?.text === 'string' ? run.result.text : null; }
    catch (error) { if (signal?.aborted) throw error; return null; }
  }
  // Null when it cannot be heard (no transcriber ready): the video is then used unchecked.
  async function hear(board, item, lines, signal) {
    try {
      const { bytes } = await fromVideo(board, item, 'sound.wav', (ffmpeg, input, output) => soundtrack(ffmpeg, input, output, { signal }));
      const source = await voice.putSource({ name: 'canvas-video-check.wav', dataUrl: 'data:audio/wav;base64,' + bytes.toString('base64') });
      const run = await transcribed(await voice.submit({ kind: 'stt', settings: { language: lines.length ? lineLanguage(lines.join(' ')) : 'Auto' }, sourceId: source?.id || source?.source?.id }), signal);
      return run?.status === 'complete' && typeof run.result?.text === 'string' ? judgeSound({ lines, heard: run.result.text }) : null;
    } catch (error) { if (signal?.aborted) throw stopped(); return null; }
  }
  /** What can be told of a sound without ears, in words for an AI: how loud it is along its length, where it is still or stops all at
   *  once, and — `spoken` — the words heard in its first two minutes. '' when it has no sound or cannot be read. */
  const told = new Map();
  async function tell(board, item, spoken, signal) {
    const key = `${board.environmentId}:${item.key}:${spoken}`; if (told.has(key)) return told.get(key);
    let heard = null, course;
    try { await inFolder(board, async ({ folder, ffmpegPath: ffmpeg, put }) => { const input = await put(item, 'heard'); course = soundCourse(await soundSamples(ffmpeg, input, 16000, { signal }));
      if (!spoken || typeof voice?.putSource !== 'function') return; const wav = join(folder, 'heard.wav'); await runFfmpeg(ffmpeg, ['-i', input, '-t', '120', '-vn', '-ac', '1', '-ar', '16000', wav], { signal }); heard = await songHear({ inputPath: wav, signal }); }); }
    catch (error) { if (signal?.aborted) throw error; return ''; }
    if (!course.levels.length) return '';
    const said = heard?.trim(), text = [`${course.seconds} s of sound`, !spoken ? '' : heard === null ? 'whether words are heard in it could not be checked' : said ? `words heard in it: ${JSON.stringify(said.slice(0, 500))} (written down by a machine that mishears)` : 'no words are heard in it',
      ...course.quiet.map(([from, to]) => `nearly silent from ${from} to ${to} s`), ...course.drops.map(row => `stops all at once at ${row.at} s (${row.from} to ${row.to} dB)`), `loudness, ${course.every > 1 ? `every ${course.every} seconds` : 'second by second'}, in dB: ${course.levels.join(' ')}`].filter(Boolean).join('; ') + '.';
    if (!spoken || heard !== null) told.set(key, text); return text;
  }
  // How long a made song is, in seconds (null when it cannot be measured: the song is then used as it is).
  async function lengthOfSong(board, item, signal) {
    if (typeof songLength === 'function') return songLength(item);
    return inFolder(board, async ({ ffmpegPath: ffmpeg, put }) => (await probeClip(ffmpeg, await put(item, 'song'), { signal })).seconds || null).catch(() => { if (signal?.aborted) throw stopped(); return null; });
  }
  /** How much a sound is like noise and not like music (see soundFlatness); null when it cannot be measured. */
  const flatnessOf = (board, item, signal) => inFolder(board, async ({ ffmpegPath: ffmpeg, put }) => soundFlatness(ffmpeg, await put(item, 'sound'), signal)).catch(() => { if (signal.aborted) throw stopped(); return null; });
  /** The voice of a song without its band, written beside it. */
  async function voiceAlone(ffmpeg, folder, input, signal) { const wav = join(folder, 'band.wav'), output = join(folder, 'voice.wav'); await runFfmpeg(ffmpeg, ['-i', input, '-ac', '2', '-ar', '44100', wav], { signal }); await lipsync.separate({ input: wav, output, signal }); return output; }
  // The song's voice alone, kept with the song card the first time it is needed (or asked for) — for the song the card holds: a new one has its own.
  async function vocalsOf(id, songId, signal) {
    const board = owned(id), song = board.nodes.find(row => row.id === songId), item = canvasMedia(board, song);
    if (song?.vocalsFileId && song.vocalsFor === item.key && board.files[song.vocalsFileId]) return song.vocalsFileId;
    if (!lipsync) throw fail(409, 'Lip sync is not available in this app.');
    return inFolder(board, async ({ folder, ffmpegPath: ffmpeg, put }) => { const output = await voiceAlone(ffmpeg, folder, await put(item, bytes => 'given.' + AUDIO_EXT(bytes)), signal);
      const kept = await keepFile(id, await readFile(output), 'audio/wav', words((song.title || 'Song') + ' - vocals.wav', 200));
      await update(id, next => { const row = next.nodes.find(item => item.id === songId); if (row) { row.vocalsFileId = kept.fileId; row.vocalsFor = item.key; } next.layoutRevision += 1; });
      return kept.fileId; });
  }
  /** Makes a planned song or sound. "anew": the finished song a stretch of which is sung again; it is read from the library, where everything made is listed. */
  async function musicByHand(board, settings, job, anew) {
    const env = board.environmentId; let sourceAssetId; if (anew) { sourceAssetId = (await assetOf?.(env, anew.promptId, anew.index))?.assetId; if (!ID.test(sourceAssetId || '')) throw fail(409, 'The library has not listed this song yet. Try again in a moment.'); }
    const started = await musicGenerate(env, { settings: { ...settings, ...(sourceAssetId ? { sourceAssetId } : {}) }, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId; if (!ID.test(promptId || '')) throw fail(502, 'The sound could not be started.'); mark(job, promptId);
    const done = await wait(() => musicJob(env, promptId), null, job.controller.signal, 45 * 60000, () => stopPrompt(env, promptId)), index = fileIndex(done, /\.(flac|mp3|wav|ogg)$/i); if (index < 0) throw fail(409, 'The engine finished without a sound.');
    const item = { kind: 'audio', promptId, index, key: `${promptId}:${index}` }, seconds = await lengthOfSong(board, item, job.controller.signal), effect = settings.recipeId === 'stable-audio-3-sfx';
    const flat = effect ? await flatnessOf(board, item, job.controller.signal) : null; return { promptId, index, ...(seconds ? { seconds } : {}), ...(Number.isFinite(flat) && flat < SOUND_MUSIC_BELOW ? { note: 'music' } : {}) };
  }
  /** Says a planned text. Without a direction, what it is to sound like goes in with the words heard in it: those it was made with, or as the app's transcriber hears them. */
  async function speechByHand(board, plan, job) {
    const { signal } = job.controller; let settings = plan.body;
    if (plan.kept) { const kept = (await voice.voices()).find(item => item.id === plan.kept); if (!kept) throw fail(409, 'The voice chosen on this card is no longer kept. Choose another.', 'canvas_voice_gone');
      settings = { ...settings, referenceSourceId: kept.id, ...(settings.direction ? {} : { referenceText: kept.referenceText }) }; }
    else if (plan.heard) { const item = plan.heard.voice || plan.heard.item, manner = Boolean(settings.direction), source = await once(`heard:${manner ? 'voice:' : ''}${item.key}`, async () => { const bytes = item.ownVoice ? await readFile(item.ownVoice.path) : await heldBytes(board, item), kind = AUDIO_EXT(bytes);
        const id = sourceId(await voice.putSource({ name: 'voice.' + kind, dataUrl: `data:${AUDIO_MIME[kind]};base64,${bytes.toString('base64')}` })); if (manner) return { id };
        const run = plan.heard.said ? null : await transcribed(await voice.submit({ kind: 'stt', settings: { language: 'Auto' }, sourceId: id }), signal), text = plan.heard.said || run?.result?.text;
        if (!text?.trim()) throw fail(409, 'What is said in the voice to sound like could not be heard.'); return { id, text: text.trim() }; });
      settings = { ...settings, referenceSourceId: source.id, ...(source.text ? { referenceText: source.text } : {}) }; }
    let run = await voice.submit({ kind: 'tts', settings }); if (!ID.test(run?.id || '')) throw fail(502, 'The voice could not be started.');
    run = await wait(() => voice.get(run.id), run, signal, 15 * 60000, () => Promise.resolve(voice.cancel?.(run.id)).catch(() => {}), voiceRunMoved);
    const saved = await keepFile(board.id, await readSpeech(run.id), 'audio/wav', (board.nodes.find(node => node.id === job.nodeId)?.title || 'Voice') + '.wav'), seconds = await lengthOfSong(owned(board.id), { kind: 'audio', fileId: saved.fileId, key: saved.fileId }, signal);
    const english = run.settings?.direction; return { fileId: saved.fileId, ...(seconds ? { seconds } : {}), ...(english && english !== settings.direction ? { english } : {}) };
  }
  /** When each line is heard, in seconds; null for one that could not be placed, and none at all where nothing could be timed. */
  async function linesHeard(board, item, lines, song, signal) {
    if (typeof songLines !== 'function' || !item) return [];
    try { return await inFolder(board, async ({ folder, ffmpegPath: ffmpeg, put }) => { const input = await put(item, bytes => 'sound.' + AUDIO_EXT(bytes));
      if (!song) { const { seconds } = await probeClip(ffmpeg, input, { signal }), timed = await songLines({ inputPath: input, text: lines.join('\n'), duration: seconds, signal }); return lines.map((_, at) => { const line = timed?.lines?.[at]; return line && line.end > line.start ? [line.start, line.end] : null; }); }
      // (The voice alone is timed better than a whole band, where the lip-sync component is there to take it out.)
      let sung = null; if ((await lipsync?.status().catch(() => null))?.ready) try { sung = await voiceAlone(ffmpeg, folder, input, signal); } catch (error) { if (signal?.aborted) throw error; }
      const timed = (await measureSong({ ffmpegPath: ffmpeg, input, folder, lyrics: lines.join('\n'), voice: sung, align: songLines, hearAll: songHeard, signal })).lines || []; let from = 0;
      return lines.map(line => { const at = timed.findIndex((row, index) => index >= from && row.text?.trim() === line); if (at < 0) return null; from = at + 1; return timed[at].about ? null : [timed[at].from, timed[at].to]; }); }); }
    catch (error) { if (signal?.aborted) throw error; console.warn('AWIW canvas: the lines could not be timed:', error?.message || error); return []; }
  }
  return { ownVoice, own, line, stretchFor, ownVoiceFor, measure, hear, tell, musicByHand, speechByHand, linesHeard };
}
