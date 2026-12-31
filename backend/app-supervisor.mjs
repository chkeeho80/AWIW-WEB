import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, open, readFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const actions = new Set(['restart', 'stop', 'update']);
export const validUpdateOperation = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const restorableStates = new Set(['starting', 'starting-slow', 'running']);

export function createManagedActionRequest(deliver) {
  if (typeof deliver !== 'function') throw new TypeError('An IPC delivery callback is required.');
  return async (action, payload) => {
    if (!actions.has(action)) throw new TypeError('Unknown server action.');
    if (action === 'update' && !validUpdateOperation(payload?.operationId)) throw new TypeError('Use a valid update operation reference.');
    let delivered = false;
    try { delivered = await deliver({ type: 'awiw:action', action, ...(action === 'update' ? { operationId: payload.operationId } : {}) }); } catch {}
    if (delivered !== true) throw new Error('The server action could not be delivered.');
  };
}

export function compactRuntimeRestarts(items) {
  if (!Array.isArray(items)) return [];
  const result = [], seen = new Set();
  for (const item of items.slice(0, 32)) {
    if (!item || typeof item.environmentId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(item.environmentId)
      || typeof item.presetId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(item.presetId)
      || seen.has(item.environmentId)) continue;
    seen.add(item.environmentId);
    const entry = { environmentId: item.environmentId, presetId: item.presetId };
    // This is the private worker channel. Preserve one-time launch options,
    // without forwarding the runtime's process, command, logs, or history.
    if (item.config && typeof item.config === 'object' && !Array.isArray(item.config)) entry.config = structuredClone(item.config);
    result.push(entry);
  }
  return result;
}

export async function captureOwnedRuntimeRestarts(comfy) {
  const environments = await comfy.listEnvironments();
  const result = [];
  for (const environment of environments) {
    const { runtime } = await comfy.runtime.readRuntime({ environmentId: environment.id });
    if (runtime?.owned === true && restorableStates.has(runtime.state) && runtime.presetId) {
      result.push({ environmentId: environment.id, presetId: runtime.presetId, config: runtime.config });
    }
  }
  return compactRuntimeRestarts(result);
}

export async function restoreOwnedRuntimeRestarts(comfy, items, onError = () => {}) {
  for (const item of compactRuntimeRestarts(items)) {
    try { await comfy.runtime.startRuntime(item.config ? item : { ...item, view: 'summary' }); }
    catch (error) { onError({ environmentId: item.environmentId, message: error.message }); }
  }
}

