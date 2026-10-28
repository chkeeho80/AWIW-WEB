import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { managedComfyPaths } from './comfy-managed-paths.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
const signature = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const identity = stat => [stat.dev, stat.ino].join(':');
const inside = (root, file) => { const relative = path.relative(fold(root), fold(file)); return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative); };
const exists = async file => { try { return await fs.lstat(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const name = (value,fallback='Director film') => String(value || fallback).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/[. ]+$/g, '').trim().slice(0, 100) || fallback;

// Visible films are distinct from the private assembly cache. The journal makes
// save retries idempotent and keeps exact copies recoverable after deletion.
export async function createDirectorFilmSave({ directory, appRoot, gallery, privateDirectory, kind = 'director', clock = () => Date.now() } = {}) {
  if (!['director', 'music-video'].includes(kind)) throw fail(500, 'Choose a supported film save kind.');
  if (!directory || !path.isAbsolute(directory) || !appRoot || !path.isAbsolute(appRoot)) throw fail(500, 'Director film saving requires absolute application storage.');
  await fs.mkdir(directory, { recursive: true });
  const root = await fs.realpath(directory), records = new Map(), locks = new Map(), loading = new Map();
  const privateRoot = path.resolve(privateDirectory || path.dirname(root));
  const defaultFolder = path.join(managedComfyPaths(appRoot).outputDirectory, kind === 'music-video' ? 'Music Videos' : 'Director');
  const stamp = () => new Date(clock()).toISOString();
  async function guard() {
    const info = await fs.lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || fold(await fs.realpath(directory)) !== fold(root)) throw fail(403, 'Director film save storage moved.');
  }
  await guard();
  const owned = filename => { const file = path.resolve(root, filename); if (path.dirname(file) !== root || path.basename(filename) !== filename) throw fail(403, 'Invalid film save storage path.'); return file; };
  const lock = (id, work) => { const next = (locks.get(id) || Promise.resolve()).catch(() => {}).then(work); locks.set(id, next); return next.finally(() => { if (locks.get(id) === next) locks.delete(id); }); };
  async function persist(record) {
    await guard(); const temporary = owned(`${record.id}.${randomUUID()}.tmp`);
    try { await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 }); await guard(); await fs.rename(temporary, owned(record.id + '.json')); records.set(record.id, record); }
    finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  // These are completed-copy journals, not active jobs. Open only the exact
  // journal used by an existing asynchronous save/view/recovery operation.
  async function prepareRecord(record) {
    if (!record || !UUID.test(record.id)) throw fail(400, 'Choose a saved Director film.');
    if (records.has(record.id)) return;
    if (!loading.has(record.id)) {
      const reading = (async () => {
        await guard();
        const full = owned(record.id + '.json'), info = await exists(full);
        if (!info || !info.isFile() || info.isSymbolicLink() || info.size > 256 * 1024) return;
        try {
          const saved = JSON.parse(await fs.readFile(full, 'utf8'));
          if (saved.version === 1 && saved.id === record.id && Array.isArray(saved.copies)) records.set(saved.id, saved);
        } catch { /* Invalid journals cannot authorize any file action. */ }
      })().finally(() => loading.delete(record.id));
      loading.set(record.id, reading);
    }
    await loading.get(record.id);
  }
  function checkRecord(record) {
    if (!record || !UUID.test(record.id)) throw fail(400, 'Choose a saved Director film.');
    const saved = records.get(record.id);
    if (saved && (saved.environmentId !== record.environmentId || saved.projectId !== record.projectId)) throw fail(404, 'This film save belongs to another project.');
    return saved;
  }
  async function parents(folder, expected) {
    if (!path.isAbsolute(folder)) throw fail(400, 'Choose an absolute film output folder.');
    let current = path.resolve(folder);
    while (true) {
      const info = await fs.lstat(current);
      if (!info.isDirectory() || info.isSymbolicLink() || fold(await fs.realpath(current)) !== fold(current)) throw fail(403, 'Film output folders cannot contain redirected folders.');
      if (current === path.resolve(folder) && expected && identity(info) !== expected) throw fail(409, 'The film output folder changed.');
      if (current === path.dirname(current)) return identity(await fs.lstat(folder));
      current = path.dirname(current);
    }
  }
  async function destination(folder) {
    const selected = folder || defaultFolder;
    if (typeof selected !== 'string' || !path.isAbsolute(selected) || selected.length > 32768 || /[\x00-\x1f]/.test(selected)) throw fail(400, 'Choose an existing absolute film output folder.');
    const resolved = path.resolve(selected);
    if (fold(resolved) === fold(path.resolve(defaultFolder))) {
      // Validate existing ancestors before creating the product-owned folders.
      let ancestor = resolved; while (!await exists(ancestor)) ancestor = path.dirname(ancestor);
      await parents(ancestor); await fs.mkdir(resolved, { recursive: true });
    }
    const folderIdentity = await parents(resolved);
    if (inside(privateRoot, resolved) || inside(resolved, privateRoot) || fold(resolved) === fold(privateRoot)) throw fail(400, 'Choose a film output folder separate from private storage.');
    return { folder: resolved, folderIdentity };
  }
  async function verify(copy, { missing = false } = {}) {
    if (!copy || typeof copy.path !== 'string' || !inside(copy.folder, copy.path) || path.dirname(copy.path) !== copy.folder) throw fail(403, 'Invalid saved film location.');
    await parents(copy.folder, copy.folderIdentity); const info = await exists(copy.path);
    if (!info && missing) return null;
    if (!info || !info.isFile() || info.isSymbolicLink() || signature(info) !== copy.signature) throw fail(409, 'The saved film changed. Its file was kept.');
    return info;
  }
  async function copyHandle(handle, target, onCreated = () => {}) {
    const before = await handle.stat(); if (!before.isFile() || before.size < 1 || before.size > 32 * 1024 ** 3) throw fail(413, 'The assembled film is empty or exceeds the local save limit.');
    const output = await fs.open(target, 'wx', 0o600); onCreated();
    try {
      const buffer = Buffer.allocUnsafe(Math.min(1024 * 1024, before.size)); let position = 0;
      while (position < before.size) {
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, before.size - position), position);
        if (!bytesRead) throw fail(409, 'The assembled film changed during saving.');
        let offset = 0; while (offset < bytesRead) { const { bytesWritten } = await output.write(buffer, offset, bytesRead - offset, position + offset); if (!bytesWritten) throw fail(500, 'The film output folder could not save the file.'); offset += bytesWritten; }
        position += bytesRead;
      }
      if (signature(await handle.stat()) !== signature(before)) throw fail(409, 'The assembled film changed during saving.');
      await output.sync();
    } finally { await output.close(); }
  }
  async function exclusiveCopy(source, target) {
    const handle = await fs.open(source, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)); let created = false;
    try { await copyHandle(handle, target, () => { created = true; }); } catch (error) { if (created) await fs.unlink(target).catch(() => {}); throw error; } finally { await handle.close(); }
  }
  async function index(copy, record) {
    if (typeof gallery?.indexSavedFilm !== 'function') throw fail(503, 'Assets Videos indexing is unavailable. The film file was saved.');
    const provenance = { projectId: record.projectId, exportId: record.id, environmentId: record.environmentId, clips: record.clips || [],
      ...(record.audioMix ? { audioMix: structuredClone(record.audioMix), audioTimeMap: structuredClone(record.audioTimeMap || []),
        audioReviewStatus: 'not-evaluated' } : {}) };
    const indexed = await gallery.indexSavedFilm(copy.path, kind === 'music-video'
      ? { musicVideo: { ...structuredClone(record.musicVideo), ...provenance } }
      : { film: provenance });
    Object.assign(copy, indexed); return copy;
  }
  async function view(record) {
    await prepareRecord(record);
    const saved = checkRecord(record); if (!saved) return {};
    const copy = saved.copies.at(-1); let available = false;
    if (copy && !saved.deletedAt) try { available = Boolean(await verify(copy)); } catch { /* A replaced copy is never trusted. */ }
    return { outputPath: copy?.path, saveFolder: copy?.folder, assetId: copy?.assetId, saveStatus: saved.deletedAt ? 'deleted' : available && copy?.assetId ? 'saved' : 'failed', outputAvailable: available, deletedAt: saved.deletedAt || null,
      ...(saved.saveError ? { saveError: saved.saveError } : {}), outputCopies: saved.copies.map(item => ({ path: item.path, assetId: item.assetId })) };
  }
  async function save(record, { open, folder } = {}) {
    return lock(record.id, async () => {
      await prepareRecord(record);
      let saved = structuredClone(checkRecord(record));
      if (saved?.deletedAt) throw fail(409, 'Restore the deleted film before saving it.');
      const dest = await destination(folder || saved?.copies.at(-1)?.folder), previous = saved?.copies.find(copy => fold(copy.folder) === fold(dest.folder));
      saved ||= { version: 1, id: record.id, environmentId: record.environmentId, projectId: record.projectId, copies: [], deletedAt: null, createdAt: stamp() };
      if (previous && await verify(previous, { missing: true })) {
        try { await index(previous, record); delete saved.saveError; await persist(saved); return view(record); }
        catch (error) { saved.saveError = error.message; await persist(saved); throw error; }
      }
      if (typeof open !== 'function') throw fail(500, 'Film save needs a verified assembled file.');
      const opened = await open(), temporary = path.join(dest.folder, `.awiw-film-${randomUUID()}.tmp`); let madeTemporary = false, copy;
      try {
        await parents(dest.folder, dest.folderIdentity); await copyHandle(opened.handle, temporary, () => { madeTemporary = true; });
        await parents(dest.folder, dest.folderIdentity);
        const extension = ['mp4', 'webm', 'avi', 'webp'].includes(record.format) ? record.format : 'mp4';
        const base = `${name(record.name || path.parse(record.filename || '').name)} - ${record.id.slice(0, 8)}`;
        for (let count = 0; count < 1000; count++) {
          const target = path.join(dest.folder, `${base}${count ? '-' + count : ''}.${extension}`);
          try { await fs.copyFile(temporary, target, constants.COPYFILE_EXCL);
            copy = { path: target, folder: dest.folder, folderIdentity: dest.folderIdentity, signature: signature(await fs.lstat(target)), filename: path.basename(target) }; break;
          } catch (error) { if (error.code !== 'EEXIST') throw error; }
        }
        if (!copy) throw fail(409, 'Too many films share this output filename.');
        // Journal the exact saved path before indexing, so retry never duplicates
        // a successful copy after an indexing interruption.
        if (previous) saved.copies.splice(saved.copies.indexOf(previous), 1);
        saved.copies.push(copy); await persist(saved);
        try { await index(copy, record); delete saved.saveError; }
        catch (error) { saved.saveError = error.message; await persist(saved); throw error; }
        await persist(saved); return view(record);
      } finally { await opened.handle.close(); if (madeTemporary) { await parents(dest.folder, dest.folderIdentity); await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); } }
    });
  }
  async function trash(record) {
    return lock(record.id, async () => {
      await prepareRecord(record);
      const saved = structuredClone(checkRecord(record)); if (!saved || saved.deletedAt) return view(record);
      await guard(); for (const copy of saved.copies) await verify(copy, { missing: true });
      const moved = [];
      try {
        for (const [index, copy] of saved.copies.entries()) {
          if (!await verify(copy, { missing: true })) continue;
          const target = owned(`${record.id}.trash-${index}.${path.extname(copy.path).slice(1)}`);
          await exclusiveCopy(copy.path, target);
          try { await verify(copy); await fs.unlink(copy.path); }
          catch (error) { await fs.unlink(target); throw error; }
          copy.trashFile = path.basename(target); copy.trashSignature = signature(await fs.lstat(target)); moved.push(copy);
        }
        saved.deletedAt = stamp(); await persist(saved);
      } catch (error) {
        for (const copy of moved.reverse()) { await parents(copy.folder, copy.folderIdentity); await exclusiveCopy(owned(copy.trashFile), copy.path); copy.signature = signature(await fs.lstat(copy.path)); await fs.unlink(owned(copy.trashFile)); delete copy.trashFile; delete copy.trashSignature; }
        await persist(saved);
        throw error;
      }
      for (const copy of saved.copies) await gallery?.refreshSavedFilm?.(copy.path).catch(() => {});
      return view(record);
    });
  }
  async function restore(record) {
    return lock(record.id, async () => {
      await prepareRecord(record);
      const saved = structuredClone(checkRecord(record)); if (!saved?.deletedAt) return view(record);
      await guard();
      for (const copy of saved.copies) if (copy.trashFile) { await parents(copy.folder, copy.folderIdentity); if (await exists(copy.path)) throw fail(409, 'A file occupies the original film location. It was kept.'); if (!UUID.test(copy.trashFile.split('.trash-')[0]) || !copy.trashFile.startsWith(record.id + '.trash-')) throw fail(403, 'Invalid film recovery path.'); const info = await fs.lstat(owned(copy.trashFile)); if (!info.isFile() || info.isSymbolicLink() || copy.trashSignature && signature(info) !== copy.trashSignature) throw fail(409, 'The recoverable film changed. Its files were kept.'); }
      const restored = [];
      try {
        for (const copy of saved.copies) if (copy.trashFile) { await exclusiveCopy(owned(copy.trashFile), copy.path); copy.signature = signature(await fs.lstat(copy.path)); restored.push(copy); await index(copy, record); }
        saved.deletedAt = null; delete saved.saveError; await persist(saved);
      } catch (error) { for (const copy of restored) { await verify(copy); await fs.unlink(copy.path); await gallery?.refreshSavedFilm?.(copy.path).catch(() => {}); } throw error; }
      for (const copy of restored) { await fs.unlink(owned(copy.trashFile)); delete copy.trashFile; delete copy.trashSignature; }
      await persist(saved); return view(record);
    });
  }
  return { defaultFolder, validateFolder: destination, save, view, trash, restore };
}
