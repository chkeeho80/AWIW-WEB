import os from 'node:os';
import { execFile } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const INTERVAL_MS = 2000;
const MIB = 1024 ** 2;
// Power and core clock tell a GPU that is busy waiting apart from one that is computing (98% busy at a third of its power).
const GPU_ARGS = ['--query-gpu=uuid,name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw,clocks.sm', '--format=csv,noheader,nounits'];
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const clean = value => String(value ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 240);
const numeric = (value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) => {
  if (!/^-?\d+(?:\.\d+)?$/.test(String(value).trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= minimum && number <= maximum ? number : null;
};
const memoryBytes = value => {
  const mib = numeric(value), bytes = mib === null ? null : Math.round(mib * MIB);
  return Number.isSafeInteger(bytes) ? bytes : null;
};

function csvFields(line) {
  const fields = []; let field = '', quoted = false;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') { field += '"'; index++; }
      else quoted = !quoted;
    } else if (character === ',' && !quoted) { fields.push(field.trim()); field = ''; }
    else field += character;
  }
  if (quoted) return null;
  fields.push(field.trim()); return fields;
}

export function parseNvidiaResources(output) {
  if (typeof output !== 'string' || output.length > 65536) return [];
  const result = [], ids = new Set();
  for (const [index, line] of output.trim().split(/\r?\n/).slice(0, 64).entries()) {
    const fields = csvFields(line);
    if ((fields?.length !== 6 && fields?.length !== 8) || !clean(fields[1])) continue;
    const [uuid, name, usage, used, total, temperature, power, clock] = fields;
    const id = uuid && !/^(?:\[?N\/A\]?|not supported)$/i.test(uuid) ? clean(uuid) : `nvidia-${index}`;
    if (ids.has(id)) continue;
    ids.add(id);
    const capacity = memoryBytes(total), memoryTotalBytes = capacity > 0 ? capacity : null, memoryUsed = memoryBytes(used);
    result.push({ id, name: clean(name), usagePercent: numeric(usage, 0, 100),
      memoryUsedBytes: memoryTotalBytes !== null && memoryUsed > memoryTotalBytes ? null : memoryUsed,
      memoryTotalBytes, temperatureC: numeric(temperature, -100, 300),
      ...(fields.length === 8 ? { powerW: numeric(power, 0, 5000), smClockMHz: numeric(clock, 0, 10000) } : {}) });
  }
  return result;
}

function cpuCounters(cores) {
  if (!Array.isArray(cores) || !cores.length) return null;
  const counters = [];
  for (const core of cores) {
    const times = ['user', 'nice', 'sys', 'idle', 'irq'].map(key => core?.times?.[key]);
    if (times.some(value => !Number.isFinite(value) || value < 0)) return null;
    counters.push({ idle: times[3], total: times.reduce((sum, value) => sum + value, 0) });
  }
  return counters;
}

export function cpuUsagePercent(previous, current) {
  if (!previous || !current || previous.length !== current.length) return null;
  let total = 0, idle = 0;
  for (let index = 0; index < current.length; index++) {
    const elapsed = current[index].total - previous[index].total;
    const idleElapsed = current[index].idle - previous[index].idle;
    // CPU hot-plug, clock resets or malformed counters must not become fake load.
    if (!Number.isFinite(elapsed) || !Number.isFinite(idleElapsed) || elapsed < 0 || idleElapsed < 0 || idleElapsed > elapsed) return null;
    total += elapsed; idle += idleElapsed;
  }
  return total > 0 ? Math.round((1 - idle / total) * 1000) / 10 : null;
}

