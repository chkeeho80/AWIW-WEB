import { fail } from './app-error.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, readdir, realpath } from 'node:fs/promises';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { inspectComfyGitSource, comfyGitDiagnosticDetail } from './comfy-git-inspection.mjs';
import { installBase, directoryIdentity, verifyContainedUnlinkedPath } from './comfy-maintenance-paths.mjs';
import { fileSignatureMs } from './file-paths.mjs';

const exec = promisify(execFile);
const PATCH_LIMIT = 256 * 1024, METADATA_LIMIT = 4 * 1024 * 1024;
const missing = error => { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; };
const stamp = info => info ? fileSignatureMs(info) : 'missing';
const blocker = (code, message) => ({ code, message });

// Resolve outside the selected package cwd: Windows must not find a package's
// git.exe before the installed Git. No shell, pager or inherited Git overrides.
async function gitExecutable() {
  for (const entry of String(process.env.PATH || process.env.Path || '').split(delimiter)) {
    const folder = entry.replace(/^"|"$/g, '');
    if (!isAbsolute(folder)) continue;
    const path = join(folder, process.platform === 'win32' ? 'git.exe' : 'git');
    if ((await lstat(path).catch(missing))?.isFile()) return realpath(path);
  }
  throw fail(503, 'Git is unavailable. Install Git before reading source changes.');
}

async function safeGit(root) {
  const executable = await gitExecutable(), env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')));
  const empty = process.platform === 'win32' ? 'NUL' : '/dev/null';
  Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_ATTR_NOSYSTEM: '1',
    GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' });
  const settings = ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', '-c', 'core.attributesFile=' + empty,
    '-c', 'core.hooksPath=' + join(root, '.git', 'awiw-disabled-hooks'), '-c', 'protocol.allow=never', '-c', 'protocol.file.allow=never',
    ...process.platform === 'win32' ? ['-c', 'core.fileMode=false'] : []];
  // Preserve only validated, non-executable EOL scalars from effective user
  // config. Dropping autocrlf would turn an ordinary Windows patch into a
  // whole-file diff. No other global/system configuration reaches source reads.
  const textEnv = { ...env }; delete textEnv.GIT_CONFIG_GLOBAL; delete textEnv.GIT_CONFIG_NOSYSTEM;
  let textSettings = '';
  try { textSettings = (await exec(executable, [...settings, 'config', '--includes', '--get-regexp', '^core\\.(autocrlf|eol|safecrlf)$'], { cwd: root, shell: false, windowsHide: true, timeout: 10000, maxBuffer: 16384, env: textEnv })).stdout; }
  catch (error) { if (error.code !== 1) throw fail(409, 'Git text normalization settings could not be read safely.'); }
  const textValues = new Map();
  for (const line of textSettings.trim().split(/\r?\n/).filter(Boolean)) {
    const match = line.match(/^core\.(autocrlf|eol|safecrlf) (\S+)$/i);
    if (!match || !(match[1].toLowerCase() === 'eol' ? /^(?:native|lf|crlf)$/i : /^(?:true|false|input|warn)$/i).test(match[2])) throw fail(409, 'Git text normalization settings are unsupported.');
    textValues.set(match[1].toLowerCase(), match[2].toLowerCase());
  }
  for (const [key, value] of textValues) settings.push('-c', 'core.' + key + '=' + value);
  const decode = (bytes, partial) => {
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encodingUnsupported: false }; }
    catch { if (!partial) throw fail(409, 'Git source metadata is not valid UTF-8.'); return { text: bytes.toString('utf8'), encodingUnsupported: true }; }
  };
  async function run(args, { partial = false, limit = METADATA_LIMIT, allowMissing = false } = {}) {
    try {
      const result = await exec(executable, [...settings, ...args], { cwd: root, shell: false, windowsHide: true, timeout: 10000, maxBuffer: limit, encoding: 'buffer', env });
      return { ...decode(result.stdout, partial), truncated: false };
    } catch (error) {
      if (allowMissing && error.code === 1) return { text: '', truncated: false };
      if (partial && error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { ...decode(Buffer.from(error.stdout || '').subarray(0, limit), true), truncated: true };
      throw Object.assign(fail(error.killed ? 504 : error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 413 : 409,
        comfyGitDiagnosticDetail(error.stderr?.toString('utf8') || error.message)), { gitStderr: comfyGitDiagnosticDetail(error.stderr?.toString('utf8')), code: error.code });
    }
  }
  // --no-textconv/--no-ext-diff do not disable clean/process filters. Disable
  // every configured driver, including drivers declared by local includes.
  const configured = (await run(['config', '--includes', '--name-only', '--get-regexp', '^filter\\..*\\.(clean|process|smudge|required)$'], { allowMissing: true })).text;
  const names = new Set(configured.trim().split(/\r?\n/).filter(Boolean).map(key => key.replace(/\.(?:clean|process|smudge|required)$/i, '')));
  if (names.size > 128 || [...names].some(name => name.length > 240 || /[=\x00-\x20\x7f]/.test(name))) throw fail(409, 'Git filter configuration cannot be safely inspected.');
  for (const name of names) settings.push('-c', name + '.clean=', '-c', name + '.process=', '-c', name + '.smudge=', '-c', name + '.required=false');
  return { run, git: async (_cwd, args) => { const value = (await run(args)).text; return args.includes('-z') ? value : value.trim(); } };
}

