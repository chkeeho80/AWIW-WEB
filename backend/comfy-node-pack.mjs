import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { ensureRecoveryDirectory, moveRecoveryTree } from './comfy-recovery-storage.mjs';

const MANIFEST = 'node-only-manifest.json';
const CONTRACT = 'contracts/awiw_contracts.json';
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 256 * 1024 * 1024;
const installs = new Set();
const USER_PROMPTS = 'features/SystemPromptLibrary/prompts/';
const userPrompt = path => path.startsWith(USER_PROMPTS) && /\.(txt|md|json)$/i.test(path);
const fail = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
const digest = data => createHash('sha256').update(data).digest('hex');
const key = value => process.platform === 'win32' ? value.toLowerCase() : value;
const identity = info => `${info.dev}:${info.ino}:${info.birthtimeMs}`;
const within = (root, path) => { const child = relative(root, path); return child !== '' && child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child); };
const absent = error => error.code === 'ENOENT';

function absolutePath(value, label) {
  if (typeof value !== 'string' || !isAbsolute(value) || /[\u0000-\u001f\u007f]/.test(value) || /^\\\\[?.]\\/.test(value)) {
    throw fail(400, 'awiw-node-pack-path', `Choose an absolute ${label} path without device paths or control characters.`);
  }
  return resolve(value);
}

// Check every ancestor as well as the leaf: junctions in custom_nodes must not
// redirect the installation into another environment or the bundled source.
async function plainPath(path, type = 'directory') {
  const root = parse(path).root;
  let current = root, info = await lstat(root);
  for (const part of relative(root, path).split(sep).filter(Boolean)) {
    current = join(current, part);
    info = await lstat(current);
    if (info.isSymbolicLink()) {
      throw fail(409, 'awiw-node-pack-linked-path', 'AWIW node installation cannot use linked or redirected paths.');
    }
    if (current !== path && !info.isDirectory()) throw fail(409, 'awiw-node-pack-path', 'An installation parent is not a directory.');
  }
  if (key(await realpath(path)) !== key(path)) throw fail(409, 'awiw-node-pack-linked-path', 'AWIW node installation cannot use linked or redirected paths.');
  if (type === 'directory' ? !info.isDirectory() : !info.isFile()) throw fail(409, 'awiw-node-pack-path', `Expected a regular ${type}: ${path}`);
  return info;
}

async function readPlainFile(path, maximum) {
  const initial = await plainPath(path, 'file');
  if (initial.size > maximum) throw fail(503, 'awiw-node-pack-invalid-bundle', 'An AWIW node package file exceeds the size limit.');
  const handle = await open(path, 'r');
  try {
    const opened = await handle.stat();
    if (!opened.isFile() || identity(opened) !== identity(initial)) throw fail(409, 'awiw-node-pack-path-changed', 'An AWIW node package file changed while reading.');
    const buffer = Buffer.alloc(Math.min(maximum, initial.size) + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > initial.size) throw fail(409, 'awiw-node-pack-path-changed', 'An AWIW node package file changed while reading.');
    return buffer.subarray(0, offset);
  } finally { await handle.close(); }
}

function entriesFromManifest(manifest) {
  const invalid = () => fail(503, 'awiw-node-pack-invalid-bundle', 'The bundled AWIW node manifest is invalid.');
  if (manifest?.profile !== 'node-only' || manifest.manifest_version !== 1 || !Array.isArray(manifest.files)
      || !manifest.files.length || manifest.files.length > 10000
      || !Array.isArray(manifest.preserved_user_prompt_files ?? []) || manifest.preserved_user_prompt_files?.length) throw invalid();
  let total = 0;
  const paths = new Map(), files = new Set();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== 'string' || entry.path.length > 1024
        || /[\\:\u0000-\u001f\u007f<>"|?*]/.test(entry.path)
        || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || entry.bytes > MAX_FILE_BYTES
        || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw invalid();
    const parts = entry.path.split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw invalid();
    for (let index = 0; index < parts.length; index++) {
      const value = parts.slice(0, index + 1).join('/'), lower = value.toLowerCase();
      if (paths.has(lower) && paths.get(lower) !== value || index < parts.length - 1 && files.has(lower)) throw invalid();
      paths.set(lower, value);
    }
    const lower = entry.path.toLowerCase();
    if (files.has(lower) || lower === MANIFEST || [...paths.keys()].some(path => path.startsWith(lower + '/'))) throw invalid();
    files.add(lower);
    total += entry.bytes;
    if (total > MAX_BUNDLE_BYTES) throw invalid();
  }
  if (!files.has('__init__.py') || !files.has(CONTRACT)) throw invalid();
  return manifest.files;
}

