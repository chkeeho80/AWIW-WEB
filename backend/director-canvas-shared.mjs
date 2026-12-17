// What one canvas uses that other canvases use too. A thing is the same thing on two canvases when it is the same library item
// (an asset a card holds, or the library item a made card stands for), or the same canvas file: a file copied from one canvas to
// another remembers the file it was first copied from ("from"), so every copy of it, and the first one, count as one thing.
export const canvasFileRoot = (board, fileId) => { const from = board?.files?.[fileId]?.from;
  return from && typeof from.boardId === 'string' && typeof from.fileId === 'string' ? `${from.boardId}/${from.fileId}` : `${board?.id}/${fileId}`; };
// The keys one used thing of a canvas is known by. assetId: the library item a made card was found to be.
export function canvasThingKeys(board, item, assetId = '') { const keys = [], asset = item?.assetId || assetId || (item?.key && board?.kept?.[item.key]);
  if (asset) keys.push('a:' + asset); if (item?.fileId) keys.push('f:' + canvasFileRoot(board, item.fileId)); return keys; }
// Every key, with the canvases that use it (id → name). rows: { boardId, name, keys }.
export function canvasUseIndex(rows) { const index = new Map();
  for (const { boardId, name, keys } of rows) for (const key of keys) { if (!index.has(key)) index.set(key, new Map()); index.get(key).set(boardId, name || ''); }
  return index; }
// The other canvases that use a thing too.
export function canvasAlsoIn(index, keys, ownId) { const found = new Map();
  for (const key of keys) for (const [id, name] of index.get(key) || []) if (id !== ownId) found.set(id, name);
  return [...found].map(([id, name]) => ({ id, name })); }
// Whether anything on a canvas besides its file list still names a file: a card, a result, an earlier take, a step a picture went
// through, a thing kept to the library, the scene it was made for. A file nothing names can go.
export function canvasFileHeld(board, fileId) { const { files, ...rest } = board || {}; return JSON.stringify(rest).includes(fileId); }
