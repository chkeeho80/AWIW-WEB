import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { realpath, stat, statfs } from 'node:fs/promises';
import { fail as appFail } from './app-error.mjs';

const GUIDES = {
  portable: 'https://docs.comfy.org/installation/comfyui_portable_windows',
  manual: 'https://docs.comfy.org/installation/manual_install',
  requirements: 'https://docs.comfy.org/installation/system_requirements',
};
const TIMEOUT_MS = 5000;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MIB = 1024 ** 2;
const clean = (value, limit = 240) => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, limit);
const nullableText = value => clean(value) || null;
const fail = (code, message) => appFail(400, message, code);
const array = value => value == null ? [] : Array.isArray(value) ? value : [value];
function bytes(value) {
  const result = Number(value);
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}
function vendor(value) {
  const name = String(value).toLowerCase();
  if (/nvidia|10de/.test(name)) return 'nvidia';
  if (/advanced micro devices|\bamd\b|\bati\b|1002/.test(name)) return 'amd';
  if (/intel|8086/.test(name)) return 'intel';
  if (/apple/.test(name)) return 'apple';
  return 'unknown';
}

// Installation guidance is intentionally separate from compatibility or speed
// claims. A detected vendor does not prove that a specific GPU/driver is supported.
export function buildComfyRecommendation({ platform, arch, gpus = [], cpuOnlyConfirmed = false } = {}) {
  const accelerator = ['nvidia', 'amd', 'intel', 'apple'].find(value => gpus.some(gpu => gpu.vendor === value)) || 'unknown';
  if (!['win32', 'darwin', 'linux'].includes(platform)) return { method: 'review', accelerator, reason: 'unsupported-platform', guideUrl: GUIDES.requirements };
  if (platform === 'darwin' && arch === 'arm64') return { method: 'manual', accelerator: 'apple', reason: 'apple-silicon', guideUrl: GUIDES.manual };
  if (cpuOnlyConfirmed && gpus.length === 0) return { method: 'manual', accelerator: 'cpu', reason: 'cpu-only', guideUrl: GUIDES.manual };
  if (platform === 'linux') return { method: 'manual', accelerator, reason: 'linux', guideUrl: GUIDES.manual };
  if (platform === 'win32' && arch === 'x64' && ['nvidia', 'amd', 'intel'].includes(accelerator)) return { method: 'portable', accelerator, reason: 'windows-gpu', guideUrl: GUIDES.portable };
  if (platform === 'win32' && arch !== 'x64') return { method: 'review', accelerator, reason: 'unsupported-platform', guideUrl: GUIDES.requirements };
  return { method: 'review', accelerator, reason: 'unknown-gpu', guideUrl: GUIDES.requirements };
}

