// The Node.js that AWIW runs on, kept up to date apart from AWIW itself: a security fix must not wait for a new AWIW.
// Only the same major (26.x) is offered; a new major comes with an AWIW made for it. nodejs.org is asked for its list of
// versions; nothing about this computer is sent. Downloading and changing wait for the person's press.
// The change: get and check the official files (scripts/managed-node-bootstrap.ps1), start a copy of AWIW with it on
// empty data, write the choice (runtimes/node/chosen.json), close, and let the launcher start AWIW again. The launcher
// keeps the new Node once AWIW answers and puts the one before back when it does not.
import { spawn } from 'node:child_process';
import { lstat, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { probeUpdateSource } from './app-update-runner.mjs';
import { fail } from './app-error.mjs';

const SITE = 'https://nodejs.org/dist/';
const plain = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/, digest = /^[a-f0-9]{64}$/;
const newer = (left, right) => { const a = left.split('.').map(Number), b = right.split('.').map(Number); return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]; };
const exists = path => lstat(path).then(() => true, () => false);

/** The newest version of this major that has files for this computer, and whether anything up to it fixes security. */
export function newestNode(list, version, arch) {
  if (!Array.isArray(list)) throw fail(502, 'The Node.js version list could not be read.', 'node_list_invalid');
  const later = list.filter(item => typeof item?.version === 'string' && plain.test(item.version.slice(1)) && item.version[0] === 'v'
    && item.version.slice(1).split('.')[0] === version.split('.')[0] && Array.isArray(item.files) && item.files.includes(`win-${arch}-zip`)
    && newer(item.version.slice(1), version) > 0).sort((a, b) => newer(b.version.slice(1), a.version.slice(1)));
  return later.length ? { version: later[0].version.slice(1), date: typeof later[0].date === 'string' ? later[0].date.slice(0, 10) : null, security: later.some(item => item.security === true) } : null;
}

async function read(path, limit) {
  const response = await fetch(SITE + path, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw fail(502, `nodejs.org answered ${response.status}.`, 'node_site_failed');
  const text = await response.text();
  if (text.length > limit) throw fail(502, 'nodejs.org answered with more than expected.', 'node_site_failed');
  return text;
}

const psText = value => `'${value.replaceAll("'", "''")}'`;
function powershell(args, options) {
  return spawn(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], { windowsHide: true, ...options });
}
/** Download, check and unpack with the launcher's own code; an already prepared version is only checked again. */
function prepareNode({ appRoot, version, sha256, arch, onProgress }) {
  const script = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); . ${psText(join(appRoot, 'scripts', 'managed-node-bootstrap.ps1'))}
$script:AwiwNodeProgressCallback={param($phase,$received,$total) [Console]::Out.WriteLine('@'+$phase+' '+$received+' '+$total)}
try { [Console]::Out.WriteLine('=' + (Get-AwiwManagedNode -AppRoot ${psText(appRoot)} -Architecture '${arch}' -Spec (New-AwiwManagedNodeSpec '${version}' '${arch}' '${sha256}')).Node) } catch { [Console]::Out.WriteLine('!'+$_.Exception.Message); exit 1 }`;
  return new Promise((resolve, reject) => {
    const child = powershell(['-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: ['ignore', 'pipe', 'ignore'] });
    let rest = '', node, problem;
    child.stdout.setEncoding('utf8').on('data', chunk => {
      const lines = (rest + chunk).split(/\r?\n/); rest = lines.pop();
      for (const line of lines) {
        const step = /^@([a-z]+) (-?\d+) (-?\d+)$/.exec(line);
        if (step) onProgress({ phase: step[1], received: Number(step[2]), total: Number(step[3]) });
        else if (line[0] === '=') node = line.slice(1);
        else if (line[0] === '!') problem = line.slice(1);
      }
    });
    child.once('error', reject);
    child.once('close', code => code === 0 && node ? resolve(node) : reject(fail(502, problem || 'Node.js could not be prepared.', 'node_prepare_failed')));
  });
}
async function tryNode({ appRoot, node }) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-node-'));
  try { await probeUpdateSource({ stageRoot: appRoot, operationDir: directory, nodeExecutable: node }); }
  catch { throw fail(409, 'AWIW did not start with the new Node.js, so nothing was changed.', 'node_trial_failed'); }
  finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}); }
}
/** The launcher waits until this AWIW has closed, then starts it again. It outlives this process. */
function startAfterClosing({ appRoot }) {
  // By way of Start-Process: a PowerShell started detached from Node has no console and ends at once.
  const launcher = `-NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "${join(appRoot, 'scripts', 'start-awiw.ps1')}" -NoBrowser -AfterProcess ${process.ppid}`;
  return new Promise((resolve, reject) => {
    const child = powershell(['-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; Start-Process powershell.exe -WindowStyle Hidden -WorkingDirectory ${psText(appRoot)} -ArgumentList ${psText(launcher)}`], { stdio: 'ignore' });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error('The launcher could not be started.')));
  });
}

