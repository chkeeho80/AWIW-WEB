import { lstat, realpath } from 'node:fs/promises';
import { delimiter, isAbsolute, join } from 'node:path';
import { fail } from './app-error.mjs';

const missing = error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; };
// The installed Git by its full path: started by name alone, Windows runs a git.exe lying in the working folder
// (a custom node's own folder) before the installed one.
export async function gitExecutable() {
  for (const entry of String(process.env.PATH || process.env.Path || '').split(delimiter)) {
    const folder = entry.replace(/^"|"$/g, '');
    if (!isAbsolute(folder)) continue;
    const path = join(folder, process.platform === 'win32' ? 'git.exe' : 'git');
    if ((await lstat(path).catch(missing))?.isFile()) return realpath(path);
  }
  throw fail(503, 'Git is unavailable. Install Git first.');
}
