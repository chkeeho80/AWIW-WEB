// The one place that clears what AWIW piles up on its own: previews it can fetch again (a size cap, least
// recently used first), working copies no record points at (moved to a cleanup trash, kept 30 days, can be put
// back) and old logs (by date). Each store only says which files are its copies and which records own them
// (storage-cleanup-stores.mjs); finding, moving, putting back and deleting are done here the same way for all.
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fail } from './app-error.mjs';
import { containsPath } from './file-paths.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { ownBytes } from './shared-files.mjs';

export const DAY_MS = 864e5;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// What a copy is called in records: an AWIW id (edit_…, video_ref_…, post_… or a bare UUID) or a content-named ComfyUI input.
const TOKEN = new RegExp(`(?:[a-z][a-z_]*_)?${UUID}|awiw-(?:edit|video|reference)-[0-9a-f]{64}`, 'g');
const BARE = new RegExp(UUID);

/** Every copy name a text mentions, with the bare UUID of a prefixed id as well. */
export function copyTokens(text, into = new Set()) {
  for (const match of String(text).matchAll(TOKEN)) { into.add(match[0]); const bare = match[0].match(BARE)?.[0]; if (bare) into.add(bare); }
  return into;
}

const missing = error => error?.code === 'ENOENT';
async function entries(directory) { try { return await fs.readdir(directory, { withFileTypes: true }); } catch (error) { if (missing(error)) return []; throw error; } }
async function treeSize(target) {
  const info = await fs.lstat(target); if (!info.isDirectory()) return { files: 1, bytes: ownBytes(info), newest: info.mtimeMs };
  let files = 0, bytes = 0, newest = info.mtimeMs;
  for (const entry of await entries(target)) { if (entry.isSymbolicLink()) continue; const part = await treeSize(path.join(target, entry.name)); files += part.files; bytes += part.bytes; newest = Math.max(newest, part.newest); }
  return { files, bytes, newest };
}
/** Files and bytes under a folder (links are not followed). A missing folder is empty. */
export async function folderUsage(directory) { try { const { files, bytes } = await treeSize(directory); return { files, bytes }; } catch (error) { if (missing(error)) return { files: 0, bytes: 0 }; throw error; } }

// ---------------------------------------------------------------- (1) caches with a size cap
/**
 * Removes the least recently used files of a re-fetchable cache until it fits under capBytes. A file's last use is the
 * later of its write time and lastUse(name) (the owner's own record of reads, when it keeps one). Files used in the last
 * minutes stay, so a preview being shown is never pulled away; saved(name) files stay always. Returns what was there
 * and what went.
 */
export async function trimCache({ directory, capBytes, accept = name => !name.startsWith('.') && !name.endsWith('.tmp'), lastUse = async () => new Map(), saved = async () => new Set(), keepRecentMs = 10 * 60e3, now = Date.now(), dryRun = false }) {
  if (!Number.isFinite(capBytes) || capBytes < 0) throw fail(400, 'Give the cache a size cap.');
  // What the user saved is never removed, even if the cache then stays over its cap. If the owner cannot say what is
  // saved, this throws before anything is removed.
  const kept = await saved(), used = await lastUse(), files = [];
  for (const entry of await entries(directory)) {
    if (!entry.isFile() || !accept(entry.name)) continue;
    const file = path.join(directory, entry.name); let info; try { info = await fs.lstat(file); } catch (error) { if (missing(error)) continue; throw error; }
    files.push({ file, name: entry.name, size: info.size, used: Math.max(info.mtimeMs, used.get(entry.name) || 0) });
  }
  let total = files.reduce((sum, item) => sum + item.size, 0); const before = total, protectedFiles = files.filter(item => kept.has(item.name));
  const result = { files: files.length, bytes: before, capBytes, removedFiles: 0, removedBytes: 0, skipped: 0, savedFiles: protectedFiles.length, savedBytes: protectedFiles.reduce((sum, item) => sum + item.size, 0) };
  if (total <= capBytes) return { ...result, keptBytes: total };
  for (const item of files.sort((a, b) => a.used - b.used)) {
    if (total <= capBytes) break;
    if (kept.has(item.name) || now - item.used < keepRecentMs) { result.skipped++; continue; }
    if (!dryRun) try { await fs.unlink(item.file); } catch (error) { if (!missing(error)) { result.skipped++; continue; } }
    total -= item.size; result.removedFiles++; result.removedBytes += item.size;
  }
  return { ...result, keptBytes: total };
}

