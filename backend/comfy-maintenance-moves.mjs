import { lstat, realpath } from 'node:fs/promises';
import { join, relative, isAbsolute, basename, sep } from 'node:path';
import { installBase, directoryIdentity } from './comfy-maintenance-paths.mjs';
import { ensureRecoveryDirectory, plainRecoveryPath } from './comfy-recovery-storage.mjs';

const fail = () => Object.assign(new Error('The reviewed node location changed. Review the action again.'), { statusCode: 409 });
function contained(root, target) {
  const diff = relative(root, target);
  return diff && !isAbsolute(diff) && diff !== '..' && !diff.startsWith('..' + sep);
}
// A matching inode alone does not prove containment after a parent junction
// swap. Check every existing ancestor as well as the canonical source/base.
async function unlinked(root, target, { required = false } = {}) {
  if (!contained(root, target)) throw fail();
  const parts = relative(root, target).split(sep);
  let current = root;
  for (let index = 0; index < parts.length; index++) {
    current = join(current, parts[index]);
    const info = await lstat(current).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!info) { if (required) throw fail(); return; }
    if (info.isSymbolicLink() || index < parts.length - 1 && !info.isDirectory()) throw fail();
  }
  if (required && await realpath(target) !== target) throw fail();
}
function destination(plan, base) {
  if (plan.kind === 'node-remove') return join(plan.recoveryBase || join(plan.root, 'awiw-backups'), 'custom-nodes', plan.id, plan.name);
  if (plan.kind === 'node-enable') return join(base, basename(plan.name).replace(/\.disabled$/, ''));
  if (plan.kind === 'node-disable') return join(base, plan.name) + '.disabled';
  return join(base, plan.name);
}
export async function reviewComfyNodeMove(plan) {
  const base = await installBase(plan.root);
  Object.assign(plan, { moveBase: base, moveBaseProof: await directoryIdentity(base), moveRootProof: await directoryIdentity(plan.root) });
  if (plan.recoveryBase) {
    await ensureRecoveryDirectory(plan.recoveryBase);
    plan.moveRecoveryProof = await directoryIdentity(plan.recoveryBase);
  }
  await verifyComfyNodeMove(plan, plan.root);
}
export async function verifyComfyNodeMove(plan, currentRoot) {
  if (currentRoot !== plan.root || await directoryIdentity(plan.root) !== plan.moveRootProof
    || await installBase(plan.root) !== plan.moveBase || await directoryIdentity(plan.moveBase) !== plan.moveBaseProof
    || destination(plan, plan.moveBase) !== plan.destination) throw fail();
  const source = plan.kind === 'node-restore' ? plan.target : join(plan.moveBase, plan.name);
  const backups = plan.restoreBase || join(plan.recoveryBase || join(plan.root, 'awiw-backups'), 'custom-nodes');
  if (source !== plan.target || plan.kind === 'node-restore' && !contained(backups, source)) throw fail();
  if (plan.recoveryBase && (await directoryIdentity(plan.recoveryBase) !== plan.moveRecoveryProof || await plainRecoveryPath(plan.recoveryBase) !== plan.recoveryBase)) throw fail();
  await unlinked(plan.kind === 'node-restore' ? backups : plan.root, source, { required: true });
  await unlinked(plan.kind === 'node-remove' && plan.recoveryBase ? plan.recoveryBase : plan.root, plan.destination);
  const occupied = await lstat(plan.destination).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (occupied) throw fail();
}