function csvColumns(line) {
  const fields = []; let current = '', quoted = false;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') { current += '"'; index++; }
      else quoted = !quoted;
    } else if (character === ',' && !quoted) { fields.push(current.trim()); current = ''; }
    else current += character;
  }
  if (quoted) throw new Error('Invalid GPU CSV');
  fields.push(current.trim()); return fields;
}
function nvidiaGpus(output) {
  return output.trim().split(/\r?\n/).filter(Boolean).map(line => {
    const [name, memory, driver] = csvColumns(line);
    if (!name || driver === undefined) throw new Error('Invalid NVIDIA GPU response');
    return { name: clean(name), vendor: 'nvidia', vramBytes: /^\d+(?:\.\d+)?$/.test(memory) ? bytes(Number(memory) * MIB) : null, driverVersion: /^(?:\[?N\/A\]?|not supported)$/i.test(driver) ? null : nullableText(driver) };
  });
}
function windowsGpus(output) {
  return array(JSON.parse(output.replace(/^\uFEFF/, '') || '[]')).filter(row => row && row.Name).map(row => ({
    name: clean(row.Name), vendor: vendor([row.Name, row.AdapterCompatibility, row.PNPDeviceID].join(' ')),
    // Win32_VideoController.AdapterRAM can overflow at 4 GiB. Never use it,
    // including apparently small values that might already have wrapped around.
    vramBytes: null, driverVersion: nullableText(row.DriverVersion),
  }));
}
function linuxGpus(output) {
  const found = [];
  for (const line of output.split(/\r?\n/)) {
    const fields = [...line.matchAll(/"((?:\\.|[^"\\])*)"/g)].map(match => match[1].replace(/\\(["\\])/g, '$1'));
    if (!/^(?:VGA compatible|3D|Display) controller$/i.test(fields[0] || '')) continue;
    const name = clean([fields[1], fields[2]].filter(Boolean).join(' '));
    if (name) found.push({ name, vendor: vendor(name), vramBytes: null, driverVersion: null });
  }
  return found;
}
function profilerMemory(value) {
  const match = String(value || '').match(/^([\d.]+)\s*(MB|GB|MiB|GiB)$/i);
  return match ? bytes(Number(match[1]) * (/^g/i.test(match[2]) ? 1024 ** 3 : MIB)) : null;
}
function macGpus(output) {
  const data = JSON.parse(output);
  return array(data.SPDisplaysDataType).filter(row => row && row.sppci_model).map(row => {
    const name = clean(row.sppci_model), maker = vendor([name, row.spdisplays_vendor].join(' '));
    return { name, vendor: maker, vramBytes: maker === 'apple' ? null : profilerMemory(row.spdisplays_vram), driverVersion: nullableText(row.spdisplays_driver_version) };
  });
}
function mergeGpus(primary, fallback) {
  const result = primary.map(gpu => ({ ...gpu }));
  const remaining = primary.map(gpu => ({ ...gpu })), inventory = [...fallback];
  const nameKey = value => value.toLowerCase().replace(/\s+/g, ' ').trim();
  // Exact names get first choice: if nvidia-smi can only read one adapter,
  // another NVIDIA adapter earlier in the OS inventory must not disappear.
  for (let index = remaining.length - 1; index >= 0; index--) {
    const match = inventory.findIndex(gpu => gpu.vendor === remaining[index].vendor && nameKey(gpu.name) === nameKey(remaining[index].name));
    if (match >= 0) { remaining.splice(index, 1); inventory.splice(match, 1); }
  }
  // Names can differ between PCI, WMI and nvidia-smi. Match remaining NVIDIA
  // entries one-for-one, preserving multiple physical GPUs with the same name.
  for (const gpu of inventory) {
    const index = gpu.vendor === 'nvidia' ? remaining.findIndex(entry => entry.vendor === 'nvidia') : -1;
    if (index >= 0) remaining.splice(index, 1);
    else result.push(gpu);
  }
  return result;
}
function bounded(promise, timeoutMs = TIMEOUT_MS) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('System lookup timed out.'), { code: 'ETIMEDOUT' })), timeoutMs); })]).finally(() => clearTimeout(timer));
}

