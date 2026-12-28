import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { plainRecoveryPath } from './comfy-recovery-storage.mjs';
import { containsPath } from './file-paths.mjs';
import { fail } from './app-error.mjs';

// A change of ComfyUI or of a node's Python parts copies the whole Python environment before a change, so a failed change can be put back.
// Once a later change has finished those copies are never read again, yet nothing removed them (4–5 GB each).
// This lists them and removes the ones asked for. The version before the present ComfyUI always stays, and so do the
// newest copy (unless its change failed and was put back) and any copy an action is still using. Removal first renames a copy into one hidden folder (instant, on the same drive),
// then deletes that folder in the background; whatever is left there is deleted again on the next read.
const KINDS = ['management', 'python'];
const ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const REMOVING = '.awiw-removing', SIZES = '.awiw-backup-sizes.json';
// A removed custom node waits in <base>/custom-nodes/<review id>/<name> so it can be put back; purging one renames
// it into the same hidden folder under this prefix, so the update-copy list above never counts it.
const NODE = 'node-';
const missing = error => { if (error.code === 'ENOENT') return null; throw error; };

async function treeBytes(root) {
  let bytes = 0;
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true }).catch(missing) || [];
    const files = entries.filter(entry => entry.isFile());
    // Sizes are read 64 at a time and added only after each read: `bytes += await …` would lose concurrent additions.
    for (let index = 0; index < files.length; index += 64) {
      const sizes = await Promise.all(files.slice(index, index + 64).map(entry => lstat(join(directory, entry.name)).then(info => info.size, missing)));
      for (const size of sizes) bytes += size || 0;
    }
    for (const entry of entries) if (entry.isDirectory()) await walk(join(directory, entry.name));
  }
  await walk(root); return bytes;
}

