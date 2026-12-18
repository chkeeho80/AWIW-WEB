import { spawn } from 'node:child_process';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createAria2Broker } from './download-http-broker.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const failure = (code, message, statusCode = 409, extra = {}) => Object.assign(new Error(message), { code, statusCode, ...extra });
const canceled = () => failure('DOWNLOAD_CANCELED', 'The download was canceled.', 409);

async function executableFile(candidate, platform) {
  if (!candidate || /[\x00-\x1f\x7f]/.test(candidate) || (platform === 'win32' && !/\.exe$/i.test(candidate))) return null;
  try {
    const real = await fs.realpath(candidate), info = await fs.stat(real);
    if (!info.isFile()) return null;
    await fs.access(real, platform === 'win32' ? constants.F_OK : constants.X_OK);
    return real;
  } catch { return null; }
}

async function probeVersion(executable, { spawnImpl, timeoutMs }) {
  return new Promise(resolve => {
    let child;
    try { child = spawnImpl(executable, ['--no-conf=true', '--version'], { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch { resolve(null); return; }
    let output = '', invalid = false, ended = false;
    const timer = setTimeout(() => { invalid = true; try { child.kill('SIGKILL'); } catch {} }, timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', chunk => { if (output.length < 4096) output += String(chunk).slice(0, 4096 - output.length); });
    child.once('error', () => { invalid = true; });
    child.once('close', code => {
      if (ended) return; ended = true; clearTimeout(timer);
      const version = /(?:^|\n)aria2 version (\d+\.\d+\.\d+(?:[a-zA-Z0-9.+-]*)?)(?:\r?\n|$)/.exec(output)?.[1];
      resolve(!invalid && code === 0 && version ? version : null);
    });
  });
}

// Discovery only inspects existing executable files; it never installs aria2.
export async function findAria2(configuredPath = '', { env = process.env, platform = process.platform, spawnImpl = spawn, timeoutMs = 4000 } = {}) {
  const configured = String(configuredPath || '').trim();
  const environmentPath = Object.entries(env).find(([name]) => name.toLowerCase() === 'path')?.[1] || '';
  const names = platform === 'win32' ? ['aria2c.exe'] : ['aria2c'];
  const candidates = configured ? (path.isAbsolute(configured) ? [configured] : []) : environmentPath.split(platform === 'win32' ? ';' : ':').filter(Boolean).flatMap(root => names.map(name => path.join(root.replace(/^"|"$/g, ''), name)));
  for (const candidate of candidates) {
    const executable = await executableFile(candidate, platform);
    if (!executable) continue;
    const version = await probeVersion(executable, { spawnImpl, timeoutMs });
    if (version) return { path: executable, version };
  }
  return null;
}

async function verifyStage(targetPath) {
  if (typeof targetPath !== 'string' || !path.isAbsolute(targetPath) || /[\x00-\x1f\x7f]/.test(targetPath) || targetPath.includes('${HOME}')) throw failure('ARIA2_INVALID_STAGE', 'The download staging path is invalid.', 400);
  const directory = path.dirname(targetPath), basename = path.basename(targetPath);
  try {
    if (await fs.realpath(directory) !== directory || !(await fs.lstat(directory)).isDirectory()) throw new Error();
    for (const name of [targetPath, targetPath + '.aria2', targetPath + '.aria2__temp']) {
      const info = await fs.lstat(name).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (info && (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1)) throw new Error();
    }
  } catch { throw failure('ARIA2_INVALID_STAGE', 'The download staging path is unavailable.', 409); }
  return { directory, basename };
}

function validControlFile(bytes, expectedSize) {
  // HTTP aria2 v1 control files contain no provider URLs or credentials. Inspect
  // every variable-length field before repairing the Windows 1.37 rename bug.
  if (bytes.length < 39 || bytes.readUInt16BE(0) !== 1 || bytes.readUInt32BE(2) !== 0 || bytes.readUInt32BE(6) !== 0) return false;
  const pieceLength = bytes.readUInt32BE(10), total = bytes.readBigUInt64BE(14);
  if (pieceLength !== 1024 * 1024 || total <= 0n || total > BigInt(Number.MAX_SAFE_INTEGER) || (expectedSize && total !== BigInt(expectedSize))) return false;
  const pieces = Math.ceil(Number(total) / pieceLength), bitfieldLength = bytes.readUInt32BE(30);
  if (bitfieldLength !== Math.ceil(pieces / 8) || 34 + bitfieldLength + 4 > bytes.length) return false;
  let offset = 34 + bitfieldLength;
  const inFlight = bytes.readUInt32BE(offset); offset += 4;
  if (inFlight > pieces) return false;
  const indices = new Set();
  for (let index = 0; index < inFlight; index++) {
    if (offset + 12 > bytes.length) return false;
    const pieceIndex = bytes.readUInt32BE(offset), length = bytes.readUInt32BE(offset + 4), bitmapSize = bytes.readUInt32BE(offset + 8);
    if (pieceIndex >= pieces || indices.has(pieceIndex) || length !== Math.min(pieceLength, Number(total) - pieceIndex * pieceLength) || bitmapSize !== Math.ceil(Math.ceil(length / (16 * 1024)) / 8)) return false;
    indices.add(pieceIndex); offset += 12 + bitmapSize;
    if (offset > bytes.length) return false;
  }
  return offset === bytes.length;
}

const controlIdentity = info => ({ dev: String(info.dev), ino: String(info.ino), size: Number(info.size), modified: Number(info.mtimeNs / 1_000_000_000n) * 1000 + Number(info.mtimeNs % 1_000_000_000n) / 1e6 });
const exactIdentity = (info, identity) => identity && ['dev', 'ino'].every(key => typeof identity[key] === 'string' && /^(?:0|[1-9]\d*)$/.test(identity[key]) && String(info[key]) === identity[key]);

// Startup callers must first validate the recorded owned root and exact job
// staging name. A receipt is mandatory: an arbitrary .aria2__temp is never adopted.
export async function recoverAria2Control(targetPath, expectedSize, { expectedTempIdentity, expectedControlIdentity } = {}) {
  const temporary = targetPath + '.aria2__temp', control = targetPath + '.aria2';
  let handle;
  try {
    if (typeof targetPath !== 'string' || !path.isAbsolute(targetPath) || /[\x00-\x1f\x7f]/.test(targetPath) || !Number.isSafeInteger(expectedSize) || expectedSize <= 0) return { recovered: false };
    const identity = await fs.lstat(temporary, { bigint: true }).catch(() => null);
    if (!identity?.isFile() || identity.isSymbolicLink() || identity.nlink !== 1n || identity.size > 1024n * 1024n || !exactIdentity(identity, expectedTempIdentity)) return { recovered: false };
    const current = await fs.lstat(control, { bigint: true }).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (current && (!current.isFile() || current.isSymbolicLink() || current.nlink !== 1n || !exactIdentity(current, expectedControlIdentity) || current.mtimeNs > identity.mtimeNs)) return { recovered: false };
    handle = await fs.open(temporary, 'r');
    const opened = await handle.stat({ bigint: true });
    if (opened.dev !== identity.dev || opened.ino !== identity.ino || opened.size !== identity.size || opened.mtimeNs !== identity.mtimeNs || !validControlFile(await handle.readFile(), expectedSize)) return { recovered: false };
    await handle.close(); handle = null;
    const latest = await fs.lstat(temporary, { bigint: true });
    if (latest.dev !== identity.dev || latest.ino !== identity.ino || latest.size !== identity.size || latest.mtimeNs !== identity.mtimeNs) return { recovered: false };
    if (current) {
      const existing = await fs.lstat(control, { bigint: true });
      if (!exactIdentity(existing, expectedControlIdentity) || existing.isSymbolicLink() || existing.nlink !== 1n) return { recovered: false };
      await replaceAtomicFile(temporary, control);
    } else {
      // link is an atomic no-overwrite publication, unlike rename on POSIX.
      await fs.link(temporary, control); await fs.unlink(temporary);
    }
    const promoted = await fs.lstat(control, { bigint: true });
    if (!exactIdentity(promoted, expectedTempIdentity) || promoted.nlink !== 1n) return { recovered: false };
    return { recovered: true, controlIdentity: controlIdentity(promoted) };
  } catch { return { recovered: false }; /* Leave sidecars untouched when ownership is uncertain. */ }
  finally { await handle?.close().catch(() => {}); }
}

async function recoverControlFile(targetPath, expectedSize) {
  // This is called only after our child exits. Snapshot its exact owned sidecars
  // and use the same strict recovery path that persisted startup receipts use.
  const temporary = await fs.lstat(targetPath + '.aria2__temp', { bigint: true }).catch(() => null);
  const current = await fs.lstat(targetPath + '.aria2', { bigint: true }).catch(() => null);
  if (!temporary) return;
  await recoverAria2Control(targetPath, expectedSize, { expectedTempIdentity: controlIdentity(temporary), expectedControlIdentity: current ? controlIdentity(current) : undefined });
}

function progressReader(onProgress) {
  let buffer = '', lastReceived = -1;
  return chunk => {
    // Retain a bounded line tail only. Never expose raw process output, which can
    // contain URLs or server messages. Multisplit sparse file size is not progress.
    buffer = (buffer + String(chunk)).slice(-16384);
    const lines = buffer.split(/[\r\n]/); buffer = lines.pop();
    for (const line of lines) {
      const match = /\[#[a-f0-9]+ (\d+)B\/(\d+)B\(\d+%\).*?\bDL:(\d+)B/i.exec(line);
      if (!match) continue;
      const [receivedBytes, totalBytes, bytesPerSecond] = match.slice(1).map(Number);
      if (![receivedBytes, totalBytes, bytesPerSecond].every(Number.isSafeInteger) || receivedBytes > totalBytes || receivedBytes < lastReceived) continue;
      lastReceived = receivedBytes;
      try { onProgress?.({ engine: 'aria2', receivedBytes, totalBytes, bytesPerSecond }); } catch { /* Progress is advisory. */ }
    }
  };
}

export async function downloadAria2({ executable, openResponse, targetPath, sizeBytes = 0, connections = 4, signal, onProgress, spawnImpl = spawn, killDelayMs = 3000, platform = process.platform } = {}) {
  if (signal?.aborted) throw canceled();
  if (typeof executable !== 'string' || !path.isAbsolute(executable) || /[\x00-\x1f\x7f]/.test(executable)) throw failure('ARIA2_UNAVAILABLE', 'The aria2 executable is unavailable.', 503);
  if (!Number.isSafeInteger(connections) || connections < 1 || connections > 16) throw failure('ARIA2_INVALID_INPUT', 'The aria2 connection count is invalid.', 400);
  const { directory, basename } = await verifyStage(targetPath);
  let child, killTimer, processError, exitResult, stopRequested = false;
  const stop = () => {
    if (!child || stopRequested || exitResult) return;
    stopRequested = true;
    // POSIX SIGINT saves control state. Windows Node signals force-terminate, so
    // first close the broker: aria2 exits on the failed request and saves its
    // control file. Kill only if that graceful network shutdown does not finish.
    if (platform !== 'win32') { try { child.kill('SIGINT'); } catch { try { child.kill('SIGTERM'); } catch {} } }
    void broker.close();
    killTimer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, killDelayMs);
  };
  const broker = await createAria2Broker({ openResponse, sizeBytes, signal, onFailure: stop, maxConnections: connections + 2 });
  try {
    if (signal?.aborted) throw canceled();
    const args = [
      '--no-conf=true', '--no-netrc=true', '--input-file=-', '--deferred-input=false',
      '--enable-rpc=false', '--enable-dht=false', '--enable-dht6=false', '--enable-peer-exchange=false', '--bt-enable-lpd=false', '--follow-torrent=false', '--follow-metalink=false', '--seed-time=0',
      '--continue=true', '--always-resume=true', '--allow-overwrite=false', '--auto-file-renaming=false', '--remove-control-file=false', '--auto-save-interval=1', '--file-allocation=none', '--piece-length=1M',
      '--check-certificate=true', '--use-head=false', '--http-accept-gzip=false', '--max-concurrent-downloads=1', `--max-connection-per-server=${connections}`, `--split=${connections}`, '--min-split-size=1M',
      '--max-tries=1', '--connect-timeout=30', '--timeout=60', '--enable-color=false', '--human-readable=false', '--summary-interval=0', '--show-console-readout=true', '--truncate-console-readout=false', '--download-result=hide', '--console-log-level=error', '--log=', '--all-proxy=', '--no-proxy=*',
    ];
    const input = `${broker.url}\n  dir=${directory}\n  out=${basename}\n`;
    const receiveProgress = progressReader(onProgress);
    const result = await new Promise(resolve => {
      try { child = spawnImpl(executable, args, { cwd: directory, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
      catch { processError = true; resolve({ exitCode: null, signal: null }); return; }
      child.stdout?.setEncoding('utf8'); child.stdout?.on('data', receiveProgress);
      child.stderr?.on('data', () => {}); // Drain without retaining provider diagnostics.
      child.once('error', () => { processError = true; });
      child.stdin?.once('error', () => { processError = true; stop(); });
      child.once('close', (exitCode, exitSignal) => { exitResult = { exitCode, signal: exitSignal }; clearTimeout(killTimer); resolve(exitResult); });
      signal?.addEventListener('abort', stop, { once: true });
      if (signal?.aborted || broker.failure) stop();
      else {
        try { child.stdin.end(input, 'utf8'); }
        catch { processError = true; stop(); }
      }
    });
    if (signal?.aborted || result.exitCode !== 0 || result.signal) await recoverControlFile(targetPath, broker.totalBytes);
    if (signal?.aborted) throw canceled();
    if (broker.failure) throw broker.failure;
    if (processError) throw failure('ARIA2_PROCESS_FAILED', 'The aria2 download process could not run.', 503);
    if (result.exitCode !== 0 || result.signal) throw failure('ARIA2_DOWNLOAD_FAILED', 'The aria2 download failed.', 409, { exitCode: Number.isInteger(result.exitCode) ? result.exitCode : null });
    const info = await fs.lstat(targetPath).catch(() => null);
    if (!info?.isFile() || info.isSymbolicLink() || info.nlink !== 1 || (broker.totalBytes && info.size !== broker.totalBytes)) throw failure('ARIA2_INCOMPLETE_DOWNLOAD', 'The aria2 download did not produce the complete file.');
    try { onProgress?.({ engine: 'aria2', receivedBytes: info.size, totalBytes: broker.totalBytes || info.size, bytesPerSecond: 0 }); } catch {}
    return { engine: 'aria2', receivedBytes: info.size, totalBytes: broker.totalBytes || info.size, exitCode: 0 };
  } finally {
    clearTimeout(killTimer); signal?.removeEventListener('abort', stop);
    await broker.close();
  }
}
