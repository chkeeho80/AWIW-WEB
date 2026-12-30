// What a canvas made belongs to that canvas. The library is told so, and keeps those things out of its general
// list until one is kept ("Save to Assets"); the canvas stays the place where they are seen and worked with.
// This reads the saved canvases from disk, so it works whether or not the canvas feature has been opened.
import { readdir, readFile, stat, writeFile, rmdir } from 'node:fs/promises';
import { CANVAS_OUTPUT_FOLDER, canvasFolderName } from './canvas-output-folder.mjs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { madeRows, takesInUse } from './canvas-direct.mjs';

const PROMPT = /^[A-Za-z0-9_-]{1,100}$/, ASSET = /^[A-Za-z0-9_-]{1,200}$/;
export const CANVAS_MADE = 'canvas-made', CANVAS_KEPT = 'canvas-kept', CANVAS_EARLIER = 'canvas-earlier';
// The jobs whose results stand on a canvas's cards now. Everything else it made is an earlier take or one it tried and passed over.
export function canvasStandingPromptIds(board) { const cards = Array.isArray(board?.nodes) ? new Set(board.nodes.map(node => node?.id)) : null, ids = new Set();
  for (const [nodeId, result] of Object.entries(board?.results || {})) if (result && typeof result.promptId === 'string' && (!cards || cards.has(nodeId))) ids.add(result.promptId);
  for (const { row } of takesInUse(board || {})) ids.add(row.promptId);
  return [...ids].filter(id => typeof id === 'string' && PROMPT.test(id)); }

// Every job a canvas started: what stands on its cards (earlier takes too) and the takes it tried and passed over.
export function canvasPromptIds(board) {
  const ids = new Set(Array.isArray(board?.made) ? board.made : []);
  for (const row of madeRows(board || {})) ids.add(row.promptId);
  return [...ids].filter(id => typeof id === 'string' && PROMPT.test(id));
}
// Library items a canvas took in as its own without a job of its own to show for them (the side work made before the canvas
// wrote such jobs down: a character's place pictures, widened and cut on the character page): kept out of the library like
// what it made.
export const canvasOwnedIds = board => [...new Set(Array.isArray(board?.madeAssets) ? board.madeAssets : [])].filter(id => typeof id === 'string' && ASSET.test(id));
export const canvasKeptIds = board => [...new Set(Object.values(board?.kept || {}))].filter(id => typeof id === 'string' && ASSET.test(id));

