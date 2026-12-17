import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rename, realpath, stat, lstat, readdir, copyFile, cp } from 'node:fs/promises';
import { join, resolve, relative, dirname, basename } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { createConnection } from 'node:net';
import { createComfyManagerOperations } from './comfy-manager-operations.mjs';
import { createComfyManagementHttpHandler } from './comfy-management-http.mjs';
import { createComfyManagementMcpHttpHandler } from './comfy-management-mcp-http.mjs';
import { createComfyMaintenanceMcpHttpHandler } from './comfy-maintenance-mcp-http.mjs';
import { createComfyMaintenanceOperations } from './comfy-maintenance-operations.mjs';
import { installBase, directoryIdentity, assertInstallAvailable, verifyInstallBase, verifyContainedUnlinkedPath } from './comfy-maintenance-paths.mjs';
import { reviewComfyNodeMove, verifyComfyNodeMove } from './comfy-maintenance-moves.mjs';
import { inspectComfyGitSource, comfyGitDiagnosticDetail } from './comfy-git-inspection.mjs';
import { runComfyCommand } from './comfy-command.mjs';
import { verifyComfyDependencies } from './comfy-dependency-check.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createComfyDiagnosticRunner } from './comfy-diagnostic-runner.mjs';
import { createComfyDiagnosticOperations } from './comfy-diagnostic-operations.mjs';
import { createComfyDiagnosticHttpHandler } from './comfy-diagnostic-http.mjs';
import { ensureRecoveryDirectory, moveRecoveryTree, plainRecoveryPath } from './comfy-recovery-storage.mjs';
import { comfySourceReviewSummary, verifyComfySourceReview } from './comfy-source-review.mjs';
import { readComfyNodeChanges } from './comfy-node-changes.mjs';
import { createComfyRecoveryBackups } from './comfy-recovery-backups.mjs';
import { strictlyInsidePath as inside } from './file-paths.mjs';