// ---------------------------------------------------------------- (3) logs by date
/** Removes entries of a folder (files or whole run folders) last changed more than days ago. */
export async function pruneOldEntries({ directory, days, accept = () => true, now = Date.now(), dryRun = false }) {
  const limit = now - days * DAY_MS, result = { removed: 0, removedBytes: 0, kept: 0 };
  for (const entry of await entries(directory)) {
    if (entry.isSymbolicLink() || !accept(entry.name, entry)) continue;
    const target = path.join(directory, entry.name); let info; try { info = await treeSize(target); } catch (error) { if (missing(error)) continue; throw error; }
    const changed = (await fs.lstat(target)).mtimeMs;
    if (Math.max(changed, info.newest) >= limit) { result.kept++; continue; }
    if (!dryRun) await fs.rm(target, { recursive: true, force: true });
    result.removed++; result.removedBytes += info.bytes;
  }
  return result;
}

// ---------------------------------------------------------------- (2) who owns a copy
const sqliteTexts = function* (file, { tables, rows } = {}) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout=5000');
    if (rows) { yield* rows(db); return; }
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(row => row.name);
    for (const table of names) {
      if (tables && !tables(table)) continue;
      let text = '';
      for (const row of db.prepare(`SELECT * FROM "${table.replaceAll('"', '""')}"`).iterate()) {
        for (const value of Object.values(row)) if (typeof value === 'string') text += value + '\n';
        if (text.length > 2 << 20) { yield { table, text }; text = ''; }
      }
      if (text) yield { table, text };
    }
  } finally { db.close(); }
};
async function* fileTexts(file) {
  const handle = await fs.open(file, 'r'); const buffer = Buffer.alloc(8 << 20); let position = 0, tail = '';
  try { for (;;) { const { bytesRead } = await handle.read(buffer, 0, buffer.length, position); if (!bytesRead) break; const text = tail + buffer.toString('latin1', 0, bytesRead); yield text; tail = text.slice(-96); position += bytesRead; } }
  finally { await handle.close(); }
}
/**
 * Reads every owner record once and says which of the wanted copy names each one mentions. A source is
 * { label, group, file } (a JSON or text file), { label, group, sqlite, tables?, rows? } (rows read through SQL, so
 * deleted leftovers inside the database file never count) or { label, group, directory, accept } (each matching
 * file under it). Groups: live, trash, history, archive, gallery. A source that cannot be read stops the search:
 * without all owners no copy may be called ownerless.
 */
export async function findReferences(sources, wanted, { signal, onProgress = () => {} } = {}) {
  const hits = new Map(), mark = (text, label, group) => { for (const token of copyTokens(text)) if (wanted.has(token)) { let owners = hits.get(token); if (!owners) hits.set(token, owners = new Map()); owners.set(label, group); } };
  let done = 0;
  for (const source of sources) {
    signal?.throwIfAborted(); onProgress({ done: done++, total: sources.length, label: source.label });
    try {
      if (source.sqlite) { try { await fs.access(source.sqlite); } catch (error) { if (missing(error) && source.optional !== false) continue; throw error; }
        for (const part of sqliteTexts(source.sqlite, source)) { mark(part.text, part.label || `${source.label}:${part.table}`, part.group || source.group); await new Promise(setImmediate); signal?.throwIfAborted(); } }
      else if (source.directory) { for (const file of await listFiles(source.directory, source.accept)) for await (const text of fileTexts(file)) mark(text, source.label, source.group); }
      else { try { for await (const text of fileTexts(source.file)) mark(text, source.label, source.group); } catch (error) { if (!(missing(error) && source.optional !== false)) throw error; } }
    } catch (error) { if (signal?.aborted) throw error; throw Object.assign(fail(503, `The records in ${source.label} could not be read, so nothing was called ownerless. (${error.message})`), { source: source.label }); }
  }
  return hits;
}
async function listFiles(directory, accept = () => true) {
  const out = []; const walk = async folder => { for (const entry of await entries(folder)) { const target = path.join(folder, entry.name); if (entry.isSymbolicLink()) continue; if (entry.isDirectory()) await walk(target); else if (entry.isFile() && accept(entry.name, target)) out.push(target); } };
  await walk(directory); return out;
}

/**
 * Lists each store's copies, reads the owners once and keeps the copies that no record names and that are older
 * than minAgeMs. A store whose copies cannot be listed is reported and moves nothing; when an owner cannot be read,
 * the whole search fails. ignoreGroups drops owners of those groups (deleting a work for good ignores job history and
 * deleted-work archives); onlyTokens limits the search to the copies a deleted work named.
 */
