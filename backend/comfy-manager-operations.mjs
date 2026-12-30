import { readFile, writeFile, readdir, lstat, realpath, mkdir, cp } from 'node:fs/promises';
import { join, dirname, basename, posix } from 'node:path';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { hasTrackedChanges, assertGitUpdatePathsSafe } from './comfy-git-state.mjs';
import { verifyComfyDependencies } from './comfy-dependency-check.mjs';
import { readComfyNodeVersion, parseComfyNodeVersion } from './comfy-node-version.mjs';
import { comfyGitDiagnosticDetail } from './comfy-git-inspection.mjs';
import { installBase, directoryIdentity, assertInstallAvailable, verifyInstallBase, verifyContainedUnlinkedPath } from './comfy-maintenance-paths.mjs';
import { ensureRecoveryDirectory, moveRecoveryTree } from './comfy-recovery-storage.mjs';
import { projectFacts, projectParts, unmetParts } from './comfy-node-parts.mjs';
import { moveListedFiles, writeRegistryReceipt } from './comfy-node-files.mjs';
import { strictlyInsidePath as inside } from './file-paths.mjs';
import { fail } from './app-error.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const exists = path => lstat(path).then(() => true).catch(error => { if (error.code === 'ENOENT') return false; throw error; });
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,179}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const semver = value => String(value || '').replace(/^v/, '').split('.').map(Number);
const compare = (a, b) => { const aa = semver(a), bb = semver(b); for (let i = 0; i < 3; i++) if (aa[i] !== bb[i]) return aa[i] - bb[i]; return 0; };
async function sourceIdentity(path) {
  const info = await lstat(path);
  if (!info.isDirectory() || info.isSymbolicLink()) throw fail(409, 'The installation source changed after review. Review again.');
  return `${await realpath(path)}:${info.dev}:${info.ino}:${info.birthtimeMs}`;
}
const apiId = value => { if (!ID.test(value || '')) throw fail(400, 'Choose a valid Registry package.'); return encodeURIComponent(value); };
const apiVersion = value => { if (!VERSION.test(value || '')) throw fail(400, 'Choose an exact published package version.'); return encodeURIComponent(value); };
const officialCore = remote => /^https:\/\/github\.com\/(?:Comfy-Org|comfyanonymous)\/ComfyUI(?:\.git)?\/?$/i.test(remote || '');
const updateMessages = { registry_version: 'This package came from the Comfy Registry and is changed by version on Custom nodes.', local_changes: 'Tracked source changes must be preserved before updating. Unrelated untracked files do not block updates.', not_git: 'This installation has no Git source checkout.', git_metadata_invalid: 'The Git checkout metadata is incomplete or identifies a different repository.', git_unavailable: 'The Git executable could not be found.', git_inspection_failed: 'The Git checkout could not be inspected.', linked_directory: 'Linked package folders cannot be updated here.', detached_head: 'Select a tracked Git branch before updating this node.', non_official_core: 'Stable Core updates require the official ComfyUI repository.', not_tracking_origin: 'This branch does not track origin.', local_ahead: 'The local revision is ahead of the remote revision; no downgrade will be applied.', diverged: 'Local and remote revisions have diverged. Automatic fast-forward updates cannot preserve both histories.', version_unknown: 'The installed or remote version could not be determined.' };
function sourceReason(source, core) {
  if (source?.linked) return 'linked_directory';
  if (!source?.git) return ['git_metadata_invalid', 'git_unavailable', 'git_inspection_failed'].includes(source?.gitInspection?.reasonCode) ? source.gitInspection.reasonCode : 'not_git';
  if (hasTrackedChanges(source)) return 'local_changes';
  if (core && !officialCore(source.remote)) return 'non_official_core';
  if (!core && !source.branch) return 'detached_head';
  return null;
}
function projectUpdateRow(row, source, core) {
  const stale = Boolean(row.localHead && row.localHead !== source?.head), changes = source?.changes || [], availability = stale ? 'unknown' : row.availability || 'unknown', excluded = sourceReason(source, core);
  if (row.via === 'registry') { const same = row.installed === source?.version; return { ...row, availability: same ? row.availability : 'unknown', state: row.state === 'failed' ? 'failed' : same ? row.availability : 'unknown', reasonCode: row.reasonCode || 'registry_version', message: row.state === 'failed' ? row.message : updateMessages.registry_version, canReview: false }; }
  const result = { ...row, message: comfyGitDiagnosticDetail(row.message), installed: source?.version || source?.head?.slice(0, 12) || null, installedVersion: source?.version || null, installedRevision: source?.head || null, installedVersionSource: source?.versionSource || null, availability, trackedChanges: source?.trackedChanges || changes.filter(line => !line.startsWith('?? ')), untrackedChanges: source?.untrackedChanges || changes.filter(line => line.startsWith('?? ')), changesTruncated: Boolean(source?.changesTruncated), canReview: false };
  if (source?.gitInspection) result.gitInspection = { ...source.gitInspection, detail: comfyGitDiagnosticDetail(source.gitInspection.detail) };
  else delete result.gitInspection;
  // A source blocker and a remote lookup failure are independent observations.
  // Keep both, so fixing the checkout cannot erase the failed remote check.
  const remoteFailure = row.remoteCheck?.status === 'failed' ? row.remoteCheck
    : row.state === 'failed' && row.reasonCode === 'check_failed' ? row : null;
  if (remoteFailure) result.remoteCheck = { status: 'failed', reasonCode: 'check_failed', message: comfyGitDiagnosticDetail(remoteFailure.message) };
  else delete result.remoteCheck;
  // A local update can finish between check and refresh. Do not present a
  // cached target as the next version of a different installed revision.
  if (stale) Object.assign(result, { latest: null, latestVersion: null, latestRevision: null, latestVersionSource: null, commit: null });
  if (excluded) return { ...result, state: 'excluded', reasonCode: excluded, message: updateMessages[excluded] };
  if (result.remoteCheck) return { ...result, state: 'failed', reasonCode: 'check_failed', message: result.remoteCheck.message };
  if (row.state === 'failed' || row.reasonCode === 'not_tracking_origin') return result;
  const reasonCode = { available: 'update_available', current: 'up_to_date', ahead: 'local_ahead', diverged: 'diverged', unknown: 'version_unknown' }[availability];
  return { ...result, state: availability, reasonCode, message: updateMessages[reasonCode] || '', canReview: availability === 'available' };
}
const crcTable = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(data) { let crc = 0xffffffff; for (const byte of data) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; }

