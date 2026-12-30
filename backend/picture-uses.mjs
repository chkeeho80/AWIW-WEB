// Where a library file is really used, asked before it is deleted: only the places that read this very file and lose it with it.
// A place that keeps its own copy (Edit › Video, a picture being edited, a joined video on a canvas) is not named.
import { isObject as plain } from './plain-values.mjs';

const SHOWN_PARTS = ['clip', 'audioTrack', 'draft'];
function mentions(value, wanted, found = new Set()) {
  if (Array.isArray(value)) for (const row of value) mentions(row, wanted, found);
  else if (plain(value)) for (const [key, item] of Object.entries(value)) {
    if (['assetId', 'sourceAssetId'].includes(key) && wanted.has(item)) found.add(item); else mentions(item, wanted, found);
  }
  return found;
}

/** Answers { uses: [{ assetId, kind: 'canvas'|'post'|'character'|'video'|'music', id, name }], complete }. */
export function createPictureUses({ canvases, posts, characters, works }) {
  const places = [
    ['canvas', async wanted => canvases([...wanted])],
    ['post', async wanted => (await posts()).flatMap(post => post.assetIds.filter(id => wanted.has(id)).map(assetId => ({ assetId, id: post.id, name: post.title })))],
    ['character', async wanted => (await characters()).filter(row => !row.deletedAt && !row.purgedAt)
      .flatMap(row => [...mentions(row.references, wanted)].map(assetId => ({ assetId, id: row.id, name: row.name })))],
    ...['video', 'music'].map(kind => [kind, async wanted => (await works(kind)).filter(row => !row.deletedAt)
      .flatMap(row => [...mentions(SHOWN_PARTS.map(part => row.snapshot?.[part]), wanted)].map(assetId => ({ assetId, id: row.id, name: row.title })))]),
  ];
  return async assetIds => {
    const wanted = new Set(assetIds), uses = []; let complete = true;
    for (const [kind, find] of places) try {
      for (const { assetId, id, name } of await find(wanted)) uses.push({ assetId, kind, id: String(id), name: String(name || '').slice(0, 200) });
    } catch (error) { complete = false; console.error('Where a file is used could not be read (' + kind + '): ' + error.message); }
    return { uses, complete };
  };
}