export async function findOwnerless({ stores, sources, minAgeMs = 7 * DAY_MS, now = Date.now(), ignoreGroups = [], onlyTokens = null, signal, onProgress }) {
  const listed = [];
  for (const store of stores) {
    try { let copies = await store.list(); if (onlyTokens) copies = copies.filter(copy => copy.tokens.some(token => onlyTokens.has(token))); listed.push({ store, copies }); }
    catch (error) { listed.push({ store, copies: [], error: error.message }); }
  }
  const wanted = new Set(listed.flatMap(row => row.copies.flatMap(copy => copy.tokens)));
  const hits = wanted.size ? await findReferences(sources, wanted, { signal, onProgress }) : new Map();
  const result = [];
  for (const { store, copies, error } of listed) {
    const ignored = label => (store.ownRecords || []).some(prefix => label === prefix || label.startsWith(prefix + ':'));
    const ownersOf = copy => { const owners = new Map(); for (const token of copy.tokens) for (const [label, group] of hits.get(token) || []) if (!ignored(label) && !ignoreGroups.includes(group)) owners.set(label, group); return owners; };
    const owned = new Map(copies.map(copy => [copy.id, ownersOf(copy).size > 0]));
    // A selection or guide follows its picture, and a picture a kept selection names stays: walk the links both ways.
    for (let changed = true; changed;) { changed = false;
      for (const copy of copies) for (const link of copy.links || []) {
        if (!owned.has(link)) continue;
        if (owned.get(copy.id) && !owned.get(link)) { owned.set(link, true); changed = true; }
        if (owned.get(link) && !owned.get(copy.id)) { owned.set(copy.id, true); changed = true; }
      } }
    const items = copies.filter(copy => !owned.get(copy.id) && now - copy.createdMs > minAgeMs);
    const young = copies.filter(copy => !owned.get(copy.id) && now - copy.createdMs <= minAgeMs);
    result.push({ key: store.key, label: store.label, total: copies.length, totalBytes: sum(copies), count: items.length, bytes: sum(items), recent: young.length, recentBytes: sum(young), items, ...(error ? { error } : {}) });
  }
  return result;
}
const sum = rows => rows.reduce((total, row) => total + row.bytes, 0);

// ---------------------------------------------------------------- moving files safely
/**
 * Moves one file. Inside one drive it is a rename; across drives it is copy, check, then delete the original. If any
 * step fails the original stays where it was and a partial copy is removed.
 */
export async function moveFile(from, to, { rename = fs.rename, copyFile = fs.copyFile } = {}) {
  await fs.mkdir(path.dirname(to), { recursive: true });
  try { await fs.lstat(to); throw Object.assign(fail(409, 'Something already stands where the file would go: ' + to), { code: 'EEXIST' }); } catch (error) { if (!missing(error)) throw error; }
  try { await rename(from, to); return; } catch (error) { if (error.code !== 'EXDEV') throw error; }
  const before = await fs.lstat(from);
  try {
    await copyFile(from, to, constants.COPYFILE_EXCL);
    const after = await fs.lstat(to); if (after.size !== before.size) throw fail(500, 'The copied file is not the same size.');
    await fs.utimes(to, before.atime, before.mtime);
    await fs.unlink(from);
  } catch (error) { await fs.unlink(to).catch(() => {}); throw error; }
}

/**
 * Deletes copies for good, without the cleanup trash: used when a work is deleted for good and the copies only it named
 * go with it. The store record goes first, then the files; a file that cannot be deleted is left ownerless and reported.
 */
export async function deleteCopies({ items, stores }) {
  const report = { deleted: 0, deletedBytes: 0, failed: [] };
  for (const item of items) {
    const store = stores.get(item.store);
    try {
      if (!store) throw fail(409, 'Unknown store.');
      const files = [];
      for (const file of item.files) { const info = await fs.lstat(file); if (!info.isFile()) throw fail(409, 'Not a plain file: ' + file); if (!store.roots.some(folderRoot => containsPath(folderRoot, file))) throw fail(403, 'Outside its store: ' + file); files.push({ file, size: ownBytes(info) }); }
      if (store.records?.read(item.id)) store.records.remove(item.id);
      for (const { file, size } of files) { try { await fs.rm(file); report.deletedBytes += size; } catch (error) { if (!missing(error)) throw error; } }
      report.deleted++;
    } catch (error) { report.failed.push({ store: item.store, id: item.id, error: error.message }); }
  }
  return report;
}

