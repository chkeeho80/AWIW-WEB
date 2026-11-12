// Director canvas: boards of free cards — a text, a picture, a video — joined
// by wires. A wire means "this goes into that": the cards wired into a card are
// what it is made from. Layout and content belong to the person and are saved
// as sent; what a card made belongs to the server (results), so saving the
// layout never loses a result and a result never moves a card.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { deflateSync } from 'node:zlib';
import { filmShotFrames } from './film-plan.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const KINDS = new Set(['text', 'image', 'video', 'audio', 'character']);
const UPLOADS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/flac': 'flac' };
const LIMITS = { boards: 500, nodes: 2000, wires: 6000, groups: 400, text: 20000, prompt: 8000, name: 160, uploadBytes: 96 * 1024 * 1024, files: 2000 };
// Sizes the picture and video models are comfortable with, by shape.
export const CANVAS_RATIOS = { '16:9': [1344, 768], '9:16': [768, 1344], '1:1': [1024, 1024], '4:3': [1152, 864], '3:4': [864, 1152] };
export const CANVAS_IMAGE_RECIPE = 'krea2-turbo', CANVAS_VIDEO_RECIPE = 'fasth3-omni', CANVAS_TEXT_VIDEO_RECIPE = 'minimax-h3', CANVAS_EDIT_ENGINE = 'flux3-reference-edit';
const SPEECH_MODEL = 'qwen3-tts-custom-voice', CLONE_SPEECH_MODEL = 'cosyvoice3-0.5b', WIDTHS = { text: 300, audio: 300, character: 240 };
// What may be wired into what: a text or character takes nothing in; a sound takes words; a picture takes words, pictures and people; a video takes everything.
export const CANVAS_TAKES = { text: [], character: [], audio: ['text'], image: ['text', 'image', 'character'], video: ['text', 'image', 'video', 'audio', 'character'] };
const mediaKind = mime => mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image';
const NO_CAPTIONS = 'No captions, subtitles or on-screen text.', KOREAN = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;

const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const stamp = () => new Date().toISOString();
const clone = value => structuredClone(value);
const words = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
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

// What the person may save: cards, wires and groups, nothing the server owns.
export function cleanCanvasLayout(body, files = {}) {
  const nodes = [], seen = new Set();
  for (const row of Array.isArray(body?.nodes) ? body.nodes.slice(0, LIMITS.nodes) : []) {
    if (!plain(row) || !ID.test(row.id || '') || seen.has(row.id) || !KINDS.has(row.kind)) continue; seen.add(row.id);
    const node = { id: row.id, kind: row.kind, title: words(row.title, 120), x: Math.round(within(row.x, -1e6, 1e6, 0)), y: Math.round(within(row.y, -1e6, 1e6, 0)), w: Math.round(within(row.w, 180, 1600, WIDTHS[row.kind] || 360)) };
    const sized = () => { if (Array.isArray(row.size) && row.size.length === 2 && row.size.every(part => Number.isInteger(part) && part > 0 && part < 20000)) node.size = [row.size[0], row.size[1]]; };
    // A card may hold a file put on the canvas, or something from the library.
    const held = () => { if (ID.test(row.fileId || '') && files[row.fileId]) node.fileId = row.fileId; else if (ID.test(row.assetId || '')) node.assetId = row.assetId; };
    if (row.kind === 'text') node.text = words(row.text, LIMITS.text);
    else if (row.kind === 'character') { if (!ID.test(row.characterId || '')) continue; node.characterId = row.characterId; sized();
      node.pictures = (Array.isArray(row.pictures) ? row.pictures : []).filter(item => plain(item) && ID.test(item.assetId || '')).slice(0, 3).map(item => ({ assetId: item.assetId, view: words(item.view, 40) })); if (!node.pictures.length) continue; }
    else if (row.kind === 'audio') { node.mode = row.mode === 'music' ? 'music' : 'voice'; node.prompt = words(row.prompt, LIMITS.prompt); node.lyrics = words(row.lyrics, LIMITS.text);
      if (typeof row.voiceId === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(row.voiceId)) node.voiceId = row.voiceId; node.seconds = Math.round(within(row.seconds, 10, 300, 60)); held(); }
    else { node.prompt = words(row.prompt, LIMITS.prompt); node.ratio = row.ratio in CANVAS_RATIOS ? row.ratio : '16:9';
      if (typeof row.recipeId === 'string' && /^[a-z0-9][a-z0-9.-]{0,79}$/.test(row.recipeId)) node.recipeId = row.recipeId;
      if (row.kind === 'video') { node.seconds = Math.round(within(row.seconds, 2, 15, 5)); node.start = row.start === false ? false : true; }
      held(); sized(); }
    nodes.push(node);
  }
  const wires = [], pairs = new Set();
  for (const row of Array.isArray(body?.wires) ? body.wires.slice(0, LIMITS.wires) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !seen.has(row.from) || !seen.has(row.to) || row.from === row.to || pairs.has(row.from + '>' + row.to)) continue;
    if (!CANVAS_TAKES[nodes.find(node => node.id === row.to).kind].includes(nodes.find(node => node.id === row.from).kind)) continue;
    pairs.add(row.from + '>' + row.to); wires.push({ id: row.id, from: row.from, to: row.to });
  }
  const groups = [];
  for (const row of Array.isArray(body?.groups) ? body.groups.slice(0, LIMITS.groups) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !Array.isArray(row.nodeIds)) continue;
    const nodeIds = [...new Set(row.nodeIds.filter(id => seen.has(id)))]; if (nodeIds.length) groups.push({ id: row.id, name: words(row.name, 120), nodeIds });
  }
  return { nodes, wires, groups };
}

