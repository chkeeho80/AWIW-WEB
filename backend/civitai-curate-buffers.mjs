import { mkdtemp, readFile, writeFile, rm, readdir, lstat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fail } from './civitai-client.mjs';

// Cursor pages can contain a head from every creator. Keep their metadata under
// a byte budget instead of making a large feed retain every image in memory.
export async function createCurateBuffers({ dataDir, maxBytes = 16 * 1024 * 1024, maxTotalBytes = 256 * 1024 * 1024 }) {
  const root = resolve(dataDir), inside = path => resolve(path).startsWith(root + sep);
  const removeDirectory = async path => { if (!inside(path)) throw new Error('Invalid Curate temporary directory.'); await rm(path, { recursive: true, force: true }); };
  // Only old directories created by this helper are eligible after a crash.
  // A separate running instance's recent spool and all user assets stay intact.
  for (const name of await readdir(root)) if (/^\.curate-query-[a-zA-Z0-9]{6}$/.test(name)) {
    const path = join(root, name), info = await lstat(path).catch(() => null);
    if (!inside(path) || !info?.isDirectory() || info.isSymbolicLink() || Date.now() - info.mtimeMs < 24 * 60 * 60_000) continue;
    try {
      const marker = join(path, 'owner.json'), markerInfo = await lstat(marker);
      if (!markerInfo.isFile() || markerInfo.isSymbolicLink() || markerInfo.size > 4096) continue;
      const owner = JSON.parse(await readFile(marker, 'utf8'));
      if (owner.kind !== 'awiw-curate-buffer-v1' || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) continue;
      let dead = false; try { process.kill(owner.pid, 0); } catch (error) { dead = error.code === 'ESRCH'; }
      if (dead) await removeDirectory(path);
    } catch { /* Missing ownership or uncertain liveness never permits deletion. */ }
  }
  const directory = await mkdtemp(join(root, '.curate-query-'));
  await writeFile(join(directory, 'owner.json'), JSON.stringify({ kind: 'awiw-curate-buffer-v1', pid: process.pid, createdAt: new Date().toISOString() }));
  const entries = new Map(), owners = new Map(), memory = new Map();
  let bytes = 0, totalBytes = 0, chain = Promise.resolve();
  const exclusive = task => { const result = chain.then(task); chain = result.catch(() => {}); return result; };
  function own(key, owner) { const entry = entries.get(key); if (!entry) throw new Error('Curate page buffer expired.'); entry.owners.add(owner); if (!owners.has(owner)) owners.set(owner, new Set()); owners.get(owner).add(key); }
  async function trim() {
    while (bytes > maxBytes && memory.size) {
      const key = memory.keys().next().value, entry = entries.get(key); memory.delete(key);
      if (!entry.disk) { await writeFile(join(directory, key), JSON.stringify(entry.items)); entry.disk = true; }
      entry.items = null; bytes -= entry.bytes;
    }
  }
  return {
    put(items, owner) { return exclusive(async () => { const serialized = JSON.stringify(items), key = createHash('sha256').update(serialized).digest('hex'), size = Buffer.byteLength(serialized); if (entries.has(key)) { own(key, owner); return key; } if (totalBytes + size > maxTotalBytes) throw fail(503, 'Temporary feed data is full. Close other feed pages or wait for their sessions to expire, then retry.'); entries.set(key, { items, bytes: size, owners: new Set(), disk: false }); own(key, owner); memory.set(key, true); bytes += size; totalBytes += size; await trim(); return key; }); },
    read(key) { return exclusive(async () => { const entry = entries.get(key); if (!entry) throw new Error('Curate page buffer expired.'); const items = entry.items || JSON.parse(await readFile(join(directory, key), 'utf8')); if (!entry.items) { entry.items = items; bytes += entry.bytes; } memory.delete(key); memory.set(key, true); await trim(); return items; }); },
    retain(owner, keys) { return exclusive(async () => { for (const key of keys) if (key) own(key, owner); }); },
    release(owner) { return exclusive(async () => { const keys = owners.get(owner); owners.delete(owner); for (const key of keys || []) { const entry = entries.get(key); if (!entry) continue; entry.owners.delete(owner); if (entry.owners.size) continue; entries.delete(key); totalBytes -= entry.bytes; if (entry.items) bytes -= entry.bytes; memory.delete(key); if (entry.disk) await rm(join(directory, key), { force: true }); } }); },
    async close() { await chain; entries.clear(); owners.clear(); memory.clear(); await removeDirectory(directory); },
  };
}
