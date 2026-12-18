import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureTunnelDirectory, inspectTunnelPath, tunnelChildPath, tunnelFailure } from './mcp-tunnel-storage.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const helper = fileURLToPath(new URL('./mcp-tunnel-dpapi.ps1', import.meta.url));
const failure = () => tunnelFailure(503, 'The saved tunnel key could not be protected or read for this Windows user. Enter the key again.', 'MCP_CREDENTIAL_UNAVAILABLE');
function validatedKey(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\s\x00-\x1f\x7f]/.test(value.trim())) throw tunnelFailure(400, 'Enter a valid tunnel runtime key.', 'MCP_CREDENTIAL_INVALID');
  return value.trim();
}

// This is the person's record of the provider's expiry, never an authorization
// decision or information inferred from the opaque secret key.
export function normalizeTunnelKeyExpiry(value = { mode: 'unknown' }) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(name => typeof name !== 'string' || !['mode', 'date'].includes(name)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, name), 'value'))
    || !['unknown', 'date', 'none'].includes(value.mode)) {
    throw tunnelFailure(400, 'Choose an expiry record for this tunnel key.', 'MCP_CREDENTIAL_EXPIRY_INVALID');
  }
  if (value.mode !== 'date') {
    if (Object.hasOwn(value, 'date')) throw tunnelFailure(400, 'Only a dated expiry can include a date.', 'MCP_CREDENTIAL_EXPIRY_INVALID');
    return { mode: value.mode };
  }
  if (typeof value.date !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value.date)
    || !Number.isFinite(Date.parse(value.date + 'T00:00:00Z'))
    || new Date(value.date + 'T00:00:00Z').toISOString().slice(0, 10) !== value.date) {
    throw tunnelFailure(400, 'Enter the expiry date shown by OpenAI as YYYY-MM-DD.', 'MCP_CREDENTIAL_EXPIRY_INVALID');
  }
  return { mode: 'date', date: value.date };
}

