// Director canvas: boards of free cards — a text, a picture, a video — joined
// by wires. A wire means "this goes into that": the cards wired into a card are
// what it is made from. Layout and content belong to the person and are saved
// as sent; what a card made belongs to the server (results), so saving the
// layout never loses a result and a result never moves a card.
import { isObject as plain } from './plain-values.mjs';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile, rename, open, rm, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { waitForJob, jobOver, jobListingFiles, jobMoved, voiceRunMoved } from './job-wait.mjs';
import { deflateSync } from 'node:zlib';
import { filmImageReferences } from './reminique-references.mjs';
import { canvasFolderName } from './canvas-output-folder.mjs';
import { canvasScope } from './made-by-scope.mjs';
import { createCanvasAsks } from './director-canvas-ai.mjs';
import { wireRole } from '../shared/canvas-direct.js';
import { lineLanguage } from '../shared/spoken-lines.js';
import { createCanvasShorts } from './canvas-short.mjs';
import { danceStretches } from './canvas-mv.mjs';
import { isSong } from '../shared/canvas-short.js';
import { cleanDirectNode, cleanDirectWire, createDirectMaking, madeRows, takesInUse, takesPassed, dropTakes, chooseTake, chosenTake, backToTake, keepTakes, useOf } from './canvas-direct.mjs';
import { convertOldCanvases } from './canvas-from-old.mjs';
import { describeDirect, putSteps, readSteps } from './canvas-direct-steps.mjs';
import { createCardEnglish } from './canvas-direct-english.mjs';
import { probeClip, runFfmpeg, loudness } from './director-canvas-join.mjs';
import { createCanvasCasting } from './director-canvas-cast.mjs';
import { measureSong } from './director-canvas-song.mjs';
import { soundFlatness, SOUND_MUSIC_BELOW } from './director-canvas-sound-measure.mjs';
import { fileURLToPath as pathOfUrl } from 'node:url';
import { lastFrame, frameAt, frameStrip, soundtrack, judgeSound } from './director-canvas-frames.mjs';
import { isEngineOffline } from './comfy-engine-state.mjs';
import { fail } from './app-error.mjs';
import { canvasThingKeys, canvasUseIndex, canvasAlsoIn, canvasFileHeld } from './director-canvas-shared.mjs';
import { mimeTypesFor, extensionForMime } from './media-types.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const KINDS = new Set(['text', 'image', 'video', 'audio', 'character']);
const UPLOADS = Object.fromEntries(['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm', 'audio/wav', 'audio/mpeg', 'audio/flac'].map(type => [type, extensionForMime(type).slice(1)]));
const FULL = 'This canvas holds the most cards it can (2000). Remove cards you no longer need, or go on in a new canvas.';
// boards / files: a person's own canvases and what they made on them are never refused for being many — the numbers only
// keep one canvas file from growing without end (a canvas file of 20000 file rows is still a few MB).
// text: a long script or cut list fits on a text card (200000 characters ≈ a hundred pages); prompt: far past what an
// engine reads. A card over either is refused with its name (cardText), never cut short without a word.
const LIMITS = { boards: 100000, nodes: 2000, wires: 6000, groups: 400, text: 200000, prompt: 8000, name: 160, uploadBytes: 96 * 1024 * 1024, files: 20000 };
const WIDTHS = { text: 300, audio: 300, character: 240 };
const mediaKind = mime => mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image';
// The video model each place ran last: a larger one after another kind of model is given room first.
const VIDEO_LAST_MODEL = new Map();
// The face a title and the lines of a song are set in when they are laid over a joined video (MaruBuri, with the app's subtitle faces).
const CANVAS_TITLE_FONT = pathOfUrl(new URL('../resources/fonts/mv-subtitles/faces/MaruBuri-SemiBold.otf', import.meta.url));
const CANVAS_CAPTION_FONT = pathOfUrl(new URL('../resources/fonts/mv-subtitles/faces/Pretendard-SemiBold.otf', import.meta.url));

const stamp = () => new Date().toISOString();
const clone = value => structuredClone(value);
const words = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
// A card's own writing (text, prompt, lyrics) as the person or the AI wrote it: too long is refused, not cut short.
const cardText = (row, key, max) => { const value = typeof row[key] === 'string' ? row[key] : '';
  if (value.length > max) throw fail(413, `The card "${String(row.title || row.kind || '').slice(0, 80)}" holds ${value.length} characters in its ${key}; a card holds at most ${max}. Split it over more cards.`, 'canvas_card_too_long');
  return value; };
const within = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

// Width and height of a PNG, JPEG or WebP, read from its header.
export function canvasImageSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 32) return null;
  if (buffer.readUInt32BE(0) === 0x89504e47) return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') { const tag = buffer.toString('latin1', 12, 16);
    if (tag === 'VP8X') return [1 + buffer.readUIntLE(24, 3), 1 + buffer.readUIntLE(27, 3)];
    if (tag === 'VP8 ') return [buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff];
    if (tag === 'VP8L') { const bits = buffer.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
    return null; }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) { let at = 2;
    while (at + 9 < buffer.length) { if (buffer[at] !== 0xff) { at++; continue; } const marker = buffer[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buffer.readUInt16BE(at + 7), buffer.readUInt16BE(at + 5)];
      if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd9)) { at += 1; continue; }
      at += 2 + buffer.readUInt16BE(at + 2); } }
  return null;
}
const CRC = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pngChunk = (type, data) => { const head = Buffer.alloc(8), tail = Buffer.alloc(4); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1'); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0); return Buffer.concat([head, data, tail]); };
// A plain white picture: "change the whole picture" for the picture editor.
export function canvasWhitePng(width, height) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.alloc(1 + width * 3, 0xff); row[0] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), pngChunk('IEND', Buffer.alloc(0))]);
}

// A picture cut to another shape without squeezing it: null when its shape is already that one (within 2 %), else the largest
// part of that shape, centred on what draws the eye, made the given size.
async function fitShape(buffer, width, height, known = null) { const { default: sharp } = await import('sharp');
  const meta = known ? { width: known[0] ?? known.width, height: known[1] ?? known.height } : await sharp(buffer).metadata();
  if (!(meta.width > 0 && meta.height > 0) || Math.abs(meta.width / meta.height - width / height) <= 0.02 * (width / height)) return null;
  if (!buffer) throw new Error('The picture is needed to cut it.');
  return sharp(buffer).resize({ width, height, fit: 'cover', position: sharp.strategy.attention }).png().toBuffer();
}

export function cleanCanvasLayout(body, files = {}) {
  const nodes = [], seen = new Set();
  for (const row of Array.isArray(body?.nodes) ? body.nodes.slice(0, LIMITS.nodes) : []) {
    if (!plain(row) || !ID.test(row.id || '') || seen.has(row.id) || !KINDS.has(row.kind)) continue; seen.add(row.id);
    const node = { id: row.id, kind: row.kind, title: words(row.title, 120), x: Math.round(within(row.x, -1e6, 1e6, 0)), y: Math.round(within(row.y, -1e6, 1e6, 0)), w: Math.round(within(row.w, 180, 1600, WIDTHS[row.kind] || 360)) };
    if (Array.isArray(row.size) && row.size.length === 2 && row.size.every(part => Number.isInteger(part) && part > 0 && part < 20000)) node.size = [row.size[0], row.size[1]];
    if (row.kind === 'text') node.text = cardText(row, 'text', LIMITS.text);
    else if (row.kind === 'character') { const about = words(row.about, 2000).trim(); if (about) node.about = about;
      node.pictures = (Array.isArray(row.pictures) ? row.pictures : []).filter(item => plain(item) && ID.test(item.assetId || '')).slice(0, 16).map(item => ({ assetId: item.assetId, view: words(item.view, 40) }));
      if (ID.test(row.characterId || '')) node.characterId = row.characterId; else if (node.pictures.length) continue; }
    // A card may hold a file put on the canvas, or something from the library.
    else { if (ID.test(row.fileId || '') && files[row.fileId]) node.fileId = row.fileId; else if (ID.test(row.assetId || '')) node.assetId = row.assetId;
      if (row.kind === 'audio') { node.mode = ['music', 'sound'].includes(row.mode) ? row.mode : 'voice';
        // A song card may also hold its voice alone (the vocal track separated from the band).
        if (node.mode === 'music' && ID.test(row.vocalsFileId || '') && String(files[row.vocalsFileId]?.mime || '').startsWith('audio/')) { node.vocalsFileId = row.vocalsFileId; if (typeof row.vocalsFor === 'string') node.vocalsFor = row.vocalsFor.slice(0, 200); } }
      else { if (row.kind === 'video' && row.mode === 'join') node.mode = 'join';
        // (What a viewer must see in it, as it was written on a canvas of before 2026-12-27.)
        const intent = words(row.intent, 400).trim(); if (intent) node.intent = intent; } }
    nodes.push(cleanDirectNode(row, node));
  }
  const wires = [], pairs = new Set(), card = id => nodes.find(node => node.id === id);
  for (const row of Array.isArray(body?.wires) ? body.wires.slice(0, LIMITS.wires) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !card(row.from) || !card(row.to) || row.from === row.to || pairs.has(row.from + '>' + row.to)) continue;
    const role = wireRole(row, card(row.from), card(row.to), wires); if (!role) continue;
    pairs.add(row.from + '>' + row.to); wires.push({ id: row.id, from: row.from, to: row.to, role, ...cleanDirectWire(row) });
  }
  const groups = [];
  for (const row of Array.isArray(body?.groups) ? body.groups.slice(0, LIMITS.groups) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !Array.isArray(row.nodeIds)) continue;
    const nodeIds = [...new Set(row.nodeIds.filter(id => seen.has(id)))]; if (nodeIds.length) groups.push({ id: row.id, name: words(row.name, 120), nodeIds, ...(row.folded === true ? { folded: true } : {}) });
  }
  return { nodes, wires, groups };
}

// A line of a song put where it is sung. Returns what is wrong with the request, or null when the line was placed.
export function canvasPlaceLine(song, index, from, to) { const line = Number.isInteger(index) ? song?.lines?.[index] : null; if (!line) return 'that line of the song was not found.';
  const before = song.lines[index - 1], after = song.lines[index + 1];
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > song.seconds + .01 || to - from < .15 || before && from < before.from + .05 || after && to > after.to - .05) return 'a line stays inside the song, begins after the line before it begins and ends before the line after it ends.';
  line.from = Math.round(from * 100) / 100; line.to = Math.round(Math.min(song.seconds, to) * 100) / 100; delete line.about; line.byHand = true;
  if (before && before.to > line.from) before.to = line.from; if (after && after.from < line.to) after.from = line.to;
  song.timing = song.lines.some(row => row.about) || song.untimed?.length ? 'partly measured' : 'measured'; return null; }

// What a card holds: what it made, a file put on the canvas, or something from the library.
export function canvasMedia(board, row) {
  const now = board.results?.[row.id], take = now?.status !== 'done' ? chosenTake(board, row.id) : null, result = take ? { ...take, status: 'done' } : now;
  if (result?.status === 'done') return result.fileId ? { kind: result.kind, fileId: result.fileId, key: result.fileId } : { kind: result.kind, promptId: result.promptId, index: result.index, key: `${result.promptId}:${result.index}` };
  const file = row.fileId && board.files?.[row.fileId]; if (file) return { kind: mediaKind(file.mime), fileId: row.fileId, key: row.fileId, ...(file.size ? { size: file.size } : {}) };
  return row.assetId && row.kind !== 'character' && row.kind !== 'text' ? { kind: row.kind, assetId: row.assetId, key: row.assetId, ...(row.size ? { size: row.size } : {}) } : null;
}

