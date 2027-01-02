// The files of a canvas: what was put on it and what it keeps, their small pictures, the moments taken out of its videos, and
// a folder of its own for work that needs one.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath as pathOfUrl } from 'node:url';
import { fail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { madeRows, momentOf, useOf } from './canvas-direct.mjs';
import { inputKey, videoSize } from '../shared/canvas-direct.js';
import { stopped } from './canvas-jobs.mjs';
import { canvasMedia, ID, LIMITS, words } from './canvas-layout.mjs';
import { canvasImageSize } from './canvas-pictures.mjs';
import { frameAt, frameStrip, lastFrame } from './director-canvas-frames.mjs';
import { loudness, probeClip, runFfmpeg } from './director-canvas-join.mjs';
import { canvasFileHeld } from './director-canvas-shared.mjs';
import { extensionForMime } from './media-types.mjs';
import { isObject as plain } from './plain-values.mjs';

const UPLOADS = Object.fromEntries(['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm', 'audio/wav', 'audio/mpeg', 'audio/flac'].map(type => [type, extensionForMime(type).slice(1)]));
// The face a title and the lines of a song are set in when they are laid over a joined video (MaruBuri, with the app's subtitle faces).
const CANVAS_TITLE_FONT = pathOfUrl(new URL('../resources/fonts/mv-subtitles/faces/MaruBuri-SemiBold.otf', import.meta.url));
const CANVAS_CAPTION_FONT = pathOfUrl(new URL('../resources/fonts/mv-subtitles/faces/Pretendard-SemiBold.otf', import.meta.url));

export function createCanvasFiles({ owned, seen, update, atWork, fileRoot, ffmpegPath, readOutput, readAsset }) {
  // (A file copied from another canvas remembers the file it first came from, and keeps the size of a video.)
  async function keepFile(id, bytes, mime, name, { from = null, size: given = null } = {}) {
    const board = owned(id); if (!bytes.length || bytes.length > LIMITS.uploadBytes) throw fail(413, 'This file is too large for the canvas.');
    if (Object.keys(board.files).length >= LIMITS.files) throw fail(409, 'This canvas holds too many files.');
    const size = mime.startsWith('image/') ? canvasImageSize(bytes) : given; if (mime.startsWith('image/') && !size) throw fail(400, 'This picture could not be read.');
    const fileId = randomUUID(), folder = join(fileRoot, id); await mkdir(folder, { recursive: true }); await writeFile(join(folder, fileId + '.' + UPLOADS[mime]), bytes, { flag: 'wx', mode: 0o600 });
    const file = { mime, name: words(name, 200), bytes: bytes.length, ...(size ? { size } : {}), ...(from ? { from: { boardId: from.boardId, fileId: from.fileId } } : {}) };
    await update(id, next => { next.files[fileId] = file; }); return { fileId, ...file };
  }
  // A file another canvas keeps as its own (an upload, a moment taken out of a video, a toned picture, a joined video) is used here
  // as a file of this canvas: copied once, by hand from the add window or by a step. A file this canvas already copied is used again.
  async function bringFile(id, fromId, fileId) { const board = owned(id), source = owned(fromId), file = source.files?.[fileId]; if (!file) throw fail(404, 'That file is not on that canvas.');
    if (fromId === id) return { fileId, ...file };
    const root = file.from || { boardId: fromId, fileId }, here = Object.entries(board.files).find(([key, row]) => board.id === root.boardId && key === root.fileId || row.from?.boardId === root.boardId && row.from?.fileId === root.fileId);
    if (here) return { fileId: here[0], ...here[1] };
    return keepFile(id, await readFile(filePath(source, fileId)), file.mime, file.name, { from: root, size: file.size }); }
  async function upload(id, body) {
    if (plain(body?.from)) { if (!ID.test(body.from.boardId || '') || !ID.test(body.from.fileId || '')) throw fail(400, 'Say which canvas and which of its files.'); return bringFile(id, body.from.boardId, body.from.fileId); }
    owned(id); const match = plain(body) && typeof body.dataUrl === 'string' && body.dataUrl.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/), mime = match && (match[1] === 'audio/x-wav' || match[1] === 'audio/wave' ? 'audio/wav' : match[1] === 'audio/mp3' ? 'audio/mpeg' : match[1]);
    if (!match || !UPLOADS[mime]) throw fail(400, 'Use a PNG, JPEG or WebP picture, an MP4 or WebM video, or a WAV, MP3 or FLAC sound.');
    return keepFile(id, Buffer.from(match[2], 'base64'), mime, body.name);
  }
  const filePath = (board, fileId) => { const file = board.files[fileId]; if (!file) throw fail(404, 'This file was not found.'); return join(fileRoot, board.id, fileId + '.' + UPLOADS[file.mime]); };
  // A small picture of a file the canvas keeps, made once and kept beside it (a picture scaled down, a video's first moment):
  // the library's canvas page shows dozens at once, and reading the originals for them was 50 MB for one canvas.
  const thumbsMaking = new Map(); let thumbsRunning = 0; const thumbsWaiting = [];
  const thumbSlot = async work => { if (thumbsRunning >= 3) await new Promise(go => thumbsWaiting.push(go)); thumbsRunning += 1; try { return await work(); } finally { thumbsRunning -= 1; thumbsWaiting.shift()?.(); } };
  async function makeThumb(source, target, video) { await mkdir(dirname(target), { recursive: true }); const temp = target + '.' + randomUUID() + '.jpg';
    const ffmpeg = await ffmpegAt(), run = seek => runFfmpeg(ffmpeg, [...(seek ? ['-ss', '0.5'] : []), '-i', source, '-frames:v', '1', '-vf', "scale='min(480,iw)':-2", '-q:v', '4', temp]);
    try { try { await run(video); } catch (error) { if (!video) throw error; await run(false); } await stat(temp); await replaceAtomicFile(temp, target); } finally { await rm(temp, { force: true }).catch(() => {}); } }
  async function openThumb(id, fileId) { const board = await seen(id), file = board.files?.[fileId]; if (!file) throw fail(404, 'This file was not found.'); if (!/^(?:image|video)\//.test(file.mime || '')) return openFile(id, fileId);
    return keptThumb(board.id, fileId, target => makeThumb(filePath(board, fileId), target, /^video\//.test(file.mime))); }
  async function keptThumb(id, name, make) { const target = join(fileRoot, id, 'thumbs', name + '.jpg');
    if (!(await stat(target).catch(() => null))) { if (!thumbsMaking.has(target)) thumbsMaking.set(target, thumbSlot(() => make(target)).finally(() => thumbsMaking.delete(target))); await thumbsMaking.get(target); }
    return { handle: await open(target, 'r'), mime: 'image/jpeg', cacheKey: name + ':thumb' }; }
  // The same for what a card made that is still ComfyUI's file: a canvas of hundreds of cards seen from afar reads these.
  const outputThumb = result => `out-${result.promptId}-${Number(result.index) || 0}`;
  async function openOutputThumb(id, promptId, index) { const board = await seen(id), made = madeRows(board).find(row => row?.promptId === promptId && (Number(row.index) || 0) === index);
    if (!made || !['image', 'video'].includes(made.kind)) throw fail(404, 'This file was not found.');
    return keptThumb(id, outputThumb(made), async target => { const source = target + '.' + randomUUID() + '.in'; await mkdir(dirname(target), { recursive: true });
      try { await writeFile(source, await readOutput(board.environmentId, promptId, index)); await makeThumb(source, target, made.kind === 'video'); } finally { await rm(source, { force: true }).catch(() => {}); } }); }
  /** A moment of what a card shows, small: what goes into the card made from it is seen as it is. */
  async function openMoment(id, nodeId, view) { const board = owned(id), node = board.nodes.find(row => row.id === nodeId), item = node && canvasMedia(board, node); if (item?.kind !== 'video') throw fail(404, 'This file was not found.');
    const use = useOf(board, node), key = inputKey('from', item.key, use, view);
    return keptThumb(id, 'see-' + createHash('sha256').update(key).digest('hex').slice(0, 32), async target => { const { default: sharp } = await import('sharp'); await mkdir(dirname(target), { recursive: true }); await sharp(await bytesOf(board, momentOf(item, view, use, key))).resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(target); }); }
  async function sweepOutputThumbs(board) { const folder = join(fileRoot, board.id, 'thumbs'), used = new Set(madeRows(board).filter(row => row?.promptId).map(row => outputThumb(row) + '.jpg'));
    for (const name of await readdir(folder).catch(() => [])) if (name.startsWith('see-') || name.startsWith('out-') && !used.has(name)) await rm(join(folder, name), { force: true }).catch(() => {}); }
  async function openFile(id, fileId) { const board = owned(id); return { handle: await open(filePath(board, fileId), 'r'), mime: board.files[fileId].mime, cacheKey: fileId }; }
  // Moments taken out of a video (its last frame, a strip of three) are kept for a while: the same one is asked for several times in a row.
  const frames = new Map(), kept = (key, make) => { if (!frames.has(key)) { frames.set(key, make().catch(error => { frames.delete(key); throw error; })); if (frames.size > 40) frames.delete(frames.keys().next().value); } return frames.get(key); };
  const ffmpegAt = async () => ffmpegPath ??= (await import('ffmpeg-static')).default;
  // (One the app was closed in the middle of is left behind: it goes when the app starts.)
  const swept = readdir(fileRoot).then(names => Promise.all(names.filter(name => /^work-[0-9a-f-]{36}$/.test(name)).map(name => rm(join(fileRoot, name), { recursive: true, force: true }))), () => {});
  /** Work done in a folder of its own, which goes when it is over: work({ folder, ffmpegPath, put }), where put(item, name) writes one of the canvas's things into it and says where. */
  async function inFolder(board, work) { await swept; const folder = join(fileRoot, 'work-' + randomUUID()); await mkdir(folder, { recursive: true });
    const put = async (item, name) => { const bytes = await heldBytes(board, item), path = join(folder, typeof name === 'function' ? name(bytes) : name); await writeFile(path, bytes); return path; };
    try { return await work({ folder, ffmpegPath: await ffmpegAt(), put }); } finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); } }
  const fromVideo = (board, item, name, work) => inFolder(board, async ({ folder, ffmpegPath: ffmpeg, put }) => { const output = join(folder, name), more = await work(ffmpeg, await put(item, 'clip.mp4'), output); return { bytes: await readFile(output), ...(more || {}) }; });
  // A video's frame rate and frame count, read once for each file.
  const clipFactsSeen = new Map();
  async function factsOf(board, item) {
    if (!clipFactsSeen.has(item.key)) clipFactsSeen.set(item.key, await inFolder(board, async ({ ffmpegPath: ffmpeg, put }) => { const input = await put(item, 'clip.mp4'), { fps, seconds, width, height } = await probeClip(ffmpeg, input);
      return { fps: Math.round(fps * 1000) / 1000, frames: Math.max(1, Math.round(seconds * fps)), seconds: Math.round(seconds * 1000) / 1000, ...(width && height ? { size: [width, height] } : {}), ...(item.kind === 'audio' ? { loud: await loudness(ffmpeg, input) } : {}) }; }).catch(() => null));
    return clipFactsSeen.get(item.key); }
  async function clipFacts(id, ids) { const board = owned(id), out = {};
    for (const cardId of (Array.isArray(ids) ? ids : []).filter(value => typeof value === 'string').slice(0, 60)) { const node = board.nodes.find(row => row.id === cardId), item = node && canvasMedia(board, node); if (!['video', 'audio'].includes(item?.kind)) continue;
      const facts = await factsOf(board, item); if (facts) out[cardId] = facts; }
    return out; }
  const lastOf = (board, item) => kept(`last:${board.environmentId}:${item.key}`, async () => (await fromVideo(board, item, 'last.png', (ffmpeg, input, output) => lastFrame(ffmpeg, input, output))).bytes);
  const stripOf = (board, item, span = [0, 1]) => kept(`strip:${board.environmentId}:${item.key}:${span.join('-')}`, async () => (await fromVideo(board, item, 'strip.jpg', (ffmpeg, input, output) => frameStrip(ffmpeg, input, output, { span }))).bytes);
  const frameOf = (board, item, at) => kept(`frame:${board.environmentId}:${item.key}:${at}`, async () => (await fromVideo(board, item, 'at.png', (ffmpeg, input, output) => frameAt(ffmpeg, input, output, at))).bytes).catch(() => lastOf(board, item)); // (Made again shorter, it has no such moment any more.)
  /** The part of a picture that is looked at, as large as the video models draw. */
  const closer = async (bytes, [left, top, w, h]) => { const { default: sharp } = await import('sharp'), [width, height] = canvasImageSize(bytes), part = { left: Math.round(left * width), top: Math.round(top * height) }, size = [Math.min(width - part.left, Math.round(w * width)), Math.min(height - part.top, Math.round(h * height))], [wide, high] = videoSize(size, 1344);
    return sharp(bytes).extract({ ...part, width: size[0], height: size[1] }).resize({ width: wide, height: high, fit: 'fill', kernel: 'lanczos3' }).png().toBuffer(); };
  const momentBytes = async (board, { of, at, box }) => { const bytes = await (at === undefined ? lastOf(board, of) : frameOf(board, of, at)); return box ? closer(bytes, box) : bytes; };
  const bytesOf = (board, item) => item.frame ? momentBytes(board, item) : item.fileId ? readFile(filePath(board, item.fileId)) : readOutput(board.environmentId, item.promptId, item.index);
  const heldBytes = async (board, item) => item.assetId ? readAsset(item.assetId) : bytesOf(board, item);
  const mimeOf = (board, item) => item.frame ? 'image/png' : item.fileId ? (board.files[item.fileId] || owned(board.id).files[item.fileId])?.mime || 'image/png' : item.kind === 'audio' ? 'audio/flac' : item.kind === 'video' ? 'video/mp4' : 'image/png';
  const dataUrl = async (board, item) => `data:${mimeOf(board, item)};base64,${(await bytesOf(board, item)).toString('base64')}`;
  const sizeOf = async (board, item) => item.size || (item.assetId ? null : canvasImageSize(await bytesOf(board, item)));
  /** A film made in a folder of its own and kept as a file of the canvas. */
  async function filmByHand(board, job, make) {
    const { signal } = job.controller;
    try { return await inFolder(board, async ({ folder: work, ffmpegPath: ffmpeg, put }) => { const write = (item, name) => { signal.throwIfAborted(); return put(item, name); };
      const keep = async ({ path, size }) => { const fileId = randomUUID(), bytes = (await stat(path)).size; if (Object.keys(owned(board.id).files).length >= LIMITS.files) throw fail(409, 'This canvas holds too many files.');
        await mkdir(join(fileRoot, board.id), { recursive: true }); await rename(path, join(fileRoot, board.id, fileId + '.mp4'));
        await update(board.id, next => { next.files[fileId] = { mime: 'video/mp4', name: words((board.nodes.find(node => node.id === job.nodeId)?.title || 'Joined video') + '.mp4', 200), bytes, size }; }); return fileId; };
      const { path, ...film } = await make({ ffmpegPath: ffmpeg, work, write, signal, keep, fonts: { title: CANVAS_TITLE_FONT, caption: CANVAS_CAPTION_FONT } }); return { fileId: await keep({ path, size: film.size }), ...film }; }); }
    catch (error) { throw error?.name === 'AbortError' ? stopped() : error; }
  }
  // A file of the canvas that nothing names goes, from the canvas and from the disk.
  async function dropUnusedFile(id, fileId) {
    const board = owned(id); if (!board.files[fileId] || canvasFileHeld(board, fileId)) return; const path = filePath(board, fileId);
    await update(id, next => { delete next.files[fileId]; }); await rm(path, { force: true }).catch(() => {}); await rm(join(fileRoot, id, 'thumbs', fileId + '.jpg'), { force: true }).catch(() => {}); }
  // Files of a canvas no card uses any more (earlier passes, joins made again). One is kept when its id is anywhere in the canvas
  // (a card, a result, an earlier take, a request's note), and none goes while something is being made there.
  const ownUnused = board => atWork(board.id) ? [] : Object.keys(board.files || {}).filter(key => !canvasFileHeld(board, key));
  /** They leave the canvas once `send` has put them away; one that could not be put away stays. */
  async function dropOwn(id, send) { const board = owned(id), gone = []; await sweepOutputThumbs(board);
    const unused = ownUnused(board), put = async key => { const path = filePath(board, key); if (await stat(path).catch(() => null) && !await Promise.resolve(send(path)).then(() => true, () => false)) return;
      gone.push(key); await rm(join(fileRoot, board.id, 'thumbs', key + '.jpg'), { force: true }).catch(() => {}); };
    for (let from = 0; from < unused.length; from += 4) await Promise.all(unused.slice(from, from + 4).map(put));
    if (gone.length) await update(id, Object.assign(next => { for (const key of gone) delete next.files[key]; }, { quiet: true }));
    return gone.length; }
  return { keepFile, bringFile, upload, filePath, openFile, openThumb, openOutputThumb, openMoment, inFolder, fromVideo, factsOf, clipFacts, lastOf, stripOf, bytesOf, heldBytes, dataUrl, sizeOf, filmByHand, dropUnusedFile, ownUnused, dropOwn };
}