// Requested snapshots only: no permanent timer, no Comfy connection, no inventory
// scan. Concurrent browser requests share one bounded nvidia-smi invocation.
export function createComfyResourceMonitor({ systemOs = os, execFileImpl = execFile, clock = () => performance.now(), now = () => new Date(), intervalMs = INTERVAL_MS, gpuTimeoutMs = 1500, gpuRetryMs = 30000 } = {}) {
  let previousCpu = null, previousCpuAt = null, cached = null, cachedAt = -Infinity, pending = null, closed = false;
  let gpuFailures = 0, nextGpuAt = -Infinity, cancelGpu = null, activeChild = null, childExit = null;

  function queryGpu() {
    return new Promise((resolve, reject) => {
      let child, settled = false;
      const finish = (error, output) => {
        if (settled) return;
        settled = true; clearTimeout(timer); if (cancelGpu === cancel) cancelGpu = null;
        if (error) reject(error); else resolve(parseNvidiaResources(String(output)));
      };
      const cancel = () => { try { child?.kill(); } catch {} finish(new Error('GPU sample canceled.')); };
      const timer = setTimeout(cancel, gpuTimeoutMs + 100);
      cancelGpu = cancel;
      try {
        child = execFileImpl('nvidia-smi', GPU_ARGS, { encoding: 'utf8', shell: false, windowsHide: true, timeout: gpuTimeoutMs, maxBuffer: 65536, env: { ...process.env, LANG: 'C', LC_ALL: 'C' } }, finish);
        if (child?.once && child.exitCode == null) {
          activeChild = child;
          const exit = new Promise(done => child.once('close', done)); childExit = exit;
          void exit.then(() => { if (activeChild === child) { activeChild = null; childExit = null; } });
        }
      } catch (error) { finish(error); }
    });
  }

  async function sample(measuredAt) {
    const sampledAt = now().toISOString();
    let counters = null, totalBytes = null, usedBytes = null;
    try { counters = cpuCounters(systemOs.cpus()); } catch {}
    // A resumed tab should not present the average over a long inactive period
    // as current CPU usage. Prime again, then use the next requested interval.
    if (previousCpuAt === null || measuredAt - previousCpuAt > 10000 || measuredAt < previousCpuAt) previousCpu = null;
    const usagePercent = cpuUsagePercent(previousCpu, counters); previousCpu = counters; previousCpuAt = measuredAt;
    try {
      const total = systemOs.totalmem(), free = systemOs.freemem();
      if (Number.isSafeInteger(total) && total > 0) totalBytes = total;
      if (totalBytes !== null && Number.isSafeInteger(free) && free >= 0 && free <= total) usedBytes = total - free;
    } catch {}
    let gpus = [];
    if (['win32', 'linux'].includes(systemOs.platform()) && clock() >= nextGpuAt && !closed && !activeChild) {
      try {
        gpus = await queryGpu();
        if (!gpus.length) throw new Error('No GPU samples.');
        gpuFailures = 0; nextGpuAt = -Infinity;
      } catch {
        gpuFailures++; nextGpuAt = clock() + Math.min(300000, gpuRetryMs * 2 ** Math.min(gpuFailures - 1, 4));
      }
    }
    return { sampledAt, cpu: { usagePercent }, memory: { usedBytes, totalBytes }, gpus, gpuStatus: gpus.length ? 'available' : 'unavailable', intervalMs };
  }

  async function snapshot() {
    if (closed) throw fail(503, 'Resource monitoring is closing.');
    if (pending) return structuredClone(await pending);
    if (cached && clock() - cachedAt >= 0 && clock() - cachedAt < intervalMs) return structuredClone(cached);
    const measuredAt = clock();
    pending = sample(measuredAt).then(value => { cached = value; cachedAt = measuredAt; return value; }).finally(() => { pending = null; });
    return structuredClone(await pending);
  }

  async function close() {
    closed = true;
    if (cancelGpu) cancelGpu();
    else { try { activeChild?.kill(); } catch {} }
    try { await pending; } catch {}
    if (childExit) {
      let timer;
      await Promise.race([childExit, new Promise(done => { timer = setTimeout(done, 1000); })]);
      clearTimeout(timer);
    }
  }
  return { snapshot, close };
}