// Secret text is sent only through an anonymous pipe, never an argument,
// environment variable, diagnostic or temporary file.
export function runTunnelDpapi(operation, value, { spawnProcess = spawn, timeoutMs = 15000 } = {}) {
  if (!['protect', 'unprotect'].includes(operation) || typeof value !== 'string' || value.length > 65536) return Promise.reject(failure());
  return new Promise((resolve, reject) => {
    const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    let child, output = '', bytes = 0, settled = false, problem;
    const finish = error => { if (settled) return; settled = true; clearTimeout(timer); if (error) { output = ''; reject(error); } else { try { const result = JSON.parse(output); output = ''; if (typeof result.value !== 'string' || result.value.length > 65536 || Object.keys(result).length !== 1) throw new Error(); resolve(result.value); } catch { reject(failure()); } } };
    const timer = setTimeout(() => { problem = failure(); try { child?.kill(); } catch {} }, timeoutMs); timer.unref?.();
    try { child = spawnProcess(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper], { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch { finish(failure()); return; }
    child.stdout.on('data', chunk => { bytes += chunk.length; if (bytes > 70000) { problem = failure(); try { child.kill(); } catch {} } else output += chunk.toString('utf8'); });
    child.stderr.on('data', () => {});
    child.stdin.on('error', () => { problem = failure(); });
    child.once('error', () => { problem = failure(); if (!child.pid) finish(problem); });
    child.once('close', code => finish(problem || (code !== 0 ? failure() : undefined)));
    child.stdin.end(JSON.stringify({ operation, value }));
  });
}

export async function createTunnelCredentials({ directory, platform = process.platform, spawnProcess = spawn,
  protect = value => runTunnelDpapi('protect', value, { spawnProcess }), unprotect = value => runTunnelDpapi('unprotect', value, { spawnProcess }), storageFs = {} } = {}) {
  const file = tunnelChildPath(directory, 'credentials.dpapi.json');
  const io = { lstat, readFile, rename, unlink, writeFile, ...storageFs };
  let secret = '', encrypted = '', storage = 'none', closed = false, loadError = false, tail = Promise.resolve(), expiry = { mode: 'unknown' };
  await inspectTunnelPath(file, { allowMissing: true });
  let saved, hasSaved = false;
  try { const info = await io.lstat(file); hasSaved = true; if (!info.isFile() || info.size > 70000) throw failure(); saved = JSON.parse(await io.readFile(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') loadError = true; }
  if (hasSaved && !loadError) {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)
      || ![1, 2].includes(saved.version) || Object.keys(saved).length !== (saved.version === 2 ? 4 : 3)
      || saved.version === 2 && !Object.hasOwn(saved, 'expiry')
      || saved.protection !== 'windows-dpapi-current-user' || typeof saved.ciphertext !== 'string' || !/^[A-Za-z0-9+/]{1,65536}={0,2}$/.test(saved.ciphertext)) loadError = true;
    else {
      try { expiry = saved.version === 2 ? normalizeTunnelKeyExpiry(saved.expiry) : { mode: 'unknown' }; }
      catch { loadError = true; }
      if (!loadError) { encrypted = saved.ciphertext; storage = 'windows-dpapi'; }
    }
  }
  const status = () => ({ configured: !closed && !loadError && Boolean(secret || encrypted), storage: closed || loadError ? 'none' : storage,
    ...(!closed && !loadError && (secret || encrypted) && expiry.mode !== 'unknown' ? { expiry: { ...expiry } } : {}),
    ...(!closed && loadError ? { errorCode: 'MCP_CREDENTIAL_UNAVAILABLE' } : {}) });
  const assertOpen = () => { if (closed) throw tunnelFailure(503, 'The tunnel credential service is closing.', 'MCP_CREDENTIAL_CLOSED'); };
  const queue = operation => {
    if (closed) return Promise.reject(tunnelFailure(503, 'The tunnel credential service is closing.', 'MCP_CREDENTIAL_CLOSED'));
    const task = tail.then(() => { assertOpen(); return operation(); }); tail = task.catch(() => {}); return task;
  };
  async function removeFile() {
    try {
      await inspectTunnelPath(file, { allowMissing: true });
      await io.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    } catch { throw failure(); }
  }
  async function publishEncrypted(ciphertext, nextExpiry) {
    let temporary, committed = false;
    try {
      await ensureTunnelDirectory(directory); await inspectTunnelPath(file, { allowMissing: true });
      temporary = tunnelChildPath(directory, '.credentials-' + randomUUID() + '.tmp');
      await io.writeFile(temporary, JSON.stringify({ version: 2, protection: 'windows-dpapi-current-user', ciphertext, expiry: nextExpiry }) + '\n', { flag: 'wx', mode: 0o600 });
      await inspectTunnelPath(temporary); await inspectTunnelPath(file, { allowMissing: true }); await replaceAtomicFile(temporary, file, { rename: io.rename });
      committed = true;
      // No fallible work follows publication: a failed attempt must never
      // report the old in-memory state after replacing the encrypted file.
    } catch { throw failure(); }
    finally {
      if (temporary && !committed) {
        // This is only our unique encrypted stage. Preserve the original file
        // and the original error even if best-effort stage cleanup also fails.
        try { await inspectTunnelPath(temporary, { allowMissing: true }); await io.unlink(temporary); } catch {}
      }
    }
  }
  async function saveKey(next, remember, nextExpiry) {
    if (!remember) { await removeFile(); secret = next; encrypted = ''; storage = 'session'; expiry = nextExpiry; loadError = false; return status(); }
    if (platform !== 'win32') throw tunnelFailure(409, 'Remembering a tunnel key currently requires Windows user protection.', 'MCP_CREDENTIAL_UNSUPPORTED');
    let protectedValue;
    try { protectedValue = await protect(next); } catch { throw failure(); }
    if (typeof protectedValue !== 'string' || !/^[A-Za-z0-9+/]{1,65536}={0,2}$/.test(protectedValue)) throw failure();
    await publishEncrypted(protectedValue, nextExpiry);
    secret = next; encrypted = protectedValue; storage = 'windows-dpapi'; expiry = nextExpiry; loadError = false; return status();
  }
  function set(key, { remember = false, expiry: nextExpiry = { mode: 'unknown' } } = {}) {
    const next = validatedKey(key);
    nextExpiry = normalizeTunnelKeyExpiry(nextExpiry);
    if (typeof remember !== 'boolean') throw tunnelFailure(400, 'Choose whether to remember the tunnel key.', 'MCP_CREDENTIAL_INVALID');
    return queue(() => saveKey(next, remember, nextExpiry));
  }
  async function currentKey({ markFailure = false } = {}) {
    if (loadError) throw failure();
    if (secret) return secret;
    if (!encrypted) return '';
    if (platform !== 'win32') throw failure();
    try { return validatedKey(await unprotect(encrypted)); } catch { if (markFailure) loadError = true; throw failure(); }
  }
  const get = () => queue(() => currentKey({ markFailure: true }));
  function setStorage(remember) {
    if (typeof remember !== 'boolean') throw tunnelFailure(400, 'Choose whether to remember the tunnel key.', 'MCP_CREDENTIAL_INVALID');
    return queue(async () => {
      // Do not call public get/set from inside their queue. A live tunnel keeps
      // the same runtime key; only its local persistence policy changes.
      const current = await currentKey();
      if (!current) throw tunnelFailure(409, 'Enter a tunnel runtime key before changing its storage.', 'MCP_CREDENTIAL_REQUIRED');
      return saveKey(current, remember, expiry);
    });
  }
  function setExpiry(value) {
    const next = normalizeTunnelKeyExpiry(value);
    return queue(async () => {
      if (loadError) throw failure();
      if (!secret && !encrypted) throw tunnelFailure(409, 'Save a tunnel key before recording its expiry.', 'MCP_CREDENTIAL_REQUIRED');
      if (storage === 'windows-dpapi') await publishEncrypted(encrypted, next);
      expiry = next;
      return status();
    });
  }
  const remove = () => queue(async () => { await removeFile(); secret = ''; encrypted = ''; storage = 'none'; expiry = { mode: 'unknown' }; loadError = false; return status(); });
  let closing;
  const close = () => closing ??= (async () => { closed = true; await tail; secret = ''; encrypted = ''; storage = 'none'; expiry = { mode: 'unknown' }; })();
  return { status, set, setStorage, setExpiry, get, remove, close };
}
