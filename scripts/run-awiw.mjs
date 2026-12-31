import { fork, spawn } from 'node:child_process';
import { lstat, open, readFile, realpath, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRemoteRelayHost } from '../backend/remote-relay.mjs';
import { acquireAppLock, compactRuntimeRestarts, createAppSupervisor, validUpdateOperation } from '../backend/app-supervisor.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(process.env.AWIW_DATA_DIR || join(projectRoot, '.awiw-data'));
const port = Number(process.env.PORT || 4173);
export function shouldOpenBrowser(args) {
  return args.includes('--open') && !args.includes('--no-open') && !args.includes('--no-browser');
}
const openBrowser = shouldOpenBrowser(process.argv.slice(2));
let lock, log, supervisor, remoteRelay;

const samePath = (left, right) => process.platform === 'win32' ? resolve(left).toLowerCase() === resolve(right).toLowerCase() : resolve(left) === resolve(right);
async function updatePaths(appRoot, operationId) {
  if (!validUpdateOperation(operationId)) throw new Error('Use a valid update operation reference.');
  const base = await realpath(appRoot);
  let current = base;
  for (const segment of ['runtimes', 'app-updates', operationId]) {
    current = join(current, segment);
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink() || !samePath(await realpath(current), current)) throw new Error('The update workspace is not a regular application-owned directory.');
  }
  return { directory: current, transaction: join(current, 'transaction.json'), runner: join(current, 'runner.mjs'), restore: join(current, 'restore.json') };
}

async function updateJson(filename) {
  const info = await lstat(filename);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 8 * 1024 * 1024) throw new Error('The update record is not a regular bounded file.');
  return JSON.parse(await readFile(filename, 'utf8'));
}

// An interrupted file transaction must not be mistaken for an ordinary launch.
// Only the private runner can boot its quarantined target before final commit.
export async function assertUpdateLaunchReady({ appRoot = projectRoot, operationId = process.env.AWIW_UPDATE_OPERATION,
  hasPrivateChannel = typeof process.send === 'function' } = {}) {
  const pointerPath = join(resolve(appRoot), 'runtimes', 'app-updates', 'active.json');
  let pointer;
  try { pointer = await updateJson(pointerPath); }
  catch (error) { if (error.code === 'ENOENT') return; throw new Error('An interrupted AWIW update needs recovery before the application can start. Existing backups were preserved.'); }
  if (!validUpdateOperation(pointer?.operationId)) throw new Error('The AWIW update recovery record is invalid. Existing files were preserved.');
  const paths = await updatePaths(appRoot, pointer.operationId);
  if (hasPrivateChannel && operationId === pointer.operationId) return;
  let result;
  try { result = await updateJson(join(paths.directory, 'result.json')); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('The AWIW update result needs recovery. Existing backups were preserved.'); }
  if (result) {
    if (result.operationId === pointer.operationId && ['succeeded', 'rolled-back'].includes(result.status) && result.phase === 'complete') return;
  } else if (pointer.status === 'failed' && pointer.phase === 'not-replaced') return;
  throw new Error('An interrupted AWIW update needs recovery before the application can start. Existing backups were preserved.');
}

async function checkedUpdateTransaction({ appRoot, dataDirectory, operationId, expectedSupervisorId, expectedInstanceId }) {
  const paths = await updatePaths(appRoot, operationId), transaction = await updateJson(paths.transaction);
  if (transaction.schema !== 1 || transaction.operationId !== operationId || typeof transaction.projectRoot !== 'string' || typeof transaction.dataDir !== 'string'
    || !samePath(transaction.projectRoot, appRoot) || !samePath(transaction.dataDir, dataDirectory)
    || (expectedSupervisorId !== undefined && transaction.supervisorId !== expectedSupervisorId)
    || (expectedInstanceId !== undefined && transaction.runtimeInstanceId !== expectedInstanceId)) {
    throw new Error('The update record does not match this application session.');
  }
  return paths;
}