export function createComfyRecoveryBackups({ baseFor, jobsFor, coreFor = () => '', isBusy = () => false, saveJobs = async () => {} }) {
  const measuring = new Map(), removing = new Map(), sizes = new Map();
  async function savedSizes(base) {
    if (!sizes.has(base)) sizes.set(base, await readFile(join(base, SIZES), 'utf8').then(JSON.parse).catch(() => ({})));
    return sizes.get(base);
  }
  const saveSizes = base => writeFile(join(base, SIZES), JSON.stringify(sizes.get(base) || {})).catch(() => {});
  async function copies(env) {
    const base = baseFor(env), found = [], jobs = jobsFor(env);
    for (const kind of KINDS) {
      for (const entry of await readdir(join(base, kind), { withFileTypes: true }).catch(missing) || []) {
        if (!entry.isDirectory() || !ID.test(entry.name)) continue;
        const path = join(base, kind, entry.name), info = await lstat(path).catch(missing);
        if (!info || info.isSymbolicLink()) continue;
        const job = jobs.filter(item => typeof item.backup === 'string' && containsPath(path, item.backup)).at(-1);
        found.push({ id: entry.name, kind, path, job, createdAt: (job?.startedAt && new Date(job.startedAt)) || info.birthtime || info.mtime });
      }
    }
    return { base, found: found.sort((a, b) => b.createdAt - a.createdAt) };
  }
  function measure(base, list) {
    if (measuring.has(base)) return;
    const task = (async () => {
      const known = await savedSizes(base);
      for (const copy of list) if (!Number.isFinite(known[copy.id])) { known[copy.id] = await treeBytes(copy.path); await saveSizes(base); }
    })().catch(() => {}).finally(() => measuring.delete(base));
    measuring.set(base, task);
  }
  function clean(base) {
    if (removing.has(base)) return;
    const task = (async () => {
      const folder = join(base, REMOVING);
      // Read again after each pass: a later removal can rename more copies in while this one deletes.
      for (let names; (names = (await readdir(folder).catch(missing) || []).filter(name => ID.test(name.startsWith(NODE) ? name.slice(NODE.length) : name))).length;) {
        for (const name of names) {
          await rm(join(folder, name), { recursive: true, force: true, maxRetries: 3 });
          const known = await savedSizes(base); delete known[name]; await saveSizes(base);
        }
      }
    })().catch(() => {}).finally(() => removing.delete(base));
    removing.set(base, task);
  }
  async function list(env) {
    const { base, found } = await copies(env), known = await savedSizes(base), busy = Boolean(isBusy(env.id));
    const waiting = (await readdir(join(base, REMOVING)).catch(missing) || []).filter(name => ID.test(name));
    if (waiting.length) clean(base);
    if (found.some(copy => !Number.isFinite(known[copy.id]))) measure(base, found);
    const core = coreFor(env), backups = found.map((copy, index) => {
      const keep = Boolean(core) && containsPath(copy.path, core) || index === 0 && !['restored', 'not-needed'].includes(copy.job?.recovery);
      const active = ['queued', 'running'].includes(copy.job?.status);
      return { id: copy.id, kind: copy.kind, createdAt: copy.createdAt.toISOString(), name: copy.job?.name || null,
        status: copy.job?.status || null, bytes: Number.isFinite(known[copy.id]) ? known[copy.id] : null,
        keep, removable: !keep && !active && !busy };
    });
    const jobs = jobsFor(env), restored = new Set(jobs.filter(job => job.kind === 'node-restore' && job.status === 'complete').map(job => job.target));
    const removedNodes = jobs.filter(job => job.kind === 'node-remove' && job.status === 'complete' && job.backup && !job.purgedAt && !restored.has(job.backup))
      .map(job => ({ jobId: job.id, name: job.name || null, removedAt: job.finishedAt || null }));
    return { backups, removedNodes, measuring: measuring.has(base), busy,
      removing: waiting.length ? { count: waiting.length, bytes: waiting.reduce((sum, id) => sum + (known[id] || 0), 0) } : null };
  }
  async function prune(env, body) {
    const ids = body?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.length > 64 || ids.some(id => typeof id !== 'string' || !ID.test(id)) || new Set(ids).size !== ids.length)
      throw fail(400, 'Choose the exact backups to remove.');
    if (isBusy(env.id)) throw fail(409, 'A ComfyUI change is running. Remove backups after it finishes.');
    const { base, found } = await copies(env), current = await list(env);
    const chosen = ids.map(id => ({ copy: found.find(item => item.id === id), row: current.backups.find(item => item.id === id) }));
    if (chosen.some(({ row }) => !row)) throw fail(409, 'A chosen backup is no longer there. Read the list again.');
    if (chosen.some(({ row }) => !row.removable)) throw fail(409, 'The version before this ComfyUI, the newest backup and backups of running changes stay.');
    const folder = join(base, REMOVING); await mkdir(folder, { recursive: true }); await plainRecoveryPath(folder);
    for (const { copy } of chosen) {
      await plainRecoveryPath(copy.path);
      await rename(copy.path, join(folder, copy.id)).catch(error => {
        throw fail(409, `A backup could not be moved for removal (${error.code || 'error'}). Close programs using it and try again.`);
      });
    }
    clean(base);
    return list(env);
  }
  // Custom nodes › removed nodes › delete for good: the node's recovery folder goes, and its removal is marked so
  // the screen stops offering to put it back.
  async function purgeNode(env, body) {
    const jobId = body?.jobId;
    if (typeof jobId !== 'string' || !ID.test(jobId) || Object.keys(body).some(key => key !== 'jobId')) throw fail(400, 'Choose the exact removed node to delete.');
    if (isBusy(env.id)) throw fail(409, 'A ComfyUI change is running. Delete removed nodes after it finishes.');
    const base = baseFor(env), jobs = jobsFor(env), job = jobs.find(item => item.id === jobId && item.kind === 'node-remove' && item.status === 'complete');
    if (!job || !job.backup || job.purgedAt || jobs.some(item => item.kind === 'node-restore' && item.status === 'complete' && item.target === job.backup)) throw fail(404, 'This removed node is no longer waiting to be put back.');
    // Only <base>/custom-nodes/<review id>/<name>: the review id folder is what goes.
    const parts = relative(join(base, 'custom-nodes'), job.backup).split(sep);
    if (parts.length !== 2 || !ID.test(parts[0]) || !parts[1] || parts[1].startsWith('.')) throw fail(409, 'This removed node is not in the recovery folder AWIW manages.');
    const holder = dirname(job.backup), info = await lstat(holder).catch(missing);
    if (info && !info.isSymbolicLink()) {
      const folder = join(base, REMOVING); await mkdir(folder, { recursive: true }); await plainRecoveryPath(folder);
      await plainRecoveryPath(holder);
      await rename(holder, join(folder, NODE + parts[0])).catch(error => {
        throw fail(409, `The removed node could not be deleted (${error.code || 'error'}). Close programs using it and try again.`);
      });
      clean(base);
    }
    job.purgedAt = new Date().toISOString(); await saveJobs();
    return { jobId, name: job.name, purgedAt: job.purgedAt };
  }
  return { list, prune, purgeNode };
}