// Dependencies are injectable for fixture-only tests. Browser input is limited
// to a filesystem path and is never interpolated into a subprocess command.
export function createComfySystemInspector({ systemOs = os, execFileImpl = execFile, fileSystem = { realpath, stat, statfs }, cwd = () => process.cwd() } = {}) {
  function command(file, args) {
    return new Promise((resolve, reject) => {
      execFileImpl(file, args, { encoding: 'utf8', shell: false, windowsHide: true, timeout: TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES, env: { ...process.env, LANG: 'C', LC_ALL: 'C' } }, (error, stdout) => error ? reject(error) : resolve(String(stdout)));
    });
  }
  function storagePath(value, platform) {
    const pathApi = platform === 'win32' ? path.win32 : path.posix;
    const selected = value === undefined || value === '' ? cwd() : value;
    if (typeof selected !== 'string' || selected.length > 4096 || /[\u0000-\u001f]/.test(selected) || !pathApi.isAbsolute(selected) || /^[\\/]{2}/.test(selected)) throw fail('invalid-storage-path', 'Choose an absolute local folder or drive path.');
    return selected;
  }
  async function inspectStorage(selected, issues) {
    try {
      const resolved = await bounded(fileSystem.realpath(selected));
      if (/^[\\/]{2}/.test(resolved)) throw fail('invalid-storage-path', 'Choose a local folder or drive path.');
      const info = await bounded(fileSystem.stat(resolved));
      if (!info.isDirectory()) { issues.push({ code: 'storage-not-directory', message: 'Choose an existing folder to inspect its available disk space.' }); return null; }
      const infoFs = await bounded(fileSystem.statfs(resolved, { bigint: true }));
      const totalBytes = bytes(BigInt(infoFs.bsize) * BigInt(infoFs.blocks));
      const available = BigInt(infoFs.bavail);
      const freeBytes = bytes(BigInt(infoFs.bsize) * (available < 0n ? 0n : available));
      if (totalBytes === null || freeBytes === null || totalBytes === 0) throw new Error('Disk capacity unavailable');
      return { path: resolved, totalBytes, freeBytes: Math.min(totalBytes, freeBytes) };
    } catch (error) {
      if (error.code === 'invalid-storage-path') throw error;
      const code = error.code === 'ENOENT' ? 'storage-path-not-found' : error.code === 'ETIMEDOUT' ? 'storage-scan-timeout' : 'storage-unavailable';
      issues.push({ code, message: code === 'storage-path-not-found' ? 'The selected folder does not exist. Choose an existing folder or drive.' : code === 'storage-scan-timeout' ? 'Checking available disk space timed out.' : 'Available disk space could not be read for the selected folder.' });
      return null;
    }
  }
  return async function inspectComfySystem({ path: selectedPath } = {}) {
    const platform = systemOs.platform(), arch = systemOs.arch(), issues = [];
    const selected = storagePath(selectedPath, platform);
    const cores = systemOs.cpus();
    const result = {
      platform, arch, osName: clean(systemOs.version?.() || `${systemOs.type()} ${systemOs.release()}`),
      cpu: { name: clean(cores[0]?.model) || 'Unknown CPU', cores: cores.length || systemOs.availableParallelism() },
      memory: { totalBytes: bytes(systemOs.totalmem()) }, gpus: [], storage: null, issues,
    };
    const probes = [];
    if (platform === 'win32' || platform === 'linux') probes.push({ id: 'nvidia', run: () => command('nvidia-smi', ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits']).then(nvidiaGpus) });
    if (platform === 'win32') probes.push({ id: 'inventory', run: () => command('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); @(Get-CimInstance -ClassName Win32_VideoController | Select-Object Name,AdapterCompatibility,DriverVersion,PNPDeviceID) | ConvertTo-Json -Compress -Depth 3"]).then(windowsGpus) });
    if (platform === 'linux') probes.push({ id: 'inventory', run: () => command('lspci', ['-mm']).then(linuxGpus) });
    if (platform === 'darwin') probes.push({ id: 'inventory', run: () => command('/usr/sbin/system_profiler', ['SPDisplaysDataType', '-json']).then(macGpus) });
    const [storage, detections] = await Promise.all([
      inspectStorage(selected, issues),
      Promise.allSettled(probes.map(probe => probe.run())),
    ]);
    result.storage = storage;
    const primary = [], fallback = [];
    detections.forEach((entry, index) => {
      if (entry.status === 'fulfilled') (probes[index].id === 'nvidia' ? primary : fallback).push(...entry.value);
    });
    result.gpus = mergeGpus(primary, fallback);
    const inventoryFailed = detections.some((entry, index) => probes[index].id === 'inventory' && entry.status === 'rejected');
    if (!result.gpus.length) issues.push({ code: 'gpu-unknown', message: 'No GPU could be identified. This does not confirm that the computer has no GPU.' });
    if (inventoryFailed || !result.gpus.length && detections.some(entry => entry.status === 'rejected')) {
      const timedOut = detections.some(entry => entry.status === 'rejected' && (entry.reason?.killed || entry.reason?.code === 'ETIMEDOUT'));
      issues.push({ code: timedOut ? 'gpu-scan-timeout' : 'gpu-scan-incomplete', message: timedOut ? 'A GPU lookup timed out. Available results are shown.' : 'Some GPU information could not be read. Available results are shown.' });
    }
    // Integrated graphics (an AMD or Intel chip beside a discrete card) never reports dedicated memory;
    // warn only when that could be the card Comfy runs on: no GPU has known memory, or an NVIDIA card lacks it.
    const unknownMemory = result.gpus.filter(gpu => gpu.vramBytes === null && gpu.vendor !== 'apple');
    if (unknownMemory.length && (!result.gpus.some(gpu => Number.isFinite(gpu.vramBytes) && gpu.vramBytes > 0) || unknownMemory.some(gpu => gpu.vendor === 'nvidia'))) issues.push({ code: 'gpu-memory-unavailable', message: 'Dedicated memory could not be confirmed for every GPU. System RAM is reported separately.' });
    if (result.gpus.some(gpu => gpu.vendor === 'apple')) issues.push({ code: 'gpu-unified-memory', message: 'Apple graphics uses unified memory. System RAM is not reported as dedicated GPU memory.' });
    result.recommendation = buildComfyRecommendation(result);
    return result;
  };
}

export const inspectComfySystem = createComfySystemInspector();
