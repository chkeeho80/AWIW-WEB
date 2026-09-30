import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export function parseGitStatus(status) {
  const values = status.split('\0'), tracked = [], untracked = [];
  for (let index = 0; index < values.length; index++) {
    const value = values[index]; if (!value) continue;
    if (value.length < 4 || value[2] !== ' ') throw new Error('Invalid Git status response.');
    const code = value.slice(0, 2), path = value.slice(3);
    const original = /[RC]/.test(code) ? values[++index] : null;
    if (/[RC]/.test(code) && !original) throw new Error('Incomplete Git rename status.');
    if (code === '??' && (path === 'awiw-backups/' || path.startsWith('awiw-backups/'))) continue;
    (code === '??' ? untracked : tracked).push({ path, display: `${code} ${path}${original ? ' <- ' + original : ''}` });
  }
  const changes = [...tracked, ...untracked];
  return { dirty: Boolean(changes.length), trackedDirty: Boolean(tracked.length), changes: changes.slice(0, 50).map(item => item.display), trackedChanges: tracked.slice(0, 50).map(item => item.display), untrackedChanges: untracked.slice(0, 50).map(item => item.display), trackedPaths: tracked.map(item => item.path), untrackedPaths: untracked.map(item => item.path), changesTruncated: changes.length > 50 };
}

export function hasTrackedChanges(info) {
  if (typeof info?.trackedDirty === 'boolean') return info.trackedDirty;
  if (!info?.dirty) return false;
  // Older/injected repository readers without complete status evidence stay
  // conservative. A capped UI list must never prove that all changes are safe.
  if (info.changesTruncated) return true;
  const changes = info.changes;
  return !Array.isArray(changes) || !changes.length || changes.some(line => !line.startsWith('?? '));
}

function pathKey(path, platform) { return platform === 'win32' ? path.toLowerCase() : path; }
function treeRecords(text, platform) {
  const records = new Map(), directories = new Set();
  for (const record of text.split('\0')) {
    if (!record) continue;
    const match = record.match(/^(\d{6}) (?:blob|commit) ([a-f0-9]{40,64})\t([\s\S]+)$/);
    if (!match) throw new Error('Invalid Git tree response.');
    const path = match[3], parts = path.split('/');
    if (parts.some(part => !part || part === '.' || part === '..') || platform === 'win32' && /[\\:]/.test(path)) throw new Error('The update contains an unsupported file path.');
    const key = pathKey(path, platform);
    if (records.has(key)) throw new Error('The update contains conflicting file paths for this operating system.');
    records.set(key, { path, mode: match[1], hash: match[2] });
    for (let length = 1; length < parts.length; length++) directories.add(pathKey(parts.slice(0, length).join('/'), platform));
  }
  if ([...records.keys()].some(key => directories.has(key))) throw new Error('The update contains conflicting file and directory paths for this operating system.');
  return { records, directories };
}

// Inspect only paths that the target revision writes. This also covers ignored
// files without walking model/output/venv trees, and never follows symlinks.
export async function assertGitUpdatePathsSafe(git, root, from, to, { platform = process.platform } = {}) {
  const [before, after] = await Promise.all([git(root, ['ls-tree', '-r', '-z', from]), git(root, ['ls-tree', '-r', '-z', to])]);
  const current = treeRecords(before, platform), target = treeRecords(after, platform), conflicts = [];
  const inspect = async path => lstat(join(root, ...path.split('/'))).catch(error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; });
  const conflict = (path, targetPath) => { if (conflicts.length < 20) conflicts.push({ path, targetPath }); };
  async function directoryConflict(path, targetPath) {
    const key = pathKey(path, platform);
    if (!current.directories.has(key)) { conflict(path + '/', targetPath); return; }
    for (const entry of await readdir(join(root, ...path.split('/')), { withFileTypes: true })) {
      const child = path + '/' + entry.name, childKey = pathKey(child, platform);
      if (current.records.has(childKey)) continue;
      if (entry.isDirectory() && !entry.isSymbolicLink() && current.directories.has(childKey)) await directoryConflict(child, targetPath);
      else conflict(child + (entry.isDirectory() && !entry.isSymbolicLink() ? '/' : ''), targetPath);
      if (conflicts.length >= 20) return;
    }
  }
  for (const [key, file] of target.records) {
    const old = current.records.get(key);
    if (old?.mode === file.mode && old?.hash === file.hash) continue;
    const parts = file.path.split('/'); let blocked = false;
    for (let length = 1; length < parts.length; length++) {
      const parent = parts.slice(0, length).join('/'), parentKey = pathKey(parent, platform), info = await inspect(parent);
      if (!info) break;
      if (info.isSymbolicLink() || !info.isDirectory()) {
        if (!current.records.has(parentKey)) { conflict(parent, file.path); blocked = true; }
        // A tracked file-to-directory change is Git's responsibility. Do not
        // traverse its old symlink or file when inspecting the new child.
        blocked = true; break;
      }
    }
    if (blocked) continue;
    const info = await inspect(file.path); if (!info) continue;
    if (info.isDirectory() && !info.isSymbolicLink()) await directoryConflict(file.path, file.path);
    else if (!old) conflict(file.path, file.path);
    if (conflicts.length >= 20) break;
  }
  if (conflicts.length) throw Object.assign(new Error('The update would replace local untracked or ignored files: ' + conflicts.map(item => item.path).join(', ') + '. Move these files to another location before updating; AWIW has not changed them.'), { statusCode: 409, code: 'untracked_conflict', conflicts });
}
