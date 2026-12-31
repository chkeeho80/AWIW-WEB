import { promises as fs } from 'node:fs';
import path from 'node:path';

/** `position` says where in the file; without it, where the last write ended. */
export async function writeAll(handle, chunk, signal, position = null) {
  let offset = 0;
  while (offset < chunk.byteLength) {
    signal?.throwIfAborted();
    const { bytesWritten } = await handle.write(chunk, offset, chunk.byteLength - offset, position === null ? null : position + offset);
    if (!Number.isInteger(bytesWritten) || bytesWritten < 1 || bytesWritten > chunk.byteLength - offset) throw new Error('The model download could not be written completely.');
    offset += bytesWritten;
  }
}

export const fileIdentity = info => ({ dev: typeof info.dev === 'bigint' ? String(info.dev) : info.dev, ino: typeof info.ino === 'bigint' ? String(info.ino) : info.ino, size: Number(info.size), modified: typeof info.mtimeNs === 'bigint' ? Number(info.mtimeNs / 1_000_000_000n) * 1000 + Number(info.mtimeNs % 1_000_000_000n) / 1e6 : info.mtimeMs });
export const identityMatches = (info, identity) => identity && ['dev', 'ino'].every(key => typeof identity[key] === 'string' ? String(info[key]) === identity[key] : Number(info[key]) === identity[key]);
const sameFile = (info, identity) => info?.isFile() && !info.isSymbolicLink() && identityMatches(info, identity);
const sameFolder = (info, identity) => info.isDirectory() && identityMatches(info, identity);

// Only a path recorded by this job and still identifying its exact inode may be
// cleaned or recognized after restart. Never enumerate/delete arbitrary .part files.
export async function recoverDownloadStage(job, { discard = false } = {}) {
  const stage = job.staging;
  const ownerId = stage?.ownerId || job.id;
  if (!stage || !/^job_[a-f0-9-]{36}$/.test(ownerId) || typeof stage.root !== 'string') return { recovered: false, cleaned: false };
  const temporary = path.join(stage.root, '.awiw-' + ownerId + '.part');
  if (stage.path !== temporary) return { recovered: false, cleaned: false };
  try {
    if (await fs.realpath(stage.root) !== stage.root || !sameFolder(await fs.stat(stage.root, { bigint: true }), stage.rootIdentity)) return { recovered: false, cleaned: false };
    let recovered = false;
    if (job.verifiedDigest && job.destination && path.dirname(job.destination) === stage.root && stage.verifiedIdentity) {
      const info = await fs.lstat(job.destination, { bigint: true }).catch(() => null);
      recovered = sameFile(info, stage.verifiedIdentity) && Number(info.size) === stage.verifiedIdentity.size && fileIdentity(info).modified === stage.verifiedIdentity.modified;
    }
    const info = await fs.lstat(temporary, { bigint: true }).catch(() => null); let cleaned = false;
    const control = await fs.lstat(temporary + '.aria2', { bigint: true }).catch(() => null);
    if (!discard && !recovered && stage.engine === 'builtin' && stage.safeBytes > 0 && !stage.verifiedIdentity && Number(info?.nlink) === 1 && sameFile(info, stage.fileIdentity) && Number(info.size) >= stage.safeBytes) return { recovered: false, cleaned: false, retained: true };
    if (!discard && !recovered && stage.resumable && Number(info?.nlink) === 1 && Number(control?.nlink) === 1 && sameFile(info, stage.fileIdentity) && sameFile(control, stage.controlIdentity)) return { recovered: false, cleaned: false, retained: true };
    if (sameFile(info, stage.fileIdentity)) { await fs.unlink(temporary); cleaned = true; }
    if (sameFile(control, stage.controlIdentity)) await fs.unlink(temporary + '.aria2');
    const controlTemporary = await fs.lstat(temporary + '.aria2__temp', { bigint: true }).catch(() => null);
    if (sameFile(controlTemporary, stage.controlTemporaryIdentity)) await fs.unlink(temporary + '.aria2__temp');
    return { recovered, cleaned };
  } catch { return { recovered: false, cleaned: false }; }
}

// The file came in whole: what earlier, given-up downloads to the same place had kept to go on from is of no use any more.
export async function discardEarlierStages(jobs, target, save) {
  for (const job of jobs) {
    if (job.staging?.sourceKey?.split('\0')[0] !== target) continue;
    await recoverDownloadStage(job, { discard: true }); job.staging = null; job.resumeAvailable = false; save(job);
  }
}

export async function syncDirectory(root) {
  let handle;
  try { handle = await fs.open(root, 'r'); await handle.sync(); }
  catch (error) { if (!['EPERM', 'EACCES', 'EISDIR', 'EINVAL', 'ENOTSUP', 'EBADF'].includes(error.code)) throw error; }
  finally { await handle?.close(); }
}
