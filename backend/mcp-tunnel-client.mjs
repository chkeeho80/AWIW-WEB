import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureTunnelDirectory, inspectTunnelPath, tunnelChildPath, tunnelFailure } from './mcp-tunnel-storage.mjs';

export const MCP_TUNNEL_RELEASE = Object.freeze({
  version: '0.0.16', bytes: 28122468,
  source: 'https://github.com/openai/tunnel-client/releases/download/v0.0.16/tunnel-client-v0.0.16-windows-amd64.zip',
  sha256: 'edef7241b0c647fcb30f1a80ff376b6b25c51927960f257a3f01e21b17c2aba6',
  files: Object.freeze({
    'tunnel-client.exe': '4226bb74a72388147882881f29f79801b95e285d731a138071812e3aa6766571',
    'cloudflared.exe': 'cd0bc49aec24d0d62a37b6e842dad46000f7b401f6167b4cbace4e170819c9a2',
    'cloudflared-manifest.json': '80003d8a8f38d6a0bd74aabc096e9f99a6e8fad8ed4da699e26a8231fa453aa1',
    LICENSE: 'f4c1d7ba32ef5bcf5cf03e2eefec5825ebafedf50fa330a36700a49c605c1ef4',
    NOTICE: '1364c020d86ecf948b78b7c655175032068203d13aece70fb0bfe112d7802dc2',
    'tunnel-client-v0.0.16-windows-amd64-licenses.txt': '9399ced2b36f82fa18e5fe1e6df5712015680c48b8de51a4bd983e9a58de6b4c',
    'tunnel-client-v0.0.16-windows-amd64.spdx.json': '4a4852a97ee25d7f72b6ffc54378e57b72b4047959c1d9eede6606efece10bd5',
  }),
});
const helper = fileURLToPath(new URL('./mcp-tunnel-expand.ps1', import.meta.url));
const fail = (message, code = 'MCP_CLIENT_INSTALL_FAILED', status = 503) => tunnelFailure(status, message, code);

export function expandTunnelArchive({ archive, destination, signal, spawnProcess = spawn, timeoutMs = 60000 }) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const executable = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    let child, settled = false, output = '', bytes = 0, problem;
    const finish = error => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel); error ? reject(error) : resolve(); };
    const cancel = () => { problem ||= signal?.reason || fail('The client extraction was cancelled.'); try { child?.kill(); } catch {} };
    const timer = setTimeout(() => { problem ||= fail('The client extraction timed out.'); try { child?.kill(); } catch {} }, timeoutMs); timer.unref?.();
    try { child = spawnProcess(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch { finish(fail('The official client archive could not be extracted.')); return; }
    child.stdout.on('data', chunk => { bytes += chunk.length; if (bytes > 1024) { problem ||= fail('The client extraction returned an invalid response.'); try { child.kill(); } catch {} } else output += chunk.toString('utf8'); });
    child.stderr.on('data', () => {});
    child.stdin.on('error', () => { problem ||= fail('The client extraction could not receive its input.'); });
    child.once('error', () => { problem ||= fail('The official client archive could not be extracted.'); if (!child.pid) finish(problem); });
    child.once('close', code => { if (problem) return finish(problem); try { if (code !== 0 || JSON.parse(output)?.ok !== true) throw new Error(); finish(); } catch { finish(fail('The official client archive could not be extracted.')); } });
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel(); else child.stdin.end(JSON.stringify({ archive, destination }));
  });
}