/** @param {{ appRoot: string, runtime: any, version?: string, arch?: string, readSite?: typeof read, prepare?: typeof prepareNode, tryOut?: typeof tryNode, startAgain?: typeof startAfterClosing, now?: () => Date }} options */
export function createNodeUpdates({ appRoot, runtime, version = process.versions.node, arch = process.arch, readSite = read, prepare = prepareNode, tryOut = tryNode,
  startAgain = startAfterClosing, now = () => new Date() }) {
  const folder = join(appRoot, 'runtimes', 'node'), choicePath = join(folder, 'chosen.json');
  const state = { status: 'idle', progress: null, latest: null, checkedAt: null, error: null };
  let checking = null, changing = null;

  async function choice() {
    try {
      const saved = JSON.parse(await readFile(choicePath, 'utf8'));
      return saved?.schema === 1 && saved.architecture === arch ? saved : null;
    } catch { return null; }
  }
  /** Only a Node that the launcher put here can be changed: not one of a packed build, nor one a developer started AWIW with. */
  async function supported() {
    return process.platform === 'win32' && !await exists(join(appRoot, 'release-manifest.json')) && await exists(join(folder, version, arch, 'node.exe'));
  }
  async function snapshot() {
    const [able, saved, { canRestart, activeTaskCount }] = await Promise.all([supported(), choice(), runtime.snapshot()]);
    const failed = saved?.failed && plain.test(saved.failed.version) ? { version: saved.failed.version, reason: String(saved.failed.reason ?? '').slice(0, 600), at: saved.failed.at ?? null } : null;
    return { current: version, supported: able && canRestart, ...structuredClone(state), failed, activeTaskCount,
      canApply: able && canRestart && Boolean(state.latest) && !['checking', 'preparing', 'restarting'].includes(state.status) && !activeTaskCount };
  }

  const check = () => checking ??= (async () => {
    state.status = 'checking'; state.error = null;
    try { state.latest = newestNode(JSON.parse(await readSite('index.json', 4 * 1024 * 1024)), version, arch); state.checkedAt = now().toISOString(); }
    catch (error) { state.error = { code: error.code || 'node_site_failed', message: error.statusCode ? error.message : 'nodejs.org could not be reached.' }; }
    finally { state.status = 'idle'; checking = null; }
  })();

  async function change(target) {
    try {
      const line = (await readSite(`v${target}/SHASUMS256.txt`, 256 * 1024)).split(/\r?\n/).find(row => row.endsWith(`  node-v${target}-win-${arch}.zip`));
      const sha256 = line?.slice(0, 64);
      if (!digest.test(sha256 ?? '')) throw fail(502, 'nodejs.org did not give a checksum for this version.', 'node_checksum_missing');
      const node = await prepare({ appRoot, version: target, sha256, arch, onProgress: progress => { state.progress = progress; } });
      state.progress = { phase: 'trying', received: 0, total: -1 };
      await tryOut({ appRoot, node });
      state.status = 'restarting'; state.progress = null;
      await runtime.requestRelaunch(async () => {
        const saved = await choice(), fresh = choicePath + '.new';
        await writeFile(fresh, JSON.stringify({ schema: 1, architecture: arch, current: { version: target, sha256 }, previous: saved?.current ?? null, state: 'trying', launcher: null, failed: null }));
        await rename(fresh, choicePath);
        try { await startAgain({ appRoot }); }
        catch (error) { if (saved) await writeFile(choicePath, JSON.stringify(saved)); else await rm(choicePath, { force: true }); throw error; }
      });
    } catch (error) {
      state.status = 'idle'; state.progress = null;
      state.error = { code: error.code || 'node_change_failed', message: error.statusCode ? error.message : 'Node.js could not be changed. The one in use stays.' };
    }
  }

  async function handle({ method, path, body = {} } = {}) {
    if (path !== '/api/app/node' && !path?.startsWith('/api/app/node/')) return null;
    if (path === '/api/app/node' && ['GET', 'HEAD'].includes(method)) return { data: await snapshot() };
    if (path === '/api/app/node/check' && method === 'POST') { if (!changing) await check(); return { data: await snapshot() }; }
    if (path === '/api/app/node/apply' && method === 'POST') {
      const view = await snapshot();
      if (!view.supported) throw fail(409, 'This AWIW cannot change its own Node.js.', 'node_unsupported');
      if (changing || checking) throw fail(409, 'Node.js is already being looked at or changed.', 'node_busy');
      if (view.activeTaskCount) throw fail(409, 'Finish or cancel what is running first.', 'runtime_busy');
      if (!state.latest || body?.version !== state.latest.version) throw fail(409, 'Look for a new Node.js again: the offered version changed.', 'node_version_changed');
      Object.assign(state, { status: 'preparing', progress: { phase: 'downloading', received: 0, total: -1 }, error: null });
      const answer = await snapshot();
      changing = change(state.latest.version).finally(() => { changing = null; });
      return { status: 202, data: answer };
    }
    throw fail(405, 'Use Settings, New version, to look for or change Node.js.', 'node_endpoint_invalid');
  }
  return { handle, snapshot, busy: () => state.status === 'preparing', async close() { await checking; if (state.status === 'preparing') await changing; } };
}