// Public Registry ZIPs are parsed before anything is written. No executable
// archive helper or package code runs while an installation is reviewed.
export function inspectRegistryArchive(data) {
  if (!Buffer.isBuffer(data) || data.length < 22 || data.length > 128 * 1024 ** 2) throw fail(413, 'Registry archive size is unsupported (maximum 128 MiB compressed).');
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 65557); i--) if (data.readUInt32LE(i) === 0x06054b50 && i + 22 + data.readUInt16LE(i + 20) === data.length) { end = i; break; }
  if (end < 0 || data.readUInt16LE(end + 4) || data.readUInt16LE(end + 6)) throw fail(400, 'Invalid or split Registry ZIP archive.');
  const count = data.readUInt16LE(end + 10), size = data.readUInt32LE(end + 12), start = data.readUInt32LE(end + 16);
  if (count !== data.readUInt16LE(end + 8) || !count || count > 20000 || start + size > end) throw fail(400, 'Registry ZIP directory is invalid or too large.');
  const files = [], seen = new Set(); let offset = start, totalBytes = 0;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || data.readUInt32LE(offset) !== 0x02014b50) throw fail(400, 'Registry ZIP directory is corrupt.');
    const flags = data.readUInt16LE(offset + 8), method = data.readUInt16LE(offset + 10), crc = data.readUInt32LE(offset + 16), packed = data.readUInt32LE(offset + 20), unpacked = data.readUInt32LE(offset + 24), nameLength = data.readUInt16LE(offset + 28), extra = data.readUInt16LE(offset + 30), comment = data.readUInt16LE(offset + 32), mode = data.readUInt32LE(offset + 38) >>> 16, local = data.readUInt32LE(offset + 42);
    if (offset + 46 + nameLength + extra + comment > start + size || flags & 1 || ![0, 8].includes(method) || (mode & 0xf000) === 0xa000) throw fail(400, 'Encrypted, linked or unsupported Registry ZIP entries cannot be installed.');
    const name = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extra + comment;
    const parts = name.replace(/\/$/, '').split('/');
    if (!name || name.length > 1024 || /[\\:\x00-\x1f]/.test(name) || parts.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)) || parts.some(part => ['.git', '.awiw-registry.json'].includes(part.toLowerCase()))) throw fail(400, 'Registry archive contains an unsafe path.');
    const key = parts.join('/').toLowerCase(); if (seen.has(key)) throw fail(400, 'Registry archive contains duplicate paths.'); seen.add(key);
    if (name.endsWith('/')) continue;
    totalBytes += unpacked; if (totalBytes > 512 * 1024 ** 2 || unpacked > 128 * 1024 ** 2) throw fail(413, 'Registry archive expands beyond the supported package size.');
    if (local + 30 > start || data.readUInt32LE(local) !== 0x04034b50 || data.readUInt16LE(local + 8) !== method) throw fail(400, 'Registry ZIP local header is invalid.');
    const localNameLength = data.readUInt16LE(local + 26), localExtra = data.readUInt16LE(local + 28), body = local + 30 + localNameLength + localExtra;
    if (data.subarray(local + 30, local + 30 + localNameLength).toString('utf8') !== name || body + packed > start) throw fail(400, 'Registry ZIP entry bounds are invalid.');
    const compressed = data.subarray(body, body + packed), value = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: Math.max(1, unpacked) });
    if (value.length !== unpacked || crc32(value) !== crc) throw fail(400, 'Registry ZIP entry integrity verification failed.');
    files.push({ path: name, data: value });
  }
  if (offset !== start + size || !files.length) throw fail(400, 'Registry ZIP directory did not match its contents.');
  // A file cannot also be a parent directory, including case-folded Windows paths.
  const names = new Set(files.map(file => file.path.toLowerCase()));
  for (const file of files) { const p = file.path.toLowerCase().split('/'); p.pop(); while (p.length) { if (names.has(p.join('/'))) throw fail(400, 'Registry ZIP paths collide.'); p.pop(); } }
  if (!files.some(file => file.path === '__init__.py')) throw fail(400, 'The Registry archive has no root __init__.py; nested or non-node archives need separate review.');
  return { files, totalBytes, sha256: digest(data) };
}

