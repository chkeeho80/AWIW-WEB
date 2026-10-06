import { constants, createReadStream } from 'node:fs';
import { copyFile, cp, lstat, mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertUnlinkedPath, containedPath, developmentPath, ensureDevelopmentDirectory, workspaceRoot } from './development-paths.mjs';

const legacyDirectories = new Set(['.tmp', '.test-data', '.codex-temp']);
const productDirectories = new Set(['backend', 'src', 'public', 'resources', 'mcp']);
const developerDirectories = new Set(['tests', 'tools', 'scripts', 'docs']);
const referenceExtensions = new Set(['.mjs', '.js', '.py', '.ps1', '.cmd', '.md', '.json']);
const asRelative = (root, path) => relative(root, path).replaceAll('\\', '/');
const temporaryFile = name => /^\.awiw-.*\.json$/i.test(name) || /\.log$/i.test(name) || /^\.tmp-.*\.mjs$/i.test(name);
const fixedRelocations = new Map([
  ['.tmp', '.development/legacy/tmp'],
  ['.test-data', '.development/legacy/test-data'],
  ['.codex-temp', '.development/legacy/codex-temp'],
  ['runtimes/comfyui-smoke', '.development/fixtures/managed-comfy-smoke'],
]);
const renameProbe = /^\.awiw-rename-probe-[a-z0-9][a-z0-9._-]*$/i;
const escapedPattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function referencesArtifact(text, candidate) {
  const escaped = escapedPattern(candidate), boundary = '(?:^|[^a-zA-Z0-9_.-])';
  // A '.tmp' filename suffix is not a reference to the root .tmp directory.
  // Preserve actual paths, Markdown directory references and path-building calls.
  if (legacyDirectories.has(candidate)) return new RegExp(boundary + escaped + '[/\\\\]', 'm').test(text) || text.includes('`' + candidate + '`')
    || new RegExp('(?:join|resolve)\\([^()\\n]*[\'\"]' + escaped + '[\'\"]').test(text);
  return new RegExp(boundary + escaped + '(?=$|[^a-zA-Z0-9_.-])', 'm').test(text);
}

export async function fileDigest(path) {
  const hash = createHash('sha256');
  for await (const block of createReadStream(path)) hash.update(block);
  return hash.digest('hex');
}

async function filesUnder(root, directory, { exclude = () => false } = {}) {
  const files = [];
  async function visit(path) {
    for (const item of await readdir(path, { withFileTypes: true })) {
      const file = join(path, item.name), local = asRelative(root, file);
      if (exclude(local, item)) continue;
      if (item.isSymbolicLink()) throw new Error(`Linked artifact is preserved: ${local}`);
      if (item.isDirectory()) await visit(file);
      else if (item.isFile()) files.push(file);
      else throw new Error(`Unsupported artifact is preserved: ${local}`);
    }
  }
  await visit(directory);
  return files;
}

