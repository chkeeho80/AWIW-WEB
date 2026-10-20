import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, lstat, mkdir, readdir, realpath, rename, rm } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';

const fail = message => Object.assign(new Error(message), { statusCode: 409 });
const canonical = path => process.platform === 'win32' ? path.toLowerCase() : path;
const contains = (root, path) => { const child = relative(root, path); return child && child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child); };
export async function plainRecoveryPath(path, { allowMissing = false } = {}) {
  if (typeof path !== 'string' || !isAbsolute(path) || /[\p{Cc}\p{Cf}]/u.test(path) || /^[\\/]{2}/.test(path)) throw fail('Recovery paths must be absolute local folders.');
  const value = resolve(path); let current = parse(value).root;
  for (const part of relative(current, value).split(sep).filter(Boolean)) {
    current = join(current, part);
    const info = await lstat(current).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!info) { if (allowMissing) return value; throw fail('The recovery folder is unavailable.'); }
    if (!info.isDirectory() || info.isSymbolicLink() || canonical(await realpath(current)) !== canonical(current))
      throw fail('Recovery folders cannot use linked or redirected paths.');
  }
  return value;
}
export async function ensureRecoveryDirectory(path) {
  const value = await plainRecoveryPath(path, { allowMissing: true });
  await mkdir(value, { recursive: true }); await plainRecoveryPath(value); return value;
}
async function contained(root, path, allowMissing = false) {
  const base = await plainRecoveryPath(root), value = resolve(path);
  if (!contains(base, value)) throw fail('The recovery operation escaped its approved folder.');
  await plainRecoveryPath(value, { allowMissing }); return value;
}
async function treeDigest(root) {
  const hash = createHash('sha256'); let bytes = 0, entries = 0;
  async function walk(directory) {
    for (const item of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (++entries > 400000) throw fail('The recovery copy exceeds its entry limit.');
      const path = join(directory, item.name), info = await lstat(path);
      if (info.isSymbolicLink()) throw fail('A cross-volume recovery copy cannot contain linked entries.');
      hash.update(relative(root, path).replaceAll('\\', '/') + '\0' + (info.isDirectory() ? 'directory' : 'file') + '\0');
      if (info.isDirectory()) await walk(path);
      else if (info.isFile()) {
        bytes += info.size; if (bytes > 50 * 1024 ** 3) throw fail('The recovery copy exceeds its size limit.');
        const fileHash = createHash('sha256'); for await (const chunk of createReadStream(path)) fileHash.update(chunk);
        hash.update(String(info.size) + '\0' + fileHash.digest('hex') + '\0');
      } else throw fail('The recovery copy contains an unsupported file type.');
    }
  }
  await walk(root); return hash.digest('hex');
}

// EXDEV is common when AWIW and an external Comfy are on different drives.
// Preserve the source until an exclusive, byte-verified copy is published.
// Injection is for filesystem fault tests, never caller-selected API input.
export async function moveRecoveryTree({ sourceRoot, source, destinationRoot, destination, guard = async () => {}, renameImpl = rename } = {}) {
  const original = await contained(sourceRoot, source), target = await contained(destinationRoot, destination, true);
  await ensureRecoveryDirectory(dirname(target)); await guard();
  const occupied = await lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (occupied) throw fail('The recovery destination is occupied.');
  await contained(sourceRoot, original); await contained(destinationRoot, target, true);
  try { await renameImpl(original, target); return { mode: 'rename', destination: target }; }
  catch (error) { if (error.code !== 'EXDEV') throw error; }
  const stage = join(dirname(target), '.awiw-recovery-copy-' + randomUUID());
  await mkdir(stage);
  const identity = await lstat(stage);
  try {
    const expected = await treeDigest(original);
    // The stage is already exclusively reserved. Node 24 rejects copying the
    // source directory onto that existing root with errorOnExist, so copy its
    // entries to absent children while keeping collisions as hard errors.
    for (const name of await readdir(original)) {
      await cp(join(original, name), join(stage, name), { recursive: true, dereference: false, preserveTimestamps: true, force: false, errorOnExist: true });
    }
    if (await treeDigest(stage) !== expected || await treeDigest(original) !== expected) throw fail('The recovery source changed during its copy. Both copies were preserved.');
    await guard(); await contained(sourceRoot, original); await contained(destinationRoot, stage);
    if (await lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) throw fail('The recovery destination appeared during its copy.');
    await rename(stage, target);
    await guard(); await contained(sourceRoot, original); await contained(destinationRoot, target);
    if (await treeDigest(original) !== expected || await treeDigest(target) !== expected) throw fail('The recovery files changed before source removal. Both copies were preserved.');
    // Both absolute targets have been resolved and checked within their exact
    // approved roots immediately before removing the now-verified original.
    await rm(original, { recursive: true });
    return { mode: 'verified-copy', destination: target, digest: expected };
  } catch (error) { error.recoveryCopy = target; error.retainedSource = original; throw error; }
  finally {
    const current = await lstat(stage).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    // Retain an incomplete copy for inspection; never delete a substituted tree.
    if (current && (current.dev !== identity.dev || current.ino !== identity.ino)) throw fail('The recovery staging folder changed.');
  }
}
