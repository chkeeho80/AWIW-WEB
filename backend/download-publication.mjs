import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';

const helperPath = fileURLToPath(new URL('./download-publication.ps1', import.meta.url));
const fail = (statusCode, message, code, reasonCode) => Object.assign(new Error(message), { statusCode, code, reasonCode });
const stageChanged = () => fail(409, 'The verified download stage changed before publication.', 'DOWNLOAD_STAGE_CHANGED', 'stage-changed');
const directoryChanged = () => fail(409, 'The destination folder changed before publication.', 'DOWNLOAD_DIRECTORY_CHANGED', 'directory-changed');
const conflict = () => fail(409, 'A file appeared at the destination. It was not overwritten.', 'EEXIST', 'destination-conflict');
const unavailable = () => fail(503, 'The verified download could not be published safely. Retry the download.', 'DOWNLOAD_PUBLICATION_FAILED', 'publication-failed');
const missing = error => error.code === 'ENOENT';
const decimalIdentity = value => typeof value === 'string' && /^(?:0|[1-9]\d{0,19})$/.test(value);
const numericEqual = (actual, expected) => typeof expected === 'bigint' ? actual === expected : decimalIdentity(expected) ? String(actual) === expected : Number(actual) === expected;
const sameIdentity = (info, identity) => identity && numericEqual(info.dev, identity.dev) && numericEqual(info.ino, identity.ino);
const sameContent = (info, identity) => info?.isFile() && !info.isSymbolicLink() && sameIdentity(info, identity) && numericEqual(info.size, identity.size)
  && (typeof identity.mtimeNs === 'bigint' || decimalIdentity(identity.mtimeNs) ? numericEqual(info.mtimeNs, identity.mtimeNs) : Number(info.mtimeNs / 1_000_000_000n) * 1000 + Number(info.mtimeNs % 1_000_000_000n) / 1e6 === identity.modified);
const wireIdentity = info => ({ dev: String(info.dev), ino: String(info.ino), size: String(info.size), mtimeNs: String(info.mtimeNs) });

function validateIdentity(identity) {
  const validInteger = value => typeof value === 'bigint' ? value >= 0n : decimalIdentity(value) || typeof value === 'number' && Number.isInteger(value) && value >= 0;
  const validModified = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (!identity || !['dev', 'ino', 'size'].every(key => validInteger(identity[key])) || !(typeof identity.mtimeNs === 'bigint' || decimalIdentity(identity.mtimeNs) || validModified(identity.modified))) throw stageChanged();
}

function publicationPaths(temporary, target, platform) {
  const key = value => platform === 'win32' ? value.toLowerCase() : value;
  for (const value of [temporary, target]) {
    if (typeof value !== 'string' || !path.isAbsolute(value) || /[\u0000-\u001f\u007f]/.test(value) || /^\\\\[?.]\\/.test(value)) throw fail(400, 'Downloads must be published between absolute paths in the same folder.', 'INVALID_DOWNLOAD_PUBLICATION_PATH', 'invalid-path');
    if (platform === 'win32') {
      const parts = value.slice(path.parse(value).root.length).split(/[\\/]/).filter(Boolean);
      if (parts.some(part => /[<>:"|?*]/.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))) throw fail(400, 'Downloads cannot be published to reserved names or alternate data streams.', 'INVALID_DOWNLOAD_PUBLICATION_PATH', 'invalid-path');
    }
  }
  temporary = path.resolve(temporary); target = path.resolve(target);
  if (key(temporary) === key(target) || key(path.dirname(temporary)) !== key(path.dirname(target))) throw fail(400, 'Downloads must be published between distinct names in the same folder.', 'INVALID_DOWNLOAD_PUBLICATION_PATH', 'invalid-path');
  return { temporary, target, root: path.dirname(temporary), key };
}

async function inspectDirectories(root, key, rootIdentity) {
  const entries = [];
  for (let current = root; ; current = path.dirname(current)) {
    const info = await fs.lstat(current, { bigint: true });
    if (!info.isDirectory() || info.isSymbolicLink()) throw directoryChanged();
    if (current === root && rootIdentity && !sameIdentity(info, rootIdentity)) throw directoryChanged();
    entries.unshift({ path: current, dev: info.dev, ino: info.ino });
    if (path.dirname(current) === current) break;
  }
  if (key(await fs.realpath(root)) !== key(root)) throw directoryChanged();
  return entries;
}

async function assertDirectories(entries, root, key) {
  for (const entry of entries) {
    const info = await fs.lstat(entry.path, { bigint: true }).catch(error => { if (missing(error)) return null; throw error; });
    if (!info?.isDirectory() || info.isSymbolicLink() || !sameIdentity(info, entry)) throw directoryChanged();
  }
  if (key(await fs.realpath(root)) !== key(root)) throw directoryChanged();
}

async function runWindowsPublication(request, { signal, spawnImpl, beforeCommit, timeoutMs }) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const executable = process.env.SystemRoot
      ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      : 'powershell.exe';
    let child;
    try {
      child = spawnImpl(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath], { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch { reject(unavailable()); return; }
    const decoder = new StringDecoder('utf8');
    let output = '', bytes = 0, ready = false, result = null, operationError = null, settled = false;
    const terminate = error => {
      operationError ||= error;
      try { child.kill(); } catch { /* Reconcile the target only after the helper has closed. */ }
    };
    const cancel = () => terminate(signal.reason || Object.assign(new Error('Download publication was cancelled.'), { name: 'AbortError' }));
    const timer = setTimeout(() => terminate(unavailable()), timeoutMs); timer.unref?.();
    const onReady = async () => {
      try {
        await beforeCommit();
        signal?.throwIfAborted();
        if (!operationError && !settled) child.stdin.end(JSON.stringify({ commit: true }) + '\n');
      } catch (error) { if (!settled) terminate(error); }
    };
    const parseLines = () => {
      for (let newline; (newline = output.indexOf('\n')) !== -1;) {
        const line = output.slice(0, newline).trim(); output = output.slice(newline + 1);
        if (!line) continue;
        let value;
        try { value = JSON.parse(line); } catch { terminate(unavailable()); return; }
        if (value?.ready === true && !ready && result === null) { ready = true; void onReady(); }
        else if (typeof value?.published === 'boolean' && result === null) result = value;
        else { terminate(unavailable()); return; }
      }
    };
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > 16 * 1024) { terminate(unavailable()); return; }
      output += decoder.write(chunk); parseLines();
    });
    child.stderr.on('data', () => {}); // Do not expose native exception details or local paths.
    child.stdin.on('error', () => terminate(unavailable()));
    child.on('error', () => { operationError ||= unavailable(); });
    child.on('close', code => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel);
      output += decoder.end();
      if (operationError) { reject(operationError); return; }
      if (result?.published === true && code === 0 && ready && !output.trim()) { resolve(); return; }
      if (result?.reason === 'stage-changed') { reject(stageChanged()); return; }
      if (result?.reason === 'directory-changed') { reject(directoryChanged()); return; }
      if ([80, 183].includes(result?.error)) { reject(conflict()); return; }
      reject(unavailable());
    });
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    else child.stdin.write(JSON.stringify(request) + '\n');
  });
}

