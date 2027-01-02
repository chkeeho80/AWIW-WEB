// Director canvas: boards of free cards — a text, a picture, a video — joined
// by wires. A wire means "this goes into that": the cards wired into a card are
// what it is made from. Layout and content belong to the person and are saved
// as sent; what a card made belongs to the server (results), so saving the
// layout never loses a result and a result never moves a card.
import { randomUUID } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fail } from './app-error.mjs';
import { backToTake, chooseTake, chosenTake, createDirectMaking, keepTakes } from './canvas-direct.mjs';
import { createCardEnglish } from './canvas-direct-english.mjs';
import { describeDirect, putSteps, readSteps } from './canvas-direct-steps.mjs';
import { createCanvasFiles } from './canvas-files.mjs';
import { convertOldCanvases } from './canvas-from-old.mjs';
import { captioned } from './canvas-direct-join.mjs';
import { createCaptionTranslator } from './canvas-captions.mjs';
import { createCanvasEnlarging } from './canvas-enlarge.mjs';
import { ENLARGE_TARGETS } from '../shared/image-enlarge.js';
import { binding, createCanvasJobs, fileIndex, mark, noted, stopped } from './canvas-jobs.mjs';
import { canvasMedia, cleanCanvasLayout, ID, LIMITS, songOn, words } from './canvas-layout.mjs';
import { createCanvasLibrary } from './canvas-library.mjs';
import { canvasFolderName } from './canvas-output-folder.mjs';
import { canvasImageSize, canvasWhitePng, createCanvasPictures } from './canvas-pictures.mjs';
import { sketchOf } from './canvas-sketch.mjs';
import { AUDIO_MIME, createCanvasSounds } from './canvas-sounds.mjs';
import { createCanvasTidying } from './canvas-tidying.mjs';
import { createCanvasVideos } from './canvas-videos.mjs';
import { isEngineOffline } from './comfy-engine-state.mjs';
import { troubleText } from './file-trouble.mjs';
import { createCanvasAsks } from './director-canvas-ai.mjs';
import { createCanvasCasting } from './director-canvas-cast.mjs';
import { canvasScope } from './made-by-scope.mjs';
import { isObject as plain } from './plain-values.mjs';
import { filmImageReferences } from './reminique-references.mjs';
import { cleanView } from '../shared/canvas-direct.js';

const FULL = 'This canvas holds the most cards it can (2000). Remove cards you no longer need, or go on in a new canvas.';

const stamp = () => new Date().toISOString();
const clone = value => structuredClone(value);

