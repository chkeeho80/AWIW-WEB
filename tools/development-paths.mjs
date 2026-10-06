import { lstat, mkdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const developmentDirectory = '.development';

export function containedPath(root, ...parts) {
  const base = resolve(root), result = resolve(base, ...parts), local = relative(base, result);
  if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw new Error('The target must be inside the designated directory.');
  return result;
}

export function developmentPath(root = workspaceRoot, ...parts) {
  return containedPath(root, developmentDirectory, ...parts);
}

export async function assertUnlinkedPath(root, target, { allowMissing = false } = {}) {
  const base = await realpath(root), resolved = containedPath(base, relative(base, resolve(target)));
  let current = base;
  for (const segment of relative(base, resolved).split(sep)) {
    current = join(current, segment);
    let info;
    try { info = await lstat(current); }
    catch (error) { if (allowMissing && error.code === 'ENOENT') return resolved; throw error; }
    if (info.isSymbolicLink()) throw new Error('Linked artifact or recovery path is not permitted.');
  }
  return resolved;
}

// Refuse junctions/symlinks at every boundary before creating or moving files.
export async function ensureDevelopmentDirectory(root = workspaceRoot, ...parts) {
  const base = await realpath(root), target = developmentPath(base, ...parts);
  const segments = relative(base, target).split(sep);
  let current = base;
  for (const segment of segments) {
    current = join(current, segment);
    try {
      const info = await lstat(current);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Development output contains a linked or non-directory ancestor.');
      if (await realpath(current) !== current) throw new Error('Development output escapes its workspace.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await mkdir(current);
    }
  }
  return target;
}