const exec = promisify(execFile), fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const token = value => { if (typeof value !== 'string' || !/^[\p{L}\p{N}_][\p{L}\p{N}\p{M}_. -]{0,179}$/u.test(value) || value.includes('..') || /[. ]$/.test(value) || /^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i.test(value)) throw fail(400, 'Choose a valid package folder name (not a path or reserved name).'); return value; };
export function comfyNodeInstallName({ name, repository, source } = {}) {
  let inferred;
  if (repository !== undefined) {
    const url = new URL(repositoryUrl(repository));
    let parts;
    try { parts = url.pathname.replace(/\/+$/, '').slice(1).split('/').map(decodeURIComponent); }
    catch { throw fail(400, 'Enter a valid Git repository URL.'); }
    if (parts.length < 2 || url.hostname !== 'gitlab.com' && parts.length !== 2 || parts.some(part => !part || part === '.' || part === '..' || /[\\/\x00-\x1f]/.test(part)) || parts.includes('-')) throw fail(400, 'Use the repository URL, not a file or branch URL.');
    inferred = parts.at(-1).replace(/\.git$/i, '');
  } else inferred = basename(source || '');
  const value = name === undefined || name === null || typeof name === 'string' && !name.trim() ? inferred : name;
  token(value); if (/\.disabled$/i.test(value)) throw fail(400, 'Choose a package folder name without the disabled suffix.'); return value;
}
const exists = path => lstat(path).then(() => true).catch(error => { if (error.code === 'ENOENT') return false; throw error; });
const git = async (cwd, args, timeout = 30_000) => {
  try { const result = await exec('git', ['-c', 'core.hooksPath=' + join(cwd, '.git', 'awiw-disabled-hooks'), '-c', 'protocol.file.allow=never', ...args], { cwd, windowsHide: true, timeout, maxBuffer: 5 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } }); return args.includes('-z') ? result.stdout : result.stdout.trim(); }
  catch (error) { throw Object.assign(fail(409, comfyGitDiagnosticDetail(error.stderr || error.message)), {
    code: 'comfy_git_command_failed', gitErrorCode: typeof error.code === 'string' ? error.code : '',
    gitExitCode: Number.isInteger(error.code) ? error.code : null, gitStderr: comfyGitDiagnosticDetail(error.stderr) }); }
};
async function directory(path) { const resolved = await realpath(path).catch(() => { throw fail(404, 'The installation folder is unavailable.'); }); if (!(await stat(resolved)).isDirectory()) throw fail(400, 'Choose a folder.'); return resolved; }
async function rootFor(env) { if (!env.root) throw fail(400, 'Set the installation folder in Launcher.'); const root = await directory(env.root); if (!(await stat(join(root, 'main.py')).catch(() => null))?.isFile()) throw fail(400, 'The installation does not contain main.py.'); return root; }
async function pythonFor(env, root) {
  const candidate = env.python || join(root, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const python = await realpath(candidate).catch(() => { throw fail(400, 'Set the full path to the ComfyUI Python executable in Launcher.'); }); if (!(await stat(python)).isFile()) throw fail(400, 'Python executable is unavailable.'); return resolve(candidate);
}
async function packagePath(root, name) {
  nodeName(name); const base = await directory(join(root, 'custom_nodes')); if (!inside(root, base)) throw fail(409, 'The custom_nodes folder is outside this installation.');
  const target = join(base, name), info = await lstat(target).catch(() => { throw fail(404, 'The custom-node folder is unavailable.'); });
  if (info.isSymbolicLink()) throw fail(409, 'Linked package folders cannot be managed here.');
  const canonical = await realpath(target); if (!inside(base, canonical)) throw fail(409, 'The package is outside the configured custom_nodes folder.'); return canonical;
}
function nodeName(value) { if (typeof value !== 'string') return token(value); const name = value.startsWith('.disabled/') ? value.slice(10) : value; token(name); if (value !== name && value !== '.disabled/' + name) throw fail(400, 'Choose a valid package folder name.'); return value; }
async function fingerprint(path) { const info = await lstat(path); if (info.isSymbolicLink()) throw fail(409, 'Linked paths cannot be changed.'); return `${path}:${info.dev}:${info.ino}:${info.mtimeMs}:${info.size}`; }
async function repoInfo(path) {
  return inspectComfyGitSource(path, git);
}
function repositoryUrl(value) { let url; try { url = new URL(value); } catch { throw fail(400, 'Enter an HTTPS Git repository URL.'); } if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['github.com', 'gitlab.com', 'codeberg.org'].includes(url.hostname)) throw fail(400, 'Use a public HTTPS GitHub, GitLab, or Codeberg repository URL.'); return url.href; }
async function listening(env) { let url; try { url = new URL(env.url); } catch { return false; } return new Promise(resolvePort => { const socket = createConnection({ host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)) }); socket.setTimeout(1200); const done = value => { socket.destroy(); resolvePort(value); }; socket.once('connect', () => done(true)); socket.once('error', () => done(false)); socket.once('timeout', () => done(false)); }); }
async function manifest(root, limit = 512 * 1024 * 1024) {
  let bytes = 0; const files = [], hash = createHash('sha256');
  async function walk(path) { for (const entry of await readdir(path, { withFileTypes: true })) { if (['.git', '__pycache__', '.venv', 'venv'].includes(entry.name)) continue; const file = join(path, entry.name), info = await lstat(file); if (info.isSymbolicLink()) throw fail(409, 'Local package imports cannot contain symbolic links.'); if (info.isDirectory()) await walk(file); else if (info.isFile()) { bytes += info.size; if (bytes > limit || files.length > 20000) throw fail(413, 'This package is too large to import (512 MB / 20,000 files).'); const rel = relative(root, file), digest = createHash('sha256').update(await readFile(file)).digest('hex'); hash.update(`${rel}:${info.size}:${digest}\n`); files.push(rel); } } }
  await walk(root); return { files, bytes, hash: hash.digest('hex') };
}
async function treeSize(root) { let bytes = 0, files = 0; const hash = createHash('sha256'); async function walk(path) { for (const entry of await readdir(path, { withFileTypes: true })) { const file = join(path, entry.name), info = await lstat(file); hash.update(`${relative(root, file)}:${info.ino}:${info.size}:${info.mtimeMs}\n`); if (info.isSymbolicLink()) continue; if (info.isDirectory()) await walk(file); else { bytes += info.size; files++; if (bytes > 50 * 1024 ** 3 || files > 400000) throw fail(413, 'The Python environment is too large for an automatic recovery copy.'); } } } await walk(root); return { bytes, files, digest: hash.digest('hex') }; }
async function dependencyManifest(packageRoot) {
  const entries = [], visited = new Set();
  async function read(path) { const canonical = await realpath(path); if (!inside(packageRoot, canonical)) throw fail(400, 'Requirements must stay inside the selected package.'); if (visited.has(canonical)) return; visited.add(canonical); if (visited.size > 32) throw fail(413, 'Too many included requirements files.'); const text = await readFile(canonical, 'utf8'); if (text.length > 256000) throw fail(413, 'Requirements file is too large.'); entries.push({ path: canonical, text, hash: createHash('sha256').update(text).digest('hex') }); for (const line of text.split(/\r?\n/)) { const match = line.trim().match(/^(?:-r\s*|--requirement(?:=|\s+)|-c\s*|--constraint(?:=|\s+))(.+)$/); if (match) { const target = match[1].trim().replace(/^['"]|['"]$/g, ''); if (target.includes('://')) throw fail(400, 'Remote included requirements cannot be reviewed.'); await read(resolve(dirname(canonical), target)); } } }
  await read(join(packageRoot, 'requirements.txt')); return entries;
}
export function parseConsoleCommand(input) {
  const text = String(input || '').trim(); if (!text || text.length > 8000 || /[\0\r\n]/.test(text)) throw fail(400, 'Enter one command on one line.');
  const result = []; let current = '', quote = '', started = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (quote) { if (c === quote) quote = ''; else if (c === '\\' && text[i + 1] === quote) current += text[++i]; else current += c; started = true; } else if (c === '"' || c === "'") { quote = c; started = true; } else if (/\s/.test(c)) { if (started) { result.push(current); current = ''; started = false; } } else { current += c; started = true; } }
  if (quote) throw fail(400, 'Close the quote in this command.'); if (started) result.push(current); if (!result.length) throw fail(400, 'Enter a command.'); return result;
}
async function terminateOwned(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') await exec('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }).catch(() => child.kill());
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
}

export async function createComfyManagement({ dir, recoveryDir = null, getEnv, saveEnvironments, log, isEnvironmentBusy = () => false, getEnvironmentActivity = null, fetchImpl = fetch, createOperations = createComfyManagerOperations, onActivity = () => {},
  commandRunner = runComfyCommand, createStateStore = createAtomicStateStore, inspectUpdateRuntime = null, stopUpdateRuntime = null }) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  const path = join(dir, 'management.json'); let saved;
  const recoveryBaseFor = env => recoveryDir ? join(resolve(recoveryDir), createHash('sha256').update(env.id).digest('hex').slice(0, 20)) : join(env.root, 'awiw-backups');
  try { saved = JSON.parse(await readFile(path, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; saved = { jobs: [] }; }
  const jobs = saved.jobs || [], sessions = saved.sessions || [], commands = saved.commands || [];
  const updateChecks = Array.isArray(saved.updateChecks) ? saved.updateChecks.slice(-30) : [];
  const stateStore = createStateStore({
    path,
    initialState: { jobs: jobs.slice(-100), sessions: sessions.slice(-30), commands, updateChecks },
    records: state => state.jobs,
    onRecordCommitted: job => onActivity({ kind: 'comfy-job', data: job }),
  });
  for (const job of jobs) if (['running', 'queued'].includes(job.status)) { job.status = 'interrupted'; job.error = 'AWIW stopped before this action finished. Inspect the recorded target before retrying.'; }
  for (const session of sessions) if (session.status === 'running') session.status = 'interrupted';
  const plans = new Map(), processes = new Map(), children = new Map(), tasks = new Set(), locks = new Set(), inspections = new Set();
  const activeCalls = new Set(), processFinishes = new Set();
  let closed = false, closing = null;
  const persist = () => stateStore.save({ jobs: jobs.slice(-100), sessions: sessions.slice(-30), commands, updateChecks: updateChecks.slice(-30) });
  function trackTask(task, environmentId) {
    tasks.add(task);
    void task.finally(() => tasks.delete(task)).catch(error => log(environmentId, 'error', `Could not save the environment action: ${error.message}`));
  }
  const publicJob = job => structuredClone({ ...job, output: (job.output || '').slice(-60_000) });
  function environmentJobs(env, options) {
    if (options.includeCompletedOutput !== undefined && typeof options.includeCompletedOutput !== 'boolean') throw fail(400, 'Invalid completed output option.');
    return jobs.filter(job => job.environmentId === env.id).slice(-40).map(job => {
      const result = publicJob(job);
      if (options.includeCompletedOutput === false && !['queued', 'running'].includes(job.status)) delete result.output;
      return result;
    });
  }
  async function removeUnstartedJob(job) {
    if (!job) return;
    const index = jobs.indexOf(job); if (index >= 0) jobs.splice(index, 1);
    // Another admitted save may have observed this queued record. Correct it
    // best-effort as well as removing it from memory; no process has started.
    try { await persist(); } catch (error) { log(job.environmentId, 'error', `Could not save the rejected environment action: ${error.message}`); }
  }
  const outputPublished=new Map();
  const append = (job, text) => {
    if ((job.output || '').length + String(text).length > 100_000) job.outputTruncated = true;
    job.output = (job.output + text).slice(-100_000);
    if (Date.now() - (outputPublished.get(job.id) || 0) >= 1000) {
      outputPublished.set(job.id, Date.now());
      job.observedAt = new Date().toISOString();
      onActivity({ kind: 'comfy-job', data: job });
    }
  };
  const runCommand = (job, executable, args, cwd, options) => commandRunner(job, executable, args, cwd, { ...options, append, children, terminate: terminateOwned });
  const operations = createOperations({ git, repoInfo, repositoryUrl, rootFor, pythonFor, packagePath, fingerprint, treeSize, fetchImpl, runCommand, append, persist, recoveryBaseFor, initialChecks: updateChecks });
  const targetInfo = env => operations.inventory(env);
  const extended = kind => ['core-update', 'nodes-update', 'git-update', 'node-registry-install'].includes(kind);
  const updatePreview = kind => ['core-update', 'nodes-update', 'git-update'].includes(kind);
  const runtimeActive = runtime => runtime.owned || ['starting', 'starting-slow', 'running', 'stopping'].includes(runtime.state);
  function operation(env, { ignoreInspection = false, externalListening = false } = {}) {
    const activity = getEnvironmentActivity?.(env.id) || {}, legacy = processes.get(env.id);
    const runtime = legacy ? { state: 'running', owned: true, pid: legacy.child.pid } : { state: activity.runtime?.state || 'stopped', owned: activity.runtime?.owned === true, pid: activity.runtime?.pid || null };
    if (externalListening && !runtimeActive(runtime)) Object.assign(runtime, { state: 'running', owned: false, pid: null });
    let blocker = null;
    if (activity.maintenanceBusy || locks.has(env.id) || !ignoreInspection && inspections.has(env.id)) blocker = { kind: 'management', code: 'management_busy', message: 'Another installation action or update review is running. Wait for it to finish.' };
    else if (activity.consoleBusy) blocker = { kind: 'console', code: 'console_busy', message: 'A console command is running. Wait for it to finish before reviewing or applying updates.' };
    else if (runtimeActive(runtime)) blocker = { kind: 'runtime', code: 'runtime_running', message: 'ComfyUI is running. You can review updates now; stop ComfyUI in Launcher before applying them.' };
    else if (!getEnvironmentActivity && isEnvironmentBusy(env.id) && !(ignoreInspection && inspections.has(env.id))) blocker = { kind: 'management', code: 'management_busy', message: 'Another environment action is running. Wait for it to finish.' };
    return { runtime, blocker, canReview: !blocker || blocker.kind === 'runtime', canApply: !blocker, canStopForUpdate: false };
  }
  async function updateStopReadiness(env, runtime) {
    if (!runtime.owned) return { canStopForUpdate: false, blocker: { kind: 'runtime', code: 'runtime_unowned', message: 'This ComfyUI process was not started by AWIW. Stop it yourself before applying updates.' } };
    if (runtime.state !== 'running') return { canStopForUpdate: false, blocker: { kind: 'runtime', code: 'runtime_transition', message: 'Wait until ComfyUI finishes starting or stopping before applying updates.' } };
    if (!inspectUpdateRuntime || !stopUpdateRuntime) return { canStopForUpdate: false };
    try {
      const result = await inspectUpdateRuntime(env);
      return result?.canStopForUpdate === true && typeof result.runId === 'string' && result.runId
        ? { canStopForUpdate: true, runId: result.runId }
        : { canStopForUpdate: false, ...(result?.blocker ? { blocker: result.blocker } : {}) };
    } catch {
      return { canStopForUpdate: false, blocker: { kind: 'runtime', code: 'update_readiness_unavailable', message: 'ComfyUI work could not be checked safely. Refresh its status before applying updates.' } };
    }
  }
  async function liveOperation(env, options = {}) {
    let state = operation(env, options);
    // Owned startup already proves that applying is unsafe, even before binding
    // a port. Only probe when no known operation already prevents applying.
    if (!state.blocker) state = operation(env, { ...options, externalListening: await listening(env) });
    if (state.blocker?.kind !== 'runtime') return state;
    const readiness = await updateStopReadiness(env, state.runtime);
    return { ...state, canStopForUpdate: readiness.canStopForUpdate, ...(readiness.blocker ? { blocker: readiness.blocker } : {}) };
  }
  async function verifyDependencyLocation(env, plan, { python = true } = {}) {
    if (await rootFor(env) !== plan.root || await directoryIdentity(plan.root) !== plan.dependencyRootProof) throw fail(409, 'The dependency installation root changed after review.');
    await verifyContainedUnlinkedPath(plan.root, plan.venv);
    if (python) await verifyContainedUnlinkedPath(plan.venv, dirname(plan.python));
  }
  const blocked = blocker => Object.assign(fail(409, blocker.message), { code: blocker.code, blocker });
  async function review(env, body, validate) {
    const state = operation(env);
    if (state.blocker && (!updatePreview(body.kind) || !state.canReview)) throw blocked(state.blocker);
    inspections.add(env.id);
    try { if (validate) await validate(); return await prepareReview(env, body); } finally { inspections.delete(env.id); }
  }
  async function prepareReview(env, body) {
    const kind = body.kind, allowed = ['launch', 'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-git-install', 'node-local-install', 'node-dependencies', 'git-update', 'install', 'core-update', 'nodes-update', 'node-registry-install'];
    if (kind === 'install') throw fail(410, 'Use the official installation guide in Launcher, then register the existing installation.');
    if (!allowed.includes(kind)) throw fail(400, 'Unknown management action.');
    const plan = { id: randomUUID(), environmentId: env.id, kind, createdAt: new Date().toISOString(), expiresAt: Date.now() + 10 * 60_000, commands: [], warnings: [], environmentSnapshot: JSON.stringify([env.root, env.python, env.url]) };
    if (kind === 'install') {
      if (await exists(resolve(body.target || ''))) throw fail(409, 'Choose a new installation folder that does not already exist.');
      const parent = await directory(dirname(resolve(body.target))), target = join(parent, basename(resolve(body.target))); if (!inside(parent, target)) throw fail(400, 'Invalid installation destination.');
      const python = await realpath(body.python || '').catch(() => { throw fail(400, 'Choose the full path to an existing Python executable.'); });
      const repository = 'https://github.com/Comfy-Org/ComfyUI.git', remote = await git(parent, ['ls-remote', '--symref', repository, 'HEAD']), commit = remote.match(/^([a-f0-9]{40})\s+HEAD$/m)?.[1], branch = remote.match(/^ref: refs\/heads\/([^\s]+)\s+HEAD$/m)?.[1]; if (!commit || !branch) throw fail(502, 'The official ComfyUI revision could not be resolved.');
      const profiles = { cpu: { name: 'CPU', index: 'https://download.pytorch.org/whl/cpu' }, cu128: { name: 'NVIDIA CUDA 12.8', index: 'https://download.pytorch.org/whl/cu128' }, cu130: { name: 'NVIDIA CUDA 13.0', index: 'https://download.pytorch.org/whl/cu130' }, mps: { name: 'Apple Silicon MPS', index: 'https://pypi.org/simple' } }, profile = profiles[body.runtime || 'cpu'];
      if (!profile || body.runtime === 'mps' && process.platform !== 'darwin' || ['cu128', 'cu130'].includes(body.runtime) && process.platform === 'darwin') throw fail(400, 'Choose a runtime profile supported by this operating system.');
      Object.assign(plan, { root: target, target, parent, parentProof: await fingerprint(parent), python, repository, commit, branch, runtime: body.runtime || 'cpu', packageIndex: profile.index, description: `Install official ComfyUI with a separate ${profile.name} Python environment.` });
      plan.commands = [['git', 'clone', repository, target], [python, '-m', 'venv', join(target, 'venv')], ['venv Python', '-m', 'pip', 'install', '--index-url', profile.index, 'torch', 'torchvision', 'torchaudio'], ['venv Python', '-m', 'pip', 'install', '-r', join(target, 'requirements.txt')]];
      plan.warnings.push('Downloads ComfyUI and Python packages and executes package build/install code. The chosen runtime must match your hardware and installed driver. A failed installation is retained for inspection; existing installations are never overwritten.');
    } else {
      const root = await rootFor(env); plan.root = root; plan.recoveryBase = recoveryBaseFor({ ...env, root });
      if (extended(kind)) {
        const occupied = await listening(env);
        if (occupied && !updatePreview(kind)) throw fail(409, 'Stop the ComfyUI environment before changing its installation.');
        await operations.review(env, body, plan);
        plan.operation = await liveOperation(env, { ignoreInspection: true, externalListening: occupied }); plan.canApply = plan.operation.canApply; plan.applyBlocker = plan.operation.blocker;
        plans.set(plan.id, plan); return plan;
      }
      if (kind === 'launch') {
        const url = new URL(env.url); if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.protocol !== 'http:' || url.pathname !== '/') throw fail(400, 'Managed startup requires a plain localhost HTTP connection.');
        if (await listening(env)) throw fail(409, 'The configured address is already in use. AWIW will not start or stop that process.');
        const python = await pythonFor(env, root), flags = Array.isArray(body.flags) ? body.flags : [], permitted = new Set(['--cpu', '--lowvram', '--normalvram', '--highvram', '--novram', '--disable-smart-memory', '--use-pytorch-cross-attention', '--disable-xformers']);
        if (flags.some(flag => !permitted.has(flag))) throw fail(400, 'One or more launch options are unsupported.');
        Object.assign(plan, { python, flags, port: Number(url.port || 80), description: 'Start this ComfyUI installation and capture its output inside AWIW.' }); plan.commands = [[python, join(root, 'main.py'), '--listen', url.hostname === '[::1]' ? '::1' : url.hostname, '--port', String(plan.port), ...flags]];
      } else {
        if (await listening(env)) throw fail(409, 'Stop the ComfyUI environment before changing its installation.');
        if (['node-enable', 'node-disable', 'node-remove'].includes(kind)) {
          const target = await packagePath(root, body.name); Object.assign(plan, { target, targetProof: await fingerprint(target), name: body.name, description: `${kind}: ${body.name}` });
          const disabled = body.name.startsWith('.disabled/') || body.name.endsWith('.disabled');
          if (kind === 'node-enable' && !disabled) throw fail(409, 'This node is already enabled.');
          if (kind === 'node-disable' && disabled) throw fail(409, 'This node is already disabled.');
          plan.destination = kind === 'node-remove' ? join(plan.recoveryBase, 'custom-nodes', plan.id, body.name) : kind === 'node-enable' ? join(root, 'custom_nodes', basename(body.name).replace(/\.disabled$/, '')) : target + '.disabled';
          if (await exists(plan.destination)) throw fail(409, 'The destination already exists.'); plan.warnings.push(kind === 'node-remove' ? 'The package is moved to a recoverable backup folder. Models and Python packages are preserved.' : 'This changes the package folder name. Restart ComfyUI to reload its node catalog.');
        } else if (kind === 'node-restore') {
          const receipt = jobs.find(j => j.id === body.jobId && j.environmentId === env.id && j.kind === 'node-remove' && j.status === 'complete');
          const bases = [join(plan.recoveryBase, 'custom-nodes'), join(root, 'awiw-backups', 'custom-nodes')];
          plan.restoreBase = receipt?.backup && bases.find(base => inside(base, receipt.backup));
          if (!plan.restoreBase) throw fail(404, 'A matching node-removal backup was not found.');
          await plainRecoveryPath(plan.restoreBase);
          plan.target = await realpath(receipt.backup); plan.targetProof = await fingerprint(plan.target); plan.destination = join(root, 'custom_nodes', nodeName(receipt.name)); if (await exists(plan.destination)) throw fail(409, 'A package already uses that name.'); plan.name = receipt.name; plan.description = `Restore ${receipt.name}`;
        } else if (kind === 'node-git-install' || kind === 'node-local-install') {
          const base = await installBase(root);
          if (kind === 'node-git-install') plan.repository = repositoryUrl(body.repository);
          else { plan.source = await directory(body.source); if (inside(plan.source, root) || inside(root, plan.source) || plan.source === root) throw fail(400, 'Choose a separate source folder.'); }
          plan.name = comfyNodeInstallName({ name: body.name, repository: plan.repository, source: plan.source });
          Object.assign(plan, { installBase: base, installBaseProof: await directoryIdentity(base), destination: join(base, plan.name) }); await assertInstallAvailable(base, plan.name);
          if (kind === 'node-git-install') { const remote = await git(root, ['ls-remote', '--symref', plan.repository, 'HEAD']); plan.commit = remote.match(/^([a-f0-9]{40})\s+HEAD$/m)?.[1]; plan.branch = remote.match(/^ref: refs\/heads\/([^\s]+)\s+HEAD$/m)?.[1]; if (!plan.commit || !plan.branch) throw fail(502, 'The repository revision could not be resolved.'); }
          else { const inspected = await manifest(plan.source); plan.sourceHash = inspected.hash; plan.files = inspected.files.length; plan.bytes = inspected.bytes; }
          plan.description = `Install ${plan.name}`; plan.warnings.push('Package source is installed without running install.py or pip. Dependency files remain visible for a separate, explicit environment change.');
        } else if (kind === 'node-dependencies') {
          plan.target = body.name ? await packagePath(root, body.name) : root;
          plan.requirements = await dependencyManifest(plan.target); plan.python = await pythonFor(env, root);
          plan.venv = await directory(dirname(dirname(plan.python)));
          if (!inside(root, plan.venv) || !await exists(join(plan.venv, 'pyvenv.cfg'))) throw fail(409, 'Dependency installation requires a dedicated virtual environment inside the ComfyUI folder so it can be backed up and restored.');
          plan.dependencyRootProof = await directoryIdentity(root);
          await verifyDependencyLocation(env, plan);
          plan.venvProof = await fingerprint(plan.venv); const size = await treeSize(plan.venv); plan.venvDigest = size.digest; plan.backupBytes = size.bytes; plan.backupFiles = size.files;
          plan.description = `Install reviewed requirements for ${body.name || 'ComfyUI Core'}`; plan.name = body.name || 'ComfyUI Core';
          plan.commands = [[plan.python, '-I', '-m', 'pip', '--isolated', 'check'], [plan.python, '-I', '-m', 'pip', '--isolated', 'install', '-r', join(plan.target, 'requirements.txt')], [plan.python, '-I', '-m', 'pip', '--isolated', 'check']];
          plan.warnings.push(`Creates a complete Python environment recovery copy (${(size.bytes / 1024 ** 3).toFixed(2)} GiB) before pip runs. Package installation may execute downloaded build code. On failure or cancellation the previous environment is restored; recovery files are retained.`);
        } else if (kind === 'git-update') {
          plan.target = body.name ? await packagePath(root, body.name) : root; const info = await repoInfo(plan.target); if (!info.git || info.dirty || !info.branch) throw fail(409, 'Updates require a clean Git checkout on a branch. Local changes are preserved.');
          repositoryUrl(info.remote); await git(plan.target, ['fetch', '--no-tags', 'origin'], 90_000);
          const upstream = await git(plan.target, ['rev-parse', '--symbolic-full-name', '@{upstream}']); if (!upstream.startsWith('refs/remotes/origin/')) throw fail(409, 'This branch does not track origin.');
          const commit = await git(plan.target, ['rev-parse', upstream]); if (commit === info.head) throw fail(409, 'This component is already up to date.');
          await git(plan.target, ['merge-base', '--is-ancestor', info.head, commit]);
          const changed = (await git(plan.target, ['diff', '--name-only', info.head, commit])).split('\n').filter(Boolean);
          const dependencies = changed.filter(file => /(^|\/)(requirements[^/]*\.txt|pyproject\.toml|setup\.py|setup\.cfg|install\.py)$/.test(file));
          if (dependencies.length) throw fail(409, `This update changes dependency or installation files (${dependencies.join(', ')}). An environment migration is required before it can be applied safely.`);
          Object.assign(plan, { head: info.head, branch: info.branch, commit, name: body.name || 'ComfyUI Core', changed, description: `Fast-forward ${body.name || 'ComfyUI Core'} to ${commit.slice(0, 12)}` });
          plan.commands = [['git', 'branch', `awiw-backup/${plan.id}`, info.head], ['git', 'merge', '--ff-only', commit]]; plan.warnings.push('Creates a recovery Git branch before updating. Python, Torch, models, and user data are unchanged.');
        }
      }
    }
    if (['node-enable', 'node-disable', 'node-remove', 'node-restore'].includes(plan.kind)) await reviewComfyNodeMove(plan);
    plans.set(plan.id, plan); return plan;
  }
  async function apply(env, id, { stopRuntime = false, expectedReviewDigest } = {}) {
    if (typeof stopRuntime !== 'boolean') throw fail(400, 'Choose whether to stop the managed ComfyUI process using a boolean.');
    const plan = plans.get(id); if (!plan || plan.environmentId !== env.id || plan.expiresAt < Date.now()) throw fail(409, 'This review expired. Review the action again.');
    if (expectedReviewDigest !== undefined) verifyComfySourceReview(plan, env.id, expectedReviewDigest);
    if (stopRuntime && !updatePreview(plan.kind)) throw fail(400, 'Managed stop is available only for reviewed source updates.');
    if (JSON.stringify([env.root, env.python, env.url]) !== plan.environmentSnapshot) throw fail(409, 'The environment changed after review. Review again.');
    const state = operation(env); if (!state.canApply && !(stopRuntime && state.blocker?.kind === 'runtime')) throw blocked(state.blocker);
    locks.add(env.id);
    let job, managedRunId = '';
    const assertReviewedEnvironment = async () => {
      if (plan.expiresAt < Date.now()) throw fail(409, 'This review expired. Review the action again.');
      const current = getEnv(env.id);
      if (JSON.stringify([current.root, current.python, current.url]) !== plan.environmentSnapshot)
        throw fail(409, 'The environment changed after review. Review again.');
      if (plan.kind !== 'install' && await rootFor(current) !== plan.root) throw fail(409, 'The installation folder changed after review.');
      if (plan.targetProof && await fingerprint(plan.target) !== plan.targetProof) throw fail(409, 'The target changed after review. Review again.');
    };
    try {
    // Reserve this environment before checking native work. Generation admission
    // observes this lock, including while the owned process is being stopped.
    if (stopRuntime && state.blocker?.kind === 'runtime') {
      const readiness = await updateStopReadiness(env, state.runtime);
      if (!readiness.canStopForUpdate) throw blocked(readiness.blocker || state.blocker);
      managedRunId = readiness.runId;
    }
    if (plan.kind !== 'install' && await rootFor(env) !== plan.root) throw fail(409, 'The installation folder changed after review.');
    if (!managedRunId && await listening(env)) throw blocked({ kind: 'runtime', code: 'runtime_running', message: 'The configured address is in use. Stop ComfyUI before applying this action.' });
    if (plan.targetProof && await fingerprint(plan.target) !== plan.targetProof) throw fail(409, 'The target changed after review. Review again.');
    if (plan.moveBase) await verifyComfyNodeMove(plan, await rootFor(env));
    if (plan.kind === 'node-dependencies') await verifyDependencyLocation(env, plan);
    if (plan.installBase) await verifyInstallBase(plan);
    if (plan.destination && await exists(plan.destination)) throw fail(409, 'The destination now exists. Review again.');
    if (plan.kind === 'install' && await exists(plan.target)) throw fail(409, 'The installation destination now exists.');
    await assertReviewedEnvironment();
    job = { id: randomUUID(), planId: plan.id, environmentId: env.id, kind: plan.kind, name: plan.name || plan.description, status: 'queued', target: plan.target || plan.destination || plan.root, canCancel: ['install', 'node-dependencies', 'core-update', 'nodes-update', 'git-update', 'node-registry-install'].includes(plan.kind), startedAt: new Date().toISOString(), output: '', nodeNames:(plan.targets||[]).map(target=>target.name).filter(Boolean),commands: plan.commands,
      ...(managedRunId ? { stage: 'stopping-runtime', canCancel: false, runtimeStop: { runId: managedRunId, status: 'requested', automaticRestart: false } } : {}),
      ...(plan.maintenance ? { maintenance: structuredClone(plan.maintenance) } : {}) }; jobs.push(job); await persist();
    if (!managedRunId) plans.delete(id);
    } catch (error) { try { await removeUnstartedJob(job); } finally { locks.delete(env.id); } throw error; }
    let dependenciesMutated = false;
    const task = (async () => {
      try {
        job.status = 'running'; await persist();
        if (managedRunId) {
          await stopUpdateRuntime(env, { runId: managedRunId });
          job.runtimeStop.status = 'stopped'; job.runtimeStop.stoppedAt = new Date().toISOString();
          if (await listening(env)) throw fail(409, 'The configured address is still in use after stopping the owned ComfyUI process. No update was applied.');
          if (job.cancelRequested) throw fail(409, 'The update was canceled after stopping ComfyUI. No update was applied.');
          await assertReviewedEnvironment();
          job.canCancel = true; delete job.stage; plans.delete(id);
          append(job, 'Stopped the owned ComfyUI process. It will remain stopped after this update; start it again in Launcher when ready.\n'); await persist();
        }
        if (plan.kind === 'launch') {
          const args = plan.commands[0].slice(1), child = spawn(plan.python, args, { cwd: plan.root, windowsHide: true, shell: false, detached: process.platform !== 'win32', env: { ...process.env, PYTHONUNBUFFERED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
          await new Promise((resolveSpawn, reject) => { child.once('spawn', resolveSpawn); child.once('error', reject); });
          job.pid = child.pid;
          let resolveDone, rejectDone;
          const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
          const owned = { child, job, done };
          processes.set(env.id, owned);
          processFinishes.add(done);
          void done.finally(() => processFinishes.delete(done)).catch(error => log(env.id, 'error', `Could not save the finished environment action: ${error.message}`));
          child.stdout.on('data', data => append(job, data.toString())); child.stderr.on('data', data => append(job, data.toString()));
          child.once('close', code => {
            job.exitCode = code; job.status = code === 0 || job.stopRequested ? 'stopped' : 'failed'; job.finishedAt = new Date().toISOString();
            if (processes.get(env.id) === owned) processes.delete(env.id);
            persist().then(resolveDone, rejectDone);
          });
          job.status = 'running'; log(env.id, 'runtime', 'ComfyUI process started by AWIW.', { pid: child.pid }); return;
        }
        if (extended(plan.kind)) await operations.execute(env, plan, job);
        else if (['node-enable', 'node-disable', 'node-remove', 'node-restore'].includes(plan.kind)) {
          await verifyComfyNodeMove(plan, await rootFor(env));
          if (plan.targetProof !== await fingerprint(plan.target)) throw fail(409, 'The package changed before the operation.');
          await mkdir(dirname(plan.destination), { recursive: true });
          await verifyComfyNodeMove(plan, await rootFor(env));
          await moveRecoveryTree({ sourceRoot: plan.kind === 'node-restore' ? plan.restoreBase : plan.root, source: plan.target,
            destinationRoot: plan.kind === 'node-remove' ? plan.recoveryBase : plan.root, destination: plan.destination,
            guard: async () => { if (await rootFor(env) !== plan.root || await directoryIdentity(plan.moveBase) !== plan.moveBaseProof) throw fail(409, 'The installation changed during the node operation.'); } });
          job.backup = plan.kind === 'node-remove' ? plan.destination : null; job.name = plan.name; append(job, `Moved ${plan.target}\nto ${plan.destination}\n`);
        } else if (['node-git-install', 'node-local-install'].includes(plan.kind)) {
          const staging = join(plan.recoveryBase, 'staging', plan.id); await ensureRecoveryDirectory(staging);
          if (plan.kind === 'node-git-install') { await git(staging, ['init']); await git(staging, ['remote', 'add', 'origin', plan.repository]); await git(staging, ['fetch', '--depth=1', 'origin', plan.branch], 120_000); if (await git(staging, ['rev-parse', 'FETCH_HEAD']) !== plan.commit) throw fail(409, 'The repository changed after review. Review its new revision before installing.'); await git(staging, ['checkout', '-b', plan.branch, plan.commit]); await git(staging, ['branch', '--set-upstream-to=origin/' + plan.branch, plan.branch]); }
          else { const now = await manifest(plan.source); if (now.hash !== plan.sourceHash) throw fail(409, 'The source files changed after review.'); for (const rel of now.files) { const target = join(staging, rel); if (!inside(staging, target)) throw fail(409, 'Invalid package path.'); await mkdir(dirname(target), { recursive: true }); await copyFile(join(plan.source, rel), target); } }
          await verifyInstallBase(plan); if (await exists(plan.destination)) throw fail(409, 'The destination appeared while installing.');
          await moveRecoveryTree({ sourceRoot: plan.recoveryBase, source: staging, destinationRoot: plan.root, destination: plan.destination,
            guard: async () => { if (await rootFor(env) !== plan.root || await directoryIdentity(plan.installBase) !== plan.installBaseProof) throw fail(409, 'The installation changed during package publication.'); } });
          append(job, `Installed package source at ${plan.destination}\nDependency installation and install.py were not run.\n`);
        } else if (plan.kind === 'node-dependencies') {
          await verifyDependencyLocation(env, plan);
          const now = await dependencyManifest(plan.target); if (JSON.stringify(now) !== JSON.stringify(plan.requirements) || await fingerprint(plan.venv) !== plan.venvProof || (await treeSize(plan.venv)).digest !== plan.venvDigest) throw fail(409, 'The reviewed requirements or Python environment changed.');
          const backupRoot = join(plan.recoveryBase, 'python', plan.id);
          await ensureRecoveryDirectory(plan.recoveryBase);
          await verifyContainedUnlinkedPath(plan.recoveryBase, backupRoot, { allowMissing: true });
          await mkdir(backupRoot, { recursive: true }); job.backup = join(backupRoot, 'environment'); job.recovery = 'copying'; await persist();
          await verifyDependencyLocation(env, plan);
          await verifyContainedUnlinkedPath(plan.recoveryBase, backupRoot);
          await cp(plan.venv, job.backup, { recursive: true, dereference: false, preserveTimestamps: true, errorOnExist: true, force: false }); job.recovery = 'ready'; await persist();
          if (job.cancelRequested) throw fail(409, 'The action was canceled.');
          if (JSON.stringify(await dependencyManifest(plan.target)) !== JSON.stringify(plan.requirements)) throw fail(409, 'Requirements changed while the recovery copy was being created.');
          await verifyDependencyLocation(env, plan);
          await verifyComfyDependencies({ plan, job, phase: 'before', runCommand, append, persist });
          job.stage = 'installing-package'; dependenciesMutated = true; await persist();
          await verifyDependencyLocation(env, plan);
          await runCommand(job, plan.python, ['-I', '-m', 'pip', '--isolated', 'install', '-r', join(plan.target, 'requirements.txt')], plan.root);
          await verifyDependencyLocation(env, plan);
          await verifyComfyDependencies({ plan, job, phase: 'after', runCommand, append, persist }); job.recovery = 'retained'; delete job.stage;
        } else if (plan.kind === 'git-update') {
          const now = await repoInfo(plan.target); if (now.dirty || now.head !== plan.head || now.branch !== plan.branch) throw fail(409, 'The repository changed after review.');
          job.backup = `awiw-backup/${plan.id}`; await git(plan.target, ['branch', job.backup, plan.head]); await git(plan.target, ['merge', '--ff-only', plan.commit]); if (await git(plan.target, ['rev-parse', 'HEAD']) !== plan.commit) throw fail(409, 'Updated revision could not be verified.'); append(job, `Updated ${plan.head}\nto ${plan.commit}\nRecovery branch: ${job.backup}\n`);
        } else if (plan.kind === 'install') {
          await mkdir(plan.target); await git(plan.target, ['init']); await git(plan.target, ['remote', 'add', 'origin', plan.repository]); await git(plan.target, ['fetch', '--depth=1', 'origin', plan.branch], 120_000); if (await git(plan.target, ['rev-parse', 'FETCH_HEAD']) !== plan.commit) throw fail(409, 'The official revision changed after review. Review again before installing.'); await git(plan.target, ['checkout', '-b', plan.branch, plan.commit]); await git(plan.target, ['branch', '--set-upstream-to=origin/' + plan.branch, plan.branch]);
          await runCommand(job, plan.python, ['-m', 'venv', join(plan.target, 'venv')], plan.target);
          const python = join(plan.target, 'venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
          await runCommand(job, python, ['-m', 'pip', 'install', '--index-url', plan.packageIndex, 'torch', 'torchvision', 'torchaudio'], plan.target);
          await runCommand(job, python, ['-m', 'pip', 'install', '-r', join(plan.target, 'requirements.txt')], plan.target);
          env.root = plan.target; env.python = python; await saveEnvironments(); append(job, `Installed ${plan.runtime} environment at ${plan.target}. ComfyUI has not been started.\n`);
        }
        job.status = 'complete'; job.finishedAt = new Date().toISOString(); log(env.id, 'management', `${plan.description}: complete.`);
      } catch (error) {
        const terminalStatus = job.cancelRequested ? 'canceled' : 'failed'; job.error = error.message; append(job, `\nERROR: ${error.message}\n`);
        if (plan.kind === 'node-dependencies' && job.recovery === 'ready' && !dependenciesMutated) job.recovery = 'not-needed';
        if (plan.kind === 'node-dependencies' && job.recovery === 'ready' && dependenciesMutated) {
          job.stage = 'restoring';
          try {
            const failed = join(dirname(job.backup), 'failed-environment'); if (!inside(plan.root, plan.venv) || !inside(plan.recoveryBase, failed)) throw fail(409, 'Recovery target is outside its approved storage.');
            await verifyDependencyLocation(env, plan, { python: false });
            await verifyContainedUnlinkedPath(plan.recoveryBase, job.backup);
            await verifyContainedUnlinkedPath(plan.recoveryBase, failed, { allowMissing: true });
            if (await exists(failed)) throw fail(409, 'The environment recovery destination is occupied.');
            const guard = async () => { if (await rootFor(env) !== plan.root) throw fail(409, 'The installation changed during environment recovery.'); };
            await moveRecoveryTree({ sourceRoot: plan.root, source: plan.venv, destinationRoot: plan.recoveryBase, destination: failed, guard });
            await moveRecoveryTree({ sourceRoot: plan.recoveryBase, source: job.backup, destinationRoot: plan.root, destination: plan.venv, guard });
            job.recovery = 'restored'; job.backup = failed; append(job, 'Restored the Python environment from its recovery copy.\n');
          }
          catch (recoveryError) { job.recovery = 'blocked'; job.error += ` Recovery requires attention: ${recoveryError.message}`; }
        }
        job.status = terminalStatus; job.finishedAt = new Date().toISOString(); delete job.stage;
        log(env.id, 'error', job.error);
      }
      finally { locks.delete(env.id); await persist(); }
    })(); trackTask(task, env.id);
    return publicJob(job);
  }
  const diagnosticRunner = createComfyDiagnosticRunner({
    jobs, locks, inspections, getEnv,
    isEnvironmentBusy: id => processes.has(id) || isEnvironmentBusy(id), rootFor, pythonFor,
    persist, removeUnstartedJob, runCommand, trackTask, isClosing: () => closed,
  });
  async function diagnostic(env, body) {
    return publicJob((await diagnosticRunner(env, body)).job);
  }
  async function consoleAction(env, body) {
    const action = body.action;
    if (action === 'create') { const root = await rootFor(env); const session = { id: randomUUID(), environmentId: env.id, title: String(body.title || `Console ${sessions.filter(s => s.environmentId === env.id).length + 1}`).slice(0, 100), root, status: 'ready', createdAt: new Date().toISOString(), jobIds: [] }; sessions.push(session); try { await persist(); } catch (error) { sessions.splice(sessions.indexOf(session), 1); throw error; } return session; }
    if (action === 'save-command') { const command = String(body.command || '').trim(); parseConsoleCommand(command); const item = { id: randomUUID(), environmentId: env.id, name: String(body.name || command).slice(0, 100), command }; commands.push(item); if (commands.length > 100) commands.shift(); await persist(); return item; }
    if (action === 'delete-command') { const index = commands.findIndex(c => c.id === body.id && c.environmentId === env.id); if (index < 0) throw fail(404, 'Saved command not found.'); commands.splice(index, 1); await persist(); return { removed: true }; }
    const session = sessions.find(s => s.id === body.sessionId && s.environmentId === env.id); if (!session) throw fail(404, 'Console session not found.');
    if (action === 'clear') { if (session.status === 'running') throw fail(409, 'Interrupt the active command before clearing its output.'); session.jobIds = []; await persist(); return session; }
    if (action === 'interrupt' || action === 'end') {
      const job = jobs.find(j => j.id === session.activeJobId); if (job && ['running', 'queued'].includes(job.status)) { job.cancelRequested = true; await terminateOwned(children.get(job.id)); }
      if (action === 'end') session.status = 'ended'; await persist(); return session;
    }
    if (action !== 'run') throw fail(400, 'Unknown console action.');
    if (session.status === 'ended' || session.status === 'running') throw fail(409, 'This console is not ready for another command.');
    if (locks.has(env.id) || inspections.has(env.id) || isEnvironmentBusy(env.id)) throw fail(409, 'Another operation is using this environment.');
    locks.add(env.id); let root, executable, args, job;
    const previousStatus = session.status, previousActiveJobId = session.activeJobId;
    try {
    root = await rootFor(env); if (root !== session.root) throw fail(409, 'The installation changed. Create a new console session.');
    const argv = parseConsoleCommand(body.command), python = await pythonFor(env, root); executable = argv.shift(); args = argv;
    if (['python', 'python3', 'python.exe'].includes(executable.toLowerCase())) executable = python;
    else if (['pip', 'pip3', 'pip.exe'].includes(executable.toLowerCase())) { executable = python; args = ['-m', 'pip', ...args]; }
    // Explicitly typed commands run directly, without a shell interpreting operators.
    // Nothing from workflow metadata, registry descriptions, or package README is executed.
    job = { id: randomUUID(), environmentId: env.id, kind: 'console', name: String(body.command).slice(0, 140), status: 'running', target: root, sessionId: session.id, canCancel: true, startedAt: new Date().toISOString(), output: '' };
    jobs.push(job); session.status = 'running'; session.activeJobId = job.id; session.jobIds.push(job.id); await persist();
    } catch (error) {
      if (job) {
        session.jobIds = session.jobIds.filter(id => id !== job.id);
        if (session.activeJobId === job.id) {
          if (previousActiveJobId === undefined) delete session.activeJobId; else session.activeJobId = previousActiveJobId;
          if (session.status === 'running') session.status = previousStatus;
        }
      }
      try { await removeUnstartedJob(job); } finally { locks.delete(env.id); }
      throw error;
    }
    const task = Promise.resolve().then(() => runCommand(job, executable, args, root, { timeout: 60 * 60_000 })).then(() => { job.status = 'complete'; }, error => { job.status = job.cancelRequested ? 'canceled' : 'failed'; job.error = error.message; }).finally(async () => { locks.delete(env.id); job.finishedAt = new Date().toISOString(); if (session.status !== 'ended') session.status = 'ready'; delete session.activeJobId; await persist(); }); trackTask(task, env.id); return session;
  }
  function assertAvailable() { if (closed) throw fail(503, 'ComfyUI environment management is closing.'); }
  async function checkUpdates(env) {
    const state = operation(env); if (!state.canReview) throw blocked(state.blocker);
    inspections.add(env.id);
    try {
      const result = await operations.check(env);
      const record = { environmentId: env.id, environmentSnapshot: JSON.stringify([env.root, env.python, env.url]), result: structuredClone(result) };
      const previous = updateChecks.findIndex(item => item.environmentId === env.id);
      if (previous >= 0) updateChecks.splice(previous, 1);
      updateChecks.push(record); if (updateChecks.length > 30) updateChecks.splice(0, updateChecks.length - 30);
      await persist();
      return result;
    } finally { inspections.delete(env.id); }
  }
  async function cancelJob(env, body) {
    const job = jobs.find(j => j.id === body.jobId && j.environmentId === env.id);
    if (!job || !job.canCancel || !['running', 'queued'].includes(job.status)) throw fail(409, 'This action cannot be canceled now.');
    job.cancelRequested = true; await terminateOwned(children.get(job.id)); await persist(); return { requested: true };
  }
  function environmentOperation(action) {
    return (environmentId, value = {}) => {
      // Snapshot before the first await: review evidence and later task inputs
      // must not remain writable through an in-process caller's objects.
      const call = (async () => {
        assertAvailable();
        if (typeof environmentId !== 'string' || !environmentId) throw fail(400, 'Choose a ComfyUI environment.');
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, 'Invalid management request.');
        let body;
        try { body = structuredClone(value); } catch { throw fail(400, 'Invalid management request.'); }
        const env = structuredClone(getEnv(environmentId));
        return structuredClone(await action(env, body));
      })();
      activeCalls.add(call);
      void call.finally(() => activeCalls.delete(call)).catch(() => {});
      return call;
    };
  }
  const recoveryBackups = createComfyRecoveryBackups({ baseFor: recoveryBaseFor,
    jobsFor: env => jobs.filter(job => job.environmentId === env.id), isBusy: id => locks.has(id), saveJobs: () => persist() });
  const maintenance = createComfyMaintenanceOperations({ plans, jobs, review, apply, check: checkUpdates, cancel: cancelJob, inventory: targetInfo, liveOperation });
  const diagnosticOperations = createComfyDiagnosticOperations({
    jobs, getEnv, environmentOperation, run: diagnosticRunner, cancel: cancelJob,
  });
  const management = Object.freeze({
    getNodeChanges: environmentOperation((env, body) => {
      if (Object.keys(body).some(key => key !== 'nodeId')) throw fail(400, 'Use an exact installed custom-node ID.');
      const record = updateChecks.find(item => item.environmentId === env.id && item.environmentSnapshot === JSON.stringify([env.root, env.python, env.url]));
      return readComfyNodeChanges({ env, nodeId: body.nodeId, rootFor, activity: operation(env),
        cachedCheck: record?.result?.rows?.find(row => row.id === body.nodeId) || null });
    }),
    getInventory: environmentOperation(async (env, options) => {
      const data = env.root ? await targetInfo(env) : { root: '', nodes: [], core: null }, state = await liveOperation(env);
      return { ...data, operation: state, runtime: state.runtime, jobs: environmentJobs(env, options) };
    }),
    getJobs: environmentOperation(async (env, options) => {
      const state = await liveOperation(env);
      return { operation: state, runtime: state.runtime, jobs: environmentJobs(env, options) };
    }),
    checkUpdates: environmentOperation(checkUpdates),
    reviewAction: environmentOperation(review),
    reviewSourceAction: environmentOperation(async (env, body) => {
      if (!['node-git-install', 'node-local-install'].includes(body.kind)
        || Object.keys(body).some(key => !['kind', 'repository', 'source', 'name'].includes(key))) throw fail(400, 'Use supported source-install review fields.');
      return comfySourceReviewSummary(await review(env, body), env.id);
    }),
    getSourceReview: environmentOperation((env, body) => {
      if (Object.keys(body).some(key => key !== 'planId')) throw fail(400, 'Use an exact source review ID.');
      const plan = plans.get(body.planId);
      if (plan?.environmentSnapshot !== JSON.stringify([env.root, env.python, env.url])) throw fail(409, 'The environment changed after review. Review again.');
      return comfySourceReviewSummary(plan, env.id);
    }),
    applyAction: environmentOperation((env, body) => apply(env, body.planId, { stopRuntime: body.stopRuntime, expectedReviewDigest: body.expectedReviewDigest })),
    stopOwnedRuntime: environmentOperation(async env => {
      const runtime = processes.get(env.id); if (!runtime) throw fail(409, 'AWIW does not own a running process for this connection.');
      runtime.job.stopRequested = true; await terminateOwned(runtime.child); return { requested: true };
    }),
    runDiagnostic: environmentOperation(diagnostic),
    cancelJob: environmentOperation(cancelJob),
    getConsole: environmentOperation(env => ({
      sessions: sessions.filter(s => s.environmentId === env.id).map(s => ({ ...s, jobs: jobs.filter(j => s.jobIds.includes(j.id)).map(publicJob) })),
      commands: commands.filter(c => c.environmentId === env.id),
    })),
    consoleAction: environmentOperation(consoleAction),
    searchRegistry: environmentOperation((env, body) => operations.search(body.query)),
    getRegistryPackage: environmentOperation((env, body) => operations.registry(body.packageId, body.version)),
    getRecoveryBackups: environmentOperation(env => recoveryBackups.list(env)),
    pruneRecoveryBackups: environmentOperation((env, body) => {
      if (Object.keys(body).some(key => key !== 'ids')) throw fail(400, 'Choose the exact backups to remove.');
      return recoveryBackups.prune(env, body);
    }),
    purgeRemovedNode: environmentOperation((env, body) => recoveryBackups.purgeNode(env, body)),
    ...Object.fromEntries(Object.entries(maintenance).map(([name, action]) => [name, environmentOperation(action)])),
  });
  const browserHandle = createComfyManagementHttpHandler({ operations: management, assertAvailable,
    assertEnvironment: environmentOperation(() => undefined) });
  const summaryHandle = createComfyManagementMcpHttpHandler({ operations: management, assertAvailable });
  const maintenanceHandle = createComfyMaintenanceMcpHttpHandler({ operations: management, assertAvailable });
  const diagnosticHandle = createComfyDiagnosticHttpHandler({ operations: diagnosticOperations });
  // Legacy mutation routes enter owner admission synchronously. Do not await
  // the unrelated summary adapter before its existing inspection lock is set.
  const summaryPath = /^\/api\/comfy\/environments\/[^/]+\/management\/mcp(?:\/|$)/;
  const handle = input => diagnosticHandle.matches(input.path) ? diagnosticHandle(input) : summaryPath.test(input.path)
    ? maintenanceHandle.matches(input.path) ? maintenanceHandle(input) : summaryHandle(input)
    : browserHandle(input);
  async function shutdown() {
    // Finish admission already in progress before collecting the owned work.
    await Promise.allSettled([...activeCalls]);
    const owned = [...processes.values()], finishing = new Set([...processFinishes, ...owned.map(value => value.done)]);
    const errors = [];
    const recordErrors = results => { for (const result of results) if (result.status === 'rejected') errors.push(result.reason); };
    recordErrors(await Promise.allSettled([
      ...owned.map(async ({ child, job }) => { job.stopRequested = true; await terminateOwned(child); }),
      ...[...children].map(async ([id, child]) => { const job = jobs.find(value => value.id === id); if (job) job.cancelRequested = true; await terminateOwned(child); }),
    ]));
    const waitForFinish = async done => {
      let timer;
      try { await Promise.race([done, new Promise((_, reject) => {
        timer = setTimeout(() => reject(fail(409, 'An owned ComfyUI process has not exited yet. Inspect its recorded output before retrying.')), 12000);
        timer.unref?.();
      })]); } finally { clearTimeout(timer); }
    };
    recordErrors(await Promise.allSettled([...finishing].map(waitForFinish)));
    recordErrors(await Promise.allSettled([...tasks]));
    // A failed task or termination must not skip recording the other exits.
    try { await persist(); await stateStore.flush(); } catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError([...new Set(errors)], 'ComfyUI environment management could not finish every shutdown operation.');
  }
  function close() {
    if (!closing) { closed = true; closing = shutdown(); }
    return closing;
  }
  return { handle, operations: management, diagnosticOperations, hasActiveAction: id => locks.has(id) || inspections.has(id), jobs: () => jobs.slice(-100).map(publicJob), close };
}
