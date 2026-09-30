import { promises as fs } from 'node:fs';
import path from 'node:path';

export async function writeAll(handle, chunk, signal) {
  let offset = 0;
  while (offset < chunk.byteLength) {
    signal?.throwIfAborted();
    const { bytesWritten } = await handle.write(chunk, offset, chunk.byteLength - offset, null);
    if (!Number.isInteger(bytesWritten) || bytesWritten < 1 || bytesWritten > chunk.byteLength - offset) throw new Error('The model download could not be written completely.');
    offset += bytesWritten;
  }
}

export const fileIdentity = info => ({ dev: info.dev, ino: info.ino, size: info.size, modified: info.mtimeMs });
const sameFile = (info, identity) => info?.isFile() && !info.isSymbolicLink() && info.dev === identity?.dev && info.ino === identity?.ino;
const sameFolder = (info, identity) => info.isDirectory() && info.dev === identity?.dev && info.ino === identity?.ino;

// Only a path recorded by this job and still identifying its exact inode may be
// cleaned or recognized after restart. Never enumerate/delete arbitrary .part files.
export async function recoverDownloadStage(job) {
  const stage = job.staging;
  if (!stage || !/^job_[a-f0-9-]{36}$/.test(job.id) || typeof stage.root !== 'string') return { recovered: false, cleaned: false };
  const temporary = path.join(stage.root, '.awiw-' + job.id + '.part');
  if (stage.path !== temporary) return { recovered: false, cleaned: false };
  try {
    if (await fs.realpath(stage.root) !== stage.root || !sameFolder(await fs.stat(stage.root), stage.rootIdentity)) return { recovered: false, cleaned: false };
    let recovered = false;
    if (job.verifiedDigest && job.destination && path.dirname(job.destination) === stage.root && stage.verifiedIdentity) {
      const info = await fs.lstat(job.destination).catch(() => null);
      recovered = sameFile(info, stage.verifiedIdentity) && info.size === stage.verifiedIdentity.size && info.mtimeMs === stage.verifiedIdentity.modified;
    }
    const info = await fs.lstat(temporary).catch(() => null); let cleaned = false;
    if (sameFile(info, stage.fileIdentity)) { await fs.unlink(temporary); cleaned = true; }
    return { recovered, cleaned };
  } catch { return { recovered: false, cleaned: false }; }
}

export async function syncDirectory(root) {
  let handle;
  try { handle = await fs.open(root, 'r'); await handle.sync(); }
  catch (error) { if (!['EPERM', 'EACCES', 'EISDIR', 'EINVAL', 'ENOTSUP', 'EBADF'].includes(error.code)) throw error; }
  finally { await handle?.close(); }
}
