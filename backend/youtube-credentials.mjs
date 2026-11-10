import { randomUUID } from 'node:crypto';
import { lstat, open, readFile, unlink } from 'node:fs/promises';
import { runTunnelDpapi } from './mcp-tunnel-credentials.mjs';
import { ensureTunnelDirectory, inspectTunnelPath, tunnelChildPath } from './mcp-tunnel-storage.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const failure = () => Object.assign(new Error('The YouTube credentials could not be protected or read for this Windows user.'), { statusCode: 503, code: 'youtube_storage_unavailable' });
const kinds = new Set(['client', 'tokens']);
const validCiphertext = value => typeof value === 'string' && /^[A-Za-z0-9+/]{1,65536}={0,2}$/.test(value);

// Reuse the application's Windows current-user protection helper. Secret JSON
// crosses its anonymous pipe only; disk contains ciphertext, never plaintext.
export async function createYouTubeCredentials({ directory, platform = process.platform,
  protect = value => runTunnelDpapi('protect', value), unprotect = value => runTunnelDpapi('unprotect', value) } = {}) {
  if (!directory) throw failure();
  await inspectTunnelPath(directory, { allowMissing: true, directory: true });
  let closed = false, tail = Promise.resolve();
  const path = kind => { if (!kinds.has(kind)) throw failure(); return tunnelChildPath(directory, kind + '.dpapi.json'); };
  const queue = operation => { if (closed) return Promise.reject(failure()); const task = tail.then(operation); tail = task.catch(() => {}); return task; };
  async function inspect(file, allowMissing = true) {
    await inspectTunnelPath(file, { allowMissing });
    try { const info = await lstat(file); if (!info.isFile() || info.nlink !== 1 || info.size > 70000) throw failure(); return true; }
    catch (error) { if (allowMissing && error.code === 'ENOENT') return false; throw failure(); }
  }
  return {
    storage: platform === 'win32' ? 'windows-dpapi' : 'session',
    read(kind) { return queue(async () => {
      const file = path(kind); if (!await inspect(file)) return null;
      if (platform !== 'win32') throw failure();
      let plaintext;
      try {
        const envelope = JSON.parse(await readFile(file, 'utf8'));
        if (!envelope || Object.keys(envelope).sort().join(',') !== 'ciphertext,protection,version' || envelope.version !== 1
          || envelope.protection !== 'windows-dpapi-current-user' || !validCiphertext(envelope.ciphertext)) throw failure();
        plaintext = await unprotect(envelope.ciphertext);
        if (typeof plaintext !== 'string' || Buffer.byteLength(plaintext) > 40000) throw failure();
        return JSON.parse(plaintext);
      } catch { throw failure(); } finally { plaintext = undefined; }
    }); },
    write(kind, value) { return queue(async () => {
      if (platform !== 'win32') throw Object.assign(failure(), { statusCode: 409, code: 'youtube_secure_storage_unsupported' });
      const file = path(kind); let temporary;
      try {
        const plaintext = JSON.stringify(value); if (Buffer.byteLength(plaintext) > 40000) throw failure();
        const ciphertext = await protect(plaintext); if (!validCiphertext(ciphertext)) throw failure();
        await ensureTunnelDirectory(directory); await inspect(file);
        temporary = tunnelChildPath(directory, '.' + kind + '-' + randomUUID() + '.tmp');
        const handle = await open(temporary, 'wx', 0o600);
        try { await handle.writeFile(JSON.stringify({ version: 1, protection: 'windows-dpapi-current-user', ciphertext }) + '\n'); await handle.sync(); }
        finally { await handle.close(); }
        await replaceAtomicFile(temporary, file, { beforeAttempt: async () => { await inspect(temporary, false); await inspect(file); } });
        temporary = undefined;
      } catch { throw failure(); }
      finally { if (temporary) { try { await inspect(temporary, false); await unlink(temporary); } catch { /* Only our encrypted stage may remain for recovery. */ } } }
    }); },
    remove(kind) { return queue(async () => { const file = path(kind); if (!await inspect(file)) return; try { await inspect(file, false); await unlink(file); } catch { throw failure(); } }); },
    async close() { closed = true; await tail; },
  };
}
