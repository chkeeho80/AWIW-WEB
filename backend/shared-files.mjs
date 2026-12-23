import { promises as fs } from 'node:fs';
import path from 'node:path';

// The pictures, clips and sounds that works keep are often the same bytes under many record names. Every record
// still has its own file name, but equal bytes stand on the disk once (hard links to one file named by its SHA-256
// in the shared folder), so deleting one record's file never takes the bytes from another. These files are written
// once and never changed in place. On a drive without hard links each record gets a full copy.
const missing = error => error?.code === 'ENOENT';

/** Writes a new file; when the shared folder already has the same bytes, the new file is another name for them. */
export async function writeSharedFile(sharedDirectory, file, bytes, digest) {
  if (!sharedDirectory) return fs.writeFile(file, bytes, { flag: 'wx' });
  const shared = path.join(sharedDirectory, digest);
  // Compared byte for byte, so a damaged shared file is replaced below instead of spreading.
  const same = await fs.readFile(shared).then(kept => kept.equals(bytes), () => false);
  if (same) try { return await fs.link(shared, file); } catch (error) { if (error.code === 'EEXIST') throw error; /* pruned just now, or the drive's limit of names per file */ }
  await fs.writeFile(file, bytes, { flag: 'wx' });
  try { await fs.mkdir(sharedDirectory, { recursive: true }); await fs.rm(shared, { force: true }); await fs.link(file, shared); } catch { /* the record has its full copy */ }
}

/** Drops shared files that no record uses any more (the shared name is the only one left). */
export async function pruneSharedFiles(sharedDirectory) {
  let names; try { names = await fs.readdir(sharedDirectory); } catch (error) { if (missing(error)) return; throw error; }
  for (const name of names) {
    const file = path.join(sharedDirectory, name);
    try { if ((await fs.lstat(file)).nlink === 1) await fs.rm(file); } catch (error) { if (!missing(error)) throw error; }
  }
}

/** What one record's file takes on the disk: its share of the bytes, the shared folder's own name not counted. */
export const ownBytes = info => Math.round(info.size / Math.max(1, info.nlink - 1));