export function createCanvasAssets({ directory, outputDirectory, outputFolderOf = async () => null, outputFilesOf, assetsAtFiles, signaturesOf, now = Date.now }) {
  const boardRoot = join(directory, 'boards'), trashRoot = join(directory, 'trash'), bookPath = join(directory, 'made-files.json'), held = new Map();
  let book = null, saving = Promise.resolve(), memo = null;
  // Where the output files of a job are is written down once known: the app forgets old jobs, the canvas must not.
  async function openBook() { if (book) return book; try { const value = JSON.parse(await readFile(bookPath, 'utf8')); book = value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { book = {}; } return book; }
  const saveBook = () => { const text = JSON.stringify(book); saving = saving.then(async () => { const temp = bookPath + '.' + process.pid + '.tmp'; await writeFile(temp, text); await replaceAtomicFile(temp, bookPath); }).catch(() => {}); return saving; };
  const safe = file => { const name = String(file.subfolder || '').replaceAll('\\', '/').split('/').filter(Boolean).concat(file.filename).join('/'), full = resolve(outputDirectory, name), inside = relative(outputDirectory, full);
    return inside && !inside.startsWith('..') && !isAbsolute(inside) ? name : null; };
  // Each ComfyUI saves into a folder of its own; the names in the book stand under the folder of the one that made them. Only a
  // running ComfyUI says where that is, so the answer is kept in the book. (Looked for in the built-in one's folder alone, what
  // a person's own ComfyUI made was never found in the library.)
  const asked = new Map();
  function askFolder(environmentId) {
    const before = asked.get(environmentId); if (before && now() - before.at < 20000) return before.answer;
    const row = { at: now() }; asked.set(environmentId, row);
    return row.answer = Promise.resolve().then(() => outputFolderOf(environmentId)).catch(() => null).then(async folder => {
      if (folder) row.at = Infinity; // asked once in a run; one that was not running is asked again
      const book = await openBook(); if (!folder || folder === (book.folders?.[environmentId] || outputDirectory)) return;
      book.folders = { ...book.folders, [environmentId]: folder }; memo = null; await saveBook(); });
  }
  async function folderFor(environmentId, wait = true) {
    const book = await openBook(), answer = askFolder(environmentId); if (wait && !book.folders?.[environmentId]) await answer;
    return book.folders?.[environmentId] || outputDirectory;
  }
  // Files the library moved inside an output folder: the book follows them, so the canvas still owns what it made.
  async function relocate(moves) {
    const book = await openBook(), wanted = new Map(moves.map(move => [resolve(move.from).toLowerCase(), resolve(move.to)]));
    let count = 0;
    for (const [key, files] of Object.entries(book)) if (Array.isArray(files)) { const root = book.folders?.[key.slice(0, key.lastIndexOf('/'))] || outputDirectory;
      for (const row of files) { const to = Array.isArray(row) && typeof row[1] === 'string' ? wanted.get(resolve(root, row[1]).toLowerCase()) : undefined, name = to && relative(root, to);
        if (name && !name.startsWith('..') && !isAbsolute(name)) { row[1] = name.replaceAll('\\', '/'); count++; } } }
    if (count) { memo = null; await saveBook(); }
    return count;
  }
  async function filesOf(environmentId, promptIds, remember = true) {
    const book = await openBook();
    const known = remember ? book : { ...book }, missing = promptIds.filter(id => !known[environmentId + '/' + id]);
    if (missing.length) { const found = await outputFilesOf(environmentId, missing); let changed = false;
      missing.forEach((id, at) => { const files = (found?.[at] || []).flatMap(file => { const name = safe(file); return name ? [[file.index, name]] : []; }); if (files.length) { known[environmentId + '/' + id] = files; changed = true; } });
      if (remember && changed) await saveBook(); }
    return promptIds.map(id => known[environmentId + '/' + id] || []);
  }
  // (A canvas in the trash still owns what it made: until it is deleted for good, its pictures stay out of the general list
  // too — moving a canvas to the trash had let everything it made into the library.)
  async function boards() {
    const names = [];
    for (const [root, tag] of [[boardRoot, ''], [trashRoot, 'trash/']]) { try { for (const name of await readdir(root)) if (name.endsWith('.json')) names.push([join(root, name), tag + name, tag]); } catch { /* none yet */ } }
    if (!names.length) return { list: [], stamp: '' };
    const list = [], stamps = [];
    for (const [path, name, tag] of names.sort((a, b) => a[1].localeCompare(b[1]))) {
      try { const info = await stat(path), before = held.get(name);
        if (!before || before.mtimeMs !== info.mtimeMs || before.size !== info.size) { const board = JSON.parse(await readFile(path, 'utf8'));
          if (typeof board?.id !== 'string' || typeof board.environmentId !== 'string') continue;
          held.set(name, { mtimeMs: info.mtimeMs, size: info.size, board: { id: board.id, environmentId: board.environmentId, name: typeof board.name === 'string' ? board.name.slice(0, 200) : '', trashed: tag !== '', standing: canvasStandingPromptIds(board), prompts: canvasPromptIds(board), kept: canvasKeptIds(board), owned: canvasOwnedIds(board) } }); }
      } catch { /* A canvas being written right now is read as it was a moment ago. */ }
      const row = held.get(name); if (row) { list.push(row.board); stamps.push(name + ':' + row.mtimeMs + ':' + row.size); } }
    const present = new Set(names.map(row => row[1])); for (const name of held.keys()) if (!present.has(name)) held.delete(name);
    return { list, stamp: stamps.join('|') };
  }
  // The rows the library reads: one for each thing a canvas made, and one more for each that was kept.
  async function links() {
    const { list, stamp } = await boards();
    if (memo && memo.stamp === stamp && now() - memo.at < 20000) return memo.rows;
    const made = [], kept = [], owned = [];
    for (const board of list) { const files = await filesOf(board.environmentId, board.prompts);
      const standing = new Set(board.standing || []), root = await folderFor(board.environmentId, false);
      files.forEach((rows, at) => { for (const [, name] of rows) made.push({ workId: board.id, path: resolve(root, name), role: standing.has(board.prompts[at]) ? CANVAS_MADE : CANVAS_EARLIER }); });
      for (const assetId of board.kept) kept.push({ workId: board.id, assetId });
      for (const assetId of board.owned || []) owned.push({ workId: board.id, assetId }); }
    const found = made.length ? await assetsAtFiles(made.map(row => row.path)) : [], rows = [];
    made.forEach((row, at) => { const asset = found[at]; if (asset) rows.push({ assetId: asset.assetId, signature: asset.signature, workId: row.workId, role: row.role, generated: true, final: false, proof: 'director-canvas-made-v1' }); });
    const signatures = kept.length || owned.length ? await signaturesOf([...new Set([...kept, ...owned].map(row => row.assetId))]) : new Map();
    for (const row of owned) { const signature = signatures.get(row.assetId); if (signature) rows.push({ assetId: row.assetId, signature, workId: row.workId, role: CANVAS_MADE, generated: true, final: false, proof: 'director-canvas-made-v1' }); }
    for (const row of kept) { const signature = signatures.get(row.assetId); if (signature) rows.push({ assetId: row.assetId, signature, workId: row.workId, role: CANVAS_KEPT, generated: true, final: true, proof: 'director-canvas-kept-v1' }); }
    memo = { stamp, at: now(), rows }; return rows;
  }
  // The canvases by name, for the library's canvas section.
  // The library item that one made thing is, if the library lists it.
  async function find(environmentId, promptId, index) {
    if (!PROMPT.test(promptId || '') || !Number.isInteger(index)) return null;
    // (An older card may point at the preview written beside the one saved output; that output is the item.)
    const [files] = await filesOf(environmentId, [promptId]), file = files.find(row => row[0] === index) || (files.length === 1 ? files[0] : null); if (!file) return null;
    const [asset] = await assetsAtFiles([resolve(await folderFor(environmentId), file[1])]); return asset || null;
  }
  // The library items of many made things at once (job and output index each), in their order; null where the library has
  // none. (The library's canvas page asked for each of a canvas's results one by one: 84 lookups in a row took two seconds.)
  async function findMany(environmentId, rows) {
    const wanted = (Array.isArray(rows) ? rows : []).map(row => PROMPT.test(row?.promptId || '') && Number.isInteger(row.index) ? row : null), ids = [...new Set(wanted.filter(Boolean).map(row => row.promptId))];
    const lists = ids.length ? await filesOf(environmentId, ids) : [], byId = new Map(ids.map((id, at) => [id, lists[at] || []]));
    const picks = wanted.map(row => { if (!row) return null; const files = byId.get(row.promptId); return files.find(file => file[0] === row.index) || (files.length === 1 ? files[0] : null); });
    const root = await folderFor(environmentId), paths = picks.filter(Boolean).map(file => resolve(root, file[1])), found = paths.length ? await assetsAtFiles(paths) : []; let at = 0;
    return picks.map(file => file ? found[at++] || null : null);
  }
  // The library items of everything these jobs put out, job by job.
  async function assetsOf(environmentId, promptIds) {
    const ids = promptIds.filter(id => PROMPT.test(id || '')), lists = await filesOf(environmentId, ids), root = await folderFor(environmentId), paths = lists.flatMap(rows => rows.map(row => resolve(root, row[1])));
    const found = paths.length ? await assetsAtFiles(paths) : []; let at = 0; const byId = new Map(ids.map((id, index) => [id, lists[index].map(() => found[at++]).filter(Boolean)]));
    return promptIds.map(id => byId.get(id) || []);
  }
  // The folder a canvas saved into — only one that carries this canvas's own id: a folder name is never taken on trust.
  const folderOf = board => { const name = board?.folder; return typeof name === 'string' && !/[\\/:]|^\.+$/.test(name) && name.endsWith(canvasFolderName({ id: board.id })) ? join(outputDirectory, CANVAS_OUTPUT_FOLDER, name) : null; };
  // The library items lying in it, whether the canvas still names them or not. What another canvas names is that one's.
  async function leftIn(board) {
    const root = folderOf(board); if (!root) return [];
    let entries; try { entries = await readdir(root, { recursive: true, withFileTypes: true }); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const files = entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)); if (!files.length) return [];
    memo = null; const others = new Set((await links()).filter(row => row.workId !== board.id).map(row => row.assetId));
    return [...new Set((await assetsAtFiles(files)).filter(Boolean).map(asset => asset.assetId))].filter(assetId => !others.has(assetId));
  }
  // The folders left empty in it go too; one that still holds a file stays.
  async function dropFolder(board) {
    const drop = async path => { for (const entry of await readdir(path, { withFileTypes: true })) if (entry.isDirectory()) await drop(join(path, entry.name)); await rmdir(path).catch(() => {}); }, root = folderOf(board);
    if (root) await drop(root).catch(() => {});
  }
  // Browse existing links without expanding the canvas job ledger. Keep the
  // exact output index even when a job produced just one file.
  async function recordedAssets(environmentId, ids) {
    const valid = ids.filter(id => PROMPT.test(id || ''));
    const outputs = await filesOf(environmentId, valid, false), root = await folderFor(environmentId, false);
    const paths = outputs.flatMap(files => files.map(([,name]) => resolve(root, name)));
    const found = paths.length ? await assetsAtFiles(paths) : [];
    let at = 0;
    const items = new Map(valid.map((id,i) => [id, outputs[i].flatMap(([index]) => {
      const asset = found[at++];
      return asset ? [{ index, assetId:asset.assetId }] : [];
    })]));
    return ids.map(id => items.get(id) || []);
  }
  return { links, find, findMany, assetsOf, leftIn, dropFolder, recordedAssets, relocate, forget() { memo = null; } };
}