// ---------------------------------------------------------------- the cleanup trash
/**
 * A folder of batches, each with manifest.json (where every file came from, its size and time, why it was moved and
 * the store record taken out with it) and the files under files/<store>/. Putting back moves the files home and puts
 * the records back; emptying deletes them for good. Batches older than keepDays are emptied by the automatic pass.
 */
export function createCleanupTrash({ directory, keepDays = 30, clock = Date.now, rename } = {}) {
  const root = path.resolve(directory);
  const batchDir = id => { if (!/^cleanup_[0-9a-f-]{36}$/.test(String(id))) throw fail(400, 'Choose a batch in the cleanup trash.'); return path.join(root, id); };
  async function writeManifest(id, manifest) {
    const file = path.join(batchDir(id), 'manifest.json'), staged = file + '.' + randomUUID() + '.tmp';
    await fs.writeFile(staged, JSON.stringify(manifest, null, 1), { flag: 'wx' });
    try { await replaceAtomicFile(staged, file); } catch (error) { await fs.rm(staged, { force: true }); throw error; }
  }
  // Each item is written to journal.jsonl before its files move, so a stop half-way still knows where everything came
  // from. The finished batch keeps manifest.json; a batch with only a journal is read from it.
  async function readManifest(id) {
    const folder = batchDir(id);
    try { return JSON.parse(await fs.readFile(path.join(folder, 'manifest.json'), 'utf8')); } catch (error) { if (!missing(error)) throw error; }
    try {
      const text = await fs.readFile(path.join(folder, 'journal.jsonl'), 'utf8');
      // A last line cut short by a stop is no entry yet: an entry is written whole before its files move.
      const [head, ...items] = text.slice(0, text.lastIndexOf('\n') + 1).split('\n').filter(Boolean).map(line => JSON.parse(line));
      if (!head) throw new SyntaxError('The journal has no first line.');
      return { ...head, items };
    }
    catch (error) { if (missing(error)) throw fail(404, 'That batch is no longer in the cleanup trash.'); throw error; }
  }
  async function list() {
    const batches = [];
    for (const entry of await entries(root)) { if (!entry.isDirectory() || !/^cleanup_/.test(entry.name)) continue;
      try { const manifest = await readManifest(entry.name); const live = manifest.items.filter(item => !item.restoredAt);
        batches.push({ id: manifest.id, createdAt: manifest.createdAt, deleteAfter: manifest.deleteAfter, reason: manifest.reason, items: live.length, bytes: live.reduce((total, item) => total + item.bytes, 0),
          stores: Object.entries(live.reduce((counts, item) => ({ ...counts, [item.store]: (counts[item.store] || 0) + 1 }), {})).map(([store, count]) => ({ store, count })) }); }
      catch {
        // Listed so it can be seen; only a person's own choice of this batch deletes it.
        const folder = path.join(root, entry.name), info = await fs.stat(folder).catch(() => null); if (!info) continue;
        batches.push({ id: entry.name, createdAt: info.birthtime.toISOString(), deleteAfter: null, reason: 'unreadable', unreadable: true, items: 0, bytes: (await folderUsage(folder)).bytes, stores: [] });
      } }
    return batches.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  /** Moves copies in. Each item: { store, id, bytes, files: [path], record?: { take(): row, put(row) } }. */
  async function moveIn({ reason, items, stores }) {
    const id = 'cleanup_' + randomUUID(), created = new Date(clock()), folder = batchDir(id);
    await fs.mkdir(path.join(folder, 'files'), { recursive: true });
    const manifest = { version: 1, id, reason, createdAt: created.toISOString(), deleteAfter: new Date(created.getTime() + keepDays * DAY_MS).toISOString(), items: [] };
    const journal = path.join(folder, 'journal.jsonl'), head = { ...manifest }; delete head.items;
    await fs.writeFile(journal, JSON.stringify(head) + '\n', { flag: 'wx' });
    const report = { batchId: id, moved: 0, movedBytes: 0, failed: [] };
    for (const item of items) {
      const store = stores.get(item.store), moved = [];
      try {
        if (!store) throw fail(409, 'Unknown store.');
        const files = []; let bytes = 0;
        for (const file of item.files) { const info = await fs.lstat(file); if (!info.isFile()) throw fail(409, 'Not a plain file: ' + file); const base = store.roots.find(folderRoot => containsPath(folderRoot, file)); if (!base) throw fail(403, 'Outside its store: ' + file);
          files.push({ from: file, to: path.join('files', item.store, path.relative(base, file)), size: info.size, modifiedAt: info.mtime.toISOString() }); bytes += ownBytes(info); }
        const row = store.records ? store.records.read(item.id) : null;
        const entry = { store: item.store, id: item.id, bytes, why: item.why || reason, files, ...(row ? { record: row } : {}) };
        await fs.appendFile(journal, JSON.stringify(entry) + '\n');
        for (const file of files) { await moveFile(file.from, path.join(folder, file.to), { rename }); moved.push(file); }
        if (row) store.records.remove(item.id);
        manifest.items.push(entry); report.moved++; report.movedBytes += entry.bytes;
      } catch (error) {
        for (const file of moved.reverse()) await moveFile(path.join(folder, file.to), file.from, { rename }).catch(() => {});
        report.failed.push({ store: item.store, id: item.id, error: error.message });
      }
    }
    if (!manifest.items.length) { await fs.rm(folder, { recursive: true, force: true }); return { ...report, batchId: null }; }
    await writeManifest(id, manifest); await fs.rm(journal, { force: true });
    return report;
  }
  async function restore(id, { stores }) {
    const folder = batchDir(id), manifest = await readManifest(id).catch(error => { throw error instanceof SyntaxError ? fail(409, 'The list of this batch could not be read, so nothing was put back.') : error; }), report = { batchId: id, restored: 0, restoredBytes: 0, failed: [] };
    for (const item of manifest.items) {
      if (item.restoredAt) continue;
      const store = stores.get(item.store), back = [];
      try {
        if (!store) throw fail(409, 'This copy\'s store is not available now.');
        for (const file of item.files) {
          if (!store.roots.some(base => containsPath(base, file.from))) throw fail(403, 'Outside its store: ' + file.from);
          const parked = path.join(folder, file.to), away = await fs.lstat(parked).catch(error => { if (missing(error)) return null; throw error; });
          // A batch cut short by a stop may list a file that never left: it is already home.
          if (!away && await fs.lstat(file.from).then(() => true, () => false)) continue;
          await moveFile(parked, file.from, { rename }); back.push(file);
        }
        if (item.record) store.records.put(item.record);
        item.restoredAt = new Date(clock()).toISOString(); report.restored++; report.restoredBytes += item.bytes;
      } catch (error) {
        for (const file of back.reverse()) await moveFile(file.from, path.join(folder, file.to), { rename }).catch(() => {});
        report.failed.push({ store: item.store, id: item.id, error: error.message });
      }
    }
    if (manifest.items.every(item => item.restoredAt)) await fs.rm(folder, { recursive: true, force: true }); else await writeManifest(id, manifest);
    return report;
  }
  /** Deletes batches for good: one batch, all of them, or (olderThanDays) those past their keeping time. */
  async function empty({ batchId, all = false, expired = false } = {}) {
    const now = clock(), report = { deleted: 0, deletedBytes: 0 };
    for (const batch of await list()) {
      if (batchId ? batch.id !== batchId : batch.unreadable || !(all || expired && Date.parse(batch.deleteAfter) <= now)) continue;
      await fs.rm(batchDir(batch.id), { recursive: true, force: true }); report.deleted++; report.deletedBytes += batch.bytes;
    }
    if (batchId && !report.deleted) throw fail(404, 'That batch is no longer in the cleanup trash.');
    return report;
  }
  return { root, list, moveIn, restore, empty };
}

/**
 * A store record kept in one SQLite table (the edit picture stores check a file against its row, so the row leaves and
 * comes back with the file). Opened per call with a wait for the owner's writes.
 */
export function sqliteRecords({ database, table, key = 'id' }) {
  const quoted = name => '"' + name.replaceAll('"', '""') + '"';
  const open = () => { const db = new DatabaseSync(database); db.exec('PRAGMA busy_timeout=5000'); return db; };
  const use = work => { const db = open(); try { return work(db); } finally { db.close(); } };
  return {
    read: id => use(db => { const row = db.prepare(`SELECT * FROM ${quoted(table)} WHERE ${quoted(key)}=?`).get(id); return row ? { table, row: { ...row } } : null; }),
    remove: id => use(db => { db.prepare(`DELETE FROM ${quoted(table)} WHERE ${quoted(key)}=?`).run(id); }),
    put: ({ row }) => use(db => { const names = Object.keys(row); db.prepare(`INSERT OR IGNORE INTO ${quoted(table)}(${names.map(quoted).join(',')}) VALUES(${names.map(() => '?').join(',')})`).run(...names.map(name => row[name])); }),
  };
}