// Same visible IDs and eligible entries as Manager inventory, without reading
// Registry receipts, importing Python, or inspecting unrelated repositories.
async function selectedNode(root, nodeId) {
  if (typeof nodeId !== 'string' || !nodeId || nodeId.length > 220) throw fail(400, 'Choose an exact installed custom-node ID.');
  const base = await installBase(root); let count = 0;
  for (const prefix of ['', '.disabled/']) {
    const folder = join(base, prefix), folderInfo = await lstat(folder).catch(missing);
    if (!folderInfo || folderInfo.isSymbolicLink() || !folderInfo.isDirectory()) continue;
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (count >= 512) break;
      if (entry.name.startsWith('.') || entry.name === '__pycache__' || !entry.isDirectory() && !entry.isSymbolicLink() && !/\.py(?:\.disabled)?$/i.test(entry.name)) continue;
      count++;
      if (prefix + entry.name !== nodeId) continue;
      const path = join(folder, entry.name), info = await lstat(path);
      if (info.isSymbolicLink()) throw fail(409, 'Linked custom-node source cannot be inspected here.');
      await verifyContainedUnlinkedPath(root, dirname(path));
      if (info.isDirectory()) await verifyContainedUnlinkedPath(root, path);
      return { nodeId, name: entry.name.replace(/\.disabled$/, ''), path, directory: info.isDirectory() };
    }
  }
  throw fail(404, 'The exact custom node is not present in this environment inventory.');
}

async function safeMetadata(path) {
  const metadata = join(path, '.git'), first = await lstat(metadata).catch(missing);
  if (!first) return false;
  // External worktree metadata needs a separate trusted boundary; never follow
  // a .git file or a junction outside the selected installed source.
  if (!first.isDirectory() || first.isSymbolicLink()) throw fail(409, 'Linked or external Git metadata cannot be read here.');
  if (await lstat(join(metadata, 'commondir')).catch(missing)) throw fail(409, 'External common Git metadata cannot be read here.');
  let count = 0;
  async function walk(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (++count > 30000) throw fail(413, 'Git metadata is too large for this bounded source review.');
      const file = join(folder, entry.name), info = await lstat(file);
      if (info.isSymbolicLink()) throw fail(409, 'Linked Git metadata cannot be read here.');
      if (info.isDirectory()) await walk(file);
      else if (!info.isFile()) throw fail(409, 'Unsupported Git metadata cannot be read here.');
    }
  }
  await walk(metadata);
  for (const name of ['alternates', 'http-alternates']) if ((await lstat(join(metadata, 'objects', 'info', name)).catch(missing))?.size)
    throw fail(409, 'External Git object databases cannot be read here.');
  return true;
}

async function trackedProof(path, reader) {
  const records = new Map();
  const texts = await Promise.all([reader.run(['ls-files', '--stage', '-z']), reader.run(['ls-tree', '-r', '-z', 'HEAD'])]);
  for (const { text } of texts) for (const record of text.split('\0').filter(Boolean)) {
    const match = record.match(/^(\d{6}) [^\t]+\t([\s\S]+)$/);
    if (!match || !['100644', '100755'].includes(match[1])) throw fail(409, 'Linked, conflicted or nested-repository tracked source cannot be read here.');
    const name = match[2], parts = name.split('/');
    if (parts.some(part => !part || part === '.' || part === '..') || /[\\:\x00]/.test(name)) throw fail(409, 'Tracked source contains an unsafe path.');
    records.set(name, null);
  }
  if (records.size > 20000) throw fail(413, 'There are too many tracked files for this source review.');
  for (const name of records.keys()) {
    const file = join(path, ...name.split('/')), parent = dirname(file);
    if (parent !== path) await verifyContainedUnlinkedPath(path, parent, { allowMissing: true });
    const info = await lstat(file).catch(missing);
    if (info && (!info.isFile() || info.isSymbolicLink())) throw fail(409, 'Tracked source contains a linked or non-file path.');
    records.set(name, stamp(info));
  }
  return JSON.stringify([...records]);
}