export async function createDirectorCanvas({ onCopiesReleased = () => {}, leftIn = null, dropFolder = null, ownerless = null, memoryHistory, videoModelPreset = null, modelChoices = null, lipsync = null, directory, imageGenerate, imageJob, imageEdit, videoCatalog, videoGenerate, videoJob, videoCancel, videoSource, readOutput, releaseMemory, memoryOf = null, restartComfy = null, songLines, songHeard, songWords, voice, readSpeech, musicGenerate, musicJob, editAssist, motion = null, ai = null, readAsset = null, characters = null, characterAssets = null, keepVideo = null, assetOf = null, forgetAssets = null, assetsOf = null, assetsAt = null, usedAssets = null, recycleAssets = null, songLength = null, ffmpegPath, pollMs = 1500, random = Math.random }) {
  const boardRoot = join(directory, 'boards'), fileRoot = join(directory, 'files'), trashRoot = join(directory, 'trash');
  await mkdir(boardRoot, { recursive: true }); await mkdir(fileRoot, { recursive: true });
  await convertOldCanvases([boardRoot, trashRoot], join(directory, 'before-one-kind'));
  const boards = new Map(), locks = new Map(), queue = [], sources = new Map(); let active = null, pump = null, closed = false;
  for (const name of await readdir(boardRoot)) { if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
    try { const board = JSON.parse(await readFile(join(boardRoot, name), 'utf8')); if (plain(board) && ID.test(board.id || '') && board.id + '.json' === name) {
      // Nothing is being made when the app starts: what was waiting or running then is told so.
      for (const result of Object.values(board.results || {})) if (['queued', 'running'].includes(result.status)) { result.status = 'failed'; result.error = 'The app was closed while this was being made.'; }
      if (!Number.isInteger(board.layoutRevision)) board.layoutRevision = 1;
      boards.set(board.id, board); } } catch {} }
  const owned = id => { const board = ID.test(id || '') && boards.get(id); if (!board) throw fail(404, 'This canvas was not found.'); return board; };
  const persist = async board => { const file = join(boardRoot, board.id + '.json'), temp = file + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(board), { mode: 0o600 });
    // (On Windows the rename is refused for an instant while anything else has the board's file open — a backup, a virus scan, a tool
    // reading it: a card that had just been made was marked failed with "EPERM … rename". It is tried again for a second.)
    for (let tries = 0; ; tries += 1) { try { await rename(temp, file); return; } catch (error) { if (tries >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) throw error; await new Promise(done => setTimeout(done, 50)); } } };
  // One change at a time per canvas.
  const born = Date.now();
  // (A save that changes nothing — done by itself when a canvas is opened — keeps its "last changed", so opening one does not
  // move it to the top of the list.)
  const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).filter(([, part]) => part !== undefined).sort(([x], [y]) => x.localeCompare(y))) : item);
  const sameBut = (one, two) => canonical({ ...one, revision: 0, updatedAt: '', layoutRevision: 0 }) === canonical({ ...two, revision: 0, updatedAt: '', layoutRevision: 0 });
  const update = (id, change, madeFrom) => { const run = (locks.get(id) || Promise.resolve()).catch(() => {}).then(async () => { const before = owned(id), next = clone(before); await change(next); next.revision += 1; next.updatedAt = change.quiet === true || sameBut(before, next) ? before.updatedAt : stamp(); await persist(next); boards.set(id, next);
      memoryHistory?.commit('canvas',before,next,canvasMedia,madeFrom);
      return next; });
    locks.set(id, run); return run; };
  const state = board => ({ active: active?.boardId === board.id ? { nodeId: active.nodeId, startedAt: active.startedAt } : null, queued: queue.filter(job => job.boardId === board.id).map(job => job.nodeId), ...(board.short ? { short: shorts.state(board.id) } : {}) });
  // What a canvas can hold is told with it, so a screen can say how full it is long before it is.
  const view = board => ({ ...clone(board), state: state(board), limits: { cards: LIMITS.nodes, files: LIMITS.files } });
  const summary = board => {
    // Works library: which preset laid the board out, and its joined film once one is done.
    const joined = board.nodes.filter(node => node.kind === 'video' && node.mode === 'join').map(node => board.results[node.id]).find(result => result?.status === 'done' && result.fileId);
    return { id: board.id, name: board.name, environmentId: board.environmentId, cards: board.nodes.length, createdAt: board.createdAt, updatedAt: board.updatedAt,
      preset: (board.short ? isSong(board.short) ? 'mv' : 'shorts' : null), film: joined ? { fileId: joined.fileId } : null }; };

  async function create(body) {
    if (!plain(body) || !ID.test(body.environmentId || '')) throw fail(400, 'Choose where the canvas makes pictures and videos.');
    if (boards.size >= LIMITS.boards) throw fail(409, 'There are too many canvases. Remove one first.');
    if (body.executionBinding !== undefined && (!plain(body.executionBinding) || JSON.stringify(body.executionBinding).length > 8192)) throw fail(400, 'Provide the current execution binding.');
    const now = stamp(), board = { schemaVersion: 1, id: randomUUID(), name: words(body.name, LIMITS.name).trim() || 'Canvas', environmentId: body.environmentId, ...(body.executionBinding ? { executionBinding: body.executionBinding } : {}),
      revision: 1, layoutRevision: 1, createdAt: now, updatedAt: now, nodes: [], wires: [], groups: [], files: {}, results: {}, direct: true, takes: {}, shown: {} };
    await persist(board); boards.set(board.id, board);
    memoryHistory?.commit('canvas',null,board,canvasMedia);
    return view(board);
  }
  // The layout is saved whole, so it is only taken from a screen that has seen the latest one: a window left open
  // with an older layout cannot wipe cards (and what they made) that were added somewhere else.
  async function save(id, body) {
    if (!plain(body)) throw fail(400, 'Provide the canvas.');
    // Nothing is dropped quietly: a canvas that would hold more than it can is refused whole, with what to do about it.
    if (Array.isArray(body.nodes) && body.nodes.length > LIMITS.nodes) throw fail(409, FULL, 'canvas_full');
    if (Array.isArray(body.wires) && body.wires.length > LIMITS.wires || Array.isArray(body.groups) && body.groups.length > LIMITS.groups) throw fail(409, 'This canvas has more wires or groups than it can hold. Remove some, or go on in a new canvas.', 'canvas_full');
    const layout = cleanCanvasLayout(body, owned(id).files), kept = new Set(layout.nodes.map(node => node.id));
    // A character renamed on its card is renamed in the Character menu too: it is one character, wherever it is seen.
    const before = new Map(owned(id).nodes.filter(node => node.kind === 'character').map(node => [node.id, node.title || '']));
    const renamed = layout.nodes.filter(node => node.kind === 'character' && node.characterId && (node.title || '').trim() && before.has(node.id) && before.get(node.id) !== node.title);
    // (Renamed only once the save is taken: a save refused as made in an older window renames nobody.)
    const saved = await update(id, board => {
      if (body.layoutRevision !== board.layoutRevision) throw fail(409, 'This canvas was changed in another window. Reload to see it.', 'canvas_changed_elsewhere');
      Object.assign(board, layout); board.layoutRevision += 1; if (typeof body.name === 'string' && body.name.trim()) board.name = words(body.name, LIMITS.name).trim();
      // A copied card shows what its original made.
      for (const [to, from] of Object.entries(plain(body.copies) ? body.copies : {}).slice(0, LIMITS.nodes)) if (kept.has(to) && !board.results[to] && board.results[from]?.status === 'done') board.results[to] = clone(board.results[from]);
      for (const key of Object.keys(board.results)) if (!kept.has(key)) delete board.results[key]; keepTakes(board, kept, plain(body.copies) ? body.copies : {}); });
    for (const node of renamed) await casting.rename(node.characterId, node.title).catch(() => {});
    return view(saved);
  }
  // Steps taken by something other than the screen (an AI, a preset): cards are put down, wired, written and removed
  // in one go. Screens that have the canvas open show the result within a few seconds.
  // The same rules as a save from the screen: only what a card of its kind may carry is kept.
  function relaid(next) { const layout = cleanCanvasLayout(next, next.files), kept = new Set(layout.nodes.map(node => node.id)); Object.assign(next, layout); next.layoutRevision += 1;
    for (const key of Object.keys(next.results)) if (!kept.has(key)) delete next.results[key]; keepTakes(next, kept); }
  async function apply(id, body) {
    if (!plain(body) || !Array.isArray(body.ops) || !body.ops.length || body.ops.length > 100) throw fail(400, 'Provide 1 to 100 canvas steps.');
    const step = (index, message) => fail(409, `Step ${index + 1}: ${message}`, 'canvas_step_refused');
    // (Asked for by itself after the screen measured its cards: there is nothing to lay out here, so nothing is a change.)
    if (body.ops.every(op => op?.op === 'arrange')) return { refs: {}, added: [], ...outlineOf(owned(id)) };
    const board = owned(id), had = new Set(Object.keys(board.files || {})), brought = new Map(); let done;
    const known = await readSteps(board, body.ops, { step, choices: kind => { if (typeof modelChoices !== 'function') throw fail(409, 'Models cannot be chosen here.'); return modelChoices(board.environmentId, kind); },
      fps: async key => { const card = board.nodes.find(row => row.id === key), item = card && canvasMedia(board, card); return chosenTake(board, key)?.fps || item && item.kind !== 'image' && (await factsOf(board, item))?.fps || 24; } });
    try {
      for (const [index, op] of body.ops.entries()) if (op.op === 'add' && op.fromCanvas !== undefined) { if (!ID.test(op.fromCanvas || '') || !ID.test(op.fileId || '')) throw step(index, 'say which canvas ("fromCanvas") and which of its files ("fileId").');
        brought.set(index, await bringFile(id, op.fromCanvas, op.fileId).catch(error => { throw step(index, String(error?.message || error)); })); }
      await update(id, next => { if (next.nodes.length + body.ops.filter(op => op.op === 'add').length > LIMITS.nodes) throw fail(409, 'The canvas holds the most cards it can (2000).');
        done = putSteps(next, body.ops, known, { step, newId: randomUUID, choose: (board, row) => chooseTake(board, row, making), making: nodeId => making(id, nodeId),
          at: plain(body.at) && Number.isFinite(body.at.x) && Number.isFinite(body.at.y) ? { x: Math.round(body.at.x), y: Math.round(body.at.y) } : null,
          person: op => Array.isArray(op.pictures) && op.pictures.length ? { pictures: op.pictures, name: words(op.name, 120) } : null,
          asset: (index, op) => { const file = brought.get(index)?.fileId || op.fileId, kind = ['image', 'video'].includes(op.kind) ? op.kind : 'audio', held = file && next.files?.[file];
            if (file) return held && String(held.mime).startsWith(kind + '/') ? { fileId: file, ...(held.size ? { size: held.size } : {}) } : null; return ID.test(op.assetId || '') ? { assetId: op.assetId, ...(Array.isArray(op.size) ? { size: op.size } : {}) } : null; } });
        relaid(next); });
    } catch (error) { for (const { fileId } of brought.values()) if (!had.has(fileId)) await dropUnusedFile(id, fileId).catch(() => {}); throw error; }
    return { refs: done.refs, added: done.added, ...(done.ignored.length ? { ignored: done.ignored } : {}), ...outlineOf(owned(id)) };
  }
  // A canvas is put away, not destroyed: its file moves to the trash folder.
  async function remove(id) { const board = owned(id); if (active?.boardId === id || shorts.state(id) || queue.some(job => job.boardId === id)) throw fail(409, 'This canvas is still making something. Stop it first.');
    await mkdir(trashRoot, { recursive: true }); await rename(join(boardRoot, id + '.json'), join(trashRoot, `${id}-${Date.now()}.json`)); boards.delete(id);
    memoryHistory?.commit('canvas', board, null, canvasMedia);
    return { removed: board.id }; }
  // What was put away: listed, brought back, or deleted for good. Deleting for good takes the canvas and its own files
  // (what was uploaded to it and the videos it joined); what it made stays with the engine's output and in Assets.
  const TRASHED = /^([A-Za-z0-9_-]+)-(\d{10,})\.json$/;
  const trashFile = key => { const name = String(key || '') + '.json', match = TRASHED.exec(name); if (!match || !ID.test(match[1])) throw fail(404, 'This is not in the trash.'); return { name, id: match[1], at: Number(match[2]) }; };
  async function trashed() { let names = []; try { names = await readdir(trashRoot); } catch { return []; } const items = [];
    for (const name of names) { const match = TRASHED.exec(name); if (!match || !ID.test(match[1])) continue;
      try { const board = JSON.parse(await readFile(join(trashRoot, name), 'utf8')); if (!plain(board) || board.id !== match[1]) continue;
        items.push({ key: name.slice(0, -5), id: board.id, name: words(board.name, 120), removedAt: new Date(Number(match[2])).toISOString(), cards: Array.isArray(board.nodes) ? board.nodes.length : 0, files: plain(board.files) ? Object.keys(board.files).length : 0 }); } catch {} }
    return items.sort((one, two) => two.removedAt.localeCompare(one.removedAt)); }
  async function restore(key) { const file = trashFile(key); if (boards.has(file.id)) throw fail(409, 'A canvas with the same identity is in the list already.');
    let board; try { board = JSON.parse(await readFile(join(trashRoot, file.name), 'utf8')); } catch { throw fail(404, 'This is not in the trash.'); } if (!plain(board) || board.id !== file.id) throw fail(422, 'This canvas could not be read.');
    for (const result of Object.values(board.results || {})) if (['queued', 'running'].includes(result.status)) { result.status = 'failed'; result.error = 'The app was closed while this was being made.'; }
    if (!Number.isInteger(board.layoutRevision)) board.layoutRevision = 1;
    await rename(join(trashRoot, file.name), join(boardRoot, file.id + '.json')); boards.set(board.id, board); return { restored: board.id, name: board.name }; }
  // Deleting a canvas for good takes everything that canvas made: the pictures, videos and sounds of its cards (earlier takes
  // and passed-over takes too) go to the Recycle Bin, and its own folder (the videos it joined, its copies of what was uploaded
  // to it) is removed. Left alone: what was listed in Assets from it, what a character uses (a place, a voice sample), what any
  // other canvas holds or uses, what is used anywhere else in the app — and everything that came from elsewhere (library items
  // and characters brought in are only pointed at). Asked once it only counts; it does it when told so.
  async function purge(key, confirm) { const file = trashFile(key); let board; try { board = JSON.parse(await readFile(join(trashRoot, file.name), 'utf8')); } catch { throw fail(404, 'This is not in the trash.'); }
    const twin = boards.has(file.id) || (await trashed()).some(row => row.id === file.id && row.key !== key), held = new Set(Object.values(plain(board.kept) ? board.kept : {})), standing = new Set();
    for (const other of boards.values()) { for (const assetId of Object.values(other.kept || {})) held.add(assetId);
      for (const node of other.nodes) { if (node.assetId) held.add(node.assetId); for (const picture of node.pictures || []) if (picture?.assetId) held.add(picture.assetId); } for (const row of madeRows(other)) if (row.promptId) standing.add(row.promptId); }
    // (A canvas that is also in the list, or in the trash a second time, keeps what it made: only this copy of it goes.)
    const prompts = twin || !plain(board) ? [] : [...new Set([...madeRows(board).map(result => result?.promptId), ...(Array.isArray(board.made) ? board.made : [])])].filter(promptId => typeof promptId === 'string' && promptId && !standing.has(promptId));
    const lists = prompts.length && typeof assetsOf === 'function' ? await assetsOf(board.environmentId, prompts) : prompts.map(() => []);
    // (With the library items it took in as its own: those a character still uses stay.)
    const taken = twin || !Array.isArray(board?.madeAssets) ? [] : board.madeAssets.filter(assetId => typeof assetId === 'string' && ID.test(assetId));
    // (And whatever else lies in the folder it saved into: a result its cards no longer name had stayed behind with no owner.)
    const lying = twin || !plain(board) ? [] : await leftIn?.(board) || [];
    // (This canvas's own file in the trash names what it made: it is not a use of them.)
    for (const assetId of (prompts.length || taken.length || lying.length) && typeof usedAssets === 'function' ? await usedAssets({ except: [join(trashRoot, file.name)] }) : []) held.add(assetId);
    const all = [...new Set([...lists.flatMap(list => (list || []).map(item => item.assetId)), ...taken, ...lying])], files = all.filter(assetId => !held.has(assetId)), own = twin || !plain(board.files) ? 0 : Object.keys(board.files).length;
    // (The people it cast for itself and nobody grew go to the Characters' trash, unless another canvas has them on a card.)
    const cast = twin ? [] : [...new Set((board.nodes || []).filter(node => node?.kind === 'character' && ID.test(node.characterId || '')).map(node => node.characterId))].filter(characterId => ![...boards.values()].some(other => other.nodes.some(node => node.characterId === characterId)));
    const found = { files: files.length, left: all.length - files.length, own };
    if (confirm !== true) return { found };
    if (files.length && typeof recycleAssets !== 'function') throw fail(503, 'Files cannot be sent to the Recycle Bin from the canvas here.');
    const sent = new Set(files.length ? await recycleAssets(files) : []), gone = sent.size;
    await rm(join(trashRoot, file.name), { force: true }); if (!twin) await rm(join(fileRoot, file.id), { recursive: true, force: true });
    for (const characterId of cast) await casting.retire(characterId, file.id).catch(() => {});
    if (!twin && plain(board)) await dropFolder?.(board);
    // (What stays, because something else uses it or it could not be sent, has no canvas any more: the general list shows it.)
    ownerless?.(all.filter(assetId => !sent.has(assetId)));
    forgetAssets?.();
    // The start pictures and reference clips only this canvas named are deleted with it (not when a copy of it stays).
    if (!twin) try { void Promise.resolve(onCopiesReleased({ reason: 'deleted-canvas', label: board.name || file.id, text: JSON.stringify(board) })).catch(() => {}); } catch { /* never blocks the deletion */ }
    return { deleted: key, found, gone }; }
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
  // What a card made stays with its canvas, out of the library's general list. Keeping it shows it there: something made here is
  // the same library item, now listed; a joined or added video is copied into the app's Director output folder. The card remembers.
  async function keep(id, body) { const board = owned(id), node = board.nodes.find(row => row.id === body?.nodeId), item = node && canvasMedia(board, node);
    if (!node || !item || item.assetId || !(item.fileId ? node.kind === 'video' : item.promptId)) throw fail(409, 'Choose a card that holds something made here, or a joined or added video.');
    const known = board.kept?.[item.key];
    if (body?.keep === false) { if (known && !item.fileId) { await update(id, next => { delete next.kept[item.key]; }); forgetAssets?.(); } return { assetId: known || null, kept: Boolean(known && item.fileId) }; }
    if (known) return { assetId: known, already: true };
    let assetId;
    if (item.fileId) { if (typeof keepVideo !== 'function') throw fail(503, 'The library cannot take videos from the canvas here.');
      const saved = await keepVideo(filePath(board, item.fileId), words(node.title || board.name || 'Canvas video', 80)); if (!ID.test(saved?.assetId || '')) throw fail(502, 'The video was copied, but the library did not list it.'); assetId = saved.assetId; }
    else { const found = typeof assetOf === 'function' ? await assetOf(board.environmentId, item.promptId, item.index) : null; if (!ID.test(found?.assetId || '')) throw fail(409, 'The library has not listed this yet. Try again in a moment.'); assetId = found.assetId; }
    await update(id, next => { next.kept = { ...(next.kept || {}), [item.key]: assetId }; }); forgetAssets?.(); return { assetId }; }
  // A character's own things, kept from a canvas: the pictures of a place (kept in the library, then named on the character
  // with what is true there), or the voice they speak with. A place of the same name is replaced: chosen again, not added.
  const voiceRoot = join(directory, 'voices');
  async function ownVoice(characterId) { if (!ID.test(characterId || '')) return null;
    for (const kind of ['wav', 'mp3', 'flac', 'ogg']) { const path = join(voiceRoot, `${characterId}.${kind}`), info = await stat(path).catch(() => null); if (info?.isFile()) return { path, kind, stamp: Math.round(info.mtimeMs) }; }
    return null; }
  // (Every picture made on the side for a canvas is written on the canvas it was made for, like a card's takes: the library keeps
  // them out of its general list, and they are cleared with the canvas.)
  const madeOn = (boardId, promptId) => boardId && boards.has(boardId) && ID.test(promptId || '') ? update(boardId, next => { next.made = [...new Set([...(next.made || []), promptId])].slice(-20000); }).catch(() => {}) : null;
  async function own(id, body) { const board = owned(id), characterId = String(body?.characterId || '');
    if (typeof characterAssets !== 'function') throw fail(503, 'Characters cannot be changed from the canvas here.');
    if (!ID.test(characterId)) throw fail(400, 'Choose the character.');
    const change = {};
    // Their own voice: a few seconds of them speaking, from a sound card (an added file or a made line) — kept with the canvases,
    // and from then on the voice every video of theirs speaks with.
    // From a video card as well: a short video of them saying a line, made by the video model in its own voice (how Leo's voice was
    // found — three such videos, one picked by ear); its sound is taken out and kept.
    if (body?.voice !== undefined) { const node = board.nodes.find(row => row.id === body.voice?.nodeId), item = node && (node.kind === 'audio' && node.mode !== 'music' || node.kind === 'video' && node.mode !== 'join') ? canvasMedia(board, node) : null;
      if (!item) throw fail(400, 'Choose a sound or video card that holds the voice.');
      let bytes = item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item);
      if (node.kind === 'video' && Buffer.isBuffer(bytes)) { const folder = join(fileRoot, 'voice-' + randomUUID()); await mkdir(folder, { recursive: true });
        try { ffmpegPath ??= (await import('ffmpeg-static')).default; await writeFile(join(folder, 'clip.mp4'), bytes);
          await runFfmpeg(ffmpegPath, ['-y', '-i', join(folder, 'clip.mp4'), '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', join(folder, 'voice.wav')]); bytes = await readFile(join(folder, 'voice.wav')); }
        catch { throw fail(409, 'This video has no sound to keep as a voice.'); } finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); } } if (!Buffer.isBuffer(bytes) || bytes.length < 1000 || bytes.length > 16 * 1024 ** 2) throw fail(400, 'The voice sample cannot be used.');
      await mkdir(voiceRoot, { recursive: true }); for (const kind of Object.keys(AUDIO_MIME)) await rm(join(voiceRoot, `${characterId}.${kind}`), { force: true });
      await writeFile(join(voiceRoot, `${characterId}.${AUDIO_EXT(bytes)}`), bytes, { mode: 0o600 }); change.voice = { text: words(body.voice.text, 300).replace(/[\r\n]+/g, ' ').trim() }; }
    if (!Object.keys(change).length) throw fail(400, 'Say what to keep: a voice.');
    return { character: await characterAssets(characterId, change) }; }
  // Tidying up: the earlier takes of its cards and what it tried and passed over go to the Recycle Bin. Asked once it only counts; it does it when told so. What is kept, standing on a card, or used
  // anywhere else in the app is left alone.
  async function clear(id, body) { const board = owned(id), standing = new Set(), held = new Set(Object.values(board.kept || {}));
    // (Other canvases count too: what stands on any of them, is kept by any of them, or is used on any of them as a library item.)
    for (const other of boards.values()) { for (const assetId of Object.values(other.kept || {})) held.add(assetId);
      for (const node of other.nodes) { if (node.assetId) held.add(node.assetId); for (const picture of node.pictures || []) if (picture?.assetId) held.add(picture.assetId); const promptId = other.results[node.id]?.promptId; if (promptId) standing.add(promptId); }
      for (const row of other.id === board.id ? takesInUse(other).map(({ row }) => row) : Object.values(other.takes || {}).flat().flatMap(take => [take, ...Object.values(take.bodies || {})])) if (row.promptId) standing.add(row.promptId); }
    const prompts = [...new Set([...takesPassed(board).map(({ row }) => row.promptId).filter(Boolean), ...(board.made || [])])].filter(promptId => !standing.has(promptId));
    const lists = prompts.length && typeof assetsOf === 'function' ? await assetsOf(board.environmentId, prompts) : prompts.map(() => []);
    for (const assetId of typeof usedAssets === 'function' ? await usedAssets() : []) held.add(assetId);
    // (The library items it took in as its own go the same way, one by one: those used anywhere stay, out of the library.)
    const taken = (board.madeAssets || []).filter(assetId => typeof assetId === 'string' && ID.test(assetId)).map(assetId => ({ promptId: '', taken: assetId, assets: [assetId] }));
    const rows = [...prompts.map((promptId, at) => ({ promptId, assets: (lists[at] || []).map(item => item.assetId) })), ...taken], free = rows.filter(row => !row.assets.some(assetId => held.has(assetId)));
    const files = [...new Set(free.flatMap(row => row.assets))], found = { files: files.length, left: rows.length - free.length };
    if (body?.confirm !== true) return { found };
    if (typeof recycleAssets !== 'function') throw fail(503, 'Files cannot be sent to the Recycle Bin from the canvas here.');
    const gone = new Set(files.length ? await recycleAssets(files) : []), cleared = new Set(free.filter(row => !row.taken && row.assets.every(assetId => gone.has(assetId))).map(row => row.promptId));
    await update(id, next => { dropTakes(next, row => cleared.has(row.promptId)); if (next.made) next.made = next.made.filter(promptId => !cleared.has(promptId)); if (next.madeAssets) next.madeAssets = next.madeAssets.filter(assetId => !gone.has(assetId)); });
    forgetAssets?.(); return { found, cleared: { files: gone.size } }; }
  // A line of a song is put where it is sung — by hand (dragged along the song) or by an AI: the same step either way.
  // The lines beside it give way: none begins before the one before it, and none runs into the next.
  function placeLine(next, nodeId, index, from, to, wrong = message => fail(400, message)) { const problem = canvasPlaceLine(next.songs?.[nodeId], index, from, to); if (problem) throw wrong(problem); }
  async function line(id, body) { const board = owned(id); if (!plain(body) || !board.songs?.[body.nodeId]) throw fail(400, 'Choose a line of a song on this canvas.');
    await update(id, next => { placeLine(next, body.nodeId, body.index, Number(body.from), Number(body.to)); }); return { song: owned(id).songs[body.nodeId] }; }
  // The library item a card stands for, so everything the library can do with it is one step away from the card.
  // What the library shows of the canvases (its Canvas space). A card's kind is told by the card: a joining card is the film, a
  // video a cut, a picture marked as a thing or standing with the props a prop, one standing with the places a place.
  const LIBRARY_PLACES = /^(?:장소|Places|기본 장소|Saved places|생성된 장소|Made here)$/, LIBRARY_PROPS = /^(?:소품|Props)$/;
  // A joining card is the finished video only when it is the last join: one that feeds another joining card, or stands in a
  // cut's group (C4b, C6…), joins the shots of one cut and is that cut. (Every join was called a finished video, so a canvas
  // with two cuts made of several shots showed three "finished videos" where only the whole join was one.)
  const libraryPart = (board, node) => (board.wires || []).some(wire => wire.from === node.id && board.nodes.some(other => other.id === wire.to && other.kind === 'video' && other.mode === 'join'))
    || (board.groups || []).some(group => /^C\d/i.test(String(group.name || '').trim()) && group.nodeIds?.includes(node.id));
  const libraryPerson = node => { const picture = (node.pictures || []).find(row => row?.view === 'portrait' && ID.test(row.assetId || '')) || (node.pictures || []).find(row => ID.test(row?.assetId || '')); return picture ? { kind: 'image', assetId: picture.assetId, key: picture.assetId } : null; };
  const libraryKind = (board, node) => { const within = test => (board.groups || []).some(group => test.test(group.name || '') && group.nodeIds?.includes(node.id));
    return node.kind === 'character' ? 'person' : node.kind === 'video' ? (node.mode === 'join' && !libraryPart(board, node) ? 'film' : 'cut') : node.kind === 'audio' ? 'sound' : node.prop === true || within(LIBRARY_PROPS) ? 'prop' : within(LIBRARY_PLACES) ? 'place' : 'picture'; };
  // (On a canvas made by hand a card holds its takes itself: the ones it does not show are the tries of that card, and a person has
  // a body beside the face, or faces nobody has chosen from yet. `part` tells those apart from what the card shows.)
  const libraryTake = ({ node, row }) => ({ node, result: row, part: row.id || row.promptId, item: row.fileId ? { kind: row.kind || 'image', fileId: row.fileId, key: row.fileId } : { kind: row.kind || 'image', promptId: row.promptId, index: row.index, key: `${row.promptId}:${row.index}` } });
  const libraryCards = (board, state) => { const standing = board.nodes.filter(node => node.kind !== 'text').flatMap(node => { const item = canvasMedia(board, node) || node.kind === 'character' && libraryPerson(node); return item ? [{ node, item, result: board.results?.[node.id] }] : []; });
    const cards = state === 'discarded' ? [] : standing, shown = new Set(cards.map(({ item }) => item.key));
    return [...cards, ...(state === 'discarded' ? takesPassed(board) : takesInUse(board)).map(libraryTake).filter(({ item }) => !shown.has(item.key))]; };
  // The faces a cast person was not given: they stay with the Character's record, and are shown among the tries of this canvas.
  const libraryFaces = board => Object.entries(plain(board.castTries) ? board.castTries : {}).flatMap(([nodeId, rows]) => (Array.isArray(rows) ? rows : []).filter(assetId => ID.test(assetId || '')).map(assetId => ({ nodeId, assetId })));
  const libraryPassed = board => { const standing = new Set(madeRows(board).map(result => result?.promptId).filter(Boolean)); return (Array.isArray(board.made) ? board.made : []).filter(promptId => typeof promptId === 'string' && !standing.has(promptId)); };
  // The library's canvas list shows each canvas by a picture of what it made (its finished video first, then a cut, a place, a
  // picture or a prop) and how many of each kind it uses: read from the board itself, so the list needs no request per canvas.
  const libraryAt = item => item.assetId ? { assetId: item.assetId } : item.fileId ? { fileId: item.fileId } : { promptId: item.promptId, index: item.index };
  const libraryCover = (board, cards) => { const kinds = {}, firsts = {}; for (const card of cards) { const kind = libraryKind(board, card.node); kinds[kind] = (kinds[kind] || 0) + 1; if (!firsts[kind] && card.item.kind !== 'audio') firsts[kind] = card.item; }
    const item = ['film', 'cut', 'place', 'picture', 'person', 'prop'].map(kind => firsts[kind]).find(Boolean); return { kinds, cover: item ? { media: item.kind, ...libraryAt(item) } : null }; };
  function libraryList() { return { canvases: [...boards.values()].map(board => { const cards = libraryCards(board, 'used'); return { id: board.id, name: board.name || '', createdAt: board.createdAt || '', updatedAt: board.updatedAt || board.createdAt || '', ...libraryCover(board, cards), used: cards.length, discarded: libraryCards(board, 'discarded').length + libraryPassed(board).length + libraryFaces(board).length }; })
    .filter(row => row.used + row.discarded > 0).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) }; }
  // What stands only as a job's output is matched to its library item in one lookup for each place the jobs ran (one by one took two
  // seconds on a big canvas). rows: { board, item }; each found item is written on its row as assetId.
  async function assetsFor(rows) { const by = new Map();
    for (const row of rows) if (row.item.promptId && !row.assetId) { const env = row.board.environmentId; if (!by.has(env)) by.set(env, []); by.get(env).push(row); }
    for (const [env, list] of by) { const found = typeof assetsAt === 'function' ? await assetsAt(env, list.map(row => ({ promptId: row.item.promptId, index: row.item.index }))).catch(() => [])
        : typeof assetOf === 'function' ? await Promise.all(list.map(row => assetOf(env, row.item.promptId, row.item.index).catch(() => null))) : [];
      list.forEach((row, at) => { if (ID.test(found?.[at]?.assetId || '')) row.assetId = found[at].assetId; }); } }
  // Which canvases use each thing now (see director-canvas-shared.mjs): read once, and again only when a canvas has changed.
  let uses = null;
  async function useIndex() { const list = [...boards.values()], stamp = list.map(board => board.id + ':' + board.revision).join('|'); if (uses?.stamp === stamp) return uses.index;
    const rows = list.flatMap(board => libraryCards(board, 'used').map(({ item }) => ({ board, item, assetId: item.assetId || '' }))); await assetsFor(rows);
    const index = canvasUseIndex(rows.map(row => ({ boardId: row.board.id, name: row.board.name, keys: canvasThingKeys(row.board, row.item, row.assetId) }))); uses = { stamp, index }; return index; }
  const alsoIn = (index, board, row) => index ? canvasAlsoIn(index, canvasThingKeys(board, row.item, row.assetId), board.id) : [];
  // What the open canvases use (a card's picture, a kept item, the library item a made card stands for), and which canvases use a
  // Character (a card of it) or any of the given library items. Asked before a picture or a Character is deleted.
  async function assetUsage({ characterId = '', assetIds = [] } = {}) { const wanted = new Set(assetIds), used = new Set(), canvases = new Map();
    for (const [key, users] of await useIndex()) if (key.startsWith('a:')) { const assetId = key.slice(2); used.add(assetId); if (wanted.has(assetId)) for (const [id, name] of users) canvases.set(id, name); }
    for (const board of boards.values()) { const own = [...Object.values(board.kept || {}), ...board.nodes.flatMap(node => [node.assetId, ...(node.pictures || []).map(picture => picture?.assetId)])].filter(assetId => typeof assetId === 'string' && assetId);
      for (const assetId of own) used.add(assetId);
      if (own.some(assetId => wanted.has(assetId)) || characterId && board.nodes.some(node => node.kind === 'character' && node.characterId === characterId)) canvases.set(board.id, board.name || ''); }
    return { assetIds: used, canvases: [...canvases].map(([id, name]) => ({ id, name })) }; }
  async function libraryOf(id, state = 'used') { if (!['used', 'discarded'].includes(state)) throw fail(400, 'Choose used or discarded.'); const board = owned(id), items = [];
    const rows = libraryCards(board, state).map(row => ({ ...row, board, assetId: row.item.assetId || '' })); await assetsFor(rows);
    // (A thing in use here and on other canvases says which: the library shows it, and a person deleting it knows.)
    const index = state === 'used' ? await useIndex() : null;
    for (const row of rows) { const { node, item, result } = row, others = alsoIn(index, board, row), base = { nodeId: node.id, ...(row.part ? { part: row.part } : {}), title: (node.title || '').slice(0, 200), kind: libraryKind(board, node), media: item.kind, ...(Number(result?.seconds) > 0 ? { seconds: Number(result.seconds) } : {}), ...(others.length ? { alsoIn: others } : {}) };
      items.push({ ...base, ...libraryAt(item), ...(row.assetId ? { assetId: row.assetId } : {}) }); }
    if (state === 'discarded') for (const { nodeId, assetId } of libraryFaces(board)) items.push({ nodeId, part: assetId, title: (board.nodes.find(node => node.id === nodeId)?.title || '').slice(0, 200), kind: 'person', media: 'image', assetId });
    // (What it tried and passed over has no card: shown as it is in the library, without a name.)
    if (state === 'discarded' && typeof assetsOf === 'function') { const lists = await assetsOf(board.environmentId, libraryPassed(board)).catch(() => []);
      for (const list of lists) for (const asset of list || []) if (ID.test(asset?.assetId || '')) items.push({ title: '', kind: 'take', media: '', assetId: asset.assetId }); }
    return { id: board.id, name: board.name || '', environmentId: board.environmentId, state, items, ...(state === 'used' ? { screening: libraryScreening(board) } : {}) }; }
  // How a canvas's film came to be, read from its wires: the cuts the last join takes, in the order it joins them, and for every
  // cut what is wired into it (its place, its people, its props). The library plays the film and shows, cut by cut, what made it.
  // A joined cut (C4b, C6…) is made from what its own shots were made from.
  function libraryScreening(board) { const nodes = new Map(board.nodes.map(node => [node.id, node]));
    const into = id => [...new Set((board.wires || []).filter(wire => wire.to === id).map(wire => wire.from))].map(key => nodes.get(key)).filter(Boolean);
    const from = (node, seen = new Set()) => { const found = [];
      for (const one of into(node.id)) { if (seen.has(one.id)) continue; seen.add(one.id);
        if (one.kind === 'video') { if (node.mode === 'join') found.push(...from(one, seen)); continue; }
        if (one.kind === 'character') { const picture = libraryPerson(one) || canvasMedia(board, one);
          found.push({ role: 'person', title: (one.title || '').slice(0, 200), ...(picture ? libraryAt(picture) : {}) }); continue; }
        if (one.kind === 'image' && canvasMedia(board, one)) { const kind = libraryKind(board, one); found.push({ nodeId: one.id, role: kind === 'place' || kind === 'prop' ? kind : 'picture', title: (one.title || '').slice(0, 200) }); } }
      return found; };
    const videos = board.nodes.filter(node => node.kind === 'video' && canvasMedia(board, node)), film = videos.find(node => libraryKind(board, node) === 'film');
    const parts = film ? into(film.id).filter(node => node.kind === 'video' && canvasMedia(board, node)).map(node => node.id) : [];
    const made = {}; for (const node of videos) { if (node === film) continue; const list = from(node).slice(0, 8); if (list.length) made[node.id] = list; }
    const first = (parts.length ? nodes.get(parts[0]) : null) || film || videos[0];
    const { width, height } = first?.settings || {}, size = first && (canvasMedia(board, first)?.size || chosenTake(board, first.id)?.size || (width && height ? [width, height] : null));
    return { film: film ? { nodeId: film.id, parts } : null, made, ratio: size ? size.join(':') : '' }; }
  // What the other canvases made, found for the canvas AI by a word in a card's name, in the words it was made from or in its canvas's
  // name (an empty word lists the newest). A library item is put on another canvas as it is; a file only a canvas keeps comes as
  // "canvasFile" (canvas id / file id) and is copied onto the canvas that takes it.
  async function libraryFind({ q = '', kind = 'image', except = '' } = {}) { const needle = String(q || '').trim().toLowerCase(), rows = [];
    const order = [...boards.values()].filter(board => board.id !== except).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    for (const board of order) { for (const { node, item } of libraryCards(board, 'used')) { if (item.kind !== kind) continue;
        if (needle && ![node.title, node.settings?.prompt, board.name].some(words => String(words || '').toLowerCase().includes(needle))) continue; rows.push({ board, node, item }); } if (rows.length >= 60) break; }
    const found = []; for (const { board, node, item } of rows) { if (found.length >= 8) break;
      const assetId = item.assetId || board.kept?.[item.key] || (item.promptId && typeof assetOf === 'function' ? (await assetOf(board.environmentId, item.promptId, item.index).catch(() => null))?.assetId : null);
      const where = ID.test(assetId || '') ? { assetId } : item.fileId ? { canvasFile: board.id + '/' + item.fileId } : null;
      if (where && !found.some(row => where.assetId ? row.assetId === where.assetId : row.canvasFile === where.canvasFile)) found.push({ ...where, name: (node.title || '').slice(0, 120), kind: item.kind, what: libraryKind(board, node), canvas: (board.name || '').slice(0, 120) }); }
    return found; }
  // What the canvases use now, for the add window of a canvas: of one kind (image, video, audio), on every canvas or one, found by a
  // word in a card's name, its words or its canvas's name. Each thing comes with its card's name and kind, its canvas, the other
  // canvases that use it too, and where it is kept: a library item (assetId) or a file only that canvas keeps (fileId), which
  // is copied onto the canvas that takes it. With it, the canvases that hold something of that kind (limit 0: only those).
  async function libraryThings({ media = 'image', q = '', canvas = '', offset = 0, limit = 24 } = {}) { if (!['image', 'video', 'audio'].includes(media)) throw fail(400, 'Choose image, video or audio.');
    if (canvas) owned(canvas); const needle = String(q || '').trim().toLowerCase().slice(0, 120), rows = [], canvases = [], start = Math.max(0, Number(offset) || 0), count = String(limit) === '0' ? 0 : Math.max(1, Math.min(60, Number(limit) || 24));
    const order = [...boards.values()].sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    for (const board of order) { let used = 0;
      for (const { node, item, result } of libraryCards(board, 'used')) { if (item.kind !== media) continue; used += 1;
        if (canvas && board.id !== canvas || needle && ![node.title, node.settings?.prompt, board.name].some(words => String(words || '').toLowerCase().includes(needle))) continue; rows.push({ board, node, item, result, assetId: item.assetId || '' }); }
      if (used) canvases.push({ id: board.id, name: board.name || '', used }); }
    if (!count) return { items: [], total: 0, canvases };
    await assetsFor(rows); const usable = rows.filter(row => row.assetId || row.item.fileId), index = await useIndex();
    const items = usable.slice(start, start + count).map(row => { const { board, node, item, result } = row, size = item.fileId ? board.files[item.fileId]?.size : result?.size, others = alsoIn(index, board, row);
      return { canvasId: board.id, canvas: board.name || '', nodeId: node.id, title: (node.title || '').slice(0, 200), kind: libraryKind(board, node), media, ...(row.assetId ? { assetId: row.assetId } : { fileId: item.fileId }),
        ...(Array.isArray(size) && size.length === 2 ? { size } : {}), ...(Number(result?.seconds) > 0 ? { seconds: Number(result.seconds) } : {}), ...(node.kind === 'audio' && node.mode ? { mode: node.mode } : {}), ...(others.length ? { alsoIn: others } : {}) }; });
    return { items, total: usable.length, canvases }; }
  async function assetFor(id, body) { const board = owned(id), node = board.nodes.find(row => row.id === body?.nodeId), item = node && canvasMedia(board, node); if (!item) throw fail(409, 'This card holds nothing yet.');
    if (item.assetId) return { assetId: item.assetId, kind: item.kind, kept: true };
    const known = board.kept?.[item.key]; if (known) return { assetId: known, kind: item.kind, kept: true };
    const found = item.promptId && typeof assetOf === 'function' ? await assetOf(board.environmentId, item.promptId, item.index) : null;
    return { assetId: ID.test(found?.assetId || '') ? found.assetId : null, kind: item.kind, kept: false }; }
  // A small picture of a file the canvas keeps, made once and kept beside it (a picture scaled down, a video's first moment):
  // the library's canvas page shows dozens at once, and reading the originals for them was 50 MB for one canvas.
  const thumbsMaking = new Map(); let thumbsRunning = 0; const thumbsWaiting = [];
  const thumbSlot = async work => { if (thumbsRunning >= 3) await new Promise(go => thumbsWaiting.push(go)); thumbsRunning += 1; try { return await work(); } finally { thumbsRunning -= 1; thumbsWaiting.shift()?.(); } };
  async function makeThumb(source, target, video) { await mkdir(dirname(target), { recursive: true }); ffmpegPath ??= (await import('ffmpeg-static')).default; const temp = target + '.' + randomUUID() + '.jpg';
    const run = seek => runFfmpeg(ffmpegPath, ['-y', ...(seek ? ['-ss', '0.5'] : []), '-i', source, '-frames:v', '1', '-vf', "scale='min(480,iw)':-2", '-q:v', '4', temp]);
    try { try { await run(video); } catch (error) { if (!video) throw error; await run(false); } await stat(temp); await replaceAtomicFile(temp, target); } finally { await rm(temp, { force: true }).catch(() => {}); } }
  async function openThumb(id, fileId) { const board = owned(id), file = board.files?.[fileId]; if (!file) throw fail(404, 'This file was not found.'); if (!/^(?:image|video)\//.test(file.mime || '')) return openFile(id, fileId);
    return keptThumb(board.id, fileId, target => makeThumb(filePath(board, fileId), target, /^video\//.test(file.mime))); }
  async function keptThumb(id, name, make) { const target = join(fileRoot, id, 'thumbs', name + '.jpg');
    if (!(await stat(target).catch(() => null))) { if (!thumbsMaking.has(target)) thumbsMaking.set(target, thumbSlot(() => make(target)).finally(() => thumbsMaking.delete(target))); await thumbsMaking.get(target); }
    return { handle: await open(target, 'r'), mime: 'image/jpeg', cacheKey: name + ':thumb' }; }
  // The same for what a card made that is still ComfyUI's file: a canvas of hundreds of cards seen from afar reads these.
  const outputThumb = result => `out-${result.promptId}-${Number(result.index) || 0}`;
  async function openOutputThumb(id, promptId, index) { const board = owned(id), made = madeRows(board).find(row => row?.promptId === promptId && (Number(row.index) || 0) === index);
    if (!made || !['image', 'video'].includes(made.kind)) throw fail(404, 'This file was not found.');
    return keptThumb(id, outputThumb(made), async target => { const source = target + '.' + randomUUID() + '.in'; await mkdir(dirname(target), { recursive: true });
      try { await writeFile(source, await readOutput(board.environmentId, promptId, index)); await makeThumb(source, target, made.kind === 'video'); } finally { await rm(source, { force: true }).catch(() => {}); } }); }
  async function sweepOutputThumbs(board) { const folder = join(fileRoot, board.id, 'thumbs'), used = new Set(madeRows(board).filter(row => row?.promptId).map(row => outputThumb(row) + '.jpg'));
    for (const name of await readdir(folder).catch(() => [])) if (name.startsWith('out-') && !used.has(name)) await rm(join(folder, name), { force: true }).catch(() => {}); }
  async function openFile(id, fileId) { const board = owned(id); return { handle: await open(filePath(board, fileId), 'r'), mime: board.files[fileId].mime, cacheKey: fileId }; }

  // --- making ---------------------------------------------------------------
  // Moments taken out of a video (its last frame, a strip of three) are kept for a while: the same one is asked for several times in a row.
  const frames = new Map(), kept = (key, make) => { if (!frames.has(key)) { frames.set(key, make().catch(error => { frames.delete(key); throw error; })); if (frames.size > 40) frames.delete(frames.keys().next().value); } return frames.get(key); };
  async function fromVideo(board, item, name, work) {
    const folder = join(fileRoot, 'frame-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const input = join(folder, 'clip.mp4'), output = join(folder, name);
      await writeFile(input, item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item)); const more = await work(ffmpegPath, input, output); return { bytes: await readFile(output), ...(more || {}) }; }
    finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  // A video's frame rate and frame count, read once for each file.
  const clipFactsSeen = new Map();
  async function factsOf(board, item) {
    if (!clipFactsSeen.has(item.key)) { const folder = join(fileRoot, 'probe-' + randomUUID()); await mkdir(folder, { recursive: true });
      try { ffmpegPath ??= (await import('ffmpeg-static')).default; const input = join(folder, 'clip.mp4'); await writeFile(input, item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item)); const info = await probeClip(ffmpegPath, input), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24;
        clipFactsSeen.set(item.key, { fps: Math.round(fps * 1000) / 1000, frames: Math.max(1, Math.round((info.seconds || 0) * fps)), seconds: Math.round((info.seconds || 0) * 1000) / 1000, ...(info.width && info.height ? { size: [info.width, info.height] } : {}), ...(item.kind === 'audio' ? { loud: await loudness(ffmpegPath, input) } : {}) }); }
      catch { clipFactsSeen.set(item.key, null); }
      finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); } }
    return clipFactsSeen.get(item.key); }
  async function clipFacts(id, ids) { const board = owned(id), out = {};
    for (const cardId of (Array.isArray(ids) ? ids : []).filter(value => typeof value === 'string').slice(0, 60)) { const node = board.nodes.find(row => row.id === cardId), item = node && canvasMedia(board, node); if (!['video', 'audio'].includes(item?.kind)) continue;
      const facts = await factsOf(board, item); if (facts) out[cardId] = facts; }
    return out; }
  const lastOf = (board, item) => kept(`last:${board.environmentId}:${item.key}`, async () => (await fromVideo(board, item, 'last.png', (ffmpeg, input, output) => lastFrame(ffmpeg, input, output))).bytes);
  const stripOf = (board, item, span = [0, 1]) => kept(`strip:${board.environmentId}:${item.key}:${span.join('-')}`, async () => (await fromVideo(board, item, 'strip.jpg', (ffmpeg, input, output) => frameStrip(ffmpeg, input, output, { span }))).bytes);
  const frameOf = (board, item, at) => kept(`frame:${board.environmentId}:${item.key}:${at}`, async () => (await fromVideo(board, item, 'at.png', (ffmpeg, input, output) => frameAt(ffmpeg, input, output, at))).bytes);
  const bytesOf = (board, item) => item.frame ? item.at === undefined ? lastOf(board, item.of) : frameOf(board, item.of, item.at) : item.fileId ? readFile(filePath(board, item.fileId)) : readOutput(board.environmentId, item.promptId, item.index);
  const mimeOf = (board, item) => item.frame ? 'image/png' : item.fileId ? (board.files[item.fileId] || owned(board.id).files[item.fileId])?.mime || 'image/png' : item.kind === 'audio' ? 'audio/flac' : item.kind === 'video' ? 'video/mp4' : 'image/png';
  const dataUrl = async (board, item) => `data:${mimeOf(board, item)};base64,${(await bytesOf(board, item)).toString('base64')}`;
  // A picture, video or sound is handed to an engine once per run of the app, then reused.
  const once = (key, make) => { if (!sources.has(key)) sources.set(key, make().catch(error => { sources.delete(key); throw error; })); return sources.get(key); };
  const sourceId = value => { const id = value?.source?.id || value?.id; if (!ID.test(id || '')) throw fail(502, 'A wired card could not be handed to the engine.'); return id; };
  // The video model stretches a start picture to the video's shape: a 2:3 portrait started a 3:4 video with the face a tenth
  // shorter and wider — another face. So a picture of another shape is first cut to the video's shape (keeping what draws the
  // eye, the face), never squeezed.
  const forVideoShaped = async (board, item, [width, height]) => { if (item.kind !== 'image') return forVideo(board, item);
    const size = item.size || await sizeOf(board, item).catch(() => null);
    if (Array.isArray(size) && Math.abs(size[0] / size[1] - width / height) <= 0.02 * (width / height)) return forVideo(board, item);
    const bytes = await (item.assetId ? readAsset(item.assetId) : bytesOf(board, item)).catch(() => null), shaped = Buffer.isBuffer(bytes) ? await fitShape(bytes, width, height).catch(() => null) : null;
    if (!shaped) return forVideo(board, item);
    return once(`video:${board.environmentId}:${item.key}:${width}x${height}`, async () => sourceId(await videoSource(board.environmentId, { dataUrl: 'data:image/png;base64,' + shaped.toString('base64'), mediaType: 'image', name: 'Canvas start picture.png' }))); };
  const forVideo = (board, item) => once(`video:${board.environmentId}:${item.key}`, async () => sourceId(await videoSource(board.environmentId, item.assetId ? { assetId: item.assetId, ...(item.kind === 'video' || item.kind === 'audio' ? { mediaType: item.kind } : {}) }
    : item.frame || item.fileId || item.kind === 'audio' ? { dataUrl: await dataUrl(board, item), mediaType: item.kind, name: item.fileId && board.files[item.fileId].name || 'Canvas ' + item.kind } : { promptId: item.promptId, fileIndex: item.index })));
 // a face turned less than about fifteen degrees is held against the front face
  const forEdit = (board, item) => once(`edit:${board.environmentId}:${item.key}`, async () => sourceId(await imageEdit.source(board.environmentId, item.assetId ? { assetId: item.assetId } : { imageDataUrl: await dataUrl(board, item), name: 'Canvas picture.png' })));
  const sizeOf = async (board, item) => item.size || (item.assetId ? null : canvasImageSize(await bytesOf(board, item)));
  const seed = () => Math.floor(random() * 2147483647);
  // Every job a card starts is written on its canvas — the takes it passes over too — so the library knows whose they are.
  const mark = (job, id) => { job.promptId = id; (job.made ||= []).push(id); };
  const noted = (next, job) => { if (job.made?.length) next.made = [...new Set([...(next.made || []), ...job.made])].slice(-20000); };
  const binding = board => board.executionBinding ? { executionBinding: board.executionBinding } : {};
  // Cancels one ComfyUI prompt AWIW started (videoCancel cancels any of them by its ID, never other work on the engine).
  const stopPrompt = (env, promptId) => promptId ? Promise.resolve(videoCancel?.(env, promptId)).catch(() => {}) : undefined;
  // Every card waits through the one shared wait (job-wait.mjs). `stop` cancels this card's own job: stopped, too long,
  // or a read that fails, the engine does not keep working on it. limitMs is how long the job may stand still (no change in
  // its state, queue place or the engine's progress), not its whole running time: a long job that keeps moving is not stopped.
  // (A finished job lists its files a moment after it says it is complete: it is read again until they are there, for a short while.)
  // (A job the engine lost when it stopped — "interrupted" — is over too: waiting on it ran the card to its 45-minute limit.)
  async function wait(read, job, signal, limitMs, stop, moved = jobMoved) {
    if (!jobOver(job) || jobListingFiles(job)) job = await waitForJob({ read, signal, intervalMs: pollMs, timeoutMs: limitMs, sleepFirst: true, progress: moved,
      done: jobOver, settling: jobListingFiles, settleReads: 30, cancel: stop, stopped: () => fail(499, 'Stopped.', 'canvas_stopped') });
    const reason = typeof job.error === 'string' ? job.error : typeof job.error?.message === 'string' ? job.error.message : '';
    if (job.status !== 'complete') throw fail(409, reason || (job.status === 'canceled' ? 'Stopped.' : 'The engine could not make this.'), job.status === 'canceled' ? 'canvas_stopped' : undefined);
    return job;
  }
  // The saved output is what a card holds, not the preview written beside it while it was being made.
  const fileIndex = (job, pattern) => { const files = job.files || [], saved = files.findIndex(file => file.type === 'output' && pattern.test(file.filename || '')); return saved >= 0 ? saved : files.findIndex(file => pattern.test(file.filename || '')); };
  // Free RAM before a video model is loaded (GB), and a restart of ComfyUI when it is short of CANVAS_VIDEO_RAM_GB.
  // A freshly started ComfyUI had 41.7–44.4GB free on a 61.6GB PC; the video model needs about 36GB (its text encoder and model)
  // while it loads, and at 30GB a ComfyUI that had drawn pictures for an hour crashed loading it. After pictures or sounds were made
  // there, it is restarted whatever the RAM says.
  const CANVAS_VIDEO_RAM_GB = 40;
  // Going on with the video model that is still loaded skips the clearing above — but not blindly. Between videos ComfyUI holds the
  // text encoder and the video model in RAM: about 11 GB of 64 stays free after videos up to 10 s, but after 15 s videos (362 frames,
  // 18 GB of the model pushed to RAM) the next one began with 7.8, 6 and 3.5 GB free (2026-12-13), the day the computer froze once.
  // With less free than this, the model is let go and the video begins as after another model; short videos still go on as they are.
  const CANVAS_KEPT_RAM_GB = 8;
  // A video longer than this is never begun on the model still loaded: a 15 s video begun that way with 9.1 GB free took the
  // computer down to 0.4 GB while it was made (it pulls 18 GB of the model into RAM); begun fresh, the same video kept 7.7–9.3 GB.
  const CANVAS_KEPT_MAX_SECONDS = 10;
  // Environments whose ComfyUI has run a picture or sound model since its last video: the video model is loaded only after a restart.
  const OTHER_MODELS = new Set();
  // Environments whose last video finished as it should: its model is still loaded there. (Emptied when the app starts: what ComfyUI
  // holds then is not known.)
  const VIDEO_KEPT = new Set();
  async function roomForVideo(env) { if (typeof memoryOf !== 'function') return null;
    const gb = value => Number.isFinite(value) ? Math.round(value / 2 ** 30 * 10) / 10 : null, before = gb((await memoryOf(env).catch(() => null))?.ramFree);
    const other = OTHER_MODELS.has(env), seen = before === null ? {} : { ramFreeGB: before }, also = other ? { afterOtherModels: true } : {};
    if ((before === null || before >= CANVAS_VIDEO_RAM_GB) && !other || typeof restartComfy !== 'function') return before === null && !other ? null : { ...seen, ...also };
    const tried = await Promise.resolve(restartComfy(env)).catch(error => ({ restarted: false, reason: 'restart failed: ' + String(error?.message || error).slice(0, 160) }));
    const restarted = tried === true || tried?.restarted === true, why = restarted ? null : (typeof tried?.reason === 'string' ? tried.reason : 'restart not done');
    const after = restarted ? gb((await memoryOf(env).catch(() => null))?.ramFree) : null;
    if (restarted) OTHER_MODELS.delete(env);
    return { ...seen, ...also, restarted, ...(why ? { notRestarted: why } : {}), ...(after !== null ? { ramFreeAfterGB: after } : {}) }; }
  /** Makes room for a video model before it is loaded, or goes on with the one that still is. */
  async function readyForVideo(env, loadedAs, seconds, begins = null) {
    const sameModel = VIDEO_LAST_MODEL.get(env) === loadedAs && !OTHER_MODELS.has(env) && VIDEO_KEPT.has(env), tooLong = sameModel && seconds > CANVAS_KEPT_MAX_SECONDS, keepable = sameModel && !tooLong;
    const ramNow = keepable && typeof memoryOf === 'function' ? await memoryOf(env).then(now => Number.isFinite(now?.ramFree) ? now.ramFree / 2 ** 30 : null, () => null) : null;
    const kept = keepable && !(ramNow !== null && ramNow < CANVAS_KEPT_RAM_GB), shortOfRam = keepable && !kept;
    if (!kept) await begins?.();
    if (!kept && typeof releaseMemory === 'function') { await Promise.resolve(releaseMemory(env, 'room for the video model')).catch(() => {}); if (VIDEO_LAST_MODEL.get(env) && VIDEO_LAST_MODEL.get(env) !== loadedAs) { await delay(Math.min(3000, pollMs * 2)); await Promise.resolve(releaseMemory(env, 'room for the video model')).catch(() => {}); } }
    // Freed in-process, the RAM did not always come back: loading the video model then crashed ComfyUI (access violation,
    // 0xC0000005). With less free RAM than a video model needs, ComfyUI is restarted first; what was free is noted on the take.
    const memory = kept ? { kept: true, ...(ramNow !== null ? { ramFreeGB: Math.round(ramNow * 10) / 10 } : {}) } : { ...(shortOfRam ? { letGoForRam: true, ramFreeBeforeGB: Math.round(ramNow * 10) / 10 } : {}), ...(tooLong ? { letGoForLength: true } : {}), ...(await roomForVideo(env) || {}) }; VIDEO_LAST_MODEL.set(env, loadedAs); VIDEO_KEPT.delete(env);
    return Object.keys(memory).length ? memory : null;
  }
  // --- songs: a music card that holds a song is put on the clock once, so that videos can be cut to it -----------------
  const AUDIO_EXT = bytes => bytes.subarray(0, 4).toString('latin1') === 'fLaC' ? 'flac' : bytes.subarray(0, 4).toString('latin1') === 'RIFF' ? 'wav' : bytes.subarray(0, 4).toString('latin1') === 'OggS' ? 'ogg' : 'mp3';
  // A song the canvas made or was handed as a file goes to the video engine as the file itself, named for what it really is
  // (the engine's reference store takes an uploaded file or a library item, not "what that job made").
  const AUDIO_MIME = mimeTypesFor(['flac', 'wav', 'ogg', 'mp3']);
  async function songUpload(board, item) { const bytes = await bytesOf(board, item), kind = AUDIO_EXT(bytes); return { dataUrl: `data:${AUDIO_MIME[kind]};base64,${bytes.toString('base64')}`, name: (item.fileId && board.files[item.fileId].name) || 'Canvas song.' + kind }; }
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
    const folder = join(fileRoot, 'song-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const bytes = item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item), input = join(folder, 'song.' + AUDIO_EXT(bytes)); await writeFile(input, bytes);
      // The words of a song from the library are the ones it was made with.
      const lyrics = songText(board, node) || (item.assetId && typeof songWords === 'function' ? await Promise.resolve(songWords(item.assetId)).catch(() => '') : '') || '';
      // The voice alone, when the lip-sync component is there to take the band out (kept with the song card for lip sync too).
      let sung = null, apart = ''; const listen = isSong(board.short) && !lyrics; if ((lyrics || listen) && (await lipsync?.status().catch(() => null))?.ready) try { const fileId = await vocalsOf(id, nodeId, signal), file = owned(id).files[fileId];
        if (file) sung = join(fileRoot, id, fileId + '.' + UPLOADS[file.mime]); } catch (error) { if (signal?.aborted) throw error; apart = String(error?.message || error).slice(0, 300); }
      let late = false; const hear = typeof voice?.putSource === 'function' ? args => songHear({ ...args, late: () => { late = true; } }) : undefined;
      const song = await measureSong({ ffmpegPath, input, folder, lyrics, voice: sung, listen, align: typeof songLines === 'function' ? songLines : undefined, hear, hearAll: songHeard, signal });
      if (late) song.unheard = true; // the screen says part of the song was not listened to (the transcriber stood still)
      if (apart) song.note = [song.note, 'The voice could not be taken out of the song, so the lines were placed on the whole mix: ' + apart].filter(Boolean).join(' ');
      await update(id, next => { if (next.nodes.some(row => row.id === nodeId)) next.songs = { ...(next.songs || {}), [nodeId]: { key: item.key, ...song } }; });
      return owned(id).songs?.[nodeId] || null; }
    finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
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
    } catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  // How long a made song is, in seconds (null when it cannot be measured: the song is then used as it is).
  async function lengthOfSong(board, item, signal) {
    if (typeof songLength === 'function') return songLength(item);
    const folder = join(fileRoot, 'length-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const input = join(folder, 'song'); await writeFile(input, await bytesOf(board, item)); const seconds = (await probeClip(ffmpegPath, input, { signal })).seconds; return seconds > 0 ? seconds : null; }
    catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; } finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  /** How much a sound is like noise and not like music (see soundFlatness); null when it cannot be measured. */
  async function flatnessOf(board, item, signal) {
    const work = join(fileRoot, 'sound-' + randomUUID()); await mkdir(work, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const path = join(work, 'sound.flac'); await writeFile(path, await bytesOf(board, item)); return await soundFlatness(ffmpegPath, path, signal); }
    catch (error) { if (error?.statusCode === 499 || signal.aborted) throw error; return null; } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
  }
  const ffmpegRun = (args, signal) => new Promise((resolve, reject) => { const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let err = '';
    const abort = () => child.kill(); signal?.addEventListener('abort', abort, { once: true }); child.stderr.on('data', bytes => { err = (err + bytes).slice(-2000); });
    child.on('error', reject); child.on('close', code => { signal?.removeEventListener('abort', abort); code === 0 ? resolve() : reject(signal?.aborted ? fail(499, 'Stopped.', 'canvas_stopped') : fail(502, 'A sound or video step failed: ' + err.trim().slice(-300))); }); });
  // The song's voice alone, kept with the song card the first time it is needed (or asked for) — for the song the card holds: a new one has its own.
  async function vocalsOf(id, songId, signal) {
    const board = owned(id), song = board.nodes.find(row => row.id === songId), item = canvasMedia(board, song);
    if (song?.vocalsFileId && song.vocalsFor === item.key && board.files[song.vocalsFileId]) return song.vocalsFileId;
    if (!lipsync) throw fail(409, 'Lip sync is not available in this app.');
    ffmpegPath ??= (await import('ffmpeg-static')).default; const work = join(fileRoot, 'vocals-' + randomUUID()); await mkdir(work, { recursive: true });
    try { const bytes = await bytesOf(board, item), input = join(work, 'given.' + AUDIO_EXT(bytes)), wav = join(work, 'song.wav'), output = join(work, 'vocals.wav');
      await writeFile(input, bytes); await ffmpegRun(['-i', input, '-ac', '2', '-ar', '44100', wav], signal);
      await lipsync.separate({ input: wav, output, signal });
      const kept = await keepFile(id, await readFile(output), 'audio/wav', words((song.title || 'Song') + ' - vocals.wav', 200));
      await update(id, next => { const row = next.nodes.find(item => item.id === songId); if (row) { row.vocalsFileId = kept.fileId; row.vocalsFor = item.key; } next.layoutRevision += 1; });
      return kept.fileId; }
    finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
  }
  /** What a card made by hand puts into a video, handed to the video engine: a picture cut to the video's shape when it begins or
   * ends it, a video without its sound and only the stretch that is used, a stretch of a sound. */
  async function handToVideo(board, kind, item, { size, use, from, to }) {
    if (kind === 'picture') return size ? forVideoShaped(board, item, size) : forVideo(board, item);
    if (item.ownVoice) return ownVoiceFor(board.environmentId, item);
    const facts = await factsOf(board, item), begin = from ?? (use && facts ? use[0] / facts.fps : 0), end = to ?? (use && facts ? use[1] / facts.fps : facts?.seconds);
    // (Of a video only its sound goes in.)
    if (kind === 'sound' && item.kind === 'video') return once(`voice-of:${board.environmentId}:${item.key}:${begin}:${end}`, async () => { const { bytes } = await fromVideo(board, item, 'voice.wav', (ffmpeg, input, output) => runFfmpeg(ffmpeg, ['-y', '-ss', String(begin), '-i', input, '-t', String(Math.min((end || begin + 15) - begin, 15)), '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '48000', output]).catch(() => { throw fail(409, 'The video wired in for its voice has no sound.', 'canvas_no_sound'); }));
      return sourceId(await videoSource(board.environmentId, { dataUrl: 'data:audio/wav;base64,' + bytes.toString('base64'), mediaType: 'audio', name: 'Voice of a video.wav' })); });
    // (The engine listens to fifteen seconds of a sound; how a voice sounds is heard well before that.)
    if (kind !== 'video') return stretchFor(board, item, begin, Math.min(end || begin + 15, begin + 15));
    return once(`moves:${board.environmentId}:${item.key}:${begin}:${end}`, async () => { const { bytes } = await fromVideo(board, item, 'moves.mp4', (ffmpeg, input, output) => runFfmpeg(ffmpeg, ['-y', '-ss', String(begin), '-i', input, ...(end ? ['-t', String(end - begin)] : []), '-an', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', output]));
      return sourceId(await videoSource(board.environmentId, { dataUrl: 'data:video/mp4;base64,' + bytes.toString('base64'), mediaType: 'video', name: 'Canvas movement.mp4' })); });
  }
  /** Makes a planned video: room is made for its model first, as for every video of a canvas. */
  /** What a card being made is at before its model begins, told on it: its words are put into English, or room is made for the video model. */
  const doing = (id, nodeId, what) => update(id, next => { const row = next.results[nodeId]; if (row?.status !== 'running' || (row.doing || '') === what) return; if (what) row.doing = what; else delete row.doing; });
  async function videoByHand(board, settings, plan, job) {
    const env = board.environmentId, memory = await readyForVideo(env, plan.loadedAs, plan.frames / plan.fps, () => doing(board.id, job.nodeId, 'room')); await doing(board.id, job.nodeId, '');
    try { const started = await videoGenerate(env, { settings, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId; if (!ID.test(promptId || '')) throw fail(502, 'The video could not be started.'); mark(job, promptId);
      let done = await wait(() => videoJob(env, promptId), null, job.controller.signal, 45 * 60000, () => stopPrompt(env, promptId)), index = fileIndex(done, /\.(mp4|webm|mov)$/i);
      if (index < 0) throw fail(409, 'The engine finished without a video.'); VIDEO_KEPT.add(env); return { promptId, index }; }
    catch (error) { if (memory && error && typeof error === 'object') error.memory = memory; throw error; }
  }
  /** Moves a picture's person as a video does, or puts a person into a video. The finished video is kept with the canvas. */
  async function motionByHand(board, plan, job) {
    if (!motion) throw fail(503, 'Motion is not available in this app.');
    const env = board.environmentId, title = words(board.nodes.find(node => node.id === job.nodeId)?.title || 'Motion', 80), video = plan.video.item;
    const baseSourceId = await forVideo(board, plan.picture.item), referenceSourceId = await once(`motion:${env}:${video.key}`, async () => sourceId(await videoSource(env, { ...(video.assetId ? { assetId: video.assetId } : { dataUrl: await dataUrl(board, video), name: 'Canvas video' }), mediaType: 'video', purpose: 'motion' })));
    OTHER_MODELS.add(env); const { id } = await motion.start(env, { ...plan.body, baseSourceId, referenceSourceId, title, requestId: 'canvas-' + randomUUID() }); let state = null;
    const read = async () => { state = await motion.job(env, id); return { status: { done: 'complete', failed: 'failed', stopped: 'canceled' }[state.status] || 'running', error: state.error, progress: state.steps }; };
    await wait(read, { status: 'running' }, job.controller.signal, 90 * 60000, () => motion.stop(env, id).catch(() => {}));
    const saved = await keepFile(board.id, await motion.file(env, id), 'video/mp4', title + '.mp4'), item = { kind: 'video', fileId: saved.fileId, key: saved.fileId }, facts = await factsOf(owned(board.id), item);
    return { fileId: saved.fileId, ...(facts || {}), ...(state.result?.assetId ? { assetId: state.result.assetId } : {}) };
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
    else if (plan.heard) { const item = plan.heard.voice || plan.heard.item, manner = Boolean(settings.direction), source = await once(`heard:${manner ? 'voice:' : ''}${item.key}`, async () => { const bytes = item.ownVoice ? await readFile(item.ownVoice.path) : item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item), kind = AUDIO_EXT(bytes);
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
    if (typeof songLines !== 'function' || !item) return []; const folder = join(fileRoot, 'heard-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const bytes = await bytesOf(board, item), input = join(folder, 'sound.' + AUDIO_EXT(bytes)); await writeFile(input, bytes);
      if (!song) { const { seconds } = await probeClip(ffmpegPath, input, { signal }), timed = await songLines({ inputPath: input, text: lines.join('\n'), duration: seconds, signal }); return lines.map((_, at) => { const line = timed?.lines?.[at]; return line && line.end > line.start ? [line.start, line.end] : null; }); }
      // (The voice alone is timed better than a whole band, where the lip-sync component is there to take it out.)
      let sung = null; if ((await lipsync?.status().catch(() => null))?.ready) try { const wav = join(folder, 'song.wav'), out = join(folder, 'voice.wav'); await ffmpegRun(['-i', input, '-ac', '2', '-ar', '44100', wav], signal); await lipsync.separate({ input: wav, output: out, signal }); sung = out; } catch (error) { if (signal?.aborted) throw error; }
      const timed = (await measureSong({ ffmpegPath, input, folder, lyrics: lines.join('\n'), voice: sung, align: songLines, hearAll: songHeard, signal })).lines || []; let from = 0;
      return lines.map(line => { const at = timed.findIndex((row, index) => index >= from && row.text?.trim() === line); if (at < 0) return null; from = at + 1; return timed[at].about ? null : [timed[at].from, timed[at].to]; }); }
    catch (error) { if (signal?.aborted) throw error; console.warn('AWIW canvas: the lines could not be timed:', error?.message || error); return []; }
    finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  /** A film made in a folder of its own and kept as a file of the canvas. */
  async function filmByHand(board, job, make) {
    const work = join(fileRoot, 'join-' + randomUUID()), { signal } = job.controller; await mkdir(work, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const write = async (item, name) => { signal.throwIfAborted(); const path = join(work, name); await writeFile(path, item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item)); return path; };
      const { path, size, seconds } = await make({ ffmpegPath, work, write, signal, fonts: { title: CANVAS_TITLE_FONT, caption: CANVAS_CAPTION_FONT } }), fileId = randomUUID(), bytes = (await stat(path)).size; if (Object.keys(owned(board.id).files).length >= LIMITS.files) throw fail(409, 'This canvas holds too many files.');
      await mkdir(join(fileRoot, board.id), { recursive: true }); await rename(path, join(fileRoot, board.id, fileId + '.mp4'));
      await update(board.id, next => { next.files[fileId] = { mime: 'video/mp4', name: words((board.nodes.find(node => node.id === job.nodeId)?.title || 'Joined video') + '.mp4', 200), bytes, size }; }); return { fileId, size, seconds }; }
    catch (error) { throw error?.name === 'AbortError' ? fail(499, 'Stopped.', 'canvas_stopped') : error; }
    finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
  }
  const direct = createDirectMaking({ doing, inEnglish: createCardEnglish({ ask: ai?.ask }), film: filmByHand, ownVoice: async card => { const file = card.characterId && await ownVoice(card.characterId); return file ? { kind: 'audio', key: `own:${card.characterId}:${file.stamp}`, ownVoice: file } : null; }, music: musicByHand, speech: speechByHand, linesHeard, owned, update, media: canvasMedia, mark, wait, fileIndex, seed, binding, now: stamp, newId: randomUUID, enlarged: upscaled, making: (id, nodeId) => making(id, nodeId),
    facts: async (board, item) => item.kind === 'image' ? { size: await sizeOf(board, item) || canvasImageSize(await readAsset(item.assetId)) } : await factsOf(board, item) || {},
    videoRecipes: async env => (await videoCatalog(env)).recipes || [], videoPreset: async id => typeof videoModelPreset === 'function' ? videoModelPreset(id) : null, videoSource: handToVideo, video: videoByHand, motion: motionByHand,
    source: forEdit, sizeOf: (board, item) => sizeOf(board, item).catch(() => null), whole: async (board, item) => 'data:image/png;base64,' + canvasWhitePng(...await sizeOf(board, item.assetId ? { ...item, assetId: undefined, size: canvasImageSize(await readAsset(item.assetId)) } : item)).toString('base64'),
    fileData: async (board, fileId) => `data:${board.files[fileId]?.mime || 'image/png'};base64,` + (await readFile(filePath(board, fileId))).toString('base64'),
    finished: (way, env, promptId, signal) => wait(() => way === 'edit' ? imageEdit.getJob(env, promptId) : imageJob(env, promptId), null, signal, 15 * 60000, () => stopPrompt(env, promptId)),
    ports: { generate: (env, body) => imageGenerate(env, body), edit: (env, body) => imageEdit.generate(env, body), english: (env, body) => editAssist(env, body) } });
  async function make(job) {
    const board = owned(job.boardId); if (board.nodes.find(row => row.id === job.nodeId)?.kind !== 'video') OTHER_MODELS.add(board.environmentId);
    await direct.make(job); await update(job.boardId, next => noted(next, job));
  }
  // What a canvas starts says which canvas it is for, and is saved in that canvas's own folder.
  // (Handed on as it is, without a step of its own after it: a card that says it is made is not told as being made any more.)
  const ownFolder = async id => { if (!owned(id).folder) await update(id, next => { next.folder ||= canvasFolderName(next); }); };
  const asCanvas = (id, work) => canvasScope.run({ workId: id, folder: owned(id).folder }, work);
  async function drain() {
    while (queue.length && !closed) {
      const job = queue.shift(); active = { ...job, controller: new AbortController(), startedAt: stamp() };
      // Right after the app starts, its picture engine is still coming up for a minute or two. A card asked for in that
      // time waits for the engine instead of failing with "start it and try again".
      try { for (let tries = 0; ; tries += 1) { try { await ownFolder(active.boardId); await asCanvas(active.boardId, () => make(active)); break; }
          catch (error) { if (!isEngineOffline(error) || error.engineState === 'failed' || Date.now() - born > 6 * 60000 || tries >= 16 || active.controller.signal.aborted || closed) throw error;
            try { await delay(Math.min(15000, pollMs * 10), undefined, { signal: active.controller.signal }); } catch { throw fail(499, 'Stopped.', 'canvas_stopped'); } } } }
      catch (error) { if (boards.has(job.boardId)) await update(job.boardId, next => { noted(next, active);
        if (active.controller.signal.aborted) { if (!backToTake(next, job.nodeId)) delete next.results[job.nodeId]; }
        else if (next.nodes.some(node => node.id === job.nodeId)) next.results[job.nodeId] = { status: 'failed', error: words(error?.message || 'This could not be made.', 400), ...(error?.code ? { code: error.code } : {}), ...(error?.memory ? { memory: error.memory } : {}), at: stamp() }; }).catch(() => {}); }
      finally { active = null; }
    }
  }
  /** The part of a picture to change, given as a box in parts of it: painted as a person's hand would, white on black. */
  async function paintedBox(id, card, box) {
    const board = owned(id), item = canvasMedia(board, card), size = item?.kind === 'image' && await sizeOf(board, item).catch(() => null); if (!size) return '';
    const [left, top, w, h] = box.map((part, at) => Math.round(Math.min(1, Math.max(0, Number(part) || 0)) * size[at % 2])), width = Math.min(w, size[0] - left), height = Math.min(h, size[1] - top); if (width < 8 || height < 8) throw fail(400, 'The part to change is too small.');
    const { default: sharp } = await import('sharp'), white = await sharp({ create: { width, height, channels: 3, background: '#fff' } }).png().toBuffer();
    return (await keepFile(id, await sharp({ create: { width: size[0], height: size[1], channels: 3, background: '#000' } }).composite([{ input: white, left, top }]).png().toBuffer(), 'image/png', 'paint.png')).fileId;
  }
  async function run(id, body) {
    const nodeId = plain(body) && body.nodeId, card = owned(id).nodes.find(row => row.id === nodeId); if (!card) throw fail(404, 'This card was not found.'); if (making(id, nodeId)) throw fail(409, 'This card is already being made.');
    const mend = plain(body.mend) ? { text: words(body.mend.text, 4000), fileId: Array.isArray(body.mend.box) ? await paintedBox(id, card, body.mend.box) : String(body.mend.fileId || '') } : null, sing = plain(body.sing) ? { from: Number(body.sing.from), to: Number(body.sing.to), more: Number(body.sing.more) || 0 } : null, build = typeof body.build === 'string' ? body.build : '';
    await direct.check(owned(id), nodeId, { enlarge: body.enlarge === true, mend, sing, build });
    queue.push({ boardId: id, nodeId, ...(build ? { build } : sing ? { sing } : mend ? { mend } : body.enlarge === true ? { enlarge: true } : { count: Math.min(Math.max(Number(body.count) || 1, 1), 8) }) });
    await update(id, next => { next.results[nodeId] = { status: 'queued', kind: card.kind, ...(build ? { build } : {}) }; }); start(); return { ...view(owned(id)), madeCardId: nodeId };
  }
  const casting = createCanvasCasting({ characters });
  const making = (id, nodeId) => active?.boardId === id && active.nodeId === nodeId || queue.some(job => job.boardId === id && job.nodeId === nodeId);
  const start = () => { if (!pump) pump = drain().finally(() => { pump = null; }); };
  // A picture made twice as large by an upscale model (the app's image editing does it): which job made it, and its file.
  async function upscaled(boardId, source, signal) { const env = owned(boardId).environmentId;
    const began = await imageEdit.upscale(env, { sourceId: sourceId(await imageEdit.source(env, source)) }), started = began?.promptId || began?.job?.promptId;
    if (!ID.test(started || '')) throw fail(502, 'The larger picture could not be started.'); await madeOn(boardId, started);
    const done = await wait(() => imageEdit.getJob(env, started), null, signal, 5 * 60000, () => stopPrompt(env, started)), index = fileIndex(done, /\.(png|jpe?g|webp)$/i); if (index < 0) throw fail(409, 'The engine finished without a picture.');
    return { started, index }; }
  // A file of the canvas that nothing names goes, from the canvas and from the disk.
  async function dropUnusedFile(id, fileId) {
    const board = owned(id); if (!board.files[fileId] || canvasFileHeld(board, fileId)) return; const path = filePath(board, fileId);
    await update(id, next => { delete next.files[fileId]; }); await rm(path, { force: true }).catch(() => {}); await rm(join(fileRoot, id, 'thumbs', fileId + '.jpg'), { force: true }).catch(() => {}); }
  // Files of a canvas no card uses any more (earlier passes, takes put away, joins made again) are deleted, from the canvas and
  // from the disk. A file is kept when its id is anywhere in the canvas (a card, a result, an earlier take, a request's note).
  async function sweep(id) { const board = owned(id); if (active?.boardId === id || queue.some(job => job.boardId === id)) throw fail(409, 'Wait until nothing is being made on this canvas.');
    await sweepOutputThumbs(board);
    const files = board.files || {}, gone = Object.keys(files).filter(key => !canvasFileHeld(board, key)); if (!gone.length) return { removed: 0, bytes: 0 };
    const paths = gone.map(key => ({ key, path: filePath(board, key), bytes: Number(files[key]?.bytes) || 0 }));
    await update(id, Object.assign(next => { for (const key of gone) delete next.files[key]; }, { quiet: true }));
    let removed = 0, bytes = 0; for (const row of paths) { try { await rm(row.path, { force: true }); removed += 1; bytes += row.bytes; } catch {} await rm(join(fileRoot, board.id, 'thumbs', row.key + '.jpg'), { force: true }).catch(() => {}); }
    return { removed, bytes }; }
  async function stop(id, body) {
    owned(id); const nodeId = plain(body) && body.nodeId, waiting = queue.findIndex(job => job.boardId === id && (!nodeId || job.nodeId === nodeId));
    for (let index = queue.length - 1; index >= 0; index--) if (queue[index].boardId === id && (!nodeId || queue[index].nodeId === nodeId)) { const [job] = queue.splice(index, 1); await update(id, next => { if (!backToTake(next, job.nodeId)) delete next.results[job.nodeId]; }); }
    if (active?.boardId === id && (!nodeId || active.nodeId === nodeId)) active.controller.abort();
    return { stopped: waiting >= 0 || Boolean(active), ...view(owned(id)) };
  }

  // Asked in place: an AI answers with steps and the canvas takes them (director-canvas-ai.mjs).
  // What was learned about the models on the way: kept beside the canvases, read before every later request, and open to the person.
  const lessonPath = join(directory, 'lessons.json'); let lessonList = []; try { const kept = JSON.parse(await readFile(lessonPath, 'utf8')); if (Array.isArray(kept)) lessonList = kept.filter(row => typeof row === 'string' && row.trim()).map(row => row.trim().slice(0, 300)).slice(0, 60); } catch {}
  const outlineOf = board => { const { active: now, queued } = state(board); return { ...describeDirect(board, { now: now?.nodeId || null, waiting: queued }), ...(board.short ? { short: shorts.outline(board) } : {}) }; };
  // A file another canvas keeps, as the canvas AI is shown it when it looks for things ("canvasFile": canvas id / file id): a picture
  // as it is, a video as its last moment.
  const canvasFilePeek = key => { const [boardId, fileId] = key.split('/'), board = owned(boardId), file = board.files?.[fileId]; if (!file) return null;
    return /^video\//.test(file.mime) ? lastOf(board, { kind: 'video', fileId, key: fileId }) : /^image\//.test(file.mime) ? readFile(filePath(board, fileId)) : null; };
  const asks = createCanvasAsks({ ai: ai ? { ...ai, canvasThings: query => libraryFind(query), peek: key => /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(key) ? canvasFilePeek(key) : ai.peek?.(key), models: async id => typeof modelChoices === 'function' ? Object.fromEntries(await Promise.all(['image', 'video', 'music', 'edit'].map(async kind => [kind, await modelChoices(owned(id).environmentId, kind)]))) : {} } : ai, owned, update, apply, run, pollMs, lessons: () => lessonList, outline: outlineOf,
    songsWritten: id => shorts.songsWritten(id), changed: (id, ids) => shorts.changed(id, ids),
    halt: async (id, nodeIds) => { for (const nodeId of nodeIds) await stop(id, { nodeId }).catch(() => {}); },
    // A video as an AI is shown it: six moments from its start to its end; and its very last moment by itself.
    readStrip: async (board, node, span) => { const item = canvasMedia(board, node); return item?.kind === 'video' ? stripOf(board, item, span) : null; },
    readTake: async (board, take) => bytesOf(board, { kind: take.kind, promptId: take.promptId, index: take.index }),
    readPicture: async (board, node) => { const item = node.kind === 'character' && node.pictures[0] ? { assetId: node.pictures[0].assetId } : canvasMedia(board, node);
      return !item ? null : item.assetId ? (readAsset ? readAsset(item.assetId) : null) : bytesOf(board, item); } });
  // A short planned and made on a canvas of cards made by hand (canvas-short.mjs).
  const shorts = createCanvasShorts({ owned, update, apply, run, stop, making: (id, nodeId) => making(id, nodeId), pollMs, lessons: () => lessonList, consult: (who, prompt, pictures, signal) => asks.think(who, prompt, pictures, signal), writing: id => asks.brief(id).running.length > 0, ask: (id, body) => asks.start(id, body), choose: (board, body) => direct.choose(board, body), measure: (id, nodeId, signal) => measure(id, nodeId, signal),
    dance: async (board, nodeId, cuts, bpm) => { const item = canvasMedia(board, board.nodes.find(row => row.id === nodeId)); if (item?.kind !== 'video') return {};
      return (await fromVideo(board, item, 'done.txt', async (ffmpeg, input, output) => { const made = await danceStretches({ ffmpegPath: ffmpeg, input, folder: dirname(output), cuts, bpm, use: useOf(board, board.nodes.find(row => row.id === nodeId)), keep: async path => (await keepFile(board.id, await readFile(path), 'video/mp4', 'Dance.mp4')).fileId }); await writeFile(output, 'done'); return { made }; })).made; },
    hear: async (board, nodeId, lines, signal) => { const item = canvasMedia(board, board.nodes.find(row => row.id === nodeId)); return item ? hear(board, item, lines, signal) : null; },
    lineTimes: (board, nodeId, lines, signal) => linesHeard(board, canvasMedia(board, board.nodes.find(row => row.id === nodeId)), lines, false, signal),
    // (The stretch that is used is what is looked at.)
    strip: async (board, nodeId) => { const item = canvasMedia(board, board.nodes.find(row => row.id === nodeId)), take = chosenTake(board, nodeId); return item?.kind === 'video' ? Promise.resolve(stripOf(board, item, take?.use && take.frames ? take.use.map(value => value / take.frames) : undefined)).catch(() => null) : null; },
    picture: async (board, nodeId) => { const node = board.nodes.find(row => row.id === nodeId), held = node?.pictures?.[0], item = held ? { assetId: held.assetId } : node && canvasMedia(board, node); return !item ? null : Promise.resolve(item.assetId ? readAsset?.(item.assetId) : bytesOf(board, item)).catch(() => null); } });

  async function handle({ method, path, body = {}, query = null }) {
    // The part that takes a song's voice out of its band (it came with lip sync): whether it is ready, and prepared once when asked.
    if (path === '/api/canvas/lipsync') { if (!lipsync) throw fail(404, 'Lip sync is not available in this app.'); if (method === 'POST') { if (!plain(body) || body.prepare !== true) throw fail(400, 'Say prepare: true.'); return { data: await lipsync.prepare() }; } return { data: await lipsync.status() }; }
    if (path === '/api/canvas/trash') { if (method === 'POST') { if (!plain(body)) throw fail(400, 'Say what to do.'); if (typeof body.restore === 'string') return { data: { ...(await restore(body.restore)), items: await trashed() } }; if (typeof body.purge === 'string') return { data: { ...(await purge(body.purge, body.confirm)), items: await trashed() } }; throw fail(400, 'Say restore or purge.'); }
      return { data: { items: await trashed() } }; }
    if (path === '/api/canvas/library') { if (method !== 'GET') throw fail(405, 'Use GET.'); return { data: libraryList() }; }
    if (path === '/api/canvas/library/find') { if (method !== 'GET') throw fail(405, 'Use GET.'); const asked = key => query?.get?.(key) || '';
      return { data: await libraryThings({ media: asked('media') || 'image', q: asked('q'), canvas: asked('canvas'), offset: asked('offset'), limit: asked('limit') }) }; }
    { const one = /^\/api\/canvas\/library\/([A-Za-z0-9_-]{1,100})$/.exec(path); if (one) { if (method !== 'GET') throw fail(405, 'Use GET.'); return { data: await libraryOf(one[1], query?.get?.('state') || 'used') }; } }
    // A character's own voice sample: heard on their page, and taken away there.
    const voiceOf = path.match(/^\/api\/canvas\/voices\/([A-Za-z0-9_-]+)$/);
    if (voiceOf) { const kept = await ownVoice(voiceOf[1]);
      if (method === 'DELETE') { if (kept) await rm(kept.path, { force: true }); return { data: { removed: Boolean(kept) } }; }
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'Use GET or DELETE.'); if (!kept) throw fail(404, 'This character has no voice of their own yet.');
      return { file: { handle: await open(kept.path, 'r'), mime: AUDIO_MIME[kept.kind], cacheKey: `${voiceOf[1]}:${kept.stamp}` } }; }
    const thumb = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)\/thumbnail$/);
    if (thumb && ['GET', 'HEAD'].includes(method)) return { file: await openThumb(thumb[1], thumb[2]) };
    const outputThumbOf = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/outputs\/([A-Za-z0-9_-]+)\/(\d{1,4})\/thumbnail$/);
    if (outputThumbOf && ['GET', 'HEAD'].includes(method)) return { file: await openOutputThumb(outputThumbOf[1], outputThumbOf[2], Number(outputThumbOf[3])) };
    const file = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)$/);
    if (file && ['GET', 'HEAD'].includes(method)) return { file: await openFile(file[1], file[2]) };
    const match = path.match(/^\/api\/canvas\/boards(?:\/([A-Za-z0-9_-]+))?(?:\/(state|run|stop|take|times|files|keep|own|asset|clear|line|remove|apply|clips|outline|asks|ask-stop|ask-go|ask|short|sweep))?$/); if (!match) return null;
    const [, id, action] = match;
    if (!id && !action && method === 'GET') return { data: { items: [...boards.values()].map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) } };
    if (!id && !action && method === 'POST') return { status: 201, data: await create(body) };
    if (id && !action && method === 'GET') return { data: view(owned(id)) };
    if (id && !action && method === 'POST') return { data: await save(id, body) };
    if (id && action === 'state' && method === 'GET') { const board = owned(id); return { data: { revision: board.revision, layoutRevision: board.layoutRevision, results: clone(board.results), takes: clone(board.takes), shown: clone(board.shown), ...(board.short ? { short: clone(board.short) } : {}), state: state(board), asks: asks.brief(id) } }; }
    if (id && action === 'outline' && method === 'GET') return { data: outlineOf(owned(id)) };
    // How many frames each wired video has and at what rate, read from the files: the joining card's edit panel cuts to the frame.
    if (id && action === 'clips' && method === 'POST') return { data: { items: await clipFacts(id, body?.ids) } };
    if (id && action === 'apply' && method === 'POST') return { data: await apply(id, body) };
    if (id && action === 'ask' && method === 'POST') return { status: 202, data: await asks.start(id, body) };
    if (id && action === 'asks' && method === 'GET') return { data: asks.list(id) };
    if (id && action === 'ask-stop' && method === 'POST') return { data: asks.stop(id, body) };
    if (id && action === 'ask-go' && method === 'POST') return { data: asks.go(id, body) };
    if (id && action === 'run' && method === 'POST') return { status: 202, data: await run(id, body) };
    if (id && action === 'take' && method === 'POST') { if (!plain(body)) throw fail(400, 'Say which take of which card.'); await direct.choose(owned(id), body); if (body.takeId && body.remove !== true && body.use === undefined && body.build === undefined) await shorts.chosen(id, body.nodeId); return { data: view(owned(id)) }; }
    if (id && action === 'times' && method === 'POST') { await direct.times(owned(id), String(body?.nodeId || '')); return { data: view(owned(id)) }; }
    if (id && action === 'short' && method === 'POST') { await shorts.act(id, body); return { data: view(owned(id)) }; }
    if (id && action === 'stop' && method === 'POST') { if (!body?.nodeId) await shorts.stop(id); return { data: await stop(id, body) }; }
    if (id && action === 'sweep' && method === 'POST') return { data: await sweep(id) };
    if (id && action === 'own' && method === 'POST') return { data: await own(id, body) };
    if (id && action === 'files' && method === 'POST') return { status: 201, data: await upload(id, body) };
    if (id && action === 'keep' && method === 'POST') return { data: await keep(id, body) };
    if (id && action === 'clear' && method === 'POST') return { data: await clear(id, body) };
    if (id && action === 'line' && method === 'POST') return { data: await line(id, body) };
    if (id && action === 'asset' && method === 'POST') return { data: await assetFor(id, body) };
    if (id && action === 'remove' && method === 'POST') return { data: await remove(id) };
    throw fail(405, 'This canvas action does not support that method.');
  }
  return { handle, assetUsage, reminiqueReferences(pending,observe) {
      if (observe) for (const board of boards.values()) observe(board);
      return filmImageReferences(boards.values(), canvasMedia, pending);
    },
    busy: () => Boolean(active) || queue.length > 0 || asks.busy() || shorts.busy(), activeCount: () => Math.max((active ? 1 : 0) + queue.length, shorts.count()) + asks.count(), activityJobs: () => [],
    async close() { closed = true; queue.length = 0; active?.controller.abort(); await shorts.close(); await asks.close(); return Promise.allSettled([pump, ...locks.values()].filter(Boolean)); } };
}
