// Joining clips into one video for the Director canvas. Every clip is fitted
// into the frame of the first one (letterboxed, never stretched), a clip
// without sound gets silence, and sound laid under the whole (music, a
// narration) is mixed in without changing how loud the clips themselves are.
import { spawn } from 'node:child_process';
import { runFfmpeg } from './film-audio.mjs';

const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });

// What a clip is — its frame, its length, whether it has sound — read from what FFmpeg says about the file.
export function probeClip(ffmpegPath, path, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath) { reject(fail(503, 'FFmpeg is unavailable, so videos cannot be joined.')); return; }
    const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-i', path], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal }), chunks = [];
    child.stderr.on('data', chunk => { if (chunks.length < 64) chunks.push(chunk); });
    child.on('error', error => reject(error.name === 'AbortError' ? error : fail(503, 'FFmpeg could not start, so videos cannot be joined.')));
    child.on('close', () => { const text = Buffer.concat(chunks).toString('utf8'), video = /Stream #[^\n]*: Video: [^\n]*?, (\d{2,5})x(\d{2,5})[ ,\[][^\n]*/.exec(text), time = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text), rate = video && /, (\d+(?:\.\d+)?) fps/.exec(video[0]);
      resolve({ width: video ? Number(video[1]) : 0, height: video ? Number(video[2]) : 0, fps: rate ? Number(rate[1]) : 0, seconds: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0, audio: /Stream #[^\n]*: Audio:/.test(text) }); });
  });
}

// clips: file paths in the order they play. beds: [{ path, gain }] laid under the whole from its start.
// song: { path, from, slots, skips } — the clips are cut to a song: clip n fills exactly slots[n] seconds (cut short, or held
// on its last frame) and begins skips[n] frames in (a video that sings was made beginning that much before its place), the song from `from` on is the one soundtrack at its own level, and the clips' own sound is left out.
export async function joinClips({ ffmpegPath, clips, beds = [], output, signal, song = null }) {
  if (song) return joinToSong({ ffmpegPath, clips, song, output, signal });
  const info = [];
  for (const path of clips) { const item = await probeClip(ffmpegPath, path, { signal }); if (!item.width || !item.height || !(item.seconds > 0)) throw fail(422, 'One of the wired videos could not be read.'); info.push(item); }
  if (!info.length) throw fail(409, 'There is no video to join.');
  const even = value => Math.max(2, Math.round(value / 2) * 2), width = even(info[0].width), height = even(info[0].height), fps = info[0].fps >= 1 && info[0].fps <= 120 ? info[0].fps : 24, total = info.reduce((sum, item) => sum + item.seconds, 0);
  const inputs = [], filters = [], parts = [];
  for (const [index, item] of info.entries()) { inputs.push('-i', clips[index]);
    filters.push(`[${index}:v]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p[v${index}]`,
      item.audio ? `[${index}:a]aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03,afade=t=out:st=${Math.max(0, item.seconds - 0.03).toFixed(3)}:d=0.03[a${index}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${item.seconds.toFixed(3)}[a${index}]`);
    parts.push(`[v${index}][a${index}]`); }
  filters.push(`${parts.join('')}concat=n=${info.length}:v=1:a=1[v][${beds.length ? 'clips' : 'a'}]`);
  // A bed lasts exactly as long as the whole (silence after it ends, a fade at the end), so the mix never changes level;
  // amix halves what it mixes, which the volume after it puts back.
  for (const [index, bed] of beds.entries()) { inputs.push('-i', bed.path);
    filters.push(`[${info.length + index}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${Number(bed.gain) || 1},apad,atrim=duration=${total.toFixed(3)},afade=t=out:st=${Math.max(0, total - 1.5).toFixed(3)}:d=1.5[b${index}]`); }
  if (beds.length) filters.push(`[clips]${beds.map((_, index) => `[b${index}]`).join('')}amix=inputs=${beds.length + 1}:duration=first,volume=${beds.length + 1}[a]`);
  try { await runFfmpeg(ffmpegPath, ['-y', ...inputs, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', output], { signal }); }
  catch (error) { if (error?.name === 'AbortError') throw error; throw fail(422, 'These videos could not be joined. ' + String(error?.message || '').replace(/^Film sound could not be prepared\.\s*/, '').slice(-400)); }
  return { width, height, seconds: Number(total.toFixed(2)), clips: info.length };
}
async function joinToSong({ ffmpegPath, clips, song, output, signal }) {
  const info = [];
  for (const path of clips) { const item = await probeClip(ffmpegPath, path, { signal }); if (!item.width || !item.height || !(item.seconds > 0)) throw fail(422, 'One of the wired videos could not be read.'); info.push(item); }
  if (!info.length || song.slots.length !== info.length || song.slots.some(slot => !(slot > 0))) throw fail(409, 'The videos do not fit the song: every video needs its place in it.');
  const even = value => Math.max(2, Math.round(value / 2) * 2), width = even(info[0].width), height = even(info[0].height), fps = info[0].fps >= 1 && info[0].fps <= 120 ? info[0].fps : 24, total = song.slots.reduce((sum, slot) => sum + slot, 0);
  const inputs = [], filters = [];
  for (const [index] of info.entries()) { inputs.push('-i', clips[index]); const slot = song.slots[index].toFixed(3), skip = Number.isInteger(song.skips?.[index]) && song.skips[index] > 0 ? `trim=start_frame=${song.skips[index]},setpts=PTS-STARTPTS,` : '';
    filters.push(`[${index}:v]${skip}scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${fps},format=yuv420p,tpad=stop_mode=clone:stop_duration=${slot},trim=duration=${slot},setpts=PTS-STARTPTS[v${index}]`); }
  inputs.push('-i', song.path);
  filters.push(`${info.map((_, index) => `[v${index}]`).join('')}concat=n=${info.length}:v=1:a=0[v]`,
    `[${info.length}:a]atrim=start=${Math.max(0, song.from || 0).toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration=${total.toFixed(3)}[a]`);
  try { await runFfmpeg(ffmpegPath, ['-y', ...inputs, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', output], { signal }); }
  catch (error) { if (error?.name === 'AbortError') throw error; throw fail(422, 'These videos could not be joined to the song. ' + String(error?.message || '').replace(/^Film sound could not be prepared\.\s*/, '').slice(-400)); }
  return { width, height, seconds: Number(total.toFixed(2)), clips: info.length, song: true };
}