function sourceBlockers(source, upstream, cachedCheck, activity) {
  const items = [];
  if (source.trackedDirty) items.push(blocker('local_changes', 'Tracked source has local changes. Review or preserve them before updating.'));
  if (!source.branch) items.push(blocker('detached_head', 'The source is on a detached HEAD. Automatic update requires a tracked branch.'));
  let supported = false;
  try { const url = new URL(source.remote); supported = url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && ['github.com', 'gitlab.com', 'codeberg.org'].includes(url.hostname); } catch { /* No supported remote. */ }
  if (!supported) items.push(blocker('unsupported_repository', 'The source does not use a supported public HTTPS origin repository.'));
  if (source.branch && !upstream.startsWith('origin/')) items.push(blocker('not_tracking_origin', 'The current branch does not track origin.'));
  if (activity?.canReview === false) items.push(blocker(activity.blocker?.code || 'management_busy', activity.blocker?.message || 'An environment action is already running.'));
  if (!items.length && (!cachedCheck || cachedCheck.localHead !== source.head || cachedCheck.canReview !== true || cachedCheck.availability !== 'available'))
    items.push(blocker('update_not_verified', 'No current update review is available. Check for updates separately; opening this source review never fetches.'));
  return items;
}

export async function readComfyNodeChanges({ env, nodeId, rootFor, cachedCheck = null, activity = null }) {
  const root = await rootFor(env);
  if (resolve(env.root) !== root || (await lstat(root)).isSymbolicLink()) throw fail(409, 'Linked installation roots cannot be inspected here.');
  const selected = await selectedNode(root, nodeId);
  const result = { nodeId, name: selected.name, sourceKind: 'local', repository: '', branch: '', head: '', trackedChanges: [], untrackedChanges: [],
    patch: '', patchTruncated: false, patchComplete: false, patchContainsBinary: false, binaryFiles: [], changesTruncated: false,
    canUpdate: false, blockers: [], readOnly: true, patchUnavailableReason: '' };
  if (!selected.directory || !await safeMetadata(selected.path)) return { ...result, patchUnavailableReason: 'This installed source has no readable Git history.', blockers: [blocker('not_git', 'This custom node is not a Git checkout.')] };
  const identity = await directoryIdentity(selected.path), reader = await safeGit(selected.path), proof = await trackedProof(selected.path, reader);
  const source = await inspectComfyGitSource(selected.path, reader.git);
  if (!source.git) throw fail(409, source.gitInspection?.detail || 'This Git source could not be verified.');
  const upstream = source.branch ? (await reader.run(['rev-parse', '--abbrev-ref', '@{upstream}']).catch(() => ({ text: '' }))).text.trim() : '';
  const args = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames'];
  const [patch, numstat] = await Promise.all([reader.run([...args, '--binary', '--src-prefix=a/', '--dst-prefix=b/', 'HEAD', '--'], { partial: true, limit: PATCH_LIMIT }), reader.run([...args, '--numstat', '-z', 'HEAD', '--'])]);
  const binaryFiles = numstat.text.split('\0').filter(line => line.startsWith('-\t-\t')).map(line => line.slice(4));
  const after = await inspectComfyGitSource(selected.path, reader.git);
  if (!after.git || after.head !== source.head || after.branch !== source.branch || after.remote !== source.remote
    || JSON.stringify(after.changes) !== JSON.stringify(source.changes) || await directoryIdentity(selected.path) !== identity || await trackedProof(selected.path, reader) !== proof)
    throw fail(409, 'The installed source changed while reading. Open the source review again.');
  const blockers = sourceBlockers(source, upstream, cachedCheck, activity);
  return { ...result, sourceKind: 'git', repository: source.remote, branch: source.branch, head: source.head, trackedChanges: source.trackedChanges,
    untrackedChanges: source.untrackedChanges, changesTruncated: source.changesTruncated, patch: patch.text, patchTruncated: patch.truncated,
    patchComplete: !patch.truncated && !patch.encodingUnsupported, patchContainsBinary: binaryFiles.length > 0, binaryFiles: binaryFiles.slice(0, 50),
    patchUnavailableReason: patch.truncated ? 'The tracked-file patch exceeds the 256 KiB review limit. It is incomplete and cannot be exported.' : patch.encodingUnsupported ? 'The tracked-file patch contains non-UTF-8 text. Its preview cannot preserve the original bytes and cannot be exported.' : '',
    blockers, canUpdate: blockers.length === 0 };
}
