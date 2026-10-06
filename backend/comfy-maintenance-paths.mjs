import { lstat, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const inside = (root, path) => { const diff = relative(root, path); return diff && !isAbsolute(diff) && diff !== '..' && !diff.startsWith('..' + sep); };

export async function installBase(root) {
  const path = join(root, 'custom_nodes'), info = await lstat(path).catch(() => null);
  if (!info?.isDirectory() || info.isSymbolicLink()) throw fail(409, 'The registered custom_nodes folder must be an existing, unlinked folder.');
  const base = await realpath(path).catch(() => { throw fail(404, 'The installation folder is unavailable.'); });
  if (!(await stat(base)).isDirectory()) throw fail(400, 'Choose a folder.');
  if (!inside(root, base)) throw fail(409, 'The custom_nodes folder is outside this installation.');
  return base;
}

export async function directoryIdentity(path) {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw fail(409, 'The custom_nodes folder changed after review.');
  return `${path}:${info.dev}:${info.ino}:${info.birthtimeMs}`;
}

export async function assertInstallAvailable(base, name) {
  const disabled = join(base, '.disabled'), disabledInfo = await lstat(disabled).catch(() => null);
  const names = [...await readdir(base), ...(disabledInfo?.isDirectory() && !disabledInfo.isSymbolicLink() ? await readdir(disabled) : [])];
  if (names.some(item => item.replace(/\.disabled$/i, '').toLowerCase() === name.toLowerCase())) throw fail(409, 'A package already uses that name (including disabled packages).');
}

export async function verifyInstallBase(plan) {
  if (await installBase(plan.root) !== plan.installBase || await directoryIdentity(plan.installBase) !== plan.installBaseProof || join(plan.installBase, plan.name) !== plan.destination) throw fail(409, 'The custom_nodes folder changed after review. Review again.');
  await assertInstallAvailable(plan.installBase, plan.name);
}

// Directory ancestry is checked separately from executable leaves: a normal
// Linux virtual environment may link bin/python to its system interpreter.
export async function verifyContainedUnlinkedPath(root, target, { allowMissing = false } = {}) {
  const changed = () => fail(409, 'The reviewed installation directory changed. Review again.');
  if (!inside(root, target)) throw changed();
  const rootInfo = await lstat(root).catch(() => null);
  if (!rootInfo?.isDirectory() || rootInfo.isSymbolicLink() || await realpath(root) !== root) throw changed();
  let current = root;
  for (const part of relative(root, target).split(sep)) {
    current = join(current, part);
    const info = await lstat(current).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!info) { if (allowMissing) return; throw changed(); }
    if (!info.isDirectory() || info.isSymbolicLink()) throw changed();
  }
  if (await realpath(target) !== target) throw changed();
}