async function loadBundle(bundleDir) {
  try {
    await plainPath(bundleDir);
    const manifestBytes = await readPlainFile(join(bundleDir, MANIFEST), 4 * 1024 * 1024);
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    const entries = entriesFromManifest(manifest), contents = new Map();
    for (const entry of entries) {
      const data = await readPlainFile(join(bundleDir, ...entry.path.split('/')), entry.bytes);
      if (data.length !== entry.bytes || digest(data) !== entry.sha256) throw fail(503, 'awiw-node-pack-invalid-bundle', `The bundled AWIW node file failed verification: ${entry.path}`);
      contents.set(entry.path, data);
    }
    const contract = JSON.parse(contents.get(CONTRACT).toString('utf8'));
    const version = manifest.version ?? contract?.pack?.version;
    if (contract?.pack?.distribution !== 'node-only' || typeof version !== 'string' || !version || version.length > 100) throw fail(503, 'awiw-node-pack-invalid-bundle', 'The AWIW node bundle version or distribution is invalid.');
    return { entries, contents, manifestBytes, version, id: digest(manifestBytes) };
  } catch (error) {
    if (error.statusCode === 503) throw error;
    throw fail(503, 'awiw-node-pack-invalid-bundle', `The bundled AWIW nodes are unavailable or invalid: ${error.message}`);
  }
}

async function environment(root) {
  let info;
  try {
    info = await plainPath(root);
    await plainPath(join(root, 'main.py'), 'file');
    await plainPath(join(root, 'folder_paths.py'), 'file');
  } catch (error) {
    if (error.statusCode) throw error;
    throw fail(400, 'awiw-node-pack-invalid-root', 'Choose a ComfyUI folder containing main.py and folder_paths.py.');
  }
  const customNodes = join(root, 'custom_nodes');
  try { await plainPath(customNodes); } catch (error) { if (!absent(error)) throw error; }
  return { root, identity: identity(info), customNodes, targetPath: join(customNodes, 'Anythingwhatiwant') };
}

async function unchangedEnvironment(env) {
  if (identity(await plainPath(env.root)) !== env.identity) throw fail(409, 'awiw-node-pack-path-changed', 'The ComfyUI folder changed while installing AWIW nodes.');
  await plainPath(join(env.root, 'main.py'), 'file');
  await plainPath(join(env.root, 'folder_paths.py'), 'file');
}