export async function createDirectorCanvas({ assertNotice = null, onCopiesReleased = () => {}, leftIn = null, dropFolder = null, ownerless = null, memoryHistory, videoModelPreset = null, modelChoices = null, lipsync = null, recycleFile = null, directory, imageGenerate, imageJob, imageEdit, videoCatalog, videoGenerate, videoJob, videoCancel, videoSource, videoUpscale = null, readOutput, restartComfy = null, songLines, songHeard, songWords, voice, readSpeech, musicGenerate, musicJob, editAssist, motion = null, ai = null, readAsset = null, assetKnown = null, characters = null, characterAssets = null, keepVideo = null, assetOf = null, forgetAssets = null, assetsOf = null, assetsAt = null, usedAssets = null, recycleAssets = null, songLength = null, ffmpegPath, pollMs = 1500, random = Math.random }) {
  const boardRoot = join(directory, 'boards'), fileRoot = join(directory, 'files'), trashRoot = join(directory, 'trash');
  await mkdir(boardRoot, { recursive: true }); await mkdir(fileRoot, { recursive: true });
  await convertOldCanvases([boardRoot, trashRoot], join(directory, 'before-one-kind'));
  const boards = new Map(), locks = new Map(), queue = []; let active = null, pump = null, closed = false;
  // Nothing is being made in a canvas just read from the disk: what was waiting or running then is told so.
  const woken = board => { for (const result of Object.values(board.results || {})) if (['queued', 'running'].includes(result.status)) { result.status = 'failed'; result.error = 'The app was closed while this was being made.'; }
    if (!Number.isInteger(board.layoutRevision)) board.layoutRevision = 1; return board; };
  // A canvas whose file cannot be read is not "none": its file stays as it is, the lists name it, and it is read again whenever they are.
  const unread = new Set();
  const readBoard = async name => { try { const board = JSON.parse(await readFile(join(boardRoot, name), 'utf8')); if (!plain(board) || !ID.test(board.id || '') || board.id + '.json' !== name || !Array.isArray(board.nodes)) throw new Error('It holds no canvas.');
      boards.set(board.id, woken(board)); unread.delete(name); } catch (error) { if (error.code === 'ENOENT') return void unread.delete(name); if (!unread.has(name)) console.error('Canvas: a file could not be read and was left as it is:', name, troubleText(error)); unread.add(name); } };
  for (const name of await readdir(boardRoot)) if (/^[A-Za-z0-9_-]+\.json$/.test(name)) await readBoard(name);
  const unreadNow = async () => { for (const name of [...unread]) await readBoard(name); return unread.size ? { unread: [...unread] } : {}; };
  const owned = id => { const board = ID.test(id || '') && boards.get(id); if (!board) throw unread.has(id + '.json') ? fail(503, 'This canvas could not be read. Its file was left as it is.', 'canvas_unreadable') : fail(404, 'This canvas was not found.'); return board; };
  const persist = async (board, file = join(boardRoot, board.id + '.json')) => { const temp = file + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(board), { mode: 0o600 });
    // (On Windows the rename is refused for an instant while anything else has the board's file open — a backup, a virus scan, a tool
    // reading it: a card that had just been made was marked failed with "EPERM … rename". It is tried again for a second.)
    for (let tries = 0; ; tries += 1) { try { await rename(temp, file); return; } catch (error) { if (tries >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) { await rm(temp, { force: true }).catch(() => {}); throw error; } await new Promise(done => setTimeout(done, 50)); } } };
  const born = Date.now();
  // (A save that changes nothing — done by itself when a canvas is opened — keeps its "last changed", so opening one does not
  // move it to the top of the list.)
  const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).filter(([, part]) => part !== undefined).sort(([x], [y]) => x.localeCompare(y))) : item);
  const sameBut = (one, two) => canonical({ ...one, revision: 0, updatedAt: '', layoutRevision: 0 }) === canonical({ ...two, revision: 0, updatedAt: '', layoutRevision: 0 });
  // One change at a time per canvas.
  const update = (id, change, madeFrom) => { const run = (locks.get(id) || Promise.resolve()).catch(() => {}).then(async () => { const before = owned(id), next = clone(before); await change(next); next.revision += 1; next.updatedAt = change.quiet === true || sameBut(before, next) ? before.updatedAt : stamp(); await persist(next); boards.set(id, next);
      memoryHistory?.commit('canvas',before,next,canvasMedia,madeFrom);
      return next; });
    locks.set(id, run); return run; };
  /** Waits for the change under way on this canvas, and lets the next one wait for it. */
  const locked = (id, work) => { const run = (locks.get(id) || Promise.resolve()).catch(() => {}).then(work); locks.set(id, run); return run; };
  const atWork = id => active?.boardId === id || queue.some(job => job.boardId === id);
  const casting = createCanvasCasting({ characters }), jobs = createCanvasJobs({ boards, update, pollMs, videoCancel });
  // (The small pictures of a canvas in the trash are still seen: the trash shows canvases as they were.)
  const seen = async id => boards.get(id) || (await tidying.binned(id))?.board || owned(id);
  const files = createCanvasFiles({ owned, seen, update, atWork, fileRoot, ffmpegPath, readOutput, readAsset }), { bringFile, bytesOf, dropUnusedFile, factsOf, filePath, lastOf, sizeOf, stripOf } = files;
  const pictures = createCanvasPictures({ owned, files, jobs, imageEdit });
  const sounds = createCanvasSounds({ owned, update, files, jobs, directory, pollMs, lipsync, voice, readSpeech, songLines, songHeard, songWords, songLength, musicGenerate, musicJob, videoSource, assetOf, characterAssets, recycleFile });
  const videos = createCanvasVideos({ owned, files, jobs, sounds, videoSource, videoGenerate, videoJob, motion, readAsset });
  const library = createCanvasLibrary({ boards, owned, update, filePath, keepVideo, assetOf, assetsOf, assetsAt, forgetAssets });
  const tidying = createCanvasTidying({ boards, unread, persist, owned, update, locked, woken, busy: id => atWork(id), boardRoot, trashRoot, fileRoot, casting, memoryHistory, assetsOf, usedAssets, recycleAssets, forgetAssets, leftIn, dropFolder, ownerless, onCopiesReleased, ownUnused: files.ownUnused, dropOwn: files.dropOwn, recycleFile });
  // How long making larger takes here, as measured so far, in seconds for a million points (of each frame): [twice, 4K] of pictures and of videos.
  let pace = null; const paceNow = () => { if (pace) return pace; pace = {}; const all = {};
    for (const board of boards.values()) for (const { kind, larger, size, took, frames = 1, rewritten } of Object.values(board.takes || {}).flat()) { const key = `${kind}-${larger}`; if (larger && took && size && !rewritten) { const sum = all[key] ||= [0, 0]; sum[0] += took; sum[1] += size[0] * size[1] / 1e6 * frames; pace[key] = sum[0] / sum[1]; } }
    return pace; };
  const state = board => ({ active: active?.boardId === board.id ? { nodeId: active.nodeId, startedAt: active.startedAt, ...(active.share === undefined ? {} : { share: active.share }) } : null, pace: paceNow(), queued: queue.filter(job => job.boardId === board.id).map(job => job.nodeId) });
  // What a canvas can hold is told with it, so a screen can say how full it is long before it is.
  const view = board => ({ ...clone(board), state: state(board), limits: { cards: LIMITS.nodes, files: LIMITS.files } });
  const summary = board => {
    // Works library: its joined film once one is done.
    const joined = board.nodes.filter(node => node.kind === 'video' && node.mode === 'join').map(node => board.results[node.id]).find(result => result?.status === 'done' && result.fileId);
    return { id: board.id, name: board.name, environmentId: board.environmentId, cards: board.nodes.length, createdAt: board.createdAt, updatedAt: board.updatedAt,
      film: joined ? { fileId: joined.fileId } : null }; };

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
    // (Put in the trash, or taken out of it, in this very moment: looked for once more.)
    try { return await saveWhole(id, body); } catch (error) { if (error.statusCode !== 404) throw error; return saveWhole(id, body); } }
  // What a card made, kept until the app closes: a card taken away and brought back (one step back) comes back with it.
  const taken = new Map();
  function settle(board, copies = {}) { const kept = new Set(board.nodes.map(node => node.id)), away = taken.get(board.id) || new Map(); taken.set(board.id, away);
    for (const [id, had] of away) if (kept.has(id)) { away.delete(id); if (board.results[id] || board.takes?.[id]) continue; if (had.result) board.results[id] = had.result; if (had.takes) { (board.takes ||= {})[id] = had.takes; (board.shown ||= {})[id] = had.shown; } }
    for (const id of new Set([...Object.keys(board.results), ...Object.keys(board.takes || {})])) if (!kept.has(id)) { const result = board.results[id]; away.set(id, clone({ ...(['done', 'failed'].includes(result?.status) ? { result } : {}), ...(board.takes?.[id] ? { takes: board.takes[id], shown: board.shown?.[id] } : {}) })); }
    // A copied card shows what its original made.
    for (const [to, from] of Object.entries(copies).slice(0, LIMITS.nodes)) if (kept.has(to) && !board.results[to] && board.results[from]?.status === 'done') board.results[to] = clone(board.results[from]);
    for (const key of Object.keys(board.results)) if (!kept.has(key)) delete board.results[key]; keepTakes(board, kept, copies); }
  async function saveWhole(id, body) {
    if (!plain(body) || ![body.nodes, body.wires, body.groups].every(Array.isArray)) throw fail(400, 'Provide the whole canvas: its nodes, wires and groups.');
    // Nothing is dropped quietly: a canvas that would hold more than it can is refused whole, with what to do about it.
    if (body.nodes.length > LIMITS.nodes) throw fail(409, FULL, 'canvas_full');
    if (body.wires.length > LIMITS.wires || body.groups.length > LIMITS.groups) throw fail(409, 'This canvas has more wires or groups than it can hold. Remove some, or go on in a new canvas.', 'canvas_full');
    // (A canvas put in the trash while a window still has it open goes on being saved there: nothing written in it is lost.)
    const bin = boards.has(id) ? null : await tidying.binned(id), stood = bin?.board || owned(id), layout = cleanCanvasLayout(body, stood.files);
    // A character renamed on its card is renamed in the Character menu too: it is one character, wherever it is seen.
    const before = new Map(stood.nodes.filter(node => node.kind === 'character').map(node => [node.id, node.title || '']));
    const renamed = layout.nodes.filter(node => node.kind === 'character' && node.characterId && (node.title || '').trim() && before.has(node.id) && before.get(node.id) !== node.title);
    // (Renamed only once the save is taken: a save refused as made in an older window renames nobody.)
    const saved = await (bin ? tidying.changeBinned : update)(bin?.key || id, board => {
      if (body.layoutRevision !== board.layoutRevision) throw fail(409, 'This canvas was changed in another window. Reload to see it.', 'canvas_changed_elsewhere');
      Object.assign(board, layout); board.layoutRevision += 1; if (typeof body.name === 'string' && body.name.trim()) board.name = words(body.name, LIMITS.name).trim();
      settle(board, plain(body.copies) ? body.copies : {}); });
    for (const node of renamed) await casting.rename(node.characterId, node.title).catch(() => {});
    return { ...view(saved), ...(bin ? { trashed: bin.key } : {}) };
  }
  // Steps taken by something other than the screen (an AI, a preset): cards are put down, wired, written and removed
  // in one go. Screens that have the canvas open show the result within a few seconds.
  // The same rules as a save from the screen: only what a card of its kind may carry is kept.
  function relaid(next) { Object.assign(next, cleanCanvasLayout(next, next.files)); next.layoutRevision += 1; settle(next); }
  async function apply(id, body) {
    if (!plain(body) || !Array.isArray(body.ops) || !body.ops.length || body.ops.length > 100 || !body.ops.every(plain)) throw fail(400, 'Provide 1 to 100 canvas steps.');
    const step = (index, message) => fail(409, `Step ${index + 1}: ${message}`, 'canvas_step_refused');
    // (Lines of captions are put down once the cards stand: when each is said is measured in its film.)
    const lined = body.ops.flatMap((op, index) => { const { captionLines: lines, ...values } = plain(op.values) ? op.values : {}; if (!lines && !values.captionLang) return []; op.values = values; return [{ index, op, lines: Array.isArray(lines) ? lines.filter(plain).slice(0, 200) : [] }]; });
    const board = owned(id), had = new Set(Object.keys(board.files || {})), brought = new Map(); let done;
    const known = await readSteps(board, body.ops, { step, choices: kind => { if (typeof modelChoices !== 'function') throw fail(409, 'Models cannot be chosen here.'); return modelChoices(board.environmentId, kind); },
      fps: async key => { const card = board.nodes.find(row => row.id === key), item = card && canvasMedia(board, card); return chosenTake(board, key)?.fps || item && item.kind !== 'image' && (await factsOf(board, item))?.fps || 24; } });
    for (const [index, op] of body.ops.entries()) if (op.op === 'add' && ID.test(op.assetId || '') && !op.fileId && op.fromCanvas === undefined && assetKnown && !await assetKnown(op.assetId)) throw step(index, `there is no "${op.assetId}" in the library.`);
    try {
      for (const [index, op] of body.ops.entries()) if (op.op === 'add' && op.fromCanvas !== undefined) { if (!ID.test(op.fromCanvas || '') || !ID.test(op.fileId || '')) throw step(index, 'say which canvas ("fromCanvas") and which of its files ("fileId").');
        brought.set(index, await bringFile(id, op.fromCanvas, op.fileId).catch(error => { throw step(index, troubleText(error)); })); }
      await update(id, next => { if (next.nodes.length + body.ops.filter(op => op.op === 'add').length > LIMITS.nodes) throw fail(409, 'The canvas holds the most cards it can (2000).');
        done = putSteps(next, body.ops, known, { step, newId: randomUUID, choose: (board, row) => chooseTake(board, row, making), making: nodeId => making(id, nodeId),
          at: plain(body.at) && Number.isFinite(body.at.x) && Number.isFinite(body.at.y) ? { x: Math.round(body.at.x), y: Math.round(body.at.y) } : null,
          person: op => Array.isArray(op.pictures) && op.pictures.length ? { pictures: op.pictures, name: words(op.name, 120) } : null,
          asset: (index, op) => { const file = brought.get(index)?.fileId || op.fileId, kind = ['image', 'video'].includes(op.kind) ? op.kind : 'audio', held = file && next.files?.[file];
            if (file) return held && String(held.mime).startsWith(kind + '/') ? { fileId: file, ...(held.size ? { size: held.size } : {}) } : null; return ID.test(op.assetId || '') ? { assetId: op.assetId, ...(Array.isArray(op.size) ? { size: op.size } : {}) } : null; } });
        relaid(next); });
    } catch (error) { for (const { fileId } of brought.values()) if (!had.has(fileId)) await dropUnusedFile(id, fileId).catch(() => {}); throw error; }
    for (const { index, op, lines } of lined) { const card = owned(id).nodes.find(node => node.id === (op.op === 'add' ? done.added[body.ops.slice(0, index).filter(one => one.op === 'add').length] : done.refs[op.id] || op.id));
      if (card?.mode === 'join') await direct.writeCaptions(owned(id), card.id, lines).catch(error => { done.ignored.push({ id: card.id, title: card.title || 'join', keys: ['captions'], why: troubleText(error) }); }); }
    return { refs: done.refs, added: done.added, ...(done.ignored.length ? { ignored: done.ignored } : {}), ...await outlineOf(owned(id)) };
  }

  // --- making ---------------------------------------------------------------
  const direct = createDirectMaking({ workIn: files.inFolder, assertNotice, doing: jobs.doing, startAgain: restartComfy, inEnglish: createCardEnglish({ ask: ai?.ask }), film: files.filmByHand, translated: createCaptionTranslator({ ask: ai?.ask }), align: songLines, ...createCanvasEnlarging({ upscale: videoUpscale, pollMs }), change: (id, change) => update(id, next => { change(next); relaid(next); }), ownVoice: async card => { const file = card.characterId && await sounds.ownVoice(card.characterId); return file ? { kind: 'audio', key: `own:${card.characterId}:${file.stamp}`, ownVoice: file } : null; }, music: sounds.musicByHand, song: songOn, songTimes: sounds.measure, speech: sounds.speechByHand, linesHeard: sounds.linesHeard, owned, update, media: canvasMedia, mark, wait: jobs.wait, fileIndex, seed: () => Math.floor(random() * 2147483647), binding, now: stamp, newId: randomUUID, enlarged: pictures.upscaled, making: (id, nodeId) => making(id, nodeId),
    facts: async (board, item) => item.kind === 'image' ? { size: await sizeOf(board, item) || canvasImageSize(await readAsset(item.assetId)) } : await factsOf(board, item) || {},
    videoRecipes: async env => (await videoCatalog(env)).recipes || [], videoPreset: async id => typeof videoModelPreset === 'function' ? videoModelPreset(id) : null, videoSource: videos.handToVideo, video: videos.videoByHand, motion: videos.motionByHand,
    source: pictures.forEdit, sizeOf: (board, item) => sizeOf(board, item).catch(() => null), whole: async (board, item) => 'data:image/png;base64,' + canvasWhitePng(...await sizeOf(board, item.assetId ? { ...item, assetId: undefined, size: canvasImageSize(await readAsset(item.assetId)) } : item)).toString('base64'),
    fileData: async (board, fileId) => `data:${board.files[fileId]?.mime || 'image/png'};base64,` + (await readFile(filePath(board, fileId))).toString('base64'),
    finished: (way, env, promptId, signal) => jobs.wait(() => way === 'edit' ? imageEdit.getJob(env, promptId) : imageJob(env, promptId), null, signal, 15 * 60000, () => jobs.stopPrompt(env, promptId)),
    ports: { generate: (env, body) => imageGenerate(env, body), edit: (env, body) => imageEdit.generate(env, body), english: (env, body) => editAssist(env, body) } });
  async function make(job) {
    await direct.make(job); if (job.enlarge) pace = null; await update(job.boardId, next => noted(next, job));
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
            try { await delay(Math.min(15000, pollMs * 10), undefined, { signal: active.controller.signal }); } catch { throw stopped(); } } } }
      catch (error) { if (boards.has(job.boardId)) await update(job.boardId, next => { noted(next, active);
        if (active.controller.signal.aborted) { if (!backToTake(next, job.nodeId)) delete next.results[job.nodeId]; }
        else if (next.nodes.some(node => node.id === job.nodeId)) next.results[job.nodeId] = { status: 'failed', error: words(troubleText(error) || 'This could not be made.', 400), ...(error?.code ? { code: error.code } : {}), at: stamp() }; }).catch(() => {}); }
      finally { active = null; }
    }
  }
  async function run(id, body) {
    const nodeId = plain(body) && body.nodeId, card = owned(id).nodes.find(row => row.id === nodeId); if (!card) throw fail(404, 'This card was not found.'); if (making(id, nodeId)) throw fail(409, 'This card is already being made.');
    if (body.enlarge !== undefined && !ENLARGE_TARGETS.includes(body.enlarge)) throw fail(400, 'Choose 2x or 4k.');
    const mend = plain(body.mend) ? { text: words(body.mend.text, 4000), fileId: Array.isArray(body.mend.box) ? await pictures.paintedBox(id, card, body.mend.box) : String(body.mend.fileId || '') } : null, sing = plain(body.sing) ? { from: Number(body.sing.from), to: Number(body.sing.to), more: Number(body.sing.more) || 0 } : null, build = typeof body.build === 'string' ? body.build : '';
    // (While the engine loads a model it may miss a call: with something being made it is there, and is asked again.)
    for (let tries = 0; ; tries += 1) { try { await direct.check(owned(id), nodeId, { enlarge: body.enlarge, mend, sing, build }); break; } catch (error) { if (!isEngineOffline(error) || !active || tries >= 6 || closed) throw error; await delay(pollMs * 2); } }
    if (making(id, nodeId)) throw fail(409, 'This card is already being made.');
    queue.push({ boardId: id, nodeId, ...(build ? { build } : sing ? { sing } : mend ? { mend } : body.enlarge ? { enlarge: body.enlarge } : { count: Math.min(Math.max(Number(body.count) || 1, 1), 8) }) });
    await update(id, next => { next.results[nodeId] = { status: 'queued', kind: card.kind, ...(build ? { build } : {}), ...(body.enlarge ? { enlarge: body.enlarge } : {}) }; }); start(); return { ...view(owned(id)), madeCardId: nodeId };
  }
  const making = (id, nodeId) => active?.boardId === id && active.nodeId === nodeId || queue.some(job => job.boardId === id && job.nodeId === nodeId);
  const start = () => { if (!pump) pump = drain().finally(() => { pump = null; }); };
  async function stop(id, body) {
    owned(id); const nodeId = plain(body) && body.nodeId, waiting = queue.findIndex(job => job.boardId === id && (!nodeId || job.nodeId === nodeId));
    for (let index = queue.length - 1; index >= 0; index--) if (queue[index].boardId === id && (!nodeId || queue[index].nodeId === nodeId)) { const [job] = queue.splice(index, 1); await update(id, next => { if (!backToTake(next, job.nodeId)) delete next.results[job.nodeId]; }); }
    if (active?.boardId === id && (!nodeId || active.nodeId === nodeId)) active.controller.abort();
    return { stopped: waiting >= 0 || Boolean(active), ...view(owned(id)) };
  }

  // Asked in place: an AI answers with steps and the canvas takes them (director-canvas-ai.mjs).
  // What was learned about the models on the way: kept beside the canvases, read before every later request, and open to the person.
  const lessonPath = join(directory, 'lessons.json'); let lessonList = []; try { const kept = JSON.parse(await readFile(lessonPath, 'utf8')); if (Array.isArray(kept)) lessonList = kept.filter(row => typeof row === 'string' && row.trim()).map(row => row.trim().slice(0, 300)).slice(0, 60); } catch {}
  const outlineOf = async board => { const { active: now, queued } = state(board), captions = new Map();
    for (const card of board.nodes) if (card.mode === 'join' && captioned(card.settings)) { const found = await direct.captionsOf(board, card.id).catch(() => null); if (found) captions.set(card.id, found.lines); }
    return describeDirect(board, { now: now?.nodeId || null, waiting: queued, captions }); };
  // A file another canvas keeps, as the canvas AI is shown it when it looks for things ("canvasFile": canvas id / file id): a picture
  // as it is, a video as its last moment.
  const canvasFilePeek = key => { const [boardId, fileId] = key.split('/'), board = owned(boardId), file = board.files?.[fileId]; if (!file) return null;
    return /^video\//.test(file.mime) ? lastOf(board, { kind: 'video', fileId, key: fileId }) : /^image\//.test(file.mime) ? readFile(filePath(board, fileId)) : null; };
  const asks = createCanvasAsks({ ai: ai ? { ...ai, canvasThings: library.libraryFind, peek: key => /^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(key) ? canvasFilePeek(key) : ai.peek?.(key), models: async id => typeof modelChoices === 'function' ? Object.fromEntries(await Promise.all(['image', 'video', 'music', 'edit'].map(async kind => [kind, await modelChoices(owned(id).environmentId, kind)]))) : {} } : ai, owned, update, apply, run, pollMs, lessons: () => lessonList, outline: outlineOf,
    halt: async (id, nodeIds) => { for (const nodeId of nodeIds) await stop(id, { nodeId }).catch(() => {}); },
    // A video as an AI is shown it: six moments from its start to its end; and its very last moment by itself.
    readStrip: async (board, node, span) => { const item = canvasMedia(board, node); return item?.kind === 'video' ? stripOf(board, item, span) : null; },
    listen: async (board, node, spoken, signal) => { const item = canvasMedia(board, node); if (!item || item.kind === 'image') return ''; const text = await sounds.tell(board, item, spoken, signal);
      // (When each line of a song is sung is measured with it: the outline tells it from then on.)
      if (node.kind === 'audio' && node.mode === 'music') await sounds.measure(board.id, node.id, signal).catch(error => { if (signal?.aborted) throw error; }); return text; },
    readTake: async (board, take) => bytesOf(board, { kind: take.kind, promptId: take.promptId, index: take.index }),
    readPicture: async (board, node) => { const item = node.kind === 'character' && node.pictures[0] ? { assetId: node.pictures[0].assetId } : canvasMedia(board, node);
      return !item ? null : item.assetId ? (readAsset ? readAsset(item.assetId) : null) : bytesOf(board, item); } });

  async function handle({ method, path, body = {}, query = null }) {
    // The part that takes a song's voice out of its band (it came with lip sync): whether it is ready, and prepared once when asked.
    if (path === '/api/canvas/lipsync') { if (!lipsync) throw fail(404, 'Lip sync is not available in this app.'); if (method === 'POST') { if (!plain(body) || body.prepare !== true) throw fail(400, 'Say prepare: true.'); return { data: await lipsync.prepare() }; } return { data: await lipsync.status() }; }
    if (path === '/api/canvas/trash') { if (method === 'POST') { if (!plain(body)) throw fail(400, 'Say what to do.'); if (typeof body.restore === 'string') return { data: { ...(await tidying.restore(body.restore)), items: await tidying.trashed() } }; if (typeof body.purge === 'string') return { data: { ...(await tidying.purge(body.purge, body.confirm)), items: await tidying.trashed() } }; throw fail(400, 'Say restore or purge.'); }
      return { data: { items: await tidying.trashed() } }; }
    // Every canvas as it is seen from far away, those in the trash too, and how much of each is still being made.
    if (path === '/api/canvas/overview') { if (method !== 'GET') throw fail(405, 'Use GET.'); const lost = await unreadNow();
      return { data: { items: [...boards.values()].map(board => { const { active: now, queued } = state(board); return { ...summary(board), ...(now ? { doing: now.nodeId } : {}), making: (now ? 1 : 0) + queued.length, sketch: sketchOf(board) }; }), trash: await tidying.trashed(true), ...lost } }; }
    if (path === '/api/canvas/library') { if (method !== 'GET') throw fail(405, 'Use GET.'); return { data: library.libraryList() }; }
    if (path === '/api/canvas/library/find') { if (method !== 'GET') throw fail(405, 'Use GET.'); const asked = key => query?.get?.(key) || '';
      return { data: await library.libraryThings({ media: asked('media') || 'image', q: asked('q'), canvas: asked('canvas'), offset: asked('offset'), limit: asked('limit') }) }; }
    { const one = /^\/api\/canvas\/library\/([A-Za-z0-9_-]{1,100})$/.exec(path); if (one) { if (method !== 'GET') throw fail(405, 'Use GET.'); return { data: await library.libraryOf(one[1], query?.get?.('state') || 'used') }; } }
    // A character's own voice sample: heard on their page, and taken away there.
    const voiceOf = path.match(/^\/api\/canvas\/voices\/([A-Za-z0-9_-]+)$/);
    if (voiceOf) { const kept = await sounds.ownVoice(voiceOf[1]);
      if (method === 'DELETE') { if (kept) await rm(kept.path, { force: true }); return { data: { removed: Boolean(kept) } }; }
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'Use GET or DELETE.'); if (!kept) throw fail(404, 'This character has no voice of their own yet.');
      return { file: { handle: await open(kept.path, 'r'), mime: AUDIO_MIME[kept.kind], cacheKey: `${voiceOf[1]}:${kept.stamp}` } }; }
    const thumb = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)\/thumbnail$/);
    if (thumb && ['GET', 'HEAD'].includes(method)) return { file: await files.openThumb(thumb[1], thumb[2]) };
    const outputThumbOf = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/outputs\/([A-Za-z0-9_-]+)\/(\d{1,4})\/thumbnail$/);
    if (outputThumbOf && ['GET', 'HEAD'].includes(method)) return { file: await files.openOutputThumb(outputThumbOf[1], outputThumbOf[2], Number(outputThumbOf[3])) };
    const moment = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/moments\/([A-Za-z0-9_-]+)$/);
    if (moment && ['GET', 'HEAD'].includes(method)) { const asked = key => query?.get?.(key) || ''; return { file: await files.openMoment(moment[1], moment[2], cleanView({ ...(asked('at') ? { at: Number(asked('at')) } : {}), ...(asked('box') ? { box: asked('box').split(',').map(Number) } : {}) })) }; }
    const file = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)$/);
    if (file && ['GET', 'HEAD'].includes(method)) return { file: await files.openFile(file[1], file[2]) };
    const match = path.match(/^\/api\/canvas\/boards(?:\/([A-Za-z0-9_-]+))?(?:\/(state|run|stop|take|times|film-words|translate|files|keep|own|asset|clear|line|remove|apply|clips|outline|asks|ask-stop|ask-go|ask-hand|ask-wait|ask))?$/); if (!match) return null;
    const [, id, action] = match;
    if (!id && !action && method === 'GET') { const lost = await unreadNow(); return { data: { ...lost, items: [...boards.values()].map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) } }; }
    if (!id && !action && method === 'POST') return { status: 201, data: await create(body) };
    // (`trash=1`: from the trash too, for a window that has it open.)
    if (id && !action && method === 'GET') { const bin = !boards.has(id) && query?.get?.('trash') === '1' ? await tidying.binned(id) : null; return { data: bin ? { ...view(woken(bin.board)), trashed: bin.key } : view(owned(id)) }; }
    if (id && !action && method === 'POST') return { data: await save(id, body) };
    if (id && action === 'state' && method === 'GET') { const board = owned(id); return { data: { revision: board.revision, layoutRevision: board.layoutRevision, results: clone(board.results), takes: clone(board.takes), shown: clone(board.shown), state: state(board), asks: asks.brief(id) } }; }
    if (id && action === 'outline' && method === 'GET') return { data: await outlineOf(owned(id)) };
    // How many frames each wired video has and at what rate, read from the files: the joining card's edit panel cuts to the frame.
    if (id && action === 'clips' && method === 'POST') return { data: { items: await files.clipFacts(id, body?.ids) } };
    if (id && action === 'apply' && method === 'POST') return { data: await apply(id, body) };
    if (id && action === 'ask' && method === 'POST') return { status: 202, data: await asks.start(id, body) };
    if (id && action === 'asks' && method === 'GET') return { data: asks.list(id) };
    if (id && action === 'ask-stop' && method === 'POST') return { data: asks.stop(id, body) };
    if (id && action === 'ask-hand' && method === 'POST') return { data: await asks.hand(id, body) };
    if (id && action === 'ask-wait' && method === 'POST') return { data: asks.wait(id, body) };
    if (id && action === 'ask-go' && method === 'POST') return { data: asks.go(id, body) };
    if (id && action === 'run' && method === 'POST') return { status: 202, data: await run(id, body) };
    if (id && action === 'take' && method === 'POST') { if (!plain(body)) throw fail(400, 'Say which take of which card.'); await direct.choose(owned(id), body); return { data: view(owned(id)) }; }
    if (id && action === 'film-words' && method === 'POST') { const words = await direct.filmWords(owned(id), String(body?.nodeId || '')); return { data: { words: words && { size: words.size, title: words.title, lines: words.lines } } }; }
    if (id && action === 'translate' && method === 'POST') return { data: { said: await direct.translate(owned(id), String(body?.nodeId || '')) } };
    if (id && action === 'times' && method === 'POST') { await direct.times(owned(id), String(body?.nodeId || '')); return { data: view(owned(id)) }; }
    if (id && action === 'stop' && method === 'POST') { return { data: await stop(id, body) }; }
    if (id && action === 'own' && method === 'POST') return { data: await sounds.own(id, body) };
    if (id && action === 'files' && method === 'POST') return { status: 201, data: await files.upload(id, body) };
    if (id && action === 'keep' && method === 'POST') return { data: await library.keep(id, body) };
    if (id && action === 'clear' && method === 'POST') { const done = await tidying.clear(id, body); if (done.cleared) taken.delete(id); return { data: done }; }
    if (id && action === 'line' && method === 'POST') return { data: await sounds.line(id, body) };
    if (id && action === 'asset' && method === 'POST') return { data: await library.assetFor(id, body) };
    if (id && action === 'remove' && method === 'POST') return { data: await tidying.remove(id) };
    throw fail(405, 'This canvas action does not support that method.');
  }
  return { handle, assetUsage: library.assetUsage, pictureUses: library.pictureUses, reminiqueReferences(pending,observe) {
      if (observe) for (const board of boards.values()) observe(board);
      return filmImageReferences(boards.values(), canvasMedia, pending);
    },
    busy: () => Boolean(active) || queue.length > 0 || asks.busy(), activeCount: () => (active ? 1 : 0) + queue.length + asks.count(), activityJobs: () => [],
    async close() { closed = true; queue.length = 0; active?.controller.abort(); await asks.close(); return Promise.allSettled([pump, ...locks.values()].filter(Boolean)); } };
}
