import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, open, readFile, unlink } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { ensureRecoveryDirectory, plainRecoveryPath } from './comfy-recovery-storage.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(409, message);
const aliases = new Map([['clip', 'text_encoders'], ['unet', 'diffusion_models'], ['t2i_adapter', 'controlnet']]);
const excluded = new Set(['custom_nodes', 'datasets', 'input', 'output', 'temp', 'user', 'web', 'node_modules', 'models', 'base_path', 'is_default']);
const key = value => process.platform === 'win32' ? value.toLowerCase() : value;

// The import review supplies explicit Comfy category folders. Do not infer a
// loader from weight filenames, copy weights, or rewrite external YAML files.
export async function createMigratedComfyModelPathConfig({ managedDirectory, sources = [] } = {}) {
  if (!Array.isArray(sources) || !sources.length || sources.length > 1100) throw fail('Choose reviewed model folders to connect.');
  const folders = [], skipped = [];
  for (const source of sources) {
    if (!source || typeof source.category !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/i.test(source.category)
      || excluded.has(source.category.toLowerCase())) { skipped.push({ path: source?.path || '', reason: 'This folder has no supported Comfy model category.' }); continue; }
    if (typeof source.path !== 'string' || !isAbsolute(source.path)) throw fail('An imported model folder has no absolute path.');
    const path = await plainRecoveryPath(source.path), category = aliases.get(source.category.toLowerCase()) || source.category.toLowerCase();
    if (!folders.some(folder => key(folder.path) === key(path) && folder.category === category))
      folders.push({ path, category, sourceId: typeof source.id === 'string' ? source.id : '' });
  }
  if (!folders.length) throw fail('No imported model folders can be connected to Comfy.');
  folders.sort((a, b) => key(a.path).localeCompare(key(b.path), 'en') || a.category.localeCompare(b.category, 'en'));
  const content = '# AWIW migrated model paths v1\n' + folders.map((folder, index) =>
    `awiw_import_${String(index + 1).padStart(4, '0')}:\n  base_path: ${JSON.stringify(folder.path.replaceAll('\\', '/'))}\n  ${folder.category}: "."\n`).join('');
  if (Buffer.byteLength(content) > 1024 * 1024) throw fail('The imported model path configuration is too large.');
  const digest = createHash('sha256').update(content).digest('hex');
  const directory = await ensureRecoveryDirectory(managedDirectory), path = join(directory, `migration-models-${digest.slice(0, 24)}.yaml`);
  let reused = false;
  const temporary = join(directory, '.migration-models-' + randomUUID() + '.tmp');
  const handle = await open(temporary, 'wx', 0o600);
  try {
    await handle.writeFile(content); await handle.sync(); await handle.close();
    // The final name becomes visible only after the complete file is durable.
    // An exclusive link never replaces a concurrent or user-edited YAML file.
    await plainRecoveryPath(directory);
    try { await link(temporary, path); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const info = await lstat(path);
      if (!info.isFile() || info.isSymbolicLink() || await readFile(path, 'utf8') !== content)
        throw fail('The AWIW imported model configuration was changed. Its contents were preserved.');
      reused = true;
    }
  } finally { await handle.close().catch(() => {}); await unlink(temporary).catch(() => {}); }
  return { configPath: resolve(path), digest, folders, skipped, reused };
}