async function referencesTo(root, candidates) {
  const refs = new Map(candidates.map(candidate => [candidate, []]));
  for (const name of [...productDirectories, ...developerDirectories]) {
    let files;
    try { files = await filesUnder(root, join(root, name), { exclude: (path, item) => item.name === '__pycache__' || item.name === 'node_modules' || item.name === '.git' }); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    for (const file of files) {
      if (!referenceExtensions.has(extname(file)) || (await lstat(file)).size > 1024 * 1024) continue;
      const text = await readFile(file, 'utf8'), local = asRelative(root, file);
      for (const candidate of candidates) {
        // The inventory implementation and packaging policy mention the old names,
        // but are not consumers whose file links would break after an archive.
        if (local === 'tools/development-artifacts.mjs' || local === 'docs/release-packaging.md' || local === 'tests/development-artifacts.test.mjs') continue;
        if (referencesArtifact(text, candidate)) refs.get(candidate).push(local);
      }
    }
  }
  return refs;
}

export async function inventoryWorkspace(root = workspaceRoot) {
  root = resolve(root);
  const top = await readdir(root, { withFileTypes: true });
  const names = top.filter(item => legacyDirectories.has(item.name) || temporaryFile(item.name)).map(item => item.name);
  const refs = await referencesTo(root, names);
  const entries = [];
  for (const item of top.sort((a, b) => a.name.localeCompare(b.name))) {
    const info = await lstat(join(root, item.name));
    let category = 'unclassified-preserved';
    if (productDirectories.has(item.name) || ['index.html', 'server.mjs', 'start.cmd', 'package.json', 'package-lock.json'].includes(item.name)) category = 'product-source';
    else if (developerDirectories.has(item.name) || ['README.md', 'design-qa.md', '.gitattributes', '.gitignore'].includes(item.name)) category = 'development-source';
    else if (['.awiw-data', 'runtimes', 'output', 'node_modules', 'AWIW.lnk'].includes(item.name)) category = 'runtime-or-user-data';
    else if (item.name === '.git') category = 'repository-metadata';
    else if (item.name === '.development') category = 'development-output';
    else if (names.includes(item.name)) category = 'legacy-development-output';
    const references = refs.get(item.name) || [];
    entries.push({ path: item.name, type: info.isSymbolicLink() ? 'link' : info.isDirectory() ? 'directory' : 'file', bytes: info.isFile() ? info.size : null,
      category, references, archiveEligible: category === 'legacy-development-output' && !info.isSymbolicLink() && !references.length,
      preservedReason: references.length ? 'Existing code or documentation references this path.' : info.isSymbolicLink() ? 'Linked path requires separate review.' : null });
  }
  return { schema: 1, createdAt: new Date().toISOString(), workspace: root, entries };
}

async function snapshot(path) {
  const info = await lstat(path);
  if (info.isSymbolicLink()) throw new Error('Linked artifacts cannot be archived.');
  if (!info.isDirectory() && !info.isFile()) throw new Error('Unsupported artifact type.');
  const directories = [];
  const files = info.isDirectory() ? await filesUnder(path, path, { exclude: (local, item) => { if (item.isDirectory()) directories.push(local); return false; } }) : [path];
  // Fixtures can contain entire virtual environments. Bound file handles while hashing.
  let next = 0;
  const digests = new Array(files.length);
  await Promise.all(Array.from({ length: Math.min(4, files.length) }, async () => {
    while (next < files.length) {
      const index = next++, file = files[index], before = await lstat(file);
      if (!before.isFile() || before.isSymbolicLink()) throw new Error('Artifact changed while its manifest was being prepared.');
      const sha256 = await fileDigest(file), after = await lstat(file);
      if (!after.isFile() || after.isSymbolicLink() || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ino !== after.ino) throw new Error('Artifact changed while its manifest was being prepared.');
      digests[index] = { path: info.isDirectory() ? asRelative(path, file) : '', bytes: after.size, sha256 };
    }
  }));
  return { type: info.isDirectory() ? 'directory' : 'file', directories: directories.sort(), files: digests };
}

function sameSnapshot(first, second) {
  const normalized = item => JSON.stringify({ type: item.type, directories: [...(item.directories || [])].sort(), files: [...item.files].sort((a, b) => a.path.localeCompare(b.path)) });
  return normalized(first) === normalized(second);
}

async function exists(path) { try { await lstat(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }

function relocationTarget(original) {
  if (fixedRelocations.has(original)) return fixedRelocations.get(original);
  const parts = original.split('/');
  if (parts.length === 2 && parts[0] === 'runtimes' && renameProbe.test(parts[1])) return '.development/scratch/runtime-rename-probes/' + parts[1];
  throw new Error('The relocation contains a path outside the approved development targets.');
}

async function persistManifest(manifestPath, manifest) {
  await assertUnlinkedPath(manifest.workspace, dirname(manifestPath));
  const directory = dirname(manifestPath), temporary = join(directory, 'manifest-' + randomUUID() + '.tmp');
  await writeFile(temporary, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  await rename(temporary, manifestPath);
}

export async function planDevelopmentRelocation(root = workspaceRoot) {
  root = resolve(root);
  const originals = [...fixedRelocations.keys()];
  if (await exists(join(root, 'runtimes'))) {
    await assertUnlinkedPath(root, join(root, 'runtimes'));
    for (const item of await readdir(join(root, 'runtimes'), { withFileTypes: true })) if (renameProbe.test(item.name)) originals.push('runtimes/' + item.name);
  }
  const entries = [];
  for (const original of originals) {
    const relocated = relocationTarget(original), source = containedPath(root, original), target = containedPath(root, relocated);
    if (!await exists(source)) { entries.push({ original, relocated, status: 'absent' }); continue; }
    await assertUnlinkedPath(root, source);
    const info = await lstat(source);
    if (!info.isDirectory()) throw new Error(`The approved relocation source is not a directory: ${original}`);
    await assertUnlinkedPath(root, target, { allowMissing: true });
    if (await exists(target)) throw new Error(`Relocation destination already exists: ${relocated}`);
    entries.push({ original, relocated, status: 'planned' });
  }
  return { schema: 1, kind: 'awiw-development-relocation', workspace: root, entries };
}

async function rollbackRelocation(root, manifestPath, manifest) {
  for (const record of [...manifest.entries].reverse()) {
    if (!['moving', 'relocated'].includes(record.status)) continue;
    const source = containedPath(root, record.original), target = containedPath(root, record.relocated);
    try {
      if (!await exists(target)) {
        if (!await exists(source) || !sameSnapshot(record.before, await snapshot(await assertUnlinkedPath(root, source)))) throw new Error('Neither verified original nor relocated artifact is available.');
      } else {
        if (await exists(source)) throw new Error('Original path is occupied; rollback did not overwrite it.');
        await assertUnlinkedPath(root, target);
        if (!sameSnapshot(record.before, await snapshot(target))) throw new Error('Relocated artifact changed; rollback did not overwrite or remove it.');
        if (dirname(source) !== root) await assertUnlinkedPath(root, dirname(source));
        await rename(target, source);
        if (!sameSnapshot(record.before, await snapshot(source))) throw new Error('Rollback verification failed; the artifact is at its original path.');
      }
      record.status = 'rolled-back';
    } catch (error) { record.rollbackError = error.message; }
    await persistManifest(manifestPath, manifest);
  }
}

// This is an explicit, bounded relocation, not a general purpose move/delete API.
// Renaming within the workspace retains all bytes without duplicating large runtimes.
export async function relocateDevelopmentArtifacts(root = workspaceRoot) {
  root = resolve(root);
  const plan = await planDevelopmentRelocation(root), entries = plan.entries.filter(entry => entry.status === 'planned');
  if (!entries.length) return { relocated: 0, absent: plan.entries.length, manifestPath: null };
  const id = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-') + '-' + randomUUID();
  const directory = await ensureDevelopmentDirectory(root, 'relocations', id), manifestPath = join(directory, 'manifest.json');
  const manifest = { ...plan, id, createdAt: new Date().toISOString(), status: 'preparing', entries: [] };
  await persistManifest(manifestPath, manifest);
  try {
    // Hash every source before moving any item, so preflight failures leave originals intact.
    for (const entry of entries) {
      const source = await assertUnlinkedPath(root, containedPath(root, entry.original));
      manifest.entries.push({ ...entry, before: await snapshot(source) });
      await persistManifest(manifestPath, manifest);
    }
    manifest.status = 'moving'; await persistManifest(manifestPath, manifest);
    for (const record of manifest.entries) {
      const source = await assertUnlinkedPath(root, containedPath(root, record.original)), target = containedPath(root, record.relocated);
      await ensureDevelopmentDirectory(root, ...record.relocated.split('/').slice(1, -1));
      await assertUnlinkedPath(root, dirname(target));
      if (await exists(target)) throw new Error(`Relocation destination already exists: ${record.relocated}`);
      if (!sameSnapshot(record.before, await snapshot(source))) throw new Error(`Artifact changed before relocation: ${record.original}`);
      record.status = 'moving'; await persistManifest(manifestPath, manifest);
      await rename(source, target);
      if (!sameSnapshot(record.before, await snapshot(target))) throw new Error(`Artifact changed during relocation: ${record.original}`);
      record.status = 'relocated'; record.verifiedAt = new Date().toISOString(); await persistManifest(manifestPath, manifest);
    }
    manifest.status = 'complete'; await persistManifest(manifestPath, manifest);
    return { relocated: manifest.entries.length, absent: plan.entries.length - entries.length, manifestPath };
  } catch (error) {
    manifest.status = 'failed'; manifest.error = error.message; await persistManifest(manifestPath, manifest);
    await rollbackRelocation(root, manifestPath, manifest);
    const failure = new Error(`${error.message} Recovery manifest: ${manifestPath}`);
    failure.manifestPath = manifestPath;
    throw failure;
  }
}

export async function restoreDevelopmentRelocation(manifestPath, root = workspaceRoot) {
  root = resolve(root);
  const recoveryRoot = developmentPath(root, 'relocations');
  manifestPath = containedPath(recoveryRoot, asRelative(recoveryRoot, resolve(manifestPath)));
  if (basename(manifestPath) !== 'manifest.json' || dirname(dirname(manifestPath)) !== recoveryRoot) throw new Error('The relocation manifest is outside its designated recovery directory.');
  await assertUnlinkedPath(root, manifestPath);
  const info = await lstat(manifestPath);
  if (!info.isFile()) throw new Error('The recovery manifest must be an ordinary file.');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest.kind !== 'awiw-development-relocation' || manifest.schema !== 1 || resolve(manifest.workspace) !== root || !Array.isArray(manifest.entries)) throw new Error('The relocation belongs to another workspace or format.');
  const originals = new Set();
  for (const record of manifest.entries) {
    if (originals.has(record.original) || relocationTarget(record.original) !== record.relocated) throw new Error('Recovery contains duplicate or unapproved relocation targets.');
    originals.add(record.original);
  }
  const pending = manifest.entries.filter(record => ['relocated', 'moving'].includes(record.status)), candidates = [];
  // Validate the whole restore before moving anything; never overwrite newly created work.
  for (const record of pending) {
    const source = containedPath(root, record.relocated), destination = containedPath(root, record.original);
    if (!await exists(source) && await exists(destination)) {
      await assertUnlinkedPath(root, destination);
      if (!sameSnapshot(record.before, await snapshot(destination))) throw new Error('Original path changed; recovery did not overwrite it.');
      candidates.push({ record, source, destination, alreadyOriginal: true }); continue;
    }
    await assertUnlinkedPath(root, source);
    if (!sameSnapshot(record.before, await snapshot(source))) throw new Error('Relocated artifact changed; recovery did not overwrite it.');
    if (await exists(destination)) throw new Error(`Recovery destination already exists: ${record.original}`);
    if (dirname(destination) !== root) await assertUnlinkedPath(root, dirname(destination));
    candidates.push({ record, source, destination, alreadyOriginal: false });
  }
  let restored = 0;
  for (const { record, source, destination, alreadyOriginal } of candidates) {
    if (!alreadyOriginal) {
      await assertUnlinkedPath(root, source);
      if (!sameSnapshot(record.before, await snapshot(source))) throw new Error('Relocated artifact changed during recovery.');
      if (await exists(destination)) throw new Error(`Recovery destination already exists: ${record.original}`);
      if (dirname(destination) !== root) await assertUnlinkedPath(root, dirname(destination));
      await rename(source, destination);
      if (!sameSnapshot(record.before, await snapshot(destination))) throw new Error('Restored artifact does not match its manifest.');
    }
    record.status = 'restored'; restored++; await persistManifest(manifestPath, manifest);
  }
  manifest.status = 'restored'; await persistManifest(manifestPath, manifest);
  return { restored, manifestPath };
}

export async function archiveDevelopmentArtifacts(root = workspaceRoot) {
  root = resolve(root);
  const inventory = await inventoryWorkspace(root);
  const id = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-') + '-' + randomUUID();
  const archive = await ensureDevelopmentDirectory(root, 'archives', id);
  const backups = await ensureDevelopmentDirectory(root, 'archives', id, 'snapshots');
  const items = await ensureDevelopmentDirectory(root, 'archives', id, 'items');
  const manifestPath = join(archive, 'manifest.json');
  const manifest = { schema: 1, kind: 'awiw-development-archive', id, workspace: root, createdAt: new Date().toISOString(),
    preserved: inventory.entries.filter(entry => !entry.archiveEligible), entries: [] };
  const persist = async () => {
    const temporary = join(archive, 'manifest-' + randomUUID() + '.tmp');
    await writeFile(temporary, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
    await rename(temporary, manifestPath);
  };
  await persist();
  for (const entry of inventory.entries.filter(entry => entry.archiveEligible)) {
    const source = await assertUnlinkedPath(root, containedPath(root, entry.path)), target = containedPath(items, entry.path), backup = containedPath(backups, entry.path);
    const record = { original: entry.path, archived: asRelative(root, target), snapshot: asRelative(root, backup), status: 'planned', before: await snapshot(source) };
    manifest.entries.push(record); await persist();
    try {
      if (record.before.type === 'directory') await cp(source, backup, { recursive: true, dereference: false, force: false, errorOnExist: true });
      else await copyFile(source, backup, constants.COPYFILE_EXCL);
      if (!sameSnapshot(record.before, await snapshot(backup)) || !sameSnapshot(record.before, await snapshot(source))) throw new Error('Artifact changed while its recovery snapshot was being prepared.');
      record.status = 'snapshotted'; await persist();
      if (await exists(target)) throw new Error('Archive target already exists.');
      await rename(source, target);
      if (!sameSnapshot(record.before, await snapshot(target))) {
        if (!await exists(source)) await rename(target, source);
        throw new Error('Artifact changed during archive; the source has been preserved.');
      }
      record.status = 'archived'; await persist();
    } catch (error) { record.status = 'preserved'; record.error = error.message; await persist(); }
  }
  return { manifestPath, archived: manifest.entries.filter(entry => entry.status === 'archived').length, preserved: manifest.preserved.length + manifest.entries.filter(entry => entry.status !== 'archived').length };
}

export async function restoreDevelopmentArtifacts(manifestPath, root = workspaceRoot) {
  root = resolve(root);
  const archiveRoot = developmentPath(root, 'archives');
  manifestPath = containedPath(archiveRoot, asRelative(archiveRoot, resolve(manifestPath)));
  await ensureDevelopmentDirectory(root, 'archives', basename(dirname(manifestPath)));
  const manifestInfo = await lstat(manifestPath);
  if (!manifestInfo.isFile() || manifestInfo.isSymbolicLink()) throw new Error('The recovery manifest must be an ordinary file.');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (manifest.kind !== 'awiw-development-archive' || manifest.schema !== 1 || resolve(manifest.workspace) !== root) throw new Error('The archive belongs to another workspace or format.');
  let restored = 0;
  for (const entry of manifest.entries.filter(entry => ['archived', 'snapshotted'].includes(entry.status))) {
    if (!legacyDirectories.has(entry.original) && !temporaryFile(entry.original) || basename(entry.original) !== entry.original) throw new Error('Recovery contains a non-artifact target.');
    const destination = containedPath(root, entry.original);
    const backup = await assertUnlinkedPath(dirname(manifestPath), containedPath(dirname(manifestPath), asRelative(dirname(manifestPath), resolve(root, entry.snapshot))));
    if (!sameSnapshot(entry.before, await snapshot(backup))) throw new Error('Recovery snapshot changed; original paths have not been overwritten.');
    if (await exists(destination)) throw new Error(`Recovery destination already exists: ${entry.original}`);
    if (entry.before.type === 'directory') await cp(backup, destination, { recursive: true, dereference: false, force: false, errorOnExist: true });
    else await copyFile(backup, destination, constants.COPYFILE_EXCL);
    if (!sameSnapshot(entry.before, await snapshot(destination))) throw new Error('Restored artifact does not match its snapshot.');
    entry.status = 'restored'; restored++;
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }
  return { restored, manifestPath };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const action = process.argv[2] || 'inventory';
    if (action === 'archive') console.log(JSON.stringify(await archiveDevelopmentArtifacts(), null, 2));
    else if (action === 'plan-relocation') console.log(JSON.stringify(await planDevelopmentRelocation(), null, 2));
    else if (action === 'relocate') console.log(JSON.stringify(await relocateDevelopmentArtifacts(), null, 2));
    else if (action === 'restore-relocation' && process.argv[3]) console.log(JSON.stringify(await restoreDevelopmentRelocation(process.argv[3]), null, 2));
    else if (action === 'restore' && process.argv[3]) console.log(JSON.stringify(await restoreDevelopmentArtifacts(process.argv[3]), null, 2));
    else if (action === 'inventory') {
      const inventory = await inventoryWorkspace(), directory = await ensureDevelopmentDirectory(workspaceRoot, 'inventories');
      const path = join(directory, 'workspace-' + randomUUID() + '.json'); await writeFile(path, JSON.stringify(inventory, null, 2) + '\n');
      console.log(JSON.stringify({ path, categories: inventory.entries.reduce((totals, entry) => ({ ...totals, [entry.category]: (totals[entry.category] || 0) + 1 }), {}), archiveEligible: inventory.entries.filter(entry => entry.archiveEligible).length }, null, 2));
    } else throw new Error('Usage: node tools/development-artifacts.mjs [inventory|archive|restore MANIFEST|plan-relocation|relocate|restore-relocation MANIFEST]');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