// Update runners can only bootstrap the fixed operation directory. Paths and
// provider configuration are never accepted through the private control message.
export async function readUpdateLaunchContext({ appRoot = projectRoot, dataDirectory = dataDir,
  operationId = process.env.AWIW_UPDATE_OPERATION, hasPrivateChannel = typeof process.send === 'function' } = {}) {
  if (!operationId) return null;
  if (!hasPrivateChannel) throw new Error('Update verification requires the private updater channel.');
  const paths = await checkedUpdateTransaction({ appRoot, dataDirectory, operationId });
  const record = await updateJson(paths.restore);
  if (record.version !== 1 || record.operationId !== operationId || !Array.isArray(record.restore)) throw new Error('The runtime restoration record is invalid.');
  return { operationId, restore: compactRuntimeRestarts(record.restore) };
}

export async function prepareFrozenUpdate({ appRoot = projectRoot, dataDirectory = dataDir, operationId, supervisorId, runtimeInstanceId, restore = [] } = {}) {
  const paths = await checkedUpdateTransaction({ appRoot, dataDirectory, operationId, expectedSupervisorId: supervisorId, expectedInstanceId: runtimeInstanceId });
  const info = await lstat(paths.runner);
  if (!info.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > 4 * 1024 * 1024) throw new Error('The fixed update runner is unavailable.');
  await writeFile(paths.restore, JSON.stringify({ version: 1, operationId, restore: compactRuntimeRestarts(restore) }), { flag: 'wx', mode: 0o600 });
  return { runner: paths.runner, transaction: paths.transaction };
}

async function launchFrozenUpdate(pending) {
  const env = { ...process.env };
  delete env.NODE_OPTIONS; delete env.NODE_PATH; delete env.AWIW_UPDATE_OPERATION;
  const child = spawn(process.execPath, [pending.runner, '--transaction', pending.transaction], {
    cwd: projectRoot, env, detached: true, windowsHide: true, stdio: 'ignore',
  });
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
  child.unref();
}

async function readRuntime(owner, attempts = 100) {
  const url = 'http://127.0.0.1:' + owner.port;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url + '/api/app/runtime', { signal: AbortSignal.timeout(1000) });
      const runtime = response.ok ? await response.json() : null;
      if (runtime?.managed === true && runtime.supervisorId === owner.supervisorId) return url;
      if (runtime) throw new Error('This port belongs to a different server.');
    } catch (error) {
      if (error.message === 'This port belongs to a different server.') throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw new Error('The existing server has not become ready. See the runtime log.');
}

function showBrowser(url) {
  if (!openBrowser) return;
  const command = process.platform === 'win32' ? 'powershell.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32'
    ? ['-NoProfile', '-NonInteractive', '-Command', "Start-Process -FilePath '" + url + "'"] : [url];
  const browser = spawn(command, args, { detached: true, windowsHide: true, stdio: 'ignore' });
  browser.on('error', error => { console.error('Open this URL in your browser:', url, error.message); });
  browser.unref();
}

async function checkPortAvailable() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', resolve);
  });
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
}

