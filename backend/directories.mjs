import { readdir, realpath, stat } from 'node:fs/promises';
import { homedir, platform } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';

// Platform-specific discovery stays on the local server. No shell is launched.
export async function directoryRoots() {
  const roots = [{ name: 'Home', path: homedir() }];
  if (platform() === 'win32') {
    const drives = await Promise.all(Array.from({ length: 26 }, async (_, i) => {
      const path = `${String.fromCharCode(65 + i)}:\\`;
      try { return (await stat(path)).isDirectory() ? { name: path, path } : null; } catch { return null; }
    }));
    roots.push(...drives.filter(Boolean));
  } else roots.push({ name: '/', path: '/' });
  return roots;
}

export async function browseDirectories(input = '') {
  if (!input) return { path: '', parent: null, items: [], roots: await directoryRoots() };
  if (typeof input !== 'string' || !isAbsolute(input) || input.includes('\0')) {
    throw Object.assign(new Error('Enter the full folder path.'), { statusCode: 400 });
  }
  try {
    const path = await realpath(input);
    if (!(await stat(path)).isDirectory()) throw Object.assign(new Error('The path is not a folder.'), { statusCode: 400 });
    const entries = await readdir(path, { withFileTypes: true });
    const items = entries.filter(e => e.isDirectory() && !e.isSymbolicLink() && !e.name.startsWith('.'))
      .map(e => ({ name: e.name, path: join(path, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return { path, parent: dirname(path) === path ? null : dirname(path), items, roots: [] };
  } catch (error) {
    if (error.statusCode) throw error;
    const message = ['EACCES', 'EPERM'].includes(error.code) ? 'Permission to read this folder was denied.' : 'The folder could not be found or read.';
    throw Object.assign(new Error(message), { statusCode: 400 });
  }
}