// A managed update trusts the installed manifest only as an integrity baseline,
// never as executable input. Every runtime byte must still match it. Private
// prompt documents remain editable and are copied separately; generated Python
// caches stay in the recovery backup rather than entering the new runtime.
async function installedSnapshot(env) {
  const targetIdentity = identity(await plainPath(env.targetPath));
  const manifestBytes = await readPlainFile(join(env.targetPath, MANIFEST), 4 * 1024 * 1024);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const entries = entriesFromManifest({...manifest, preserved_user_prompt_files: []});
  const privatePaths = new Set(manifest.preserved_user_prompt_files ?? []);
  if ((manifest.preserved_user_prompt_files ?? []).some(path => !userPrompt(path))) throw fail(409, 'awiw-node-pack-modified', 'The installed package contains unrecognized preserved files. Keep this installation and review it manually.');
  const tracked = new Map(entries.map(entry => [entry.path, entry]));
  const contents = new Map(), files = [], fingerprint = [];
  let total = 0, count = 0;
  async function scan(directory, prefix = '') {
    for (const entry of await readdir(directory, {withFileTypes:true})) {
      if (++count > 12000) throw fail(409, 'awiw-node-pack-modified', 'The installed folder contains too many files to update safely.');
      const path = prefix + entry.name, absolute = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw fail(409, 'awiw-node-pack-linked-path', 'Linked files or folders prevent a managed AWIW node update.');
      if (entry.isDirectory()) { await plainPath(absolute); await scan(absolute, path + '/'); continue; }
      if (!entry.isFile()) throw fail(409, 'awiw-node-pack-modified', 'The installed node folder contains an unsupported file type.');
      if (path === MANIFEST) continue;
      if (/(?:^|\/)__pycache__\/[^/]+\.pyc$/.test(path)) continue;
      const record = tracked.get(path), preserve = userPrompt(path) && (!record || privatePaths.has(path));
      if (!record && !preserve) throw fail(409, 'awiw-node-pack-modified', `The installed node folder contains an untracked file: ${path}. Move or review custom changes before updating.`);
      if (!preserve && (await lstat(absolute)).size !== record.bytes) throw fail(409, 'awiw-node-pack-modified', `A node file was modified: ${path}. Your changes were not overwritten.`);
      const data = await readPlainFile(absolute, preserve ? MAX_FILE_BYTES : record.bytes);
      total += data.length;
      if (total > MAX_BUNDLE_BYTES) throw fail(409, 'awiw-node-pack-modified', 'The installed node data exceeds the managed update limit.');
      const hash = digest(data);
      if (!preserve && (data.length !== record.bytes || hash !== record.sha256)) throw fail(409, 'awiw-node-pack-modified', `A node file was modified: ${path}. Your changes were not overwritten.`);
      files.push(path); fingerprint.push([path, hash]);
      if (preserve) contents.set(path, data);
    }
  }
  await scan(env.targetPath);
  for (const entry of entries) if (!files.includes(entry.path) && !privatePaths.has(entry.path)) throw fail(409, 'awiw-node-pack-modified', `An installed runtime file is missing: ${entry.path}. Repair or review it before updating.`);
  const contract = JSON.parse((await readPlainFile(join(env.targetPath, CONTRACT), 4 * 1024 * 1024)).toString('utf8'));
  if (contract?.pack?.distribution !== 'node-only' || manifest.version !== contract.pack.version) throw fail(409, 'awiw-node-pack-modified', 'The installed manifest and node contract do not agree.');
  return {version: manifest.version, entries:entries.filter(entry => !privatePaths.has(entry.path)), contents, targetIdentity,
    id: digest(JSON.stringify([digest(manifestBytes), targetIdentity, fingerprint.sort(([a], [b]) => a.localeCompare(b))]))};
}

async function updateState(env, bundle, base) {
  try {
    const installed = await installedSnapshot(env);
    return {...base, state:'update-available', installedVersion:installed.version, canUpdate:true,
      reason:'A verified AWIW node update is available. Review it while ComfyUI is stopped; the previous folder will be kept as a recovery backup.'};
  } catch (error) {
    return {...base, state:'existing', canUpdate:false, reason:error.statusCode === 409 ? error.message : 'The existing pack has no valid managed manifest. It was not overwritten. Back up and review it before replacing it.'};
  }
}

