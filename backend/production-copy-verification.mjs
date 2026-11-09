import { lstat, realpath, readFile } from 'node:fs/promises';
import { join, resolve, dirname, isAbsolute } from 'node:path';

const statSignature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
const savedSignature = info => [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');
const identifier = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

async function verifiedCopy(dataDir, assembly, asset, io, directoryPath) {
  if (!identifier.test(assembly?.id || '')) return false;
  try {
    const journalRoot = resolve(dataDir, 'director-film-save'), filename = join(journalRoot, assembly.id + '.json');
    const info = await io.lstat(filename);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 256 * 1024
      || resolve(await directoryPath(journalRoot)) !== journalRoot || resolve(await io.realpath(filename)) !== filename) return false;
    const saved = JSON.parse(await io.readFile(filename, 'utf8'));
    if (saved?.version !== 1 || saved.id !== assembly.id || saved.projectId !== assembly.project_id
      || saved.environmentId !== assembly.environment_id || saved.deletedAt) return false;
    for (const copy of saved.copies || []) {
      if (copy.assetId !== asset?.id || typeof copy.path !== 'string' || typeof copy.folder !== 'string'
        || !isAbsolute(copy.path) || !isAbsolute(copy.folder) || dirname(resolve(copy.path)) !== resolve(copy.folder)
        || resolve(await directoryPath(copy.folder)) !== resolve(copy.folder) || resolve(await io.realpath(copy.path)) !== resolve(copy.path)) continue;
      const current = await io.lstat(copy.path), big = await io.lstat(copy.path, { bigint: true });
      if (current.isFile() && !current.isSymbolicLink() && savedSignature(current) === copy.signature && statSignature(big) === asset.signature) return true;
    }
  } catch { /* Missing or changed proof leaves the asset in the ordinary library. */ }
  return false;
}

// One owner pool across concurrent Gallery and production reads. Identical
// native checks share only a running promise; completed verdicts are never kept.
export function createProductionCopyVerifier({ dataDir, concurrency = 4, io = { lstat, realpath, readFile } } = {}) {
  const maximum = Math.max(1, Math.min(4, Math.floor(concurrency) || 4)), pending = new Map(), queue = [];
  let active = 0;
  function pump() {
    while (active < maximum && queue.length) {
      const task = queue.shift(); active++;
      void (async () => {
        let result = false;
        try { result = await verifiedCopy(dataDir, task.assembly, task.asset, io, task.directoryPath); }
        finally { active--; if (pending.get(task.key) === task.promise) pending.delete(task.key); task.resolve(result); pump(); }
      })();
    }
  }
  return {
    forProjection() {
      // Full file realpaths are checked individually. These parent checks are
      // shared within this read only, never trusted from an earlier read.
      const directories = new Map();
      const directoryPath = value => {
        if (!directories.has(value)) directories.set(value, io.realpath(value));
        return directories.get(value);
      };
      return (assembly, asset) => {
        const key = JSON.stringify([assembly?.id, assembly?.project_id, assembly?.environment_id, asset?.id, asset?.signature]);
        if (pending.has(key)) return pending.get(key);
        let finish;
        const promise = new Promise(resolve => { finish = resolve; });
        pending.set(key, promise); queue.push({ key, promise, resolve: finish, assembly, asset, directoryPath }); pump();
        return promise;
      };
    },
  };
}
