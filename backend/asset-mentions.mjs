// Every library asset id written anywhere in the stores of the features that keep their own files (2026-12-02).
// The check of "is this asset used elsewhere" was a list of readers written one feature at a time, and features that hold
// asset ids were not in it: the Set studio (a place's picture, a stage's pictures), scene productions, canvases in the trash,
// the AI influencer's production, voice sources, upload cards. Here a store is not understood, only read: any text in its
// JSON files that is shaped like an asset id counts as a use. A store that cannot be read makes the answer incomplete, and
// what asks then deletes nothing — the check falls on the side of keeping.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const ASSET_ID = /image_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, MAX_FILE = 64 * 1024 * 1024, MAX_FILES = 20000;
// Paths under the data folder: a JSON file, or a folder whose JSON files are read down to `depth` folders below it.
export const ASSET_MENTION_STORES = [
  { path: 'blender-houses', depth: 3 }, { path: 'director-canvas/trash', depth: 1 }, { path: 'director-canvas/productions', depth: 1 },
  { path: 'director-canvas/stories', depth: 2 }, { path: 'ai-influencer-production.json' }, { path: 'ai-influencer-workspace.json' },
  { path: 'influencer-assembly', depth: 2 }, { path: 'voice', depth: 2 }, { path: 'youtube', depth: 2 },
];

export function createAssetMentions({ dataDir, stores = ASSET_MENTION_STORES } = {}) {
  async function read(file, found, state) {
    if (state.files >= MAX_FILES) { state.complete = false; return; } state.files += 1;
    const info = await stat(file); if (info.size > MAX_FILE) { state.complete = false; return; }
    for (const id of (await readFile(file, 'utf8')).match(ASSET_ID) || []) found.add(id);
  }
  // { assetIds: Set, complete } — every asset id those stores mention, except in the files named in `except` (full paths).
  async function referenceUsage({ except = [] } = {}) {
    const found = new Set(), state = { complete: true, files: 0 }, same = path => resolve(String(path)).toLowerCase(), skip = new Set(except.map(same));
    for (const store of stores) { const path = join(dataDir, store.path);
      if (store.path.endsWith('.json')) { if (skip.has(same(path))) continue; try { await read(path, found, state); } catch (error) { if (error?.code !== 'ENOENT') state.complete = false; } continue; }
      await walkExcept(path, store.depth ?? 1, found, state, skip); }
    return { assetIds: found, complete: state.complete };
  }
  async function walkExcept(folder, depth, found, state, skip) {
    let entries; try { entries = await readdir(folder, { withFileTypes: true }); } catch (error) { if (error?.code !== 'ENOENT') state.complete = false; return; }
    for (const entry of entries) { const path = join(folder, entry.name); if (skip.has(resolve(path).toLowerCase())) continue;
      try { if (entry.isDirectory()) { if (depth > 0) await walkExcept(path, depth - 1, found, state, skip); } else if (entry.isFile() && entry.name.endsWith('.json')) await read(path, found, state); }
      catch (error) { if (error?.code !== 'ENOENT') state.complete = false; } }
  }
  return { referenceUsage };
}
