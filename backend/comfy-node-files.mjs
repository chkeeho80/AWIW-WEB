// A Registry pack's own files, and only those: another version replaces what the version before brought, while settings
// and models a pack saved in its folder stay where they are.
import { cp, lstat, mkdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { strictlyInsidePath as inside } from './file-paths.mjs';
import { fail } from './app-error.mjs';

const there = path => lstat(path).then(info => info, error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; });
async function move(from, to) {
  await mkdir(dirname(to), { recursive: true });
  try { await rename(from, to); } catch (error) { if (error.code !== 'EXDEV') throw error; await cp(from, to); await unlink(from); }
}
/** Moves the old version's files to `keep` and the new one's from `from` into `to`; on any failure all of it goes back. */
export async function moveListedFiles({ from, to, keep, old, next }) {
  const place = (root, file) => { const path = join(root, file); if (!inside(root, path)) throw fail(409, 'A listed package file is outside its folder.'); return path; };
  const kept = [], brought = [];
  try {
    for (const file of new Set([...old, ...next])) {
      const info = await there(place(to, file)); if (!info) continue;
      if (!info.isFile()) { if (next.includes(file)) throw fail(409, `The package folder holds something else at ${file}.`); continue; }
      await move(place(to, file), place(keep, file)); kept.push(file);
    }
    for (const file of next) { await move(place(from, file), place(to, file)); brought.push(file); }
  } catch (error) {
    const left = [];
    for (const file of brought) await rm(place(to, file), { force: true }).catch(() => left.push(file));
    for (const file of kept) await move(place(keep, file), place(to, file)).catch(() => left.push(file));
    if (left.length) error.message += ` ${left.length} files could not be put back; they are kept in ${keep}.`;
    throw error;
  }
}
/** Which version is here and which files it brought (and ComfyUI-Manager's own list, where the pack had one). */
export async function writeRegistryReceipt(folder, plan) {
  await writeFile(join(folder, '.awiw-registry.json'), JSON.stringify({ nodeId: plan.nodeId, version: plan.version, sha256: plan.archiveSha256, installedAt: new Date().toISOString(), lifecycleExecuted: plan.runInstallScript, files: plan.archivePaths }));
  if (plan.replace?.tracking) await writeFile(join(folder, '.tracking'), plan.archivePaths.join('\n'));
}