// Only this parent's private child channel accepts lifecycle commands. No
// control port or PID-based process termination is involved.
export function createAppSupervisor({ spawnWorker, onReady = () => {}, onDiagnostic = () => {}, onUpdateEvent = () => {},
  maxCrashRestarts = 2, restartDelayMs = 500, newInstanceId = randomUUID, updateOperationId = null } = {}) {
  if (typeof spawnWorker !== 'function') throw new TypeError('spawnWorker is required.');
  if (!Number.isInteger(maxCrashRestarts) || maxCrashRestarts < 0 || !Number.isFinite(restartDelayMs) || restartDelayMs < 0) {
    throw new TypeError('Supervisor recovery bounds must be non-negative.');
  }
  if (updateOperationId !== null && !validUpdateOperation(updateOperationId)) throw new TypeError('Use a valid update operation reference.');
  const updateSessionId = updateOperationId;
  let current, state = 'idle', finished = false, crashRestarts = 0, restartTimer, looked = false;
  let resolveDone, resolveReady, rejectReady, readySettled = false;
  const done = new Promise(resolve => { resolveDone = resolve; });
  const firstReady = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  // Callers may await completion without awaiting the startup promise.
  firstReady.catch(() => {});
  const report = detail => { try { onDiagnostic(detail); } catch {} };

  function finish(result) {
    if (finished) return;
    finished = true;
    clearTimeout(restartTimer);
    state = result.ok ? 'stopped' : 'failed';
    if (!readySettled) { readySettled = true; rejectReady(new Error(result.reason)); }
    resolveDone(result);
  }

  function shutdown(record, action, operationId) {
    if (current !== record || finished) return;
    if (record.action === 'stop' || record.action === action) return;
    record.action = action;
    record.operationId = action === 'update' ? operationId : null;
    state = action === 'stop' ? 'stopping' : action === 'update' ? 'updating' : 'restarting';
    try {
      record.child.send({ type: 'awiw:shutdown', action, instanceId: record.instanceId, ...(action === 'update' ? { operationId } : {}) }, error => {
        if (error) report({ type: 'shutdown-channel-error', message: error.message });
      });
    } catch (error) { report({ type: 'shutdown-channel-error', message: error.message }); }
  }

  /** `repair`: the server first keeps its damaged files aside (backend/damaged-files.mjs). */
  function launch(restore = [], repair = false) {
    if (finished) return;
    state = 'starting';
    const record = { instanceId: newInstanceId(), ready: false, action: null, closed: false };
    current = record;
    try { record.child = spawnWorker({ instanceId: record.instanceId, restore, repair }); }
    catch (error) { finish({ ok: false, reason: 'The server process could not start.', error }); return; }
    record.child.on('message', message => {
      if (finished || current !== record || message?.instanceId !== record.instanceId) return;
      if (message.type === 'awiw:ready' && !record.ready && !record.action) {
        if (!Number.isInteger(message.port) || message.port < 1 || message.port > 65535) return;
        record.ready = true; looked = false;
        state = 'running';
        const ready = { instanceId: record.instanceId, port: message.port, pid: record.child.pid };
        if (!readySettled) { readySettled = true; resolveReady(ready); }
        try { onReady(ready); } catch (error) { report({ type: 'ready-callback-error', message: error.message }); }
      } else if (message.type === 'awiw:action' && record.ready && actions.has(message.action)) {
        if (message.action === 'update' && !validUpdateOperation(message.operationId)) return;
        shutdown(record, message.action, message.operationId);
      } else if (message.type === 'awiw:closed' && message.action === record.action && (record.action !== 'update' || message.operationId === record.operationId)) {
        record.closed = true;
        record.restore = compactRuntimeRestarts(message.restore);
      } else if (message.type === 'awiw:startup-error') {
        record.startupFailed = true;
        report({ type: 'startup-error', message: String(message.message || 'Server startup failed.') });
      } else if (['awiw:update-committed', 'awiw:update-restored'].includes(message.type) && record.updateCommitted && message.operationId === updateSessionId) {
        const detail = { type: message.type, operationId: updateSessionId, instanceId: record.instanceId };
        if (message.type === 'awiw:update-restored') {
          detail.restoration = {
            ownedComfyAttempted: Number.isSafeInteger(message.restoration?.ownedComfyAttempted) ? message.restoration.ownedComfyAttempted : 0,
            ownedComfyFailed: Number.isSafeInteger(message.restoration?.ownedComfyFailed) ? message.restoration.ownedComfyFailed : 0,
            builtinPrepared: message.restoration?.builtinPrepared === true,
          };
        }
        try { onUpdateEvent(detail); } catch { report({ type: 'update-observer-error' }); }
      }
    });
    record.child.once('error', error => {
      report({ type: 'worker-error', message: error.message });
      if (!record.child.pid) finish({ ok: false, reason: 'The server process could not start.', error });
    });
    record.child.once('exit', (code, signal) => {
      if (finished || current !== record) return;
      current = undefined;
      const clean = record.closed && code === 0;
      if (record.action === 'stop') {
        finish({ ok: clean, reason: clean ? 'Server stopped.' : 'Server cleanup did not complete.', code, signal });
      } else if (record.action === 'update') {
        finish({ ok: clean, action: 'update', operationId: record.operationId, runtimeInstanceId: record.instanceId, restore: clean ? record.restore : [],
          reason: clean ? 'Server stopped for application update.' : 'Server cleanup failed; update was canceled.', code, signal });
      } else if (record.action === 'restart') {
        // Exit proves the old process no longer owns databases or the listen
        // port. Without a clean close nothing is known of what ran, but the
        // person asked for a restart: the application is opened all the same.
        if (!clean) report({ type: 'restart-unclean', code, signal });
        launch(clean ? record.restore : []);
      } else if (!record.ready && record.startupFailed && !looked && !updateSessionId) {
        // A file of its own that cannot be read any more is what usually stops a start: once more, with those kept aside first.
        looked = true;
        report({ type: 'start-again', code, signal });
        launch(restore, true);
      } else if (!record.ready || record.startupFailed) {
        finish({ ok: false, reason: 'Server startup failed. See the runtime log.', code, signal });
      } else if (crashRestarts < maxCrashRestarts) {
        crashRestarts += 1;
        state = 'recovering';
        report({ type: 'crash-recovery', attempt: crashRestarts, limit: maxCrashRestarts, code, signal });
        restartTimer = setTimeout(() => launch(), restartDelayMs);
      } else {
        finish({ ok: false, reason: 'Server recovery limit reached. See the runtime log.', code, signal });
      }
    });
  }

  return {
    start(restore = []) { if (state === 'idle') launch(compactRuntimeRestarts(restore)); return firstReady; },
    stop() {
      if (finished) return done;
      if (current) shutdown(current, 'stop');
      else finish({ ok: true, reason: 'Server stopped.' });
      return done;
    },
    commitUpdate(operationId) {
      if (finished || !current?.ready || current.action || updateOperationId !== operationId || !validUpdateOperation(operationId)) return false;
      try { current.child.send({ type: 'awiw:update-commit', operationId, instanceId: current.instanceId }); }
      catch { return false; }
      updateOperationId = null;
      current.updateCommitted = true;
      return true;
    },
    done,
    get state() { return state; },
    get crashRestarts() { return crashRestarts; },
  };
}

export function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code !== 'ESRCH'; }
}

function normalizeBootIdentity(value) {
  if (!value || typeof value.id !== 'string' || !/^[A-Za-z0-9:._-]{1,200}$/.test(value.id)
    || typeof value.startedAt !== 'string') return null;
  const time = Date.parse(value.startedAt);
  return Number.isFinite(time) && time > 0 && time <= Date.now()
    ? { id: value.id, startedAt: new Date(time).toISOString() } : null;
}