// What a card holds: what it made, a file put on the canvas, or something from the library.
export function canvasMedia(board, row) {
  const result = board.results?.[row.id];
  if (result?.status === 'done') return result.fileId ? { kind: result.kind, fileId: result.fileId, key: result.fileId } : { kind: result.kind, promptId: result.promptId, index: result.index, key: `${result.promptId}:${result.index}` };
  const file = row.fileId && board.files?.[row.fileId]; if (file) return { kind: mediaKind(file.mime), fileId: row.fileId, key: row.fileId, ...(file.size ? { size: file.size } : {}) };
  return row.assetId && row.kind !== 'character' && row.kind !== 'text' ? { kind: row.kind, assetId: row.assetId, key: row.assetId, ...(row.size ? { size: row.size } : {}) } : null;
}
// What a card is told to make, from its own words and the cards wired into it.
export function canvasRequest(board, nodeId) {
  const node = board.nodes.find(row => row.id === nodeId);
  if (!node || node.kind === 'text' || node.kind === 'character') throw fail(409, 'Choose a picture, video or sound card to make.');
  const inputs = board.wires.filter(wire => wire.to === nodeId).map(wire => board.nodes.find(row => row.id === wire.from)).filter(Boolean);
  const prompt = [node.prompt, ...inputs.filter(row => row.kind === 'text').map(row => row.text)].map(part => (part || '').trim()).filter(Boolean).join('\n\n');
  const held = inputs.filter(row => !['text', 'character'].includes(row.kind)).map(row => canvasMedia(board, row)), having = kind => held.filter(item => item?.kind === kind);
  // A character card brings its pictures and its name: the model is told who is in which picture.
  const people = inputs.filter(row => row.kind === 'character').map(row => ({ name: (row.title || '').trim() || 'the person', pictures: row.pictures.map(item => ({ kind: 'image', assetId: item.assetId, key: item.assetId, ...(row.size ? { size: row.size } : {}) })) }));
  return { node, prompt, pictures: having('image'), videos: having('video'), sounds: having('audio'), people, waiting: held.filter(item => !item).length };
}
const tagList = (from, count) => Array.from({ length: count }, (_, index) => `<Image ${from + index}>`).join(' and ');
// A video prompt names the wired pictures, because the model only uses a picture it is told about.
export function canvasVideoPrompt(prompt, { pictures = 0, people = [], start = false, voice = false } = {}) {
  if (/<(Image|Audio) \d+>/.test(prompt)) return `${prompt} ${NO_CAPTIONS}`;
  const lead = []; let next = pictures + 1;
  if (pictures) lead.push(start ? `The video begins on <Image 1> and continues from it, keeping the same people, clothes, place and light.${pictures > 1 ? ` Also keep what is shown in ${tagList(2, pictures - 1)}.` : ''}` : `Keep the people, clothes, things and place exactly as shown in ${tagList(1, pictures)}.`);
  for (const person of people) { lead.push(`${tagList(next, person.pictures)} ${person.pictures > 1 ? 'show' : 'shows'} ${person.name}: keep this face, hair, build and clothes.`); next += person.pictures; }
  if (voice) lead.push(`${people.length === 1 ? people[0].name : 'The person who speaks'} speaks with the voice heard in <Audio 1>.`);
  return [...lead, prompt, NO_CAPTIONS].join(' ');
}

