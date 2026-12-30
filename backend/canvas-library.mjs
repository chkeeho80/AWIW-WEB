// What the library and the other canvases see of a canvas: its things by kind, where else each is used, how its film came to be;
// and the library item a card stands for.
import { fail } from './app-error.mjs';
import { chosenTake, madeRows, takesInUse, takesPassed, useOf } from './canvas-direct.mjs';
import { cutsOf } from '../shared/canvas-direct-join.js';
import { canvasMedia, ID, words } from './canvas-layout.mjs';
import { canvasAlsoIn, canvasThingKeys, canvasUseIndex } from './director-canvas-shared.mjs';
import { isObject as plain } from './plain-values.mjs';

export function createCanvasLibrary({ boards, owned, update, filePath, keepVideo, assetOf, assetsOf, assetsAt, forgetAssets }) {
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
    const index = canvasUseIndex(rows.map(row => ({ boardId: row.board.id, name: row.board.name, keys: canvasThingKeys(row.board, row.item, row.assetId) })));
    // (What a card reads straight from the library or a job's output: gone from the canvas when that file is deleted. A file of the canvas's own is not.)
    const shown = canvasUseIndex([...rows.filter(row => !row.item.fileId && row.assetId).map(row => ({ boardId: row.board.id, name: row.board.name, keys: [row.assetId] })),
      ...list.map(board => ({ boardId: board.id, name: board.name, keys: board.nodes.flatMap(node => [node.assetId, ...(node.pictures || []).map(picture => picture?.assetId)]).filter(Boolean) }))]);
    uses = { stamp, index, shown }; return index; }
  // Which open canvases lose a picture when these library files are deleted.
  async function pictureUses(assetIds) { await useIndex(); return assetIds.flatMap(assetId => [...uses.shown.get(assetId) || []].map(([id, name]) => ({ assetId, id, name }))); }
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
    // The cuts the shown film was joined from, each as long as it is in it. (One joined before this was kept: by its wires, before what the join itself took off.)
    const take = film && chosenTake(board, film.id), used = ({ from, use }) => { const clip = chosenTake(board, from); return clip?.frames ? cutsOf([{ wire: { use }, use: useOf(board, nodes.get(from)), frames: clip.frames, fps: clip.fps }])[0].seconds : 0; };
    const cuts = take?.cuts || (film ? (take?.wires || board.wires.filter(wire => wire.to === film.id)).filter(wire => { const node = nodes.get(wire.from); return node?.kind === 'video' && canvasMedia(board, node); }).map(wire => ({ from: wire.from, seconds: used(wire) })) : []), parts = cuts.map(cut => cut.from);
    const made = {}; for (const node of videos) { if (node === film) continue; const list = from(node).slice(0, 8); if (list.length) made[node.id] = list; }
    const first = (parts.length ? nodes.get(parts[0]) : null) || film || videos[0];
    const { width, height } = first?.settings || {}, size = first && (canvasMedia(board, first)?.size || chosenTake(board, first.id)?.size || (width && height ? [width, height] : null));
    return { film: film ? { nodeId: film.id, parts, seconds: cuts.map(cut => cut.seconds) } : null, made, ratio: size ? size.join(':') : '' }; }
  // What the other canvases made, found for the canvas AI by a word in a card's name, in the words it was made from or in its canvas's
  // name (an empty word lists the newest). A library item is put on another canvas as it is; a file only a canvas keeps comes as
  // "canvasFile" (canvas id / file id) and is copied onto the canvas that takes it.
  const newestBoards = () => [...boards.values()].sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  const named = (needle, board, node) => !needle || [node.title, node.settings?.prompt, board.name].some(words => String(words || '').toLowerCase().includes(needle));
  async function libraryFind({ q = '', kind = 'image', except = '' } = {}) { const needle = String(q || '').trim().toLowerCase(), rows = [];
    const order = newestBoards().filter(board => board.id !== except);
    for (const board of order) { for (const { node, item } of libraryCards(board, 'used')) { if (item.kind !== kind) continue;
        if (!named(needle, board, node)) continue; rows.push({ board, node, item }); } if (rows.length >= 60) break; }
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
    const order = newestBoards();
    for (const board of order) { let used = 0;
      for (const { node, item, result } of libraryCards(board, 'used')) { if (item.kind !== media) continue; used += 1;
        if (canvas && board.id !== canvas || !named(needle, board, node)) continue; rows.push({ board, node, item, result, assetId: item.assetId || '' }); }
      if (used) canvases.push({ id: board.id, name: board.name || '', used }); }
    if (!count) return { items: [], total: 0, canvases };
    await assetsFor(rows); const usable = rows.filter(row => row.assetId || row.item.fileId), index = await useIndex();
    const items = usable.slice(start, start + count).map(row => { const { board, node, item, result } = row, size = item.fileId ? board.files[item.fileId]?.size : result?.size, others = alsoIn(index, board, row);
      return { canvasId: board.id, canvas: board.name || '', nodeId: node.id, title: (node.title || '').slice(0, 200), kind: libraryKind(board, node), media, ...(row.assetId ? { assetId: row.assetId } : { fileId: item.fileId }),
        ...(Array.isArray(size) && size.length === 2 ? { size } : {}), ...(Number(result?.seconds) > 0 ? { seconds: Number(result.seconds) } : {}), ...(node.kind === 'audio' && node.mode ? { mode: node.mode } : {}), ...(others.length ? { alsoIn: others } : {}) }; });
    return { items, total: usable.length, canvases }; }
  // The library item a card stands for, so everything the library can do with it is one step away from the card.
  async function assetFor(id, body) { const board = owned(id), node = board.nodes.find(row => row.id === body?.nodeId), item = node && canvasMedia(board, node); if (!item) throw fail(409, 'This card holds nothing yet.');
    if (item.assetId) return { assetId: item.assetId, kind: item.kind, kept: true };
    const known = board.kept?.[item.key]; if (known) return { assetId: known, kind: item.kind, kept: true };
    const found = item.promptId && typeof assetOf === 'function' ? await assetOf(board.environmentId, item.promptId, item.index) : null;
    return { assetId: ID.test(found?.assetId || '') ? found.assetId : null, kind: item.kind, kept: false }; }
  return { keep, assetFor, assetUsage, pictureUses, libraryList, libraryOf, libraryFind, libraryThings };
}