async function stateOf(env, bundle) {
  const base = { targetPath: env.targetPath, bundleVersion: bundle.version, bundleId: bundle.id, canInstall: false, canUpdate:false };
  const disabledPath = env.targetPath + '.disabled';
  try {
    await lstat(disabledPath);
    return { ...base, state: 'existing', disabledPath, reason: 'An AWIW node pack is disabled in this environment. Enable it in Custom Nodes, or deliberately remove or restore it there before installing another copy.' };
  } catch (error) { if (!absent(error)) throw error; }
  let target;
  try { target = await lstat(env.targetPath); } catch (error) {
    if (absent(error)) return { ...base, state: 'missing', canInstall: true };
    throw error;
  }
  if (!target.isDirectory() || target.isSymbolicLink()) return { ...base, state: 'existing', reason: 'An existing file or linked folder occupies the AWIW node destination.' };
  try {
    await plainPath(env.targetPath);
    // Installed manifests may include preserved private prompts. Compare only
    // the expected bundle files; never rewrite an existing node pack or data.
    for (const entry of bundle.entries) {
      const data = await readPlainFile(join(env.targetPath, ...entry.path.split('/')), entry.bytes);
      if (data.length !== entry.bytes || digest(data) !== entry.sha256) return updateState(env, bundle, base);
    }
    try {
      const manifest = JSON.parse((await readPlainFile(join(env.targetPath,MANIFEST),4*1024*1024)).toString('utf8'));
      const privatePaths = new Set(manifest.preserved_user_prompt_files ?? []);
      const runtime = manifest.files.filter(entry => !privatePaths.has(entry.path));
      if (manifest.version !== bundle.version || runtime.length !== bundle.entries.length || runtime.some(entry => !bundle.contents.has(entry.path))) return updateState(env,bundle,base);
    } catch { /* Identical runtime files remain usable even without a managed update baseline. */ }
    return { ...base, state: 'installed', installedVersion:bundle.version };
  } catch {
    return updateState(env, bundle, base);
  }
}