export function createComfyManagerOperations({ git, repoInfo, repositoryUrl, rootFor, pythonFor, packagePath, fingerprint, treeSize, recoveryBaseFor = env => join(env.root, 'awiw-backups'), fetchImpl = fetch, unmet = unmetParts, runCommand, append, persist, initialChecks = [], inspectPackages = async python => { const result = await promisify(execFile)(python, ['-I', '-m', 'pip', '--isolated', 'list', '--format=json', '--disable-pip-version-check'], { shell: false, windowsHide: true, timeout: 30000, maxBuffer: 5 * 1024 ** 2 }); return JSON.parse(result.stdout); } }) {
  const checks = new Map(initialChecks.filter(record => typeof record?.environmentId === 'string' && typeof record.environmentSnapshot === 'string'
    && Number.isFinite(Date.parse(record.result?.checkedAt)) && Array.isArray(record.result?.rows) && record.result.rows.length <= 513)
    .map(record => [record.environmentId, structuredClone(record)]));
  const environmentSnapshot = env => JSON.stringify([env.root, env.python, env.url]);
  async function verifyRoot(env, plan) {
    if (await rootFor(env) !== plan.root || await sourceIdentity(plan.root) !== plan.rootIdentity) throw fail(409, 'The installation folder changed after review. Review again.');
  }
  async function verifySource(env, plan, target) {
    await verifyRoot(env, plan);
    const current = target.path === plan.root ? plan.root : await packagePath(plan.root, target.id);
    if (current !== target.path || await realpath(current) !== target.path || await sourceIdentity(current) !== target.pathIdentity) throw fail(409, `${target.name} changed after review. Review again.`);
  }
  async function verifyEnvironmentDirectories(plan) {
    await verifyContainedUnlinkedPath(plan.root, plan.venv);
    await verifyContainedUnlinkedPath(plan.venv, dirname(plan.python));
  }
  async function download(url, limit = 5 * 1024 ** 2) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash || parsed.port && parsed.port !== '443' || !['api.github.com', 'api.comfy.org', 'cdn.comfy.org', 'storage.googleapis.com'].includes(parsed.hostname) && !parsed.hostname.endsWith('.comfy.org')) throw fail(400, 'The package source is not a supported official HTTPS endpoint.');
    const response = await fetchImpl(url, { redirect: 'error', headers: { Accept: 'application/json', 'User-Agent': 'AWIW-WEB' }, signal: AbortSignal.timeout(60000) })
      .catch(error => { throw error.name !== 'TimeoutError' && error.message !== 'fetch failed' ? error : Object.assign(fail(502, 'The download service could not be reached. Check the internet connection and try again.'), { cause: error }); });
    if (!response.ok) throw fail(502, `The remote service returned HTTP ${response.status}.`);
    if (Number(response.headers.get('content-length')) > limit) throw fail(413, 'The remote response is too large.');
    const chunks = []; let bytes = 0;
    for await (const chunk of response.body) { bytes += chunk.length; if (bytes > limit) { await response.body.cancel?.().catch(() => {}); throw fail(413, 'The remote response is too large.'); } chunks.push(Buffer.from(chunk)); }
    return Buffer.concat(chunks);
  }
  const json = async url => JSON.parse((await download(url)).toString('utf8'));
  async function registry(nodeId, version) {
    const prefix = `https://api.comfy.org/nodes/${apiId(nodeId)}`;
    if (version) { apiVersion(version); const [node, detail, included] = await Promise.all([json(prefix), json(`${prefix}/versions/${version}`), json(`${prefix}/versions/${version}/comfy-nodes?page=1&limit=100`).catch(() => null)]); return { node, version: detail, includedNodes: Array.isArray(included) ? included : included?.comfy_nodes || included?.nodes || [], includedNodesUnavailable: included === null }; }
    const [node, value] = await Promise.all([json(prefix), json(prefix + '/versions')]);
    return { node, versions: (Array.isArray(value) ? value : value.versions || []).filter(item => VERSION.test(item.version)).sort((a, b) => compare(b.version, a.version)).slice(0, 300) };
  }
  /** The newest official stable version. `kept` answers from the last good read of six hours, and after a failed one waits ten minutes. */
  let known = null;
  async function latestRelease({ kept = false } = {}) {
    if (kept && known && Date.now() < known.until) { if (known.error) throw known.error; return known.release; }
    try {
      const release = await json('https://api.github.com/repos/Comfy-Org/ComfyUI/releases/latest');
      if (release.draft || release.prerelease || !/^v?\d+\.\d+\.\d+$/.test(release.tag_name || '')) throw fail(502, 'The official stable release response is invalid.');
      known = { release, until: Date.now() + 6 * 60 * 60_000 };
      return release;
    } catch (error) { known = { error, until: Date.now() + 10 * 60_000 }; throw error; }
  }
  const coreVersion = async root => { try { return (await readFile(join(root, 'comfyui_version.py'), 'utf8')).match(/__version__\s*=\s*['"]([^'"]+)/)?.[1] || null; } catch { return null; /* Git-only installation. */ } };
  /** Only the core's version against the official one: no folders, packages or Git are read. `fresh` asks again now. */
  async function release(env, { fresh = false } = {}) {
    const installed = env.root ? await coreVersion(await rootFor(env)) : null;
    if (!installed || !VERSION.test(installed)) return { installed, latest: null, available: false };
    // The version put in here is known without the release list too.
    const newest = await latestRelease({ kept: !fresh }).catch(error => { throw Object.assign(error, { installed }); }), latest = newest.tag_name.replace(/^v/, '');
    return { installed, latest, available: compare(latest, installed) > 0, url: newest.html_url || null };
  }
  /** When the commit a pack stands at was made (kept per commit). */
  const commitDates = new Map();
  async function committedAt(path, head) {
    const key = `${path}\0${head}`; if (!commitDates.has(key)) commitDates.set(key, await git(path, ['log', '-1', '--format=%cI']).catch(() => null));
    return commitDates.get(key);
  }
  /** Git, or the Registry version this app or ComfyUI-Manager (`.tracking`) put here, and the maker's own words about the pack. */
  async function installedSource(target, information) {
    const read = name => readFile(join(target, name), 'utf8').catch(() => '');
    const project = projectFacts((await read('pyproject.toml')).slice(0, 256 * 1024)), git = information ? information.git : (await repoInfo(target)).git;
    let receipt = null; try { receipt = JSON.parse(await read('.awiw-registry.json')); } catch { /* Not installed by AWIW. */ }
    const tracked = (await read('.tracking')).split(/\r?\n/).filter(Boolean);
    if (!ID.test(receipt?.nodeId || '')) receipt = tracked.length && ID.test(project.id) && VERSION.test(project.version) ? { nodeId: project.id, version: project.version } : null;
    if (receipt) receipt = { ...receipt, files: Array.isArray(receipt.files) ? receipt.files.filter(file => typeof file === 'string') : tracked, tracking: tracked.length > 0 };
    return { git, receipt, project: project.id || project.description ? project : null };
  }
  async function inventory(env) {
    const root = await rootFor(env), base = join(root, 'custom_nodes'), nodes = [];
    for (const prefix of ['', '.disabled/']) {
      const folder = join(base, prefix); if ((await lstat(folder).catch(() => null))?.isSymbolicLink()) continue;
      const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
      for (const e of entries) {
        if (nodes.length >= 512) break;
        if (e.name.startsWith('.') || e.name === '__pycache__' || !e.isDirectory() && !e.isSymbolicLink() && !/\.py(?:\.disabled)?$/i.test(e.name)) continue;
        const target = join(folder, e.name), disabled = Boolean(prefix) || e.name.endsWith('.disabled'), id = prefix + e.name, name = e.name.replace(/\.disabled$/, '');
        const information = e.isDirectory() && !e.isSymbolicLink() ? await repoInfo(target) : { git: false };
        const dependencies = [];
        if (!e.isSymbolicLink() && e.isDirectory()) for (const file of ['requirements.txt', 'pyproject.toml', 'setup.py', 'install.py']) if (await exists(join(target, file))) dependencies.push(file);
        const whole = e.isDirectory() && !e.isSymbolicLink(), { receipt, project } = whole ? await installedSource(target, information) : { receipt: null, project: null };
        const version = e.isDirectory() && !e.isSymbolicLink() ? await readComfyNodeVersion({ root: target, git: information.git ? git : null, head: information.head, receipt }) : { version: null, versionSource: null };
        nodes.push({ id, name, path: target, disabled, location: prefix ? 'disabled-folder' : disabled ? 'disabled-suffix' : 'active', linked: e.isSymbolicLink(), ...information, sourceKind: receipt && !information.git ? 'registry' : information.git ? 'git' : 'local', ...version, registryId: receipt?.nodeId || null, project, committedAt: information.git && information.head ? await committedAt(target, information.head) : null, dependencies, capabilities: { canEnable: disabled && !e.isSymbolicLink(), canDisable: !disabled && !e.isSymbolicLink(), canRemove: !e.isSymbolicLink(), canUpdate: information.git && !hasTrackedChanges(information) && !e.isSymbolicLink(), canChooseVersion: !e.isSymbolicLink() && Boolean(information.git ? !hasTrackedChanges(information) && information.branch : receipt) } });
      }
    }
    const duplicates = new Set(nodes.filter((node, i) => nodes.some((other, j) => i !== j && other.name.toLowerCase() === node.name.toLowerCase())).map(node => node.name.toLowerCase()));
    for (const node of nodes) { node.conflict = duplicates.has(node.name.toLowerCase()); if (node.conflict) node.capabilities.canEnable = false; }
    nodes.sort((a, b) => a.name.localeCompare(b.name));
    const version = await coreVersion(root);
    const components = [];
    for (const node of nodes) if (/manager|sageattention/i.test(node.name)) components.push({ name: node.name, version: node.version || node.head?.slice(0, 12) || null, status: node.disabled ? 'disabled' : 'installed', updateMode: node.git ? 'node-update' : 'inspect' });
    // Read distribution directory names without importing packages or starting
    // ComfyUI; a broken Python executable must not block the cached inventory.
    const pythonHome = env.python ? /^(?:scripts|bin)$/i.test(basename(dirname(env.python))) ? dirname(dirname(env.python)) : dirname(env.python) : join(root, 'venv');
    const libraryRoots = [join(pythonHome, 'Lib', 'site-packages')];
    for (const entry of (await readdir(join(pythonHome, 'lib'), { withFileTypes: true }).catch(() => [])).slice(0, 30)) if (entry.isDirectory() && /^python\d+\.\d+$/.test(entry.name)) libraryRoots.push(join(pythonHome, 'lib', entry.name, 'site-packages'));
    for (const site of libraryRoots) for (const name of await readdir(site).catch(() => [])) {
      const match = name.match(/^(torch|torchvision|torchaudio|sageattention|comfyui_manager|comfyui_frontend_package)-(.+)\.dist-info$/i);
      if (match) components.push({ name: match[1], version: match[2], status: 'installed', updateMode: ['torch', 'torchvision', 'torchaudio'].includes(match[1].toLowerCase()) ? 'preserved-runtime' : 'requirements', path: site });
    }
    const core = { id: 'core', name: 'ComfyUI', path: root, version, ...await repoInfo(root) }, record = checks.get(env.id);
    const cached = record?.environmentSnapshot === environmentSnapshot(env) ? record.result : null;
    // Refresh local blockers against the current checkout without repeating remote
    // requests. The remote comparison keeps its original checkedAt timestamp.
    const check = cached ? { ...cached, rows: cached.rows.filter(row => row.id === 'core' || nodes.some(node => node.id === row.id)).map(row => projectUpdateRow(row, row.id === 'core' ? core : nodes.find(node => node.id === row.id), row.id === 'core')) } : null;
    return { root, customNodesPath: base, core, nodes, components, truncated: nodes.length >= 512, check };
  }
  async function check(env) {
    const data = await inventory(env), rows = [];
    async function coreCheck() {
      try {
        const release = await latestRelease();
        const current = data.core.version, latest = release.tag_name.replace(/^v/, '');
        const row = { id: 'core', name: 'ComfyUI', installed: current || data.core.head?.slice(0, 12) || null, localHead: data.core.head, latest, latestVersion: latest, latestRevision: null, releaseTag: release.tag_name, releaseUrl: release.html_url, availability: current && VERSION.test(current) ? compare(latest, current) > 0 ? 'available' : compare(latest, current) === 0 ? 'current' : 'ahead' : 'unknown' };
        return projectUpdateRow(row, data.core, true);
      } catch (error) { return projectUpdateRow({ id: 'core', name: 'ComfyUI', installed: data.core.version || null, availability: 'unknown', state: 'failed', reasonCode: 'check_failed', message: error.message }, data.core, true); }
    }
    rows.push(await coreCheck());
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(4, data.nodes.length) }, async () => {
      while (cursor < data.nodes.length) {
        const node = data.nodes[cursor++], row = { id: node.id, name: node.name, installed: node.version || node.head?.slice(0, 12) || null, localHead: node.head, latestVersion: null, latestRevision: null, availability: 'unknown' };
        try {
          if (node.registryId && !node.git) {
            const latest = (await json(`https://api.comfy.org/nodes/${apiId(node.registryId)}`)).latest_version, version = latest?.version;
            Object.assign(row, { via: 'registry' }, VERSION.test(version || '') && VERSION.test(node.version || '') ? { latest: version, latestVersion: version, latestAt: latest.createdAt || null, notes: String(latest.changelog || '').trim().slice(0, 1200), availability: compare(version, node.version) > 0 ? 'available' : compare(version, node.version) === 0 ? 'current' : 'ahead' } : {});
          } else if (!sourceReason(node, false)) {
            repositoryUrl(node.remote);
            const branch = await git(node.path, ['rev-parse', '--abbrev-ref', '@{upstream}']).catch(() => '');
            if (!branch.startsWith('origin/')) Object.assign(row, { state: 'excluded', reasonCode: 'not_tracking_origin', message: updateMessages.not_tracking_origin });
            else {
              // A different hash alone does not prove an update: fetch objects
              // without touching the checkout, then compare both histories.
              await git(node.path, ['fetch', '--no-tags', 'origin', 'refs/heads/' + branch.slice(7)], 90000);
              const commit = await git(node.path, ['rev-parse', 'FETCH_HEAD']);
              if (!/^[a-f0-9]{40}$/.test(commit)) throw fail(502, 'The tracked remote revision could not be read.');
              const counts = (await git(node.path, ['rev-list', '--left-right', '--count', `${node.head}...${commit}`])).match(/^(\d+)\s+(\d+)$/);
              if (!counts) throw fail(502, 'The local and remote histories could not be compared.');
              const ahead = Number(counts[1]), behind = Number(counts[2]);
              const version = await readComfyNodeVersion({ root: node.path, git, revision: commit });
              Object.assign(row, { availability: ahead && behind ? 'diverged' : ahead ? 'ahead' : behind ? 'available' : 'current', latest: version.version || commit.slice(0, 12), latestVersion: version.version, latestRevision: commit, latestVersionSource: version.versionSource, commit, ahead, behind });
              if (behind) { const log = await git(node.path, ['log', '-12', '--format=%cI%x09%s', `${node.head}..${commit}`]).catch(() => ''); Object.assign(row, { latestAt: log.split('\t')[0] || null, notes: log.split('\n').map(line => line.split('\t').slice(1).join(' ')).filter(line => line && !/^merge\b/i.test(line)).join('\n').slice(0, 1200) }); }
            }
          }
        } catch (error) { Object.assign(row, { state: 'failed', reasonCode: 'check_failed', message: error.message }); }
        rows.push(projectUpdateRow(row, node, false));
      }
    }));
    const result = { checkedAt: new Date().toISOString(), rows: rows.sort((a, b) => a.id === 'core' ? -1 : b.id === 'core' ? 1 : a.name.localeCompare(b.name)) };
    checks.set(env.id, { environmentId: env.id, environmentSnapshot: environmentSnapshot(env), result: structuredClone(result) }); return result;
  }
  async function environment(plan, env) {
    plan.python = await pythonFor(env, plan.root); plan.venv = dirname(dirname(plan.python));
    if (!inside(plan.root, plan.venv) || !await exists(join(plan.venv, 'pyvenv.cfg'))) throw fail(409, 'This operation changes Python dependencies and needs a dedicated virtual environment inside ComfyUI with pyvenv.cfg. Embedded/shared Python environments are not modified.');
    await verifyEnvironmentDirectories(plan);
    plan.venv = await realpath(plan.venv); if (!inside(plan.root, plan.venv)) throw fail(409, 'The Python environment is outside this installation.');
    plan.venvProof = await fingerprint(plan.venv); const size = await treeSize(plan.venv); plan.venvDigest = size.digest; plan.backupBytes = size.bytes; plan.backupFiles = size.files;
    const packages = await inspectPackages(plan.python);
    if (!Array.isArray(packages)) throw fail(409, 'Installed Python package versions could not be inspected.');
    plan.preservedPackages = packages.filter(item => ['torch', 'torchvision', 'torchaudio'].includes(String(item.name).toLowerCase())).map(item => { if (!/^[a-zA-Z0-9.+_-]+$/.test(item.version || '')) throw fail(409, 'An installed runtime package has an unsupported version identifier.'); return { name: item.name.toLowerCase(), version: item.version }; });
    if (plan.preservedPackages.length) plan.warnings.push('Preserves installed runtime packages: ' + plan.preservedPackages.map(item => `${item.name} ${item.version}`).join(', ') + '.');
    plan.warnings.push(`Creates a Python recovery copy (${(size.bytes / 1024 ** 3).toFixed(2)} GiB). Reviewed package installation may execute build code. Failed changes restore the previous environment.`);
  }
  /** The lines of these requirement files (and names) this Python does not meet; null when it could not be asked. */
  const lackingParts = async (env, plan, texts, names = []) => { const python = await pythonFor(env, plan.root).catch(() => null); return python ? unmet(python, [...names, ...texts.flatMap(text => text.split(/\r?\n/))]) : null; };
  async function targetRequirements(target, commit) {
    const files = (await git(target, ['ls-tree', '-r', '-z', '--name-only', commit])).split('\0').filter(Boolean), requirements = [];
    for (const name of ['requirements.txt', 'manager_requirements.txt']) if (files.includes(name)) requirements.push(name);
    const manifests = files.filter(file => /(^|\/)(?:requirements[^/]*\.txt|pyproject\.toml|setup\.cfg|setup\.py|install\.py)$/.test(file));
    const dependencyFiles = await requirementEvidence(requirements, async file => { if (!files.includes(file)) throw fail(409, `Included requirements file is missing: ${file}`); return git(target, ['show', `${commit}:${file}`]); });
    return { requirements, manifests, dependencyFiles };
  }
  async function requirementEvidence(initial, reader) {
    const files = [], visited = new Set();
    async function walk(file) {
      if (visited.has(file)) return; visited.add(file); if (visited.size > 32) throw fail(413, 'Too many included requirements files.');
      const text = await reader(file); if (text.length > 256000) throw fail(413, 'Requirements file exceeds 256 KB.'); files.push({ path: file, text });
      for (const line of text.split(/\r?\n/)) { const match = line.trim().match(/^(?:-r\s*|--requirement(?:=|\s+)|-c\s*|--constraint(?:=|\s+))(.+)$/); if (!match) continue; const value = match[1].trim().replace(/^['"]|['"]$/g, ''), destination = posix.normalize(posix.join(posix.dirname(file), value)); if (/[:\\]/.test(value) || posix.isAbsolute(value) || destination === '..' || destination.startsWith('../')) throw fail(409, 'Included requirements must stay inside the reviewed package.'); await walk(destination); }
    }
    for (const file of initial) await walk(file); return files;
  }
  async function review(env, body, plan) {
    const finalizeCommands = () => {
      plan.recoveryBase ||= recoveryBaseFor({ ...env, root: plan.root });
      plan.commands = plan.commands.map(command => command[1] === '-m' && command[2] === 'pip' && command[3] === 'install' ? [command[0], '-I', '-m', 'pip', '--isolated', 'install', '--constraint', join(plan.recoveryBase, 'management', plan.id, 'runtime-constraints.txt'), ...command.slice(4)] : command);
      if (plan.requiresEnvironment) {
        const check = [plan.python, '-I', '-m', 'pip', '--isolated', 'check'];
        plan.commands.unshift(check); plan.commands.push([...check]);
        plan.warnings.push('Compares dependencies immediately before and after changes. Existing conflicts remain warnings; new or changed conflicts trigger recovery. An incomplete check stops the operation.');
      }
    };
    if (plan.kind === 'node-version' && !(await installedSource(await packagePath(plan.root, body.name))).git) return reviewRegistryVersion(env, body, plan, finalizeCommands);
    if (['core-update', 'nodes-update', 'git-update', 'node-version'].includes(plan.kind)) {
      plan.rootIdentity = await sourceIdentity(plan.root);
      plan.targets = [];
      const core = plan.kind === 'core-update' || plan.kind === 'git-update' && !body.name;
      if (plan.kind === 'nodes-update' && !Array.isArray(body.names)) throw fail(400, 'Select update packages as a list.');
      const names = core ? [''] : ['git-update', 'node-version'].includes(plan.kind) ? [body.name] : [...new Set(body.names || [])];
      if (!Array.isArray(names) || !names.length || names.length > 128) throw fail(400, 'Select between 1 and 128 update targets.');
      for (const name of names) {
        const target = name ? await packagePath(plan.root, name) : plan.root, info = await repoInfo(target);
        const pathIdentity = await sourceIdentity(target);
        if (await realpath(target) !== target || name && !inside(plan.root, target)) throw fail(409, 'The custom-node package is outside the reviewed installation.');
        if (!info.git || hasTrackedChanges(info) || !core && !info.branch) throw fail(409, 'Updates require a Git checkout without tracked source changes. Local changes are preserved.');
        const remote = repositoryUrl(info.remote); let commit, releaseTag = null;
        if (core) {
          if (!/^https:\/\/github\.com\/(?:Comfy-Org|comfyanonymous)\/ComfyUI(?:\.git)?\/?$/i.test(remote)) throw fail(409, 'Stable Core updates require the official ComfyUI repository.');
          const release = await json('https://api.github.com/repos/Comfy-Org/ComfyUI/releases/latest'); releaseTag = release.tag_name;
          if (release.draft || release.prerelease || !/^v?\d+\.\d+\.\d+$/.test(releaseTag || '')) throw fail(502, 'The official stable release could not be verified.');
          await git(target, ['fetch', '--no-tags', 'origin', 'refs/tags/' + releaseTag], 90000); commit = await git(target, ['rev-parse', 'FETCH_HEAD^{commit}']);
        } else if (plan.kind === 'node-version') {
          commit = String(body.revision || ''); if (!/^[a-f0-9]{40}$/.test(commit)) throw fail(400, 'Choose an exact revision of this package.');
          if (!await git(target, ['cat-file', '-e', commit + '^{commit}']).then(() => true, () => false)) await git(target, ['fetch', '--no-tags', 'origin', commit], 90000);
        } else { const upstream = await git(target, ['rev-parse', '--abbrev-ref', '@{upstream}']); if (!upstream.startsWith('origin/')) throw fail(409, 'This branch does not track origin.'); await git(target, ['fetch', '--no-tags', 'origin', 'refs/heads/' + upstream.slice(7)], 90000); commit = await git(target, ['rev-parse', 'FETCH_HEAD']); }
        // Setting a pack to the version it has puts in the Python parts it lacks.
        if (commit === info.head && plan.kind !== 'node-version') throw fail(409, `${name || 'ComfyUI'} is already up to date.`);
        if (plan.kind !== 'node-version') await git(target, ['merge-base', '--is-ancestor', info.head, commit]);
        await assertGitUpdatePathsSafe(git, target, info.head, commit);
        const changed = (await git(target, ['diff', '-z', '--name-only', info.head, commit])).split('\0').filter(Boolean), metadata = await targetRequirements(target, commit);
        const runInstallScript = body.runInstallScript === true && metadata.manifests.includes('install.py');
        let packaging = !metadata.requirements.length && (metadata.manifests.includes('pyproject.toml') || metadata.manifests.includes('setup.py'));
        // A pack whose parts are all there already changes no Python: nothing to install, and nothing to keep a copy of.
        if (!core && (metadata.requirements.length || packaging)) {
          const project = packaging && metadata.manifests.includes('pyproject.toml') ? projectParts(await git(target, ['show', `${commit}:pyproject.toml`]).catch(() => '')) : [];
          if ((await lackingParts(env, plan, metadata.dependencyFiles.map(file => file.text), project))?.length === 0) { metadata.requirements = []; packaging = false; }
        }
        const installed = core ? { version: parseComfyNodeVersion('version.py', await git(target, ['show', `${info.head}:comfyui_version.py`]).catch(() => '')), versionSource: 'comfyui_version.py' } : await readComfyNodeVersion({ root: target, git, revision: info.head });
        const latest = core ? { version: releaseTag.replace(/^v/, ''), versionSource: 'official-release' } : await readComfyNodeVersion({ root: target, git, revision: commit });
        plan.targets.push({ id: name || 'core', name: name || 'ComfyUI', path: target, pathIdentity, head: info.head, branch: info.branch, commit, releaseTag, installedVersion: installed.version, latestVersion: latest.version, installedRevision: info.head, latestRevision: commit, installedVersionSource: installed.versionSource, latestVersionSource: latest.versionSource, changed, ...metadata, runInstallScript, packaging });
      }
      plan.requiresEnvironment = plan.targets.some(item => item.requirements.length || item.packaging || item.runInstallScript);
      if (plan.requiresEnvironment) await environment(plan, env);
      for (const item of plan.targets) { plan.commands.push(plan.kind === 'node-version' ? ['git', 'reset', '--keep', item.commit] : ['git', 'merge', '--ff-only', '--no-overwrite-ignore', item.commit]); for (const file of item.requirements) plan.commands.push([plan.python, '-m', 'pip', 'install', '-r', join(item.path, file)]); if (item.packaging) plan.commands.push([plan.python, '-m', 'pip', 'install', item.path]); if (item.runInstallScript) plan.commands.push([plan.python, join(item.path, 'install.py')]); if (item.manifests.includes('install.py') && !item.runInstallScript) plan.warnings.push(`${item.name}: install.py is present and will not run unless selected before review.`); }
      plan.description = core ? `Update ComfyUI to official stable ${plan.targets[0].releaseTag}` : plan.kind === 'node-version' ? `Set ${plan.targets[0].name} to ${plan.targets[0].latestVersion || plan.targets[0].commit.slice(0, 12)}` : `Update ${plan.targets.length} selected custom-node package(s)`;
      plan.warnings.push('Preserves local changes, creates source recovery references, verifies dependencies and restores all changed targets if an operation fails. Models and outputs are preserved.');
      finalizeCommands();
      return true;
    }
    if (plan.kind === 'core-restore') return reviewCoreRestore(env, plan);
    if (plan.kind !== 'node-registry-install') return false;
    plan.rootIdentity = await sourceIdentity(plan.root);
    const name = body.name || body.nodeId; if (!ID.test(name) || /\.disabled$/i.test(name)) throw fail(400, 'Choose a valid package folder name without the disabled suffix.');
    const base = await installBase(plan.root);
    Object.assign(plan, { name, installBase: base, installBaseProof: await directoryIdentity(base), destination: join(base, name) });
    await assertInstallAvailable(base, name);
    await readRegistryVersion(env, body.nodeId, body.version, body, plan);
    plan.description = `Install ${plan.nodeId} ${plan.version} from the Registry`; finalizeCommands(); return true;
  }
  /** The version the last finished core change replaced, with the Python environment kept from it. */
  async function reviewCoreRestore(env, plan) {
    const root = plan.root, kept = plan.previous?.sourceRecovery?.[0], info = await repoInfo(root);
    if (!kept || kept.path !== root || !/^[a-f0-9]{40}$/.test(kept.originalHead || '')) throw fail(409, 'No earlier ComfyUI version is kept here.');
    if (!info.git || hasTrackedChanges(info)) throw fail(409, 'Updates require a Git checkout without tracked source changes. Local changes are preserved.');
    if (info.head !== kept.targetHead) throw fail(409, 'ComfyUI was changed outside AWIW after that version was kept.');
    plan.rootIdentity = await sourceIdentity(root);
    await assertGitUpdatePathsSafe(git, root, info.head, kept.originalHead);
    if (plan.previous.environmentBackup) {
      plan.keptEnvironment = plan.previous.environmentBackup;
      await verifyContainedUnlinkedPath(plan.recoveryBase, plan.keptEnvironment);
      if (!await exists(join(plan.keptEnvironment, 'pyvenv.cfg'))) throw fail(409, 'No earlier ComfyUI version is kept here.');
      plan.python = await pythonFor(env, root); plan.venv = await realpath(dirname(dirname(plan.python)));
      await verifyEnvironmentDirectories(plan);
    }
    const version = async revision => parseComfyNodeVersion('version.py', await git(root, ['show', `${revision}:comfyui_version.py`]).catch(() => ''));
    plan.targets = [{ id: 'core', name: 'ComfyUI', path: root, pathIdentity: await sourceIdentity(root), head: info.head, branch: info.branch, commit: kept.originalHead, installedVersion: await version(info.head), latestVersion: await version(kept.originalHead),
      changed: [], requirements: [], dependencyFiles: [], manifests: [], runInstallScript: false, packaging: false }];
    plan.commands = [['git', 'reset', '--keep', kept.originalHead]];
    plan.description = `Go back to ComfyUI ${plan.targets[0].latestVersion || kept.originalHead.slice(0, 12)}`;
    plan.warnings.push('Puts the kept source and Python environment back and keeps the ones in use now in their place. Models and outputs are preserved.');
    return true;
  }
  /** Changes places: what is in use now is kept where the earlier version was, so the same action goes forward again. */
  async function restoreCore(env, plan, job) {
    const item = plan.targets[0], base = plan.recoveryBase, holder = plan.previous.backup, kept = plan.keptEnvironment, aside = join(holder, 'replaced'), guard = () => verifyRoot(env, plan);
    const move = (from, to) => moveRecoveryTree({ sourceRoot: from === plan.venv ? plan.root : base, source: from, destinationRoot: to === plan.venv ? plan.root : base, destination: to, guard });
    await verifySource(env, plan, item);
    await verifyContainedUnlinkedPath(base, holder);
    const now = await repoInfo(item.path);
    if (hasTrackedChanges(now) || now.head !== item.head || now.branch !== item.branch) throw fail(409, 'ComfyUI changed after review.');
    if (kept && (!await exists(kept) || await exists(aside))) throw fail(409, 'The kept version changed after review.');
    const backupRef = `awiw-backup/${plan.id}/0`; await git(item.path, ['branch', backupRef, item.head]);
    Object.assign(job, { backup: holder, recovery: 'preparing', stage: 'restoring-version', canCancel: false, sourceRecovery: [{ path: item.path, originalHead: item.head, targetHead: item.commit, branch: item.branch, backupRef }], ...(kept ? { environmentBackup: kept } : {}) });
    await persist();
    const back = [];
    try {
      if (kept) {
        await move(plan.venv, aside); back.push(() => move(aside, plan.venv));
        await move(kept, plan.venv); back.push(() => move(plan.venv, kept));
      }
      await git(item.path, ['reset', '--keep', item.commit]); back.push(() => git(item.path, ['reset', '--keep', item.head]));
      if ((await repoInfo(item.path)).head !== item.commit) throw fail(409, 'The restored source revision could not be verified.');
      if (kept) await move(aside, kept);
      await writeFile(join(holder, 'recovery.json'), JSON.stringify({ sourceRecovery: job.sourceRecovery, pythonEnvironment: plan.venv || null, environmentBackup: kept || null }, null, 2)).catch(() => {});
    } catch (error) {
      const errors = [];
      for (const undo of back.reverse()) try { await undo(); } catch (failure) { errors.push(failure.message); }
      job.recovery = errors.length ? 'blocked' : 'restored';
      if (errors.length) error.message += ' Recovery needs attention: ' + errors.join('; ');
      throw error;
    }
    append(job, `ComfyUI: ${item.head} → ${item.commit}\nRecovery reference: ${backupRef}\n`);
    job.recovery = 'retained'; delete job.stage; checks.delete(env.id);
  }
  /** One published version: its archive as reviewed, and what it asks of Python beyond what is there. */
  async function readRegistryVersion(env, nodeId, version, body, plan) {
    apiId(nodeId); apiVersion(version);
    const detail = await json(`https://api.comfy.org/nodes/${nodeId}/install?version=${version}`);
    if (detail.node_id !== nodeId || detail.version !== version || detail.status !== 'NodeVersionStatusActive' || detail.deprecated === true) throw fail(409, 'The selected Registry version is unavailable, inactive or deprecated.');
    const archive = await download(detail.downloadUrl, 128 * 1024 ** 2), inspected = inspectRegistryArchive(archive);
    let dependencies = detail.dependencies || []; if (!Array.isArray(dependencies) || dependencies.length > 1000 || dependencies.some(value => typeof value !== 'string' || !value.trim() || value.length > 4000 || /[\0\r\n]/.test(value) || value.startsWith('-'))) throw fail(502, 'Registry dependency declarations are invalid.');
    const manifests = inspected.files.filter(file => ['requirements.txt', 'pyproject.toml', 'setup.py', 'install.py'].includes(file.path)).map(file => file.path);
    const dependencyFiles = await requirementEvidence(manifests.includes('requirements.txt') ? ['requirements.txt'] : [], async name => { const entry = inspected.files.find(file => file.path === name); if (!entry) throw fail(409, `Included requirements file is missing: ${name}`); return entry.data.toString('utf8'); });
    const project = manifests.includes('pyproject.toml') && !dependencyFiles.length ? projectParts(inspected.files.find(file => file.path === 'pyproject.toml').data.toString('utf8')) : [];
    const lacking = await lackingParts(env, plan, dependencyFiles.map(file => file.text), [...dependencies, ...project]), settled = lacking?.length === 0;
    if (settled) dependencies = [];
    Object.assign(plan, { nodeId, version, settled, archiveUrl: detail.downloadUrl, archiveSha256: inspected.sha256, archiveBytes: archive.length, unpackedBytes: inspected.totalBytes, archivePaths: inspected.files.map(file => file.path), dependencies, dependencyFiles, manifests, runInstallScript: body.runInstallScript === true && manifests.includes('install.py') });
    plan.requiresEnvironment = !settled && (dependencies.length > 0 || manifests.some(file => ['requirements.txt', 'pyproject.toml', 'setup.py'].includes(file))) || plan.runInstallScript;
    if (plan.requiresEnvironment) await environment(plan, env);
    if (dependencies.length) plan.commands.push([plan.python, '-m', 'pip', 'install', ...dependencies]);
    if (!settled && manifests.includes('requirements.txt')) plan.commands.push([plan.python, '-m', 'pip', 'install', '-r', 'reviewed package/requirements.txt']);
    else if (!settled && (manifests.includes('pyproject.toml') || manifests.includes('setup.py'))) plan.commands.push([plan.python, '-m', 'pip', 'install', 'reviewed package']);
    if (plan.runInstallScript) plan.commands.push([plan.python, 'reviewed package/install.py']);
    if (manifests.includes('install.py') && !plan.runInstallScript) plan.warnings.push('install.py is present and will not run. Select its execution before review if this package requires it.');
    plan.warnings.push('Downloads the exact published version again and verifies its reviewed SHA-256 before extracting it.');
  }
  /** An installed Registry pack set to another published version, in its own folder: only the files its versions brought are changed. */
  async function reviewRegistryVersion(env, body, plan, finalizeCommands) {
    const target = await packagePath(plan.root, body.name), source = await installedSource(target);
    if (!source.receipt) throw fail(409, 'Only packages from Git or the Comfy Registry can be set to another version.');
    plan.rootIdentity = await sourceIdentity(plan.root);
    Object.assign(plan, { name: body.name, target, replace: { path: target, id: body.name, name: body.name, pathIdentity: await sourceIdentity(target), files: source.receipt.files, tracking: source.receipt.tracking }, previousVersion: source.receipt.version });
    await readRegistryVersion(env, source.receipt.nodeId, body.version, body, plan);
    plan.description = `Set ${plan.nodeId} from ${plan.previousVersion} to ${plan.version}`; finalizeCommands(); return true;
  }
  /** The versions one installed pack can be set to: the Registry's, or the latest commits of its own branch. */
  async function versions(env, name) {
    const root = await rootFor(env), target = await packagePath(root, name), info = await repoInfo(target), { receipt } = await installedSource(target, info);
    if (!info.git) {
      if (!receipt) throw fail(409, 'Only packages from Git or the Comfy Registry can be set to another version.');
      const { versions } = await registry(receipt.nodeId);
      return { via: 'registry', current: receipt.version, items: versions.filter(item => item.status !== 'NodeVersionStatusBanned' && !item.deprecated).slice(0, 30).map(item => ({ version: item.version, at: item.createdAt || null, notes: String(item.changelog || '').trim().slice(0, 400) })) };
    }
    if (hasTrackedChanges(info) || !info.branch) throw fail(409, 'Updates require a Git checkout without tracked source changes. Local changes are preserved.');
    repositoryUrl(info.remote);
    const shallow = await git(target, ['rev-parse', '--is-shallow-repository']) === 'true', upstream = await git(target, ['rev-parse', '--abbrev-ref', '@{upstream}']).catch(() => '');
    await git(target, ['fetch', '--tags', ...(shallow ? ['--depth=60'] : []), 'origin', ...(upstream.startsWith('origin/') ? ['refs/heads/' + upstream.slice(7)] : [])], 90000);
    const rows = (await git(target, ['log', '-30', '--format=%H%x09%cI%x09%D%x09%s', 'FETCH_HEAD'])).split('\n').filter(Boolean).map(line => { const [revision, at, refs, ...title] = line.split('\t'); return { revision, at, version: /tag: ([^,]+)/.exec(refs)?.[1] || null, notes: title.join(' ').slice(0, 400) }; });
    return { via: 'git', current: info.head, items: rows };
  }
  async function recoverEnvironment(env, plan, job) {
    if (!job.environmentBackup || !job.environmentReady) return;
    await verifyRoot(env, plan);
    const failed = join(dirname(job.environmentBackup), 'failed-environment');
    const base = plan.recoveryBase || join(plan.root, 'awiw-backups');
    if (!inside(plan.root, plan.venv) || !inside(base, failed)) throw fail(409, 'Invalid environment recovery path.');
    await verifyContainedUnlinkedPath(plan.root, plan.venv);
    await verifyContainedUnlinkedPath(base, job.environmentBackup);
    await verifyContainedUnlinkedPath(base, failed, { allowMissing: true });
    if (await exists(failed)) throw fail(409, 'The failed-environment recovery destination is occupied.');
    await moveRecoveryTree({ sourceRoot: plan.root, source: plan.venv, destinationRoot: base, destination: failed, guard: () => verifyRoot(env, plan) });
    await verifyRoot(env, plan);
    await verifyContainedUnlinkedPath(base, job.environmentBackup);
    await verifyContainedUnlinkedPath(plan.root, plan.venv, { allowMissing: true });
    await moveRecoveryTree({ sourceRoot: base, source: job.environmentBackup, destinationRoot: plan.root, destination: plan.venv, guard: () => verifyRoot(env, plan) });
    job.environmentReady = false; job.recovery = 'restored'; append(job, 'Restored the dedicated Python environment.\n');
  }
  async function execute(env, plan, job) {
    await verifyRoot(env, plan);
    if (plan.kind === 'core-restore') return restoreCore(env, plan, job);
    if (plan.installBase) await verifyInstallBase(plan);
    if (plan.requiresEnvironment) await verifyEnvironmentDirectories(plan);
    const recoveryBase = plan.recoveryBase || recoveryBaseFor({ ...env, root: plan.root });
    plan.recoveryBase = recoveryBase;
    await ensureRecoveryDirectory(recoveryBase);
    const recoveryRoot = join(recoveryBase, 'management', plan.id);
    await verifyContainedUnlinkedPath(recoveryBase, recoveryRoot, { allowMissing: true });
    job.backup = recoveryRoot; job.recovery = 'preparing'; await mkdir(recoveryRoot, { recursive: true });
    await verifyContainedUnlinkedPath(recoveryBase, recoveryRoot);
    const changed = []; let environmentMutated = false;
    const checkCanceled = () => { if (job.cancelRequested) throw fail(409, 'The action was canceled.'); };
    const constraints = join(recoveryRoot, 'runtime-constraints.txt');
    const pip = async (args, cwd) => { await verifyRoot(env, plan); await verifyEnvironmentDirectories(plan); await verifyContainedUnlinkedPath(recoveryBase, recoveryRoot); environmentMutated = true; return runCommand(job, plan.python, ['-I', '-m', 'pip', '--isolated', 'install', '--constraint', constraints, ...args], cwd); };
    const verifyDependencies = async phase => { await verifyRoot(env, plan); await verifyEnvironmentDirectories(plan); return verifyComfyDependencies({ plan, job, phase, runCommand, append, persist }); };
    const verifyRuntime = async () => { if (!plan.requiresEnvironment || !plan.preservedPackages?.length) return; await verifyRoot(env, plan); await verifyEnvironmentDirectories(plan); const packages = await inspectPackages(plan.python); for (const preserved of plan.preservedPackages) if (!packages.some(item => item.name.toLowerCase() === preserved.name && item.version === preserved.version)) throw fail(409, `${preserved.name} changed unexpectedly; restoring the previous environment.`); };
    try {
      checkCanceled();
      if (plan.requiresEnvironment) {
        if (await fingerprint(plan.venv) !== plan.venvProof || (await treeSize(plan.venv)).digest !== plan.venvDigest) throw fail(409, 'The Python environment changed after review.');
        job.stage = 'backing-up-environment'; job.environmentBackup = join(recoveryRoot, 'environment'); await persist();
        await verifyRoot(env, plan); await verifyEnvironmentDirectories(plan); await verifyContainedUnlinkedPath(recoveryBase, recoveryRoot);
        await cp(plan.venv, job.environmentBackup, { recursive: true, dereference: false, preserveTimestamps: true, force: false, errorOnExist: true }); job.environmentReady = true; await persist();
        await verifyContainedUnlinkedPath(recoveryBase, recoveryRoot);
        await writeFile(constraints, (plan.preservedPackages || []).map(item => `${item.name}==${item.version}`).join('\n') + '\n');
      }
      if (plan.targets) {
        // Validate the complete batch before changing the first checkout.
        for (const item of plan.targets) { await verifySource(env, plan, item); const now = await repoInfo(item.path); if (hasTrackedChanges(now) || now.head !== item.head || now.branch !== item.branch) throw fail(409, `${item.name} changed after review.`); await assertGitUpdatePathsSafe(git, item.path, item.head, item.commit); }
        job.sourceRecovery = plan.targets.map((item, index) => ({ path: item.path, originalHead: item.head, targetHead: item.commit, branch: item.branch, backupRef: `awiw-backup/${plan.id}/${index}` }));
        await writeFile(join(recoveryRoot, 'recovery.json'), JSON.stringify({ sourceRecovery: job.sourceRecovery, pythonEnvironment: plan.venv || null, environmentBackup: job.environmentBackup || null }, null, 2)); await persist();
        if (plan.requiresEnvironment) await verifyDependencies('before');
        for (const [index, item] of plan.targets.entries()) {
          await verifySource(env, plan, item);
          const backupRef = `awiw-backup/${plan.id}/${index}`; await git(item.path, ['branch', backupRef, item.head]);
          checkCanceled(); job.stage = `updating-${index + 1}-of-${plan.targets.length}`; await persist();
          await verifySource(env, plan, item);
          const now = await repoInfo(item.path);
          if (hasTrackedChanges(now) || now.head !== item.head || now.branch !== item.branch) throw fail(409, `${item.name} changed after review.`);
          await assertGitUpdatePathsSafe(git, item.path, item.head, item.commit);
          await verifySource(env, plan, item);
          await git(item.path, plan.kind === 'node-version' ? ['reset', '--keep', item.commit] : ['merge', '--ff-only', '--no-overwrite-ignore', item.commit]); changed.push(item);
          await verifySource(env, plan, item);
          if ((await repoInfo(item.path)).head !== item.commit) throw fail(409, 'Updated source revision could not be verified.');
          for (const file of item.requirements) { await verifySource(env, plan, item); await pip(['-r', join(item.path, file)], item.path); }
          if (item.packaging) { await verifySource(env, plan, item); await pip([item.path], item.path); }
          if (item.runInstallScript) { await verifySource(env, plan, item); await verifyEnvironmentDirectories(plan); environmentMutated = true; await runCommand(job, plan.python, [join(item.path, 'install.py')], item.path); }
          append(job, `${item.name}: ${item.head} → ${item.commit}\nRecovery reference: ${backupRef}\n`);
        }
      } else {
        const value = await json(`https://api.comfy.org/nodes/${plan.nodeId}/install?version=${plan.version}`);
        if (value.node_id !== plan.nodeId || value.version !== plan.version || value.status !== 'NodeVersionStatusActive' || value.deprecated) throw fail(409, 'The Registry version changed after review.');
        const archive = inspectRegistryArchive(await download(value.downloadUrl, 128 * 1024 ** 2));
        if (archive.sha256 !== plan.archiveSha256) throw fail(409, 'The Registry archive changed after review.');
        checkCanceled();
        const staging = join(recoveryRoot, 'package'); await mkdir(staging);
        for (const file of archive.files) { const target = join(staging, file.path); if (!inside(staging, target)) throw fail(400, 'Invalid archive destination.'); await mkdir(dirname(target), { recursive: true }); await writeFile(target, file.data, { flag: 'wx' }); }
        if (plan.requiresEnvironment) await verifyDependencies('before');
        job.stage = 'installing-package'; await persist();
        if (plan.dependencies.length) await pip(plan.dependencies, staging);
        if (plan.settled) append(job, 'Every Python part it asks for is already installed.\n');
        else if (plan.manifests.includes('requirements.txt')) await pip(['-r', join(staging, 'requirements.txt')], staging);
        else if (plan.manifests.includes('pyproject.toml') || plan.manifests.includes('setup.py')) await pip([staging], staging);
        if (plan.runInstallScript) { await verifyRoot(env, plan); await verifyEnvironmentDirectories(plan); environmentMutated = true; await runCommand(job, plan.python, [join(staging, 'install.py')], staging); }
        if (plan.requiresEnvironment) await verifyDependencies('after');
        await verifyRuntime();
        await writeRegistryReceipt(staging, plan);
        checkCanceled();
        if (plan.replace) {
          await verifySource(env, plan, plan.replace);
          job.previousVersion = plan.previousVersion; job.version = plan.version;
          await moveListedFiles({ from: staging, to: plan.replace.path, keep: join(recoveryRoot, 'previous'), old: plan.replace.files, next: [...plan.archivePaths, '.awiw-registry.json', ...(plan.replace.tracking ? ['.tracking'] : [])] });
          append(job, `${plan.nodeId}: ${plan.previousVersion} → ${plan.version}\n`);
        } else {
          if (await exists(plan.destination)) throw fail(409, 'The destination appeared while installing.');
          await verifyRoot(env, plan); await verifyInstallBase(plan);
          await moveRecoveryTree({ sourceRoot: recoveryBase, source: staging, destinationRoot: plan.root, destination: plan.destination,
            guard: async () => { await verifyRoot(env, plan); if (await directoryIdentity(plan.installBase) !== plan.installBaseProof) throw fail(409, 'The package destination changed during publication.'); } });
          append(job, `Installed Registry package ${plan.nodeId} ${plan.version}.\n`);
        }
      }
      if (plan.targets && plan.requiresEnvironment) await verifyDependencies('after');
      if (plan.targets) await verifyRuntime();
      if (plan.targets) checkCanceled();
      job.recovery = 'retained'; delete job.stage; checks.delete(env.id);
    } catch (error) {
      job.stage = 'restoring';
      // Recording recovery must not prevent recovering files already changed.
      // Keep a storage failure separate from an actual source/Python failure.
      let storageError;
      try { await persist(); } catch (failure) { storageError = failure; }
      const errors = [];
      for (const item of changed.reverse()) {
        try { await verifySource(env, plan, item); const now = await repoInfo(item.path); if (now.head !== item.commit || hasTrackedChanges(now)) throw new Error('Source changed outside this operation; recovery reference retained.'); await assertGitUpdatePathsSafe(git, item.path, item.commit, item.head); await verifySource(env, plan, item); await git(item.path, ['reset', '--keep', item.head]); } catch (failure) { errors.push(`${item.name}: ${failure.message}`); }
      }
      try { if (environmentMutated) await recoverEnvironment(env, plan, job); } catch (failure) { errors.push(failure.message); }
      job.recovery = errors.length ? 'blocked' : changed.length || environmentMutated ? 'restored' : 'not-needed';
      if (errors.length) error.message += ' Recovery needs attention: ' + errors.join('; ');
      if (storageError) error.message += ' Recovery status could not be saved: ' + storageError.message;
      throw error;
    }
  }
  /** The Registry package a node class belongs to, or null where the Registry does not know it. */
  async function ownerOf(type) {
    if (typeof type !== 'string' || !type || type.length > 200) return null;
    try { const node = await json(`https://api.comfy.org/comfy-nodes/${encodeURIComponent(type)}/node`); return ID.test(node?.id || '') ? { id: node.id, name: node.name || node.id } : null; } catch { return null; }
  }
  /** What the Registry finds, the most downloaded first. It answers in pages ordered by name, so the pages are read before they are put in order. */
  async function search(query) {
    if (typeof query !== 'string' || query.trim().length < 2 || query.length > 200) throw fail(400, 'Enter between 2 and 200 search characters.');
    const page = number => json('https://api.comfy.org/nodes/search?' + new URLSearchParams({ page: String(number), limit: '100', search: query.trim(), include_banned: 'false' }));
    const first = await page(1); if (!Array.isArray(first?.nodes)) return first;
    const more = Math.min(Number(first.totalPages) || 1, 15) - 1;
    const rest = await Promise.all(Array.from({ length: Math.max(0, more) }, (_, at) => page(at + 2).catch(() => null)));
    const found = new Map([first, ...rest].flatMap(reply => reply?.nodes || []).map(node => [node.id, node]));
    return { ...first, nodes: [...found.values()].sort((a, b) => (b.downloads || 0) - (a.downloads || 0)).slice(0, 100) };
  }
  return { inventory, check, release, registry, ownerOf, versions, review, execute, search };
}