async function main() {
  await assertUpdateLaunchReady();
  const updateLaunch = await readUpdateLaunchContext();
  let updateCommitted = !updateLaunch;
  lock = await acquireAppLock({ dataDir, port, projectRoot });
  if (!lock.owned) {
    if (lock.existing.projectRoot !== projectRoot) throw new Error('This data directory is owned by another AWIW checkout.');
    const url = await readRuntime(lock.existing);
    showBrowser(url);
    console.log('AWIW WEB: ' + url);
    return;
  }
  // Check before opening application stores; an unmanaged server may already
  // be running on the chosen port.
  await checkPortAvailable();
  log = await open(join(lock.runtimeDir, 'app-server.log'), 'a');
  const diagnostic = detail => { void log.appendFile(JSON.stringify({ at: new Date().toISOString(), ...detail }) + '\n').catch(() => {}); };
  remoteRelay = createRemoteRelayHost();
  supervisor = createAppSupervisor({
    spawnWorker({ instanceId, restore, repair }) {
      const env = { ...process.env, AWIW_DATA_DIR: dataDir, PORT: String(port),
        AWIW_APP_INSTANCE_ID: instanceId, AWIW_APP_SUPERVISOR_ID: lock.owner.supervisorId, AWIW_REMOTE_RELAY: '1' };
      delete env.AWIW_UPDATE_OPERATION; delete env.AWIW_SET_ASIDE_DAMAGED;
      if (repair) env.AWIW_SET_ASIDE_DAMAGED = '1';
      if (updateLaunch && !updateCommitted) env.AWIW_UPDATE_OPERATION = updateLaunch.operationId;
      const worker = fork(join(projectRoot, 'scripts', 'app-server-worker.mjs'), [], {
        cwd: projectRoot, windowsHide: true,
        env,
        stdio: ['ignore', log.fd, log.fd, 'ipc'],
      });
      worker.on('message', message => { void remoteRelay.handle(worker, message); });
      worker.once('exit', () => remoteRelay.workerGone(worker));
      worker.send({ type: 'awiw:bootstrap', instanceId, restore });
      return worker;
    },
    onDiagnostic: diagnostic,
    ...(updateLaunch ? { updateOperationId: updateLaunch.operationId, maxCrashRestarts: 0 } : {}),
    onReady(ready) {
      if (updateLaunch && !updateCommitted && process.connected) {
        process.send({ type: 'awiw:update-ready', operationId: updateLaunch.operationId, instanceId: ready.instanceId, port: ready.port });
      }
    },
    onUpdateEvent(detail) {
      if (detail.type === 'awiw:update-committed') updateCommitted = true;
      if (updateLaunch && process.connected) process.send(detail);
    },
  });
  const updateControl = message => {
    if (!updateLaunch || message?.operationId !== updateLaunch.operationId) return;
    if (message.type === 'awiw:update-commit' && !updateCommitted) supervisor.commitUpdate(updateLaunch.operationId);
    else if (message.type === 'awiw:update-stop') void supervisor.stop();
  };
  const updateDisconnected = () => { if (!updateCommitted) void supervisor.stop(); };
  if (updateLaunch) { process.on('message', updateControl); process.on('disconnect', updateDisconnected); }
  const stopping = () => { void supervisor.stop(); };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stopping);
  try {
    await supervisor.start(updateLaunch?.restore || []);
    showBrowser(await readRuntime(lock.owner, 5));
    console.log('AWIW WEB: http://127.0.0.1:' + port);
    const result = await supervisor.done;
    if (!result.ok) { diagnostic({ type: 'supervisor-stopped', reason: result.reason }); process.exitCode = 1; }
    if (result.ok && result.action === 'update') {
      return await prepareFrozenUpdate({ operationId: result.operationId, supervisorId: lock.owner.supervisorId, runtimeInstanceId: result.runtimeInstanceId, restore: result.restore });
    }
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.removeListener(signal, stopping);
    if (updateLaunch) { process.removeListener('message', updateControl); process.removeListener('disconnect', updateDisconnected); }
  }
}

// Importing the launch policy for an isolated check must not start a server.
const entryPath = process.argv[1] ? resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
const directEntry = process.platform === 'win32' ? entryPath.toLowerCase() === modulePath.toLowerCase() : entryPath === modulePath;
if (directEntry) {
  let pendingUpdate;
  try { pendingUpdate = await main(); }
  catch (error) {
    console.error('AWIW WEB could not launch:', error.message);
    process.exitCode = 1;
    if (supervisor) await supervisor.stop();
  } finally {
    await remoteRelay?.close().catch(() => {});
    await log?.close();
    if (lock?.owned) await lock.release();
  }
  // The replacement never runs with the old application's databases, log or
  // ownership lock still open. It waits for this parent to exit before mutation.
  if (pendingUpdate) {
    try { await launchFrozenUpdate(pendingUpdate); }
    catch { console.error('AWIW could not start the prepared application updater. Run start.cmd to recover.'); process.exitCode = 1; }
  }
}