// directory is DATA/ai-connections/openai. All installation paths are internal;
// a browser request can never provide an executable, source URL or checksum.
export function createMcpTunnelClient({ directory, platform = process.platform, arch = process.arch, fetchImpl = fetch,
  spawnProcess = spawn, extractArchive = expandTunnelArchive, release = MCP_TUNNEL_RELEASE, downloadTimeoutMs = 180000 } = {}) {
  const parent = tunnelChildPath(directory, 'client'), target = tunnelChildPath(parent, release.version);
  const executablePath = tunnelChildPath(target, 'tunnel-client.exe'), supported = platform === 'win32' && arch === 'x64';
  let installing = null, verifiedFingerprint = '';
  const inspect = async folder => {
    await inspectTunnelPath(folder, { directory: true });
    const names = await readdir(folder), allowed = [...Object.keys(release.files), 'installation.json'];
    if (names.some(name => !allowed.includes(name))) throw fail('The installed client contains unexpected files.', 'MCP_CLIENT_UNVERIFIED', 409);
    for (const name of names) {
      const file = tunnelChildPath(folder, name); await inspectTunnelPath(file);
      if (!(await lstat(file)).isFile()) throw fail('The installed client contains an invalid entry.', 'MCP_CLIENT_UNVERIFIED', 409);
    }
    const metadata = [];
    for (const name of Object.keys(release.files)) {
      const file = tunnelChildPath(folder, name); await inspectTunnelPath(file);
      const info = await lstat(file, { bigint: true });
      if (!info.isFile() || info.size > BigInt(100 * 1024 ** 2)) throw fail('The installed client could not be verified.', 'MCP_CLIENT_UNVERIFIED', 409);
      metadata.push([name, String(info.dev), String(info.ino), String(info.size), String(info.mtimeNs), String(info.ctimeNs)]);
    }
    const fingerprint = JSON.stringify([folder, metadata]);
    if (folder === target && verifiedFingerprint === fingerprint) return;
    for (const [name, expected] of Object.entries(release.files)) {
      const file = tunnelChildPath(folder, name); await inspectTunnelPath(file);
      const actual = createHash('sha256').update(await readFile(file)).digest('hex');
      if (actual !== expected) throw fail('The installed client failed verification.', 'MCP_CLIENT_UNVERIFIED', 409);
    }
    if (folder === target) verifiedFingerprint = fingerprint;
  };
  async function status() {
    const result = { supported, installed: false, version: release.version, downloadBytes: release.bytes, installing: Boolean(installing) };
    if (!supported) return result;
    try { await inspect(target); return { ...result, installed: true }; }
    catch (error) { if (error?.code === 'MCP_STORAGE_UNSAFE') { const found = await lstat(target).catch(cause => { if (cause.code === 'ENOENT') return null; throw cause; }); if (!found) return result; } return { ...result, errorCode: error.code || 'MCP_CLIENT_UNVERIFIED' }; }
  }
  async function install({ onProgress = () => {}, signal } = {}) {
    if (!supported) throw fail('The managed tunnel client currently supports Windows x64.', 'MCP_CLIENT_UNSUPPORTED', 409);
    if (installing) throw fail('The tunnel client is already being installed.', 'MCP_CLIENT_BUSY', 409);
    const notify = data => { try { onProgress({ downloadBytes: release.bytes, ...data }); } catch {} };
    const operation = (async () => {
      signal?.throwIfAborted();
      if ((await status()).installed) return status();
      await ensureTunnelDirectory(parent);
      await inspectTunnelPath(target, { allowMissing: true });
      const stage = tunnelChildPath(parent, '.install-' + randomUUID()), archive = tunnelChildPath(stage, 'release.zip'), unpacked = tunnelChildPath(stage, 'unpacked');
      await ensureTunnelDirectory(stage); await ensureTunnelDirectory(unpacked);
      try {
        notify({ phase: 'downloading', receivedBytes: 0 });
        const combined = signal ? AbortSignal.any([signal, AbortSignal.timeout(downloadTimeoutMs)]) : AbortSignal.timeout(downloadTimeoutMs);
        const response = await fetchImpl(release.source, { signal: combined, redirect: 'follow' });
        if (!response.ok || !response.body) throw fail('The official client download was unavailable.');
        const digest = createHash('sha256'), file = await open(archive, 'wx', 0o600); let received = 0;
        try {
          for await (const chunk of response.body) {
            combined.throwIfAborted(); received += chunk.length;
            if (received > release.bytes) throw fail('The official download exceeded its expected size.', 'MCP_CLIENT_INTEGRITY', 502);
            digest.update(chunk); await file.writeFile(chunk); notify({ phase: 'downloading', receivedBytes: received });
          }
        } finally { await file.close(); }
        if (received !== release.bytes || digest.digest('hex') !== release.sha256) throw fail('The official client download failed verification.', 'MCP_CLIENT_INTEGRITY', 502);
        combined.throwIfAborted(); await inspectTunnelPath(archive); await inspectTunnelPath(unpacked, { directory: true });
        notify({ phase: 'extracting', receivedBytes: received });
        await extractArchive({ archive, destination: unpacked, signal: combined, spawnProcess });
        combined.throwIfAborted(); notify({ phase: 'verifying', receivedBytes: received }); await inspect(unpacked);
        await writeFile(tunnelChildPath(unpacked, 'installation.json'), JSON.stringify({ version: release.version, source: release.source, sha256: release.sha256, bytes: received, installedAt: new Date().toISOString() }) + '\n', { flag: 'wx', mode: 0o600 });
        await inspectTunnelPath(parent, { directory: true }); await inspectTunnelPath(target, { allowMissing: true });
        // A folder with a missing or changed file is there already: it is set aside once the new one is ready, never deleted.
        const old = await lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
        if (old) await rename(target, tunnelChildPath(parent, `${release.version}.unverified-${Date.now()}`)).catch(() => { throw fail('The old connection program is still in use. Restart the PC and install it again.', 'MCP_CLIENT_CONFLICT', 409); });
        await rename(unpacked, target); await inspect(target);
        notify({ phase: 'installed', receivedBytes: received }); return status();
      } finally {
        await inspectTunnelPath(stage, { directory: true }); await rm(stage, { recursive: true, force: true });
      }
    })();
    installing = operation;
    try { return await operation; } finally { installing = null; }
  }
  return { status, install, executablePath };
}