export function createComfyNodePack({ bundleDir, recoveryDir = null }) {
  const bundlePath = absolutePath(bundleDir, 'AWIW bundle');
  const appRecovery = recoveryDir ? absolutePath(recoveryDir, 'AWIW recovery') : null;
  const recoveryRootFor = root => appRecovery || join(root, '.awiw-node-backups');
  const reviews = new Map();
  return {
    async inspect(rootPath) {
      const root = absolutePath(rootPath, 'ComfyUI');
      const bundle = await loadBundle(bundlePath), env = await environment(root);
      const result = await stateOf(env, bundle);
      return installs.has(key(root)) ? { ...result, canInstall: false, canUpdate:false, reason: 'AWIW nodes are being installed or updated.' } : result;
    },
    async previewUpdate(rootPath) {
      const root = absolutePath(rootPath, 'ComfyUI');
      if (installs.has(key(root))) throw fail(409, 'awiw-node-pack-busy', 'An AWIW node operation is already running.');
      const bundle = await loadBundle(bundlePath), env = await environment(root), state = await stateOf(env, bundle);
      if (!state.canUpdate) throw fail(409, 'awiw-node-pack-update-unavailable', state.reason || 'No AWIW node update is needed.');
      const installed = await installedSnapshot(env), old = new Map(installed.entries.map(entry => [entry.path,entry]));
      const next = new Map(bundle.entries.map(entry => [entry.path,entry]));
      for (const [path,data] of installed.contents) if (next.has(path)) {
        // Early node-only exports marked the unchanged bundled example and
        // README as private alongside user prompts. Identical bytes are already
        // preserved by the incoming bundle; differing user content still blocks.
        if (!data.equals(bundle.contents.get(path))) throw fail(409, 'awiw-node-pack-user-conflict', `The update conflicts with a private prompt: ${path}.`);
        old.set(path,next.get(path));
      }
      const reviewId = randomUUID(), expiresAt = Date.now() + 10 * 60 * 1000;
      for (const [id, review] of reviews) if (review.expiresAt <= Date.now() || reviews.size >= 32) reviews.delete(id);
      const result = {reviewId, expiresAt:new Date(expiresAt).toISOString(), fromVersion:installed.version, toVersion:bundle.version,
        changedFiles:bundle.entries.filter(entry => old.has(entry.path) && old.get(entry.path).sha256 !== entry.sha256).map(entry => entry.path),
        addedFiles:bundle.entries.filter(entry => !old.has(entry.path)).map(entry => entry.path),
        removedFiles:installed.entries.filter(entry => !next.has(entry.path)).map(entry => entry.path),
        preservedFiles:[...installed.contents.keys()], targetPath:env.targetPath, backupRoot:recoveryRootFor(root)};
      reviews.set(reviewId, {root:key(root), bundleId:bundle.id, installedId:installed.id, expiresAt});
      return result;
    },
    async update(rootPath, {reviewId, beforeCommit = async () => {}, beforePublish = () => {}} = {}) {
      const root = absolutePath(rootPath, 'ComfyUI'), lock = key(root), review = reviews.get(reviewId);
      if (!review || review.root !== lock || review.expiresAt <= Date.now()) throw fail(409, 'awiw-node-pack-review-required', 'Review this node update again before applying it.');
      if (installs.has(lock)) throw fail(409, 'awiw-node-pack-busy', 'An AWIW node operation is already running.');
      installs.add(lock);
      let env, stage, stageIdentity, backupPath, backupMoved = false;
      try {
        const bundle = await loadBundle(bundlePath); env = await environment(root);
        const state = await stateOf(env, bundle), installed = await installedSnapshot(env);
        if (!state.canUpdate || bundle.id !== review.bundleId || installed.id !== review.installedId) throw fail(409, 'awiw-node-pack-review-stale', 'The node files or bundled update changed. Review the update again.');
        stage = join(root, `.awiw-node-update-${randomUUID()}`);
        await mkdir(stage); stageIdentity = identity(await plainPath(stage));
        const contents = new Map([...bundle.contents, ...installed.contents]);
        for (const [path, data] of [...contents, [MANIFEST, bundle.manifestBytes]]) {
          const destination = join(stage,...path.split('/')); await mkdir(dirname(destination),{recursive:true});
          await plainPath(dirname(destination)); await writeFile(destination,data,{flag:'wx'});
        }
        await unchangedEnvironment(env);
        if (identity(await plainPath(stage)) !== stageIdentity || (await installedSnapshot(env)).id !== review.installedId || (await loadBundle(bundlePath)).id !== review.bundleId) throw fail(409, 'awiw-node-pack-review-stale', 'The node files changed while preparing the update. Review it again.');
        await beforeCommit();
        await unchangedEnvironment(env);
        const backupRoot = recoveryRootFor(root);
        try { await ensureRecoveryDirectory(backupRoot); }
        catch (error) { if (error.statusCode === 409) throw fail(409, 'awiw-node-pack-linked-path', error.message); throw error; }
        const backupRootIdentity = identity(await plainPath(backupRoot));
        const recovery = join(backupRoot, `${new Date().toISOString().replace(/[:.]/g,'-')}-${randomUUID()}`);
        await mkdir(recovery); const recoveryIdentity = identity(await plainPath(recovery)); backupPath = join(recovery,'Anythingwhatiwant');
        if ((await installedSnapshot(env)).id !== review.installedId) throw fail(409, 'awiw-node-pack-review-stale', 'The installed node files changed before replacement. Review it again.');
        await beforeCommit();
        await unchangedEnvironment(env);
        if ((await installedSnapshot(env)).id !== review.installedId) throw fail(409, 'awiw-node-pack-review-stale', 'The installed node files changed during the final runtime check. Review it again.');
        if ((await loadBundle(bundlePath)).id !== review.bundleId) throw fail(409, 'awiw-node-pack-review-stale', 'The bundled update changed during the final runtime check. Review it again.');
        if (identity(await plainPath(backupRoot)) !== backupRootIdentity || identity(await plainPath(recovery)) !== recoveryIdentity) throw fail(409, 'awiw-node-pack-path-changed', 'The recovery backup folder changed before replacement.');
        beforePublish();
        await moveRecoveryTree({ sourceRoot: env.root, source: env.targetPath, destinationRoot: backupRoot, destination: backupPath,
          guard: async () => { await unchangedEnvironment(env); await beforeCommit(); } });
        backupMoved = true; reviews.delete(reviewId);
        // Exclusive creation/copy avoids POSIX rename replacing an unrelated
        // destination that appears during the swap. The old tree stays intact.
        await mkdir(env.targetPath); const targetIdentity = identity(await plainPath(env.targetPath));
        const directories = new Map([[env.targetPath,targetIdentity]]);
        const paths = [...contents.keys(),MANIFEST].sort((a,b) => Number(a==='__init__.py')-Number(b==='__init__.py'));
        for (const path of paths) {
          await unchangedEnvironment(env);
          if (identity(await plainPath(env.targetPath)) !== targetIdentity || identity(await plainPath(stage)) !== stageIdentity) throw fail(409, 'awiw-node-pack-path-changed', 'The node destination changed during the update.');
          const parts=path.split('/'); let parent=env.targetPath;
          for (const part of parts.slice(0,-1)) {
            parent=join(parent,part);
            if (!directories.has(parent)) { await mkdir(parent); directories.set(parent,identity(await plainPath(parent))); }
            else if (identity(await plainPath(parent))!==directories.get(parent)) throw fail(409, 'awiw-node-pack-path-changed', 'A destination directory changed during the update.');
          }
          await plainPath(join(stage,...parts),'file');
          await copyFile(join(stage,...parts),join(parent,parts.at(-1)),constants.COPYFILE_EXCL);
        }
        const result=await stateOf(env,bundle);
        if (result.state!=='installed') throw fail(409, 'awiw-node-pack-update-incomplete', 'The updated node files did not pass verification.');
        for (const [path,data] of installed.contents) {
          const published=await readPlainFile(join(env.targetPath,...path.split('/')),data.length);
          if (published.length!==data.length || digest(published)!==digest(data)) throw fail(409, 'awiw-node-pack-update-incomplete', `The preserved prompt failed verification: ${path}.`);
        }
        return {...result,updatedNow:true,previousVersion:installed.version,backupPath,restartRequired:true};
      } catch (error) {
        if (backupMoved) {
          error.backupPath=backupPath;
          error.message+=` The previous installation is preserved at ${backupPath}. The partial destination was retained for inspection.`;
        }
        throw error;
      } finally {
        if (stage && stageIdentity && env && within(env.root,stage)) {
          try { await unchangedEnvironment(env); if(identity(await plainPath(stage))===stageIdentity) await rm(stage,{recursive:true,force:true}); } catch { /* Never remove a substituted staging folder. */ }
        }
        installs.delete(lock);
      }
    },
    async install(rootPath, {beforeCommit = async () => {}, beforePublish = () => {}} = {}) {
      const root = absolutePath(rootPath, 'ComfyUI'), lock = key(root);
      if (installs.has(lock)) throw fail(409, 'awiw-node-pack-busy', 'AWIW nodes are already being installed into this ComfyUI environment.');
      installs.add(lock);
      let stage, stageIdentity, env;
      try {
        const bundle = await loadBundle(bundlePath);
        env = await environment(root);
        const before = await stateOf(env, bundle);
        if (before.state === 'installed') return { ...before, installedNow: false, restartRequired: false };
        if (before.state !== 'missing') throw fail(409, 'awiw-node-pack-existing', 'An AWIW node pack already exists. It was not overwritten.');
        await unchangedEnvironment(env);
        stage = join(root, `.awiw-node-install-${randomUUID()}`);
        await mkdir(stage);
        stageIdentity = identity(await plainPath(stage));
        for (const [path, data] of bundle.contents) {
          const destination = join(stage, ...path.split('/'));
          await mkdir(dirname(destination), { recursive: true });
          await plainPath(dirname(destination));
          await writeFile(destination, data, { flag: 'wx' });
        }
        await writeFile(join(stage, MANIFEST), bundle.manifestBytes, { flag: 'wx' });
        await unchangedEnvironment(env);
        if (identity(await plainPath(stage)) !== stageIdentity) throw fail(409, 'awiw-node-pack-path-changed', 'The AWIW staging folder changed.');
        await beforeCommit();
        await unchangedEnvironment(env);
        try { await mkdir(env.customNodes); } catch (error) { if (error.code !== 'EEXIST') throw error; }
        const customIdentity = identity(await plainPath(env.customNodes));
        if ((await stateOf(env, bundle)).state !== 'missing') throw fail(409, 'awiw-node-pack-existing', 'An existing or disabled AWIW node pack appeared during installation. It was not changed.');
        await beforeCommit();
        await unchangedEnvironment(env);
        if (identity(await plainPath(env.customNodes)) !== customIdentity || identity(await plainPath(stage)) !== stageIdentity)
          throw fail(409, 'awiw-node-pack-path-changed', 'The AWIW destination or staging folder changed during the final runtime check.');
        if ((await stateOf(env, bundle)).state !== 'missing') throw fail(409, 'awiw-node-pack-existing', 'An existing or disabled AWIW node pack appeared during the final runtime check.');
        if ((await loadBundle(bundlePath)).id !== bundle.id) throw fail(409, 'awiw-node-pack-bundle-changed', 'The bundled AWIW nodes changed before installation. Check them again.');
        beforePublish();
        // mkdir is exclusive on all supported platforms. rename(stage, target)
        // alone can silently replace somebody else's empty directory on POSIX.
        try { await mkdir(env.targetPath); } catch (error) {
          if (error.code === 'EEXIST') throw fail(409, 'awiw-node-pack-existing', 'The AWIW destination appeared during installation. It was not overwritten.');
          throw error;
        }
        const targetIdentity = identity(await plainPath(env.targetPath));
        const ownedDirectories = new Map([[env.targetPath, targetIdentity]]);
        const publishedFiles = [...bundle.contents.keys(), MANIFEST];
        publishedFiles.sort((a, b) => Number(a === '__init__.py') - Number(b === '__init__.py'));
        for (const path of publishedFiles) {
          await unchangedEnvironment(env);
          if (identity(await plainPath(env.customNodes)) !== customIdentity || identity(await plainPath(env.targetPath)) !== targetIdentity
              || identity(await plainPath(stage)) !== stageIdentity) throw fail(409, 'awiw-node-pack-path-changed', 'The AWIW destination changed during installation.');
          const parts = path.split('/');
          let parent = env.targetPath;
          for (const part of parts.slice(0, -1)) {
            parent = join(parent, part);
            if (!ownedDirectories.has(parent)) {
              // Do not adopt a directory another writer introduced mid-install.
              await mkdir(parent);
              ownedDirectories.set(parent, identity(await plainPath(parent)));
            } else if (identity(await plainPath(parent)) !== ownedDirectories.get(parent)) {
              throw fail(409, 'awiw-node-pack-path-changed', 'An AWIW destination directory changed during installation.');
            }
          }
          await plainPath(join(stage, ...parts), 'file');
          try { await copyFile(join(stage, ...parts), join(parent, parts.at(-1)), constants.COPYFILE_EXCL); }
          catch (error) {
            if (error.code === 'EEXIST') throw fail(409, 'awiw-node-pack-existing', 'A file appeared in the AWIW destination. It was not overwritten.');
            throw error;
          }
        }
        const result = await stateOf(env, bundle);
        if (result.state !== 'installed') throw fail(409, 'awiw-node-pack-install-incomplete', 'AWIW node installation could not be verified. The destination was retained for inspection.');
        return { ...result, installedNow: true, restartRequired: true };
      } finally {
        if (stage && stageIdentity && env && within(env.root, stage)) {
          try {
            await unchangedEnvironment(env);
            if (identity(await plainPath(stage)) === stageIdentity) await rm(stage, { recursive: true, force: true });
          } catch { /* A replaced path must never be removed during cleanup. */ }
        }
        installs.delete(lock);
      }
    },
  };
}