// Call only after hashing, fsync and closing the job's staging handle. There is
// deliberately no copying or overwrite fallback. A rename receipt can be lost
// during cancellation/process failure, so recognize an exact committed inode.
export async function publishDownload(temporary, target, {
  identity, rootIdentity, signal, assertDirectory, platform = process.platform, spawnImpl = spawn, timeoutMs = 30_000,
} = {}) {
  validateIdentity(identity);
  const locations = publicationPaths(temporary, target, platform);
  ({ temporary, target } = locations);
  const { root, key } = locations;
  signal?.throwIfAborted();
  await assertDirectory?.();
  const directories = await inspectDirectories(root, key, rootIdentity);
  const staged = await fs.lstat(temporary, { bigint: true });
  if (!sameContent(staged, identity)) throw stageChanged();
  if (await fs.lstat(target).catch(error => { if (missing(error)) return null; throw error; })) throw conflict();
  const beforeCommit = async () => {
    signal?.throwIfAborted(); await assertDirectory?.();
    await assertDirectories(directories, root, key);
    if (!sameContent(await fs.lstat(temporary, { bigint: true }), staged)) throw stageChanged();
    signal?.throwIfAborted();
  };
  const committed = async () => {
    try {
      await assertDirectories(directories, root, key);
      return sameContent(await fs.lstat(target, { bigint: true }), staged);
    } catch { return false; }
  };
  if (platform === 'win32') {
    try {
      // Broad ancestors may permit traversal/metadata but deny CreateFile. Check
      // their identities in Node; pin the exact destination directory natively.
      await runWindowsPublication({ temporary, target, identity: wireIdentity(staged), directories: directories.slice(-1).map(entry => ({ path: entry.path, dev: String(entry.dev), ino: String(entry.ino) })) }, { signal, spawnImpl, beforeCommit, timeoutMs });
    } catch (error) {
      if (await committed()) return { committed: true, method: 'rename' };
      throw error;
    }
    if (!await committed()) throw stageChanged();
    return { committed: true, method: 'rename' };
  }
  await beforeCommit();
  await fs.link(temporary, target); // POSIX link creates a name atomically without replacing one.
  if (!await committed()) throw stageChanged();
  // Cleanup is restricted to the exact job-owned stage. A replacement is never removed.
  try {
    await assertDirectories(directories, root, key);
    if (sameContent(await fs.lstat(temporary, { bigint: true }), staged)) await fs.unlink(temporary);
  } catch { /* The caller's recorded-stage recovery may retry cleanup. */ }
  return { committed: true, method: 'link' };
}
