import { fork, spawn } from 'node:child_process';
import { open } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { acquireAppLock, createAppSupervisor } from '../backend/app-supervisor.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(process.env.AWIW_DATA_DIR || join(projectRoot, '.awiw-data'));
const port = Number(process.env.PORT || 4173);
export function shouldOpenBrowser(args) {
  return args.includes('--open') && !args.includes('--no-open') && !args.includes('--no-browser');
}
const openBrowser = shouldOpenBrowser(process.argv.slice(2));
let lock, log, supervisor;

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
  supervisor = createAppSupervisor({
    spawnWorker({ instanceId, restore }) {
      const worker = fork(join(projectRoot, 'scripts', 'app-server-worker.mjs'), [], {
        cwd: projectRoot, windowsHide: true,
        env: { ...process.env, AWIW_DATA_DIR: dataDir, PORT: String(port),
          AWIW_APP_INSTANCE_ID: instanceId, AWIW_APP_SUPERVISOR_ID: lock.owner.supervisorId },
        stdio: ['ignore', log.fd, log.fd, 'ipc'],
      });
      worker.send({ type: 'awiw:bootstrap', instanceId, restore });
      return worker;
    },
    onDiagnostic: diagnostic,
  });
  const stopping = () => { void supervisor.stop(); };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stopping);
  try {
    await supervisor.start();
    showBrowser(await readRuntime(lock.owner, 5));
    console.log('AWIW WEB: http://127.0.0.1:' + port);
    const result = await supervisor.done;
    if (!result.ok) { diagnostic({ type: 'supervisor-stopped', reason: result.reason }); process.exitCode = 1; }
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.removeListener(signal, stopping);
  }
}

// Importing the launch policy for an isolated check must not start a server.
const entryPath = process.argv[1] ? resolve(process.argv[1]) : '';
const modulePath = fileURLToPath(import.meta.url);
const directEntry = process.platform === 'win32' ? entryPath.toLowerCase() === modulePath.toLowerCase() : entryPath === modulePath;
if (directEntry) {
  try { await main(); }
  catch (error) {
    console.error('AWIW WEB could not launch:', error.message);
    process.exitCode = 1;
    if (supervisor) await supervisor.stop();
  } finally {
    await log?.close();
    if (lock?.owned) await lock.release();
  }
}
