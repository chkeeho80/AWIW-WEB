import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { resolveHubModelPaths } from './comfy-model-hub-paths.mjs';

const exec = promisify(execFile);
const INVENTORY_SCRIPT = '$ErrorActionPreference="Stop"; $physical=@(Get-PhysicalDisk | Select-Object UniqueId,SerialNumber,MediaType); $disks=@(Get-Disk | Select-Object Number,UniqueId,SerialNumber); $partitions=@(Get-Partition | Select-Object DiskNumber,AccessPaths); [pscustomobject]@{physical=$physical;disks=$disks;partitions=$partitions}|ConvertTo-Json -Depth 5 -Compress';
const supportedRoles = new Set(['diffusion_models', 'checkpoints', 'text_encoders', 'vae', 'loras']);
const rows = value => Array.isArray(value) ? value : value ? [value] : [];
const identity = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const mediaType = value => value === 3 || /^(hdd|3)$/i.test(String(value)) ? 'hdd' : value === 4 || /^(ssd|4)$/i.test(String(value)) ? 'ssd' : 'unknown';
const boundedName = name => typeof name === 'string' && name.length > 0 && name.length <= 2048 && !/[\0:]/.test(name) && !/^[\\/]/.test(name) && !name.split(/[\\/]/).some(piece => !piece || piece === '.' || piece === '..');

// A fixed drive letter says nothing about its underlying media. Match the
// partition's disk to an unambiguous physical identity before calling it an HDD.
export function videoStorageVolumes(inventory = {}) {
  const physical = rows(inventory.physical), disks = rows(inventory.disks), output = [];
  for (const partition of rows(inventory.partitions)) {
    const disk = disks.find(item => Number(item.Number) === Number(partition.DiskNumber));
    if (!disk) continue;
    let matches = physical.filter(item => identity(disk.UniqueId) && identity(item.UniqueId) === identity(disk.UniqueId));
    if (!matches.length && identity(disk.SerialNumber)) matches = physical.filter(item => identity(item.SerialNumber) === identity(disk.SerialNumber));
    const type = matches.length === 1 ? mediaType(matches[0].MediaType) : 'unknown';
    for (const mount of rows(partition.AccessPaths)) {
      if (typeof mount !== 'string' || !/^[a-z]:[\\/]/i.test(mount)) continue;
      output.push({ path: path.win32.normalize(mount), mediaType: type, diskNumber: disk.Number });
    }
  }
  return output.sort((a, b) => b.path.length - a.path.length);
}

export function storageForVideoPath(filename, volumes) {
  if (typeof filename !== 'string' || !/^[a-z]:[\\/]/i.test(filename)) return { mediaType: 'unknown', drive: null };
  const normalized = path.win32.normalize(filename).toLowerCase();
  const volume = volumes.find(item => {
    const prefix = path.win32.normalize(item.path).toLowerCase().replace(/[\\/]+$/, '') + '\\';
    return normalized.startsWith(prefix);
  });
  return { mediaType: volume?.mediaType || 'unknown', drive: volume?.path || null };
}

export function createVideoStorageInspector({ getContext, resolvePaths = resolveHubModelPaths, queryInventory, platform = process.platform, clock = Date.now, inventoryTtlMs = 300000, pathTtlMs = 30000 } = {}) {
  const controller = new AbortController(); let cachedInventory, inventoryPromise, closed = false;
  const pathCache = new Map(), pending = new Set();
  const query = queryInventory || (async () => {
    if (platform !== 'win32') return { physical: [], disks: [], partitions: [] };
    const powershell = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout } = await exec(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', INVENTORY_SCRIPT], { windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024, signal: controller.signal });
    return JSON.parse(stdout);
  });
  async function inventory() {
    if (cachedInventory && clock() < cachedInventory.until) return cachedInventory;
    if (inventoryPromise) return inventoryPromise;
    inventoryPromise = (async () => {
      try { const value = await query(); return cachedInventory = { volumes: videoStorageVolumes(value), checkedAt: new Date(clock()).toISOString(), until: clock() + inventoryTtlMs, issue: null }; }
      catch { return cachedInventory = { volumes: [], checkedAt: new Date(clock()).toISOString(), until: clock() + Math.min(inventoryTtlMs, 30000), issue: 'Storage media type could not be read. Model loading speed is unknown.' }; }
    })().finally(() => { inventoryPromise = null; });
    return inventoryPromise;
  }
  async function resolveModel(folders, item) {
    const matches = [];
    for (const folder of folders[item.role] || []) {
      const root = await realpath(folder.path).catch(() => null); if (!root) continue;
      const filename = path.resolve(root, ...item.name.split(/[\\/]/));
      if (!filename.startsWith(root.endsWith(path.sep) ? root : root + path.sep)) continue;
      try {
        const info = await lstat(filename);
        if (!info.isFile() && !info.isSymbolicLink()) continue;
        const actual = await realpath(filename), actualInfo = await lstat(actual);
        if (!actualInfo.isFile()) continue;
        if (!matches.includes(actual)) matches.push(actual);
      } catch (error) { if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) throw error; }
    }
    return matches;
  }
  async function inspect(environmentId, models = []) {
    if (closed) return { models: [], issues: ['Storage inspection is shutting down.'], checkedAt: new Date(clock()).toISOString() };
    const requests = rows(models).filter(item => supportedRoles.has(item?.role) && boundedName(item?.name)).slice(0, 2048);
    const unique = [...new Map(requests.map(item => [item.role + ':' + item.name, { role: item.role, name: item.name }])).values()];
    let context, configured;
    try { context = await getContext(environmentId); configured = await resolvePaths(context); }
    catch (error) { return { models: unique.map(item => ({ ...item, path: null, mediaType: 'unknown', drive: null })), issues: [error.message], checkedAt: new Date(clock()).toISOString() }; }
    const hardware = await inventory(), key = environmentId + ':' + configured.fingerprint + ':' + JSON.stringify(unique);
    let found = pathCache.get(key);
    if (!found || clock() >= found.until) {
      const values = [];
      // Limit filesystem metadata concurrency, particularly for HDD model folders.
      for (let offset = 0; offset < unique.length; offset += 12) {
        values.push(...await Promise.all(unique.slice(offset, offset + 12).map(async item => ({ ...item, candidates: await resolveModel(configured.folders, item) }))));
      }
      found = { until: clock() + pathTtlMs, values }; pathCache.set(key, found);
      while (pathCache.size > 16) pathCache.delete(pathCache.keys().next().value);
    }
    const issues = hardware.issue ? [hardware.issue] : [];
    const result = found.values.map(({ candidates, ...item }) => {
      if (!candidates.length) return { ...item, path: null, mediaType: 'unknown', drive: null };
      const storage = candidates.map(filename => storageForVideoPath(filename, hardware.volumes));
      // Duplicate configured names have no uniquely established source. Never
      // claim a precise path merely because one search root came first.
      if (candidates.length > 1) return { ...item, path: null, candidates, mediaType: storage.every(value => value.mediaType === storage[0].mediaType) ? storage[0].mediaType : 'unknown', drive: null, ambiguous: true };
      return { ...item, path: candidates[0], ...storage[0] };
    });
    return { models: result, issues, checkedAt: hardware.checkedAt };
  }
  return {
    inspect(environmentId, models) {
      const operation = inspect(environmentId, models); pending.add(operation);
      operation.then(() => pending.delete(operation), () => pending.delete(operation)); return operation;
    },
    close() { closed = true; controller.abort(); return Promise.allSettled([...pending]); },
  };
}
