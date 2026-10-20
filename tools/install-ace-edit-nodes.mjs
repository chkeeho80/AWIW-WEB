import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, lstat, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACE_EDIT_PROFILE = 'ryan-52daf666-official-splice-ca1e85fe-v1';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const resourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../resources/awiw-ace-edit-nodes');

function within(root, path) {
  const result = resolve(root, path), local = relative(root, result);
  if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw new Error('ACE edit destination must stay inside its root.');
  return result;
}

async function unlinkedPath(root, target) {
  let current = root;
  for (const part of relative(root, target).split(sep)) {
    current = join(current, part);
    try { if ((await lstat(current)).isSymbolicLink()) throw new Error('Linked ACE edit install paths are not supported.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export async function installAceEditNodes({ comfyRoot, resourcesRoot = resourceRoot, beforeCommit = async () => {} }) {
  const root = await realpath(resolve(comfyRoot));
  await lstat(join(root, 'comfy_extras', 'nodes_ace.py'));
  const sourceRoot = await realpath(resolve(resourcesRoot));
  const manifest = JSON.parse(await readFile(join(sourceRoot, 'pack-manifest.json'), 'utf8'));
  if (manifest.profile !== ACE_EDIT_PROFILE || !Array.isArray(manifest.files) || !manifest.files.length) throw new Error('ACE edit package manifest is invalid.');
  const destination = within(root, 'custom_nodes/AWIWACEStep15Edit');
  await unlinkedPath(root, destination);
  let previous = null;
  try { previous = JSON.parse(await readFile(join(destination, '.awiw-ace-edit-pack.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const pending = [];
  for (const item of manifest.files) {
    const source = within(sourceRoot, item.path), target = within(destination, item.path);
    await unlinkedPath(sourceRoot, source); await unlinkedPath(root, target);
    const bytes = await readFile(source);
    if (bytes.length !== item.bytes || sha256(bytes) !== item.sha256) throw new Error(`ACE edit packaged file changed: ${item.path}`);
    let current;
    try { current = await readFile(target); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (current && sha256(current) === item.sha256) continue;
    if (current && !previous?.files?.some(old => old.path === item.path && old.sha256 === sha256(current))) throw new Error(`Preserve locally modified ACE edit file: ${target}`);
    pending.push({ bytes, target });
  }
  await beforeCommit(); await unlinkedPath(root, destination);
  await mkdir(destination, { recursive: true });
  for (const item of pending) {
    await beforeCommit(); await unlinkedPath(root, item.target);
    await mkdir(dirname(item.target), { recursive: true });
    await writeFile(item.target, item.bytes);
  }
  await beforeCommit(); await unlinkedPath(root, join(destination, '.awiw-ace-edit-pack.json'));
  await writeFile(join(destination, '.awiw-ace-edit-pack.json'), JSON.stringify(manifest, null, 2) + '\n');
  return { profile: manifest.profile, destination, changedFiles: pending.length, totalFiles: manifest.files.length, restartRequired: pending.length > 0 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = process.argv.indexOf('--comfy-root');
  if (flag < 0 || !process.argv[flag + 1]) throw new Error('Pass an explicit --comfy-root to install the pinned pack.');
  console.log(JSON.stringify(await installAceEditNodes({ comfyRoot: process.argv[flag + 1] }), null, 2));
}