export async function createDirectorCanvas({ directory, imageGenerate, imageJob, imageEdit, videoCatalog, videoGenerate, videoJob, videoCancel, videoSource, readOutput, releaseMemory, voice, readSpeech, musicGenerate, musicJob, editAssist, pollMs = 1500, random = Math.random }) {
  const boardRoot = join(directory, 'boards'), fileRoot = join(directory, 'files'), trashRoot = join(directory, 'trash');
  await mkdir(boardRoot, { recursive: true }); await mkdir(fileRoot, { recursive: true });
  const boards = new Map(), locks = new Map(), queue = [], sources = new Map(); let active = null, pump = null, closed = false;
  for (const name of await readdir(boardRoot)) { if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
    try { const board = JSON.parse(await readFile(join(boardRoot, name), 'utf8')); if (plain(board) && ID.test(board.id || '') && board.id + '.json' === name) {
      // Nothing is being made when the app starts: what was waiting or running then is told so.
      for (const result of Object.values(board.results || {})) if (['queued', 'running'].includes(result.status)) { result.status = 'failed'; result.error = 'The app was closed while this was being made.'; }
      if (!Number.isInteger(board.layoutRevision)) board.layoutRevision = 1;
      boards.set(board.id, board); } } catch {} }
  const owned = id => { const board = ID.test(id || '') && boards.get(id); if (!board) throw fail(404, 'This canvas was not found.'); return board; };
  const persist = async board => { const file = join(boardRoot, board.id + '.json'), temp = file + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(board), { mode: 0o600 }); await rename(temp, file); };
  // One change at a time per canvas.
  const update = (id, change) => { const run = (locks.get(id) || Promise.resolve()).catch(() => {}).then(async () => { const next = clone(owned(id)); await change(next); next.revision += 1; next.updatedAt = stamp(); await persist(next); boards.set(id, next); return next; });
    locks.set(id, run); return run; };
  const state = board => ({ active: active?.boardId === board.id ? { nodeId: active.nodeId, startedAt: active.startedAt } : null, queued: queue.filter(job => job.boardId === board.id).map(job => job.nodeId) });
  const view = board => ({ ...clone(board), state: state(board) });
  const summary = board => { const shown = board.nodes.map(node => board.results[node.id]?.status === 'done' && board.results[node.id].kind === 'image' ? board.results[node.id] : null).find(Boolean);
    return { id: board.id, name: board.name, environmentId: board.environmentId, cards: board.nodes.length, updatedAt: board.updatedAt, cover: shown ? { promptId: shown.promptId, index: shown.index } : null }; };

  async function create(body) {
    if (!plain(body) || !ID.test(body.environmentId || '')) throw fail(400, 'Choose where the canvas makes pictures and videos.');
    if (boards.size >= LIMITS.boards) throw fail(409, 'There are too many canvases. Remove one first.');
    if (body.executionBinding !== undefined && (!plain(body.executionBinding) || JSON.stringify(body.executionBinding).length > 8192)) throw fail(400, 'Provide the current execution binding.');
    const now = stamp(), board = { schemaVersion: 1, id: randomUUID(), name: words(body.name, LIMITS.name).trim() || 'Canvas', environmentId: body.environmentId, ...(body.executionBinding ? { executionBinding: body.executionBinding } : {}),
      revision: 1, layoutRevision: 1, createdAt: now, updatedAt: now, nodes: [], wires: [], groups: [], files: {}, results: {} };
    await persist(board); boards.set(board.id, board); return view(board);
  }
  // The layout is saved whole, so it is only taken from a screen that has seen the latest one: a window left open
  // with an older layout cannot wipe cards (and what they made) that were added somewhere else.
  async function save(id, body) {
    if (!plain(body)) throw fail(400, 'Provide the canvas.');
    const layout = cleanCanvasLayout(body, owned(id).files), kept = new Set(layout.nodes.map(node => node.id));
    return view(await update(id, board => {
      if (body.layoutRevision !== board.layoutRevision) throw fail(409, 'This canvas was changed in another window. Reload to see it.', 'canvas_changed_elsewhere');
      Object.assign(board, layout); board.layoutRevision += 1; if (typeof body.name === 'string' && body.name.trim()) board.name = words(body.name, LIMITS.name).trim();
      // A copied card shows what its original made.
      for (const [to, from] of Object.entries(plain(body.copies) ? body.copies : {}).slice(0, LIMITS.nodes)) if (kept.has(to) && !board.results[to] && board.results[from]?.status === 'done') board.results[to] = clone(board.results[from]);
      for (const key of Object.keys(board.results)) if (!kept.has(key)) delete board.results[key]; }));
  }
  // A canvas is put away, not destroyed: its file moves to the trash folder.
  async function remove(id) { const board = owned(id); if (active?.boardId === id || queue.some(job => job.boardId === id)) throw fail(409, 'This canvas is still making something. Stop it first.');
    await mkdir(trashRoot, { recursive: true }); await rename(join(boardRoot, id + '.json'), join(trashRoot, `${id}-${Date.now()}.json`)); boards.delete(id); return { removed: board.id }; }
  async function keepFile(id, bytes, mime, name) {
    const board = owned(id); if (!bytes.length || bytes.length > LIMITS.uploadBytes) throw fail(413, 'This file is too large for the canvas.');
    if (Object.keys(board.files).length >= LIMITS.files) throw fail(409, 'This canvas holds too many files.');
    const size = mime.startsWith('image/') ? canvasImageSize(bytes) : null; if (mime.startsWith('image/') && !size) throw fail(400, 'This picture could not be read.');
    const fileId = randomUUID(), folder = join(fileRoot, id); await mkdir(folder, { recursive: true }); await writeFile(join(folder, fileId + '.' + UPLOADS[mime]), bytes, { flag: 'wx', mode: 0o600 });
    const file = { mime, name: words(name, 200), bytes: bytes.length, ...(size ? { size } : {}) };
    await update(id, next => { next.files[fileId] = file; }); return { fileId, ...file };
  }
  async function upload(id, body) {
    owned(id); const match = plain(body) && typeof body.dataUrl === 'string' && body.dataUrl.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/), mime = match && (match[1] === 'audio/x-wav' || match[1] === 'audio/wave' ? 'audio/wav' : match[1] === 'audio/mp3' ? 'audio/mpeg' : match[1]);
    if (!match || !UPLOADS[mime]) throw fail(400, 'Use a PNG, JPEG or WebP picture, an MP4 or WebM video, or a WAV, MP3 or FLAC sound.');
    return keepFile(id, Buffer.from(match[2], 'base64'), mime, body.name);
  }
  const filePath = (board, fileId) => { const file = board.files[fileId]; if (!file) throw fail(404, 'This file was not found.'); return join(fileRoot, board.id, fileId + '.' + UPLOADS[file.mime]); };
  async function openFile(id, fileId) { const board = owned(id); return { handle: await open(filePath(board, fileId), 'r'), mime: board.files[fileId].mime, cacheKey: fileId }; }

  // --- making ---------------------------------------------------------------
  const bytesOf = (board, item) => item.fileId ? readFile(filePath(board, item.fileId)) : readOutput(board.environmentId, item.promptId, item.index);
  const mimeOf = (board, item) => item.fileId ? board.files[item.fileId].mime : item.kind === 'audio' ? 'audio/flac' : item.kind === 'video' ? 'video/mp4' : 'image/png';
  const dataUrl = async (board, item) => `data:${mimeOf(board, item)};base64,${(await bytesOf(board, item)).toString('base64')}`;
  // A picture, video or sound is handed to an engine once per run of the app, then reused.
  const once = (key, make) => { if (!sources.has(key)) sources.set(key, make().catch(error => { sources.delete(key); throw error; })); return sources.get(key); };
  const sourceId = value => { const id = value?.source?.id || value?.id; if (!ID.test(id || '')) throw fail(502, 'A wired card could not be handed to the engine.'); return id; };
  const forVideo = (board, item) => once(`video:${board.environmentId}:${item.key}`, async () => sourceId(await videoSource(board.environmentId, item.assetId ? { assetId: item.assetId }
    : item.fileId || item.kind === 'audio' ? { dataUrl: await dataUrl(board, item), mediaType: item.kind, name: item.fileId && board.files[item.fileId].name || 'Canvas ' + item.kind } : { promptId: item.promptId, fileIndex: item.index })));
  const forEdit = (board, item) => once(`edit:${board.environmentId}:${item.key}`, async () => sourceId(await imageEdit.source(board.environmentId, item.assetId ? { assetId: item.assetId } : { imageDataUrl: await dataUrl(board, item), name: 'Canvas picture.png' })));
  const sizeOf = async (board, item) => item.size || (item.assetId ? null : canvasImageSize(await bytesOf(board, item)));
  const seed = () => Math.floor(random() * 2147483647);
  const binding = board => board.executionBinding ? { executionBinding: board.executionBinding } : {};
  async function wait(read, job, signal, limitMs, stop) {
    const started = Date.now();
    while (!['complete', 'failed', 'canceled'].includes(job?.status)) {
      if (Date.now() - started > limitMs) { await stop?.(); throw fail(504, 'This took too long and was stopped.'); }
      try { await delay(pollMs, undefined, { signal }); } catch (error) { await stop?.(); throw fail(499, 'Stopped.', 'canvas_stopped'); }
      job = await read();
    }
    const reason = typeof job.error === 'string' ? job.error : typeof job.error?.message === 'string' ? job.error.message : '';
    if (job.status !== 'complete') throw fail(409, reason || (job.status === 'canceled' ? 'Stopped.' : 'The engine could not make this.'), job.status === 'canceled' ? 'canvas_stopped' : undefined);
    return job;
  }
  const fileIndex = (job, pattern) => (job.files || []).findIndex(file => pattern.test(file.filename || ''));
  async function makePicture(board, request, job) {
    const env = board.environmentId, { node, prompt, pictures, people } = request, shown = [...pictures, ...people.flatMap(person => person.pictures.slice(0, 1))]; let promptId, read;
    if (shown.length) {
      // Wired pictures: the first is the one to change, the second (if any) is what to take from. A character counts as its first picture.
      const size = await sizeOf(board, shown[0]); if (!size) throw fail(409, 'The size of the wired picture is not known. Open the canvas again and retry.');
      // The picture editor reads English. Words written in Korean are first put into English by the app's own writing help.
      const assisted = KOREAN.test(prompt) && typeof editAssist === 'function' ? await editAssist(env, { engine: CANVAS_EDIT_ENGINE, operation: 'modify', replacementPrompt: prompt }) : null;
      const started = (await imageEdit.generate(env, { sourceId: await forEdit(board, shown[0]), operation: 'modify', engine: CANVAS_EDIT_ENGINE, maskDataUrl: 'data:image/png;base64,' + canvasWhitePng(size[0], size[1]).toString('base64'),
        ...(shown[1] ? { referenceSourceId: await forEdit(board, shown[1]) } : {}), replacementPrompt: prompt, ...(assisted?.preparedId ? { preparedId: assisted.preparedId } : {}) }))?.job;
      promptId = started?.promptId; read = () => imageEdit.getJob(env, promptId);
    } else {
      const [width, height] = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['16:9'];
      const started = await imageGenerate(env, { settings: { recipeId: node.recipeId || CANVAS_IMAGE_RECIPE, prompt, width, height, generation: { seed: seed() } }, name: 'Canvas · ' + (node.title || 'Picture'), ...binding(board) });
      promptId = started?.prompt_id || started?.job?.promptId; read = () => imageJob(env, promptId);
    }
    if (!ID.test(promptId || '')) throw fail(502, 'The picture could not be started.');
    job.promptId = promptId;
    const done = await wait(read, null, job.controller.signal, 15 * 60000), index = fileIndex(done, /\.(png|jpe?g|webp)$/i);
    if (index < 0) throw fail(409, 'The engine finished without a picture.');
    return { kind: 'image', promptId, index };
  }
  async function makeVideo(board, request, job) {
    const env = board.environmentId, { node, prompt, pictures, videos, sounds, people } = request, [width, height] = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['16:9'];
    const wired = pictures.length + people.length + videos.length > 0, recipeId = wired ? CANVAS_VIDEO_RECIPE : CANVAS_TEXT_VIDEO_RECIPE;
    const recipe = (await videoCatalog(env)).recipes?.find(row => row.id === recipeId);
    if (!recipe?.available) throw fail(409, recipe?.reason || 'The video model is not ready.');
    const fps = recipe.defaults?.fps || 24, common = { ...clone(recipe.defaults || {}), recipeId, width, height, frames: filmShotFrames(node.seconds || 5, fps, recipe), seed: seed() }; let settings;
    if (wired) {
      // Pictures first, then each character's pictures, in the order the prompt names them.
      const limit = recipe.maxReferenceImages || 9, scenes = pictures.slice(0, limit), cast = []; let room = limit - scenes.length;
      for (const person of people) { const take = person.pictures.slice(0, Math.max(0, Math.min(room, 2))); if (take.length) { cast.push({ name: person.name, pictures: take }); room -= take.length; } }
      const referenceSourceIds = []; for (const item of [...scenes, ...cast.flatMap(person => person.pictures)]) referenceSourceIds.push(await forVideo(board, item));
      const referenceVideoSourceIds = []; for (const item of videos.slice(0, 1)) referenceVideoSourceIds.push(await forVideo(board, item));
      const referenceAudioSourceIds = []; for (const item of sounds.slice(0, 1)) referenceAudioSourceIds.push(await forVideo(board, item));
      const start = node.start !== false && scenes.length > 0 && recipe.guideImageSupport?.available === true;
      settings = { ...common, mode: 'reference', prompt: canvasVideoPrompt(prompt, { pictures: scenes.length, people: cast.map(person => ({ name: person.name, pictures: person.pictures.length })), start, voice: referenceAudioSourceIds.length > 0 }),
        referenceSourceIds, referenceVideoSourceIds, referenceAudioSourceIds, generateAudio: true, ...(start ? { guideSourceId: referenceSourceIds[0] } : {}) };
    } else settings = { ...common, mode: 'text', prompt: `${prompt} ${NO_CAPTIONS}`, ...(recipe.audio ? { generateAudio: true } : {}) };
    if (typeof releaseMemory === 'function') await Promise.resolve(releaseMemory(env)).catch(() => {});
    const started = await videoGenerate(env, { settings, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId;
    if (!ID.test(promptId || '')) throw fail(502, 'The video could not be started.');
    job.promptId = promptId;
    const done = await wait(() => videoJob(env, promptId), null, job.controller.signal, 45 * 60000, () => Promise.resolve(videoCancel?.(env, promptId)).catch(() => {})), index = fileIndex(done, /\.(mp4|webm|mov)$/i);
    if (index < 0) throw fail(409, 'The engine finished without a video.');
    return { kind: 'video', promptId, index, seconds: node.seconds || 5 };
  }
  async function makeSound(board, request, job) {
    const env = board.environmentId, { node, prompt } = request;
    if (node.mode === 'music') {
      const started = await musicGenerate(env, { settings: { style: prompt, lyrics: node.lyrics || '', maxDuration: node.seconds || 60, seed: seed() }, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId;
      if (!ID.test(promptId || '')) throw fail(502, 'The music could not be started.');
      job.promptId = promptId;
      const done = await wait(() => musicJob(env, promptId), null, job.controller.signal, 45 * 60000), index = fileIndex(done, /\.(flac|mp3|wav|ogg)$/i);
      if (index < 0) throw fail(409, 'The engine finished without music.');
      return { kind: 'audio', promptId, index };
    }
    // A voice card says its words. A recorded voice is copied; without one the speech model's own voice speaks.
    if (prompt.length > 3000) throw fail(400, 'A voice card says at most 3,000 characters at a time.');
    let settings = { text: prompt, language: 'Auto', modelId: SPEECH_MODEL };
    if (node.voiceId) { const preset = ((await voice.catalog())?.voicePresets || []).find(item => item.id === node.voiceId);
      if (!preset?.ready || !preset.referenceText) throw fail(409, 'The chosen recorded voice is not available. Choose another voice.');
      const source = await once(`voice:${node.voiceId}`, async () => sourceId(await voice.putSource({ presetId: node.voiceId })));
      settings = { text: prompt, language: preset.language || 'Auto', modelId: CLONE_SPEECH_MODEL, referenceSourceId: source, referenceText: preset.referenceText }; }
    let run = await voice.submit({ kind: 'tts', settings: { ...settings, seed: seed() } }); if (!ID.test(run?.id || '')) throw fail(502, 'The voice could not be started.');
    run = await wait(() => voice.get(run.id), run, job.controller.signal, 15 * 60000, () => Promise.resolve(voice.cancel?.(run.id)).catch(() => {}));
    const saved = await keepFile(board.id, await readSpeech(run.id), 'audio/wav', (node.title || 'Voice') + '.wav');
    return { kind: 'audio', fileId: saved.fileId };
  }
  async function make(job) {
    const board = owned(job.boardId), request = canvasRequest(board, job.nodeId), started = Date.now();
    if (!request.prompt) throw fail(409, 'Write what this card should make.');
    if (request.waiting) throw fail(409, 'A card wired into this one has nothing in it yet. Make or fill that card first.');
    await update(job.boardId, next => { next.results[job.nodeId] = { status: 'running', startedAt: job.startedAt }; });
    const made = await ({ image: makePicture, video: makeVideo, audio: makeSound })[request.node.kind](board, request, job);
    await update(job.boardId, next => { if (next.nodes.some(node => node.id === job.nodeId)) next.results[job.nodeId] = { status: 'done', ...made, took: Math.round((Date.now() - started) / 1000), at: stamp() }; });
  }
  async function drain() {
    while (queue.length && !closed) {
      const job = queue.shift(); active = { ...job, controller: new AbortController(), startedAt: stamp() };
      try { await make(active); }
      catch (error) { if (boards.has(job.boardId)) await update(job.boardId, next => { if (next.nodes.some(node => node.id === job.nodeId)) next.results[job.nodeId] = { status: 'failed', error: words(error?.message || 'This could not be made.', 400), ...(error?.code ? { code: error.code } : {}), at: stamp() }; }).catch(() => {}); }
      finally { active = null; }
    }
  }
  async function run(id, body) {
    const board = owned(id), nodeId = plain(body) && body.nodeId; canvasRequest(board, nodeId);
    if (active?.boardId === id && active.nodeId === nodeId || queue.some(job => job.boardId === id && job.nodeId === nodeId)) throw fail(409, 'This card is already being made.');
    queue.push({ boardId: id, nodeId }); await update(id, next => { next.results[nodeId] = { status: 'queued' }; });
    if (!pump) pump = drain().finally(() => { pump = null; });
    return view(owned(id));
  }
  async function stop(id, body) {
    owned(id); const nodeId = plain(body) && body.nodeId, waiting = queue.findIndex(job => job.boardId === id && (!nodeId || job.nodeId === nodeId));
    for (let index = queue.length - 1; index >= 0; index--) if (queue[index].boardId === id && (!nodeId || queue[index].nodeId === nodeId)) { const [job] = queue.splice(index, 1); await update(id, next => { delete next.results[job.nodeId]; }); }
    if (active?.boardId === id && (!nodeId || active.nodeId === nodeId)) active.controller.abort();
    return { stopped: waiting >= 0 || Boolean(active), ...view(owned(id)) };
  }

  async function handle({ method, path, body = {} }) {
    const file = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)$/);
    if (file && ['GET', 'HEAD'].includes(method)) return { file: await openFile(file[1], file[2]) };
    const match = path.match(/^\/api\/canvas\/boards(?:\/([A-Za-z0-9_-]+))?(?:\/(state|run|stop|files|remove))?$/); if (!match) return null;
    const [, id, action] = match;
    if (!id && !action && method === 'GET') return { data: { items: [...boards.values()].map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) } };
    if (!id && !action && method === 'POST') return { status: 201, data: await create(body) };
    if (id && !action && method === 'GET') return { data: view(owned(id)) };
    if (id && !action && method === 'POST') return { data: await save(id, body) };
    if (id && action === 'state' && method === 'GET') { const board = owned(id); return { data: { revision: board.revision, layoutRevision: board.layoutRevision, results: clone(board.results), state: state(board) } }; }
    if (id && action === 'run' && method === 'POST') return { status: 202, data: await run(id, body) };
    if (id && action === 'stop' && method === 'POST') return { data: await stop(id, body) };
    if (id && action === 'files' && method === 'POST') return { status: 201, data: await upload(id, body) };
    if (id && action === 'remove' && method === 'POST') return { data: await remove(id) };
    throw fail(405, 'This canvas action does not support that method.');
  }
  return { handle, busy: () => Boolean(active) || queue.length > 0, activeCount: () => (active ? 1 : 0) + queue.length, activityJobs: () => [],
    close() { closed = true; queue.length = 0; active?.controller.abort(); return Promise.allSettled([pump, ...locks.values()].filter(Boolean)); } };
}