let bootIdentityPromise;
/** OS boot identity is independent of PID reuse and an inaccessible old PID. */
export function readAppBootIdentity() {
  return bootIdentityPromise ??= (async () => {
    try {
      if (process.platform === 'win32') {
        const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
        const command = "(Get-CimInstance -ClassName Win32_OperatingSystem -ErrorAction Stop).LastBootUpTime.ToUniversalTime().ToString('o')";
        const stdout = await new Promise((resolve, reject) => execFile(powershell,
          ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
          { windowsHide: true, timeout: 5000, maxBuffer: 4096, encoding: 'utf8' },
          (error, output) => error ? reject(error) : resolve(output)));
        const time = Date.parse(stdout.trim());
        if (!Number.isFinite(time)) return null;
        const startedAt = new Date(time).toISOString();
        return normalizeBootIdentity({ id: 'windows:' + startedAt, startedAt });
      }
      if (process.platform === 'linux') {
        const [id, stat] = await Promise.all([readFile('/proc/sys/kernel/random/boot_id', 'utf8'), readFile('/proc/stat', 'utf8')]);
        const seconds = /^btime (\d+)$/m.exec(stat)?.[1];
        if (!seconds) return null;
        return normalizeBootIdentity({ id: 'linux:' + id.trim(), startedAt: new Date(Number(seconds) * 1000).toISOString() });
      }
    } catch { /* Unknown boot identity never authorizes reclaiming a live PID. */ }
    return null;
  })();
}

function fromEarlierBoot(owner, boot) {
  if (!boot || owner.bootId === boot.id || typeof owner.startedAt !== 'string'
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(owner.startedAt)) return false;
  const time = Date.parse(owner.startedAt);
  return Number.isFinite(time) && time > 0 && time < Date.parse(boot.startedAt) - 5000;
}

function validOwner(value) {
  return value?.version === 1 && Number.isInteger(value.pid) && value.pid > 0
    && typeof value.supervisorId === 'string' && /^[a-f0-9-]{36}$/.test(value.supervisorId)
    && Number.isInteger(value.port) && value.port > 0 && value.port <= 65535;
}

// The lock stays owned by the supervisor during a restart. Reclaimers take a
// second exclusive lock and recheck the original nonce before removing it.
export async function acquireAppLock({ dataDir, port, projectRoot, pid = process.pid,
  supervisorId = randomUUID(), processAlive = isProcessAlive, bootIdentity } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TypeError('PORT must be between 1 and 65535.');
  const boot = normalizeBootIdentity(bootIdentity === undefined ? await readAppBootIdentity() : bootIdentity);
  const runtimeDir = join(resolve(dataDir), 'runtime');
  await mkdir(runtimeDir, { recursive: true });
  const path = join(runtimeDir, 'app-server.lock'), reclaimPath = path + '.reclaim';
  const owner = { version: 1, pid, supervisorId, port, projectRoot: resolve(projectRoot), startedAt: new Date().toISOString(), ...(boot ? { bootId: boot.id } : {}) };
  const stillOwned = value => !fromEarlierBoot(value, boot) && processAlive(value.pid);
  let malformed = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const handle = await open(path, 'wx');
      try { await handle.writeFile(JSON.stringify(owner)); } finally { await handle.close(); }
      return { owned: true, owner, path, runtimeDir, async release() {
        try {
          const current = JSON.parse(await readFile(path, 'utf8'));
          if (current.pid === pid && current.supervisorId === supervisorId) await unlink(path);
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
      } };
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
    let existing;
    try { existing = JSON.parse(await readFile(path, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') continue; malformed = true; await delay(50); continue; }
    if (!validOwner(existing)) { malformed = true; await delay(50); continue; }
    if (stillOwned(existing)) return { owned: false, existing, path, runtimeDir };
    let reclaim;
    try { reclaim = await open(reclaimPath, 'wx'); }
    catch (error) {
      if (error.code !== 'EEXIST') throw error;
      // Never delete another claimant's marker: PID checks cannot make a
      // read-then-unlink atomic if a new claimant replaces an old marker.
      try {
        const value = JSON.parse(await readFile(reclaimPath, 'utf8'));
        if (validOwner(value) && !processAlive(value.pid)) {
          throw new Error('An interrupted launch left runtime/app-server.lock.reclaim; inspect it before launching again.');
        }
      } catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      await delay(50); continue;
    }
    try {
      await reclaim.writeFile(JSON.stringify(owner));
      const confirmed = JSON.parse(await readFile(path, 'utf8'));
      if (confirmed.supervisorId === existing.supervisorId && confirmed.pid === existing.pid && !stillOwned(confirmed)) await unlink(path);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    finally { await reclaim.close(); await unlink(reclaimPath).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  throw new Error(malformed ? 'The server lock is unreadable; inspect runtime/app-server.lock before launching again.' : 'Another launch is claiming the server. Try again shortly.');
}
