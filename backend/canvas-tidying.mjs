// Canvases put away, brought back and deleted for good, and the earlier takes of one cleared.
import { mkdir, readdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fail } from './app-error.mjs';
import { dropTakes, madeRows, takesInUse, takesPassed } from './canvas-direct.mjs';
import { canvasMedia, ID, words } from './canvas-layout.mjs';
import { sketchOf } from './canvas-sketch.mjs';
import { isObject as plain } from './plain-values.mjs';

export function createCanvasTidying({ boards, unread, persist, owned, update, locked, woken, busy, boardRoot, trashRoot, fileRoot, casting, memoryHistory, assetsOf, usedAssets, recycleAssets, forgetAssets, leftIn, dropFolder, ownerless, onCopiesReleased, ownUnused, dropOwn, recycleFile }) {
  // A canvas is put away, not destroyed: its file moves to the trash folder.
  const remove = id => locked(id, async () => { const board = owned(id); if (busy(id)) throw fail(409, 'This canvas is still making something. Stop it first.');
    await mkdir(trashRoot, { recursive: true }); await rename(join(boardRoot, id + '.json'), join(trashRoot, `${id}-${Date.now()}.json`)); boards.delete(id);
    memoryHistory?.commit('canvas', board, null, canvasMedia);
    return { removed: board.id }; });
  // What was put away: listed, brought back, or deleted for good. Deleting for good takes the canvas and its own files
  // (what was uploaded to it and the videos it joined); what it made stays with the engine's output and in Assets.
  const TRASHED = /^([A-Za-z0-9_-]+)-(\d{10,})\.json$/;
  const trashFile = key => { const name = String(key || '') + '.json', match = TRASHED.exec(name); if (!match || !ID.test(match[1])) throw fail(404, 'This is not in the trash.'); return { name, id: match[1], at: Number(match[2]) }; };
  const inTrash = async file => { try { return JSON.parse(await readFile(join(trashRoot, file.name), 'utf8')); } catch (error) { throw error.code === 'ENOENT' ? fail(404, 'This is not in the trash.') : fail(422, 'This canvas could not be read.'); } };
  /** Those in the trash, the newest first; `drawn`: with how each looks from far away. */
  async function trashed(drawn = false) { let names = []; try { names = await readdir(trashRoot); } catch { return []; } const items = [];
    for (const name of names) { const match = TRASHED.exec(name); if (!match || !ID.test(match[1])) continue;
      try { const board = JSON.parse(await readFile(join(trashRoot, name), 'utf8')); if (!plain(board) || board.id !== match[1]) continue;
        items.push({ key: name.slice(0, -5), id: board.id, name: words(board.name, 120), removedAt: new Date(Number(match[2])).toISOString(), cards: Array.isArray(board.nodes) ? board.nodes.length : 0, files: plain(board.files) ? Object.keys(board.files).length : 0, ...(drawn ? { sketch: sketchOf(board) } : {}) }); } catch {} }
    return items.sort((one, two) => two.removedAt.localeCompare(one.removedAt)); }
  /** One in the trash by its own id: how it is, and the key it lies there under. */
  async function binned(id) { const name = ID.test(id || '') && (await readdir(trashRoot).catch(() => [])).findLast(file => TRASHED.exec(file)?.[1] === id); return name ? { key: name.slice(0, -5), board: await inTrash({ name }) } : null; }
  /** Changed where it lies, for a window that still has it open. */
  function changeBinned(key, change) { const file = trashFile(key); return locked(file.id, async () => { const next = await inTrash(file); await change(woken(next)); next.revision += 1; next.updatedAt = new Date().toISOString(); await persist(next, join(trashRoot, file.name)); return next; }); }
  const restore = key => locked(trashFile(key).id, async () => { const file = trashFile(key); if (boards.has(file.id) || unread.has(file.id + '.json')) throw fail(409, 'A canvas with the same identity is in the list already.');
    const board = await inTrash(file); if (!plain(board) || board.id !== file.id) throw fail(422, 'This canvas could not be read.');
    await rename(join(trashRoot, file.name), join(boardRoot, file.id + '.json')); boards.set(board.id, woken(board)); return { restored: board.id, name: board.name }; });
  // Deleting a canvas for good takes everything that canvas made: the pictures, videos and sounds of its cards (earlier takes
  // and passed-over takes too) go to the Recycle Bin, and its own folder (the videos it joined, its copies of what was uploaded
  // to it) is removed. Left alone: what was listed in Assets from it, what a character uses (a place, a voice sample), what any
  // other canvas holds or uses, what is used anywhere else in the app — and everything that came from elsewhere (library items
  // and characters brought in are only pointed at). Asked once it only counts; it does it when told so.
  /** What canvases hold: the library items they keep or show, and the runs their results came from (`rows`: which results of a canvas count, all of them unless told). */
  function heldBy(list, rows = madeRows) { const held = new Set(), standing = new Set();
    for (const other of list) { for (const assetId of Object.values(other.kept || {})) held.add(assetId);
      for (const node of other.nodes) for (const assetId of [node.assetId, ...(node.pictures || []).map(picture => picture?.assetId)]) if (assetId) held.add(assetId);
      for (const row of [...other.nodes.map(node => other.results?.[node.id]), ...rows(other)]) if (row?.promptId) standing.add(row.promptId); }
    return { held, standing }; }
  async function purge(key, confirm) { const file = trashFile(key); const board = await inTrash(file);
    const twin = boards.has(file.id) || unread.has(file.id + '.json') || (await trashed()).some(row => row.id === file.id && row.key !== key), { held, standing } = heldBy([...boards.values()]); for (const assetId of Object.values(plain(board.kept) ? board.kept : {})) held.add(assetId);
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
  // Tidying up: the earlier takes of its cards, what it tried and passed over, and its own files no card uses go to the Recycle Bin. Asked once it only counts; it does it when told so. What is kept, standing on a card, or used
  // anywhere else in the app is left alone.
  async function clear(id, body) { const board = owned(id);
    // (Other canvases count too: what stands on any of them, is kept by any of them, or is used on any of them as a library item.)
    const { held, standing } = heldBy([...boards.values()], other => other.id === board.id ? takesInUse(other).map(({ row }) => row) : madeRows(other));
    const prompts = [...new Set([...takesPassed(board).map(({ row }) => row.promptId).filter(Boolean), ...(board.made || [])])].filter(promptId => !standing.has(promptId));
    const lists = prompts.length && typeof assetsOf === 'function' ? await assetsOf(board.environmentId, prompts) : prompts.map(() => []);
    for (const assetId of typeof usedAssets === 'function' ? await usedAssets() : []) held.add(assetId);
    // (The library items it took in as its own go the same way, one by one: those used anywhere stay, out of the library.)
    const taken = (board.madeAssets || []).filter(assetId => typeof assetId === 'string' && ID.test(assetId)).map(assetId => ({ promptId: '', taken: assetId, assets: [assetId] }));
    const rows = [...prompts.map((promptId, at) => ({ promptId, assets: (lists[at] || []).map(item => item.assetId) })), ...taken], free = rows.filter(row => !row.assets.some(assetId => held.has(assetId)));
    const files = [...new Set(free.flatMap(row => row.assets))], own = ownUnused(board).length, found = { files: files.length, left: rows.length - free.length, own };
    if (body?.confirm !== true) return { found };
    if (files.length && typeof recycleAssets !== 'function' || own && typeof recycleFile !== 'function') throw fail(503, 'Files cannot be sent to the Recycle Bin from the canvas here.');
    const gone = new Set(files.length ? await recycleAssets(files) : []), cleared = new Set(free.filter(row => !row.taken && row.assets.every(assetId => gone.has(assetId))).map(row => row.promptId));
    await update(id, next => { dropTakes(next, row => cleared.has(row.promptId)); if (next.made) next.made = next.made.filter(promptId => !cleared.has(promptId)); if (next.madeAssets) next.madeAssets = next.madeAssets.filter(assetId => !gone.has(assetId)); });
    const dropped = await dropOwn(id, recycleFile);
    forgetAssets?.(); return { found, cleared: { files: gone.size, own: dropped } }; }
  return { remove, trashed, binned, changeBinned, restore, purge, clear };
}
