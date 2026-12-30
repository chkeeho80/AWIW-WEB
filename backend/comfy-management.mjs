import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, realpath, stat, lstat, readdir, copyFile, cp } from 'node:fs/promises';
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
import { fail } from './app-error.mjs';
import { gitExecutable } from './git-executable.mjs';
import { terminate as terminateOwned } from './comfy-runtime.mjs';

const exec = promisify(execFile);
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
// Windows keeps no executable bit, so a folder that came another way than a clone must not look edited because of it.
const FILE_MODE = process.platform === 'win32' ? ['-c', 'core.fileMode=false'] : [];
const GIT_SAYS = [[/repository .* not found|could not read Username|Authentication failed/i, 'There is no repository at this address, or it is private.'],
  [/Could not resolve host|unable to access/i, 'The download service could not be reached. Check the internet connection and try again.']];
const git = async (cwd, args, timeout = 30_000) => {
  try { const result = await exec(await gitExecutable(), ['-c', 'core.hooksPath=' + join(cwd, '.git', 'awiw-disabled-hooks'), '-c', 'protocol.file.allow=never', ...FILE_MODE, ...args], { cwd, windowsHide: true, timeout, maxBuffer: 5 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } }); return args.includes('-z') ? result.stdout : result.stdout.trim(); }
  catch (error) { throw Object.assign(fail(409, GIT_SAYS.find(([raw]) => raw.test(error.stderr || ''))?.[1] || comfyGitDiagnosticDetail(error.stderr || error.message)), {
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
export async function createComfyManagement({ dir, recoveryDir = null, getEnv, log, isEnvironmentBusy = () => false, getEnvironmentActivity = null, fetchImpl = fetch, createOperations = createComfyManagerOperations, onActivity = () => {},
  commandRunner = runComfyCommand, createStateStore = createAtomicStateStore, inspectUpdateRuntime = null }) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  const path = join(dir, 'management.json'); let saved;
  const recoveryBaseFor = env => recoveryDir ? join(resolve(recoveryDir), createHash('sha256').update(env.id).digest('hex').slice(0, 20)) : join(env.root, 'awiw-backups');
  try { saved = JSON.parse(await readFile(path, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; saved = { jobs: [] }; }
  // sessions/commands belong to the retired management console; they are carried through unchanged so saved data is kept.
  const jobs = saved.jobs || [], sessions = saved.sessions || [], commands = saved.commands || [];
  const updateChecks = Array.isArray(saved.updateChecks) ? saved.updateChecks.slice(-30) : [];
  const stateStore = createStateStore({
    path,
    initialState: { jobs: jobs.slice(-100), sessions: sessions.slice(-30), commands, updateChecks },
    records: state => state.jobs,
    onRecordCommitted: job => onActivity({ kind: 'comfy-job', data: job }),
  });
  for (const job of jobs) if (['running', 'queued'].includes(job.status)) { job.status = 'interrupted'; job.error = 'AWIW stopped before this action finished. Inspect the recorded target before retrying.'; }
  const plans = new Map(), children = new Map(), tasks = new Set(), locks = new Set(), inspections = new Set();
  const activeCalls = new Set();
  let closed = false, closing = null;
  // A removed pack can only be put back from its record: it is kept however many changes come after.
  const keptJobs = () => jobs.filter((job, at) => at >= jobs.length - 100 || job.kind === 'node-remove' && job.backup && !job.purgedAt);
  const persist = () => stateStore.save({ jobs: keptJobs(), sessions: sessions.slice(-30), commands, updateChecks: updateChecks.slice(-30) });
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
  const extended = kind => ['core-update', 'core-restore', 'nodes-update', 'git-update', 'node-registry-install', 'node-version'].includes(kind);
  const CORE = new Set(['core-update', 'core-restore']);
  const coreChanges = id => jobs.filter(job => job.environmentId === id && CORE.has(job.kind) && job.status === 'complete');
  // An update of ComfyUI that AWIW or the PC went off in: its source is the new one already, its Python parts may be half put in.
  for (const job of jobs) if (job.kind === 'core-update' && job.status === 'interrupted' && job.sourceRecovery && (job.environmentReady || !job.environmentBackup))
    job.halfway = await git(job.sourceRecovery[0].path, ['rev-parse', 'HEAD']).catch(() => '') === job.sourceRecovery[0].targetHead;
  const lastCoreChange = id => { const job = jobs.filter(job => job.environmentId === id && CORE.has(job.kind) && (job.status === 'complete' || job.halfway)).at(-1); return job?.sourceRecovery ? structuredClone(job) : null; };
  const updatePreview = kind => ['core-update', 'core-restore', 'nodes-update', 'git-update', 'node-version'].includes(kind);
  const runtimeActive = runtime => runtime.owned || ['starting', 'starting-slow', 'running', 'stopping'].includes(runtime.state);
  function operation(env, { ignoreInspection = false, externalListening = false } = {}) {
    const activity = getEnvironmentActivity?.(env.id) || {};
    const runtime = { state: activity.runtime?.state || 'stopped', owned: activity.runtime?.owned === true, pid: activity.runtime?.pid || null };
    if (externalListening && !runtimeActive(runtime)) Object.assign(runtime, { state: 'running', owned: false, pid: null });
    let blocker = null;
    if (activity.maintenanceBusy || locks.has(env.id) || !ignoreInspection && inspections.has(env.id)) blocker = { kind: 'management', code: 'management_busy', message: 'Another installation action or update review is running. Wait for it to finish.' };
    else if (activity.consoleBusy) blocker = { kind: 'console', code: 'console_busy', message: 'A console command is running. Wait for it to finish before reviewing or applying updates.' };
    else if (runtimeActive(runtime)) blocker = { kind: 'runtime', code: 'runtime_running', message: 'ComfyUI is running. You can review updates now; stop ComfyUI in Launcher before applying them.' };
    else if (!getEnvironmentActivity && isEnvironmentBusy(env.id) && !(ignoreInspection && inspections.has(env.id))) blocker = { kind: 'management', code: 'management_busy', message: 'Another environment action is running. Wait for it to finish.' };
    return { runtime, blocker, canReview: !blocker || blocker.kind === 'runtime', canApply: !blocker };
  }
  /** Why the ComfyUI that runs cannot be stopped for a change right now, more exactly than "it is running" (null when it can). */
  async function stopBlocker(env, runtime) {
    if (!runtime.owned) return { kind: 'runtime', code: 'runtime_unowned', message: 'This ComfyUI process was not started by AWIW. Stop it yourself before applying updates.' };
    if (runtime.state !== 'running') return { kind: 'runtime', code: 'runtime_transition', message: 'Wait until ComfyUI finishes starting or stopping before applying updates.' };
    if (!inspectUpdateRuntime) return null;
    try { return (await inspectUpdateRuntime(env))?.blocker || null; }
    catch { return { kind: 'runtime', code: 'update_readiness_unavailable', message: 'ComfyUI work could not be checked safely. Refresh its status before applying updates.' }; }
  }
  async function liveOperation(env, options = {}) {
    let state = operation(env, options);
    // Owned startup already proves that applying is unsafe, even before binding
    // a port. Only probe when no known operation already prevents applying.
    if (!state.blocker) state = operation(env, { ...options, externalListening: await listening(env) });
    if (state.blocker?.kind !== 'runtime') return state;
    return { ...state, blocker: await stopBlocker(env, state.runtime) || state.blocker };
  }
  async function verifyDependencyLocation(env, plan, { python = true } = {}) {
    if (await rootFor(env) !== plan.root || await directoryIdentity(plan.root) !== plan.dependencyRootProof) throw fail(409, 'The dependency installation root changed after review.');
    await verifyContainedUnlinkedPath(plan.root, plan.venv);
    if (python) await verifyContainedUnlinkedPath(plan.venv, dirname(plan.python));
  }
  const blocked = blocker => Object.assign(fail(409, blocker.message), { code: blocker.code, blocker });
  // (trial: could this be done at all? Asked while ComfyUI still runs, so that it is not stopped for nothing. The answer cannot be applied.)
  async function review(env, body, validate, { trial = false } = {}) {
    const state = operation(env);
    if (state.blocker && !(trial && state.blocker.kind === 'runtime') && (!updatePreview(body.kind) || !state.canReview)) throw blocked(state.blocker);
    inspections.add(env.id);
    try { if (validate) await validate(); const plan = await prepareReview(env, body, trial); if (trial) plans.delete(plan.id); return plan; } finally { inspections.delete(env.id); }
  }
  async function prepareReview(env, body, trial) {
    // A review closed without being applied is of no use after its ten minutes.
    for (const [id, plan] of plans) if (plan.expiresAt < Date.now()) plans.delete(id);
    const kind = body.kind, allowed = ['node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-git-install', 'node-local-install', 'node-dependencies', 'git-update', 'core-update', 'core-restore', 'nodes-update', 'node-registry-install', 'node-version'];
    if (kind === 'install') throw fail(410, 'Use the official installation guide in Launcher, then register the existing installation.');
    if (!allowed.includes(kind)) throw fail(400, 'Unknown management action.');
    const plan = { id: randomUUID(), environmentId: env.id, kind, createdAt: new Date().toISOString(), expiresAt: Date.now() + 10 * 60_000, commands: [], warnings: [], environmentSnapshot: JSON.stringify([env.root, env.python, env.url]) };
    {
      const root = await rootFor(env); plan.root = root; plan.recoveryBase = recoveryBaseFor({ ...env, root });
      if (extended(kind)) {
        const occupied = await listening(env);
        if (kind === 'core-restore') plan.previous = lastCoreChange(env.id);
        if (occupied && !trial && !updatePreview(kind)) throw fail(409, 'Stop the ComfyUI environment before changing its installation.');
        await operations.review(env, body, plan);
        plan.operation = await liveOperation(env, { ignoreInspection: true, externalListening: occupied }); plan.canApply = plan.operation.canApply; plan.applyBlocker = plan.operation.blocker;
        plans.set(plan.id, plan); return plan;
      }
      {
        if (!trial && await listening(env)) throw fail(409, 'Stop the ComfyUI environment before changing its installation.');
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
  async function apply(env, id, { expectedReviewDigest } = {}) {
    const plan = plans.get(id); if (!plan || plan.environmentId !== env.id || plan.expiresAt < Date.now()) throw fail(409, 'This review expired. Review the action again.');
    if (expectedReviewDigest !== undefined) verifyComfySourceReview(plan, env.id, expectedReviewDigest);
    if (JSON.stringify([env.root, env.python, env.url]) !== plan.environmentSnapshot) throw fail(409, 'The environment changed after review. Review again.');
    const state = operation(env); if (!state.canApply) throw blocked(state.blocker);
    locks.add(env.id);
    let job;
    const assertReviewedEnvironment = async () => {
      if (plan.expiresAt < Date.now()) throw fail(409, 'This review expired. Review the action again.');
      const current = getEnv(env.id);
      if (JSON.stringify([current.root, current.python, current.url]) !== plan.environmentSnapshot)
        throw fail(409, 'The environment changed after review. Review again.');
      if (await rootFor(current) !== plan.root) throw fail(409, 'The installation folder changed after review.');
      if (plan.targetProof && await fingerprint(plan.target) !== plan.targetProof) throw fail(409, 'The target changed after review. Review again.');
    };
    try {
    if (await rootFor(env) !== plan.root) throw fail(409, 'The installation folder changed after review.');
    if (await listening(env)) throw blocked({ kind: 'runtime', code: 'runtime_running', message: 'The configured address is in use. Stop ComfyUI before applying this action.' });
    if (plan.targetProof && await fingerprint(plan.target) !== plan.targetProof) throw fail(409, 'The target changed after review. Review again.');
    if (plan.moveBase) await verifyComfyNodeMove(plan, await rootFor(env));
    if (plan.kind === 'node-dependencies') await verifyDependencyLocation(env, plan);
    if (plan.installBase) await verifyInstallBase(plan);
    if (plan.destination && await exists(plan.destination)) throw fail(409, 'The destination now exists. Review again.');
    await assertReviewedEnvironment();
    job = { id: randomUUID(), planId: plan.id, environmentId: env.id, kind: plan.kind, name: plan.name || plan.description, status: 'queued', target: plan.target || plan.destination || plan.root, canCancel: ['node-dependencies', 'core-update', 'nodes-update', 'git-update', 'node-registry-install', 'node-version'].includes(plan.kind), startedAt: new Date().toISOString(), output: '', nodeNames:(plan.targets||[]).map(target=>target.name).filter(Boolean),commands: plan.commands,
      ...(CORE.has(plan.kind) ? { versions: { from: plan.targets?.[0]?.installedVersion || null, to: plan.targets?.[0]?.latestVersion || null } } : {}),
      ...(plan.maintenance ? { maintenance: structuredClone(plan.maintenance) } : {}) }; jobs.push(job); await persist();
    plans.delete(id);
    } catch (error) { try { await removeUnstartedJob(job); } finally { locks.delete(env.id); } throw error; }
    let dependenciesMutated = false;
    const task = (async () => {
      try {
        job.status = 'running'; await persist();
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
        }
        // ComfyUI waits to be started again after its own change: the nodes are looked up beside it.
        if (CORE.has(plan.kind)) trackTask(renewCheck(env), env.id);
        else if (plan.targets || ['git-update', 'node-version', 'node-registry-install'].includes(plan.kind)) await renewCheck(env);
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
    isEnvironmentBusy, rootFor, pythonFor,
    persist, removeUnstartedJob, runCommand, trackTask, isClosing: () => closed,
  });
  async function diagnostic(env, body) {
    return publicJob((await diagnosticRunner(env, body)).job);
  }
  function assertAvailable() { if (closed) throw fail(503, 'ComfyUI environment management is closing.'); }
  async function checkUpdates(env) {
    const state = operation(env); if (!state.canReview) throw blocked(state.blocker);
    inspections.add(env.id);
    try { return await keepCheck(env); } finally { inspections.delete(env.id); }
  }
  async function keepCheck(env) {
    const result = await operations.check(env);
    dropCheck(env.id);
    updateChecks.push({ environmentId: env.id, environmentSnapshot: JSON.stringify([env.root, env.python, env.url]), result: structuredClone(result) });
    if (updateChecks.length > 30) updateChecks.splice(0, updateChecks.length - 30);
    await persist();
    return result;
  }
  function dropCheck(environmentId) {
    const at = updateChecks.findIndex(item => item.environmentId === environmentId);
    if (at < 0) return false;
    updateChecks.splice(at, 1); return true;
  }
  // An update makes the kept answer untrue: ask again, and without an answer keep none. Kept as it was, the old answer
  // came back at the next start and the new version was called "not confirmed" (2026-12-24).
  async function renewCheck(env) { if (dropCheck(env.id)) await keepCheck(env).catch(() => {}); }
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
    jobsFor: env => jobs.filter(job => job.environmentId === env.id), coreFor: env => lastCoreChange(env.id)?.backup || '', isBusy: id => locks.has(id), saveJobs: () => persist() });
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
    getRelease: environmentOperation((env, body) => operations.release(env, { fresh: body.fresh === true })),
    /** The core's versions put in here, newest first, and the one that can be put back (null without one). */
    getCoreHistory: environmentOperation(async env => {
      const changes = coreChanges(env.id), last = lastCoreChange(env.id), at = last && await git(last.sourceRecovery[0].path, ['rev-parse', 'HEAD']).catch(() => '');
      const versionOf = job => job.versions?.to || /stable v?(\d+\.\d+\.\d+)/.exec(job.name || '')?.[1] || null;
      const there = last && at === last.sourceRecovery[0].targetHead && (!last.environmentBackup || await exists(last.environmentBackup));
      // Packs changed since then: their Python parts are not in the kept environment.
      const since = there ? jobs.slice(jobs.findIndex(job => job.id === last.id) + 1).filter(job => job.environmentId === env.id && job.status === 'complete' && (job.environmentBackup || job.kind === 'node-dependencies')) : [];
      const took = changes.filter(job => job.kind === 'core-update' && job.finishedAt).slice(-5).map(job => Date.parse(job.finishedAt) - Date.parse(job.startedAt)).sort((a, b) => a - b);
      return {
        past: changes.map(job => ({ version: versionOf(job), at: job.finishedAt || null })).filter(row => row.version).reverse().slice(0, 8),
        previous: there ? { version: last.versions?.from || versionOf(changes.at(-2) || {}) || last.sourceRecovery[0].originalHead.slice(0, 8), backupId: last.backup ? basename(last.backup) : null, since: [...new Set(since.flatMap(job => job.nodeNames?.length ? job.nodeNames : [job.name]))] } : null,
        halfway: Boolean(there && last.halfway),
        typicalMs: took.length ? took[Math.floor(took.length / 2)] : null,
      };
    }),
    checkUpdates: environmentOperation(checkUpdates),
    reviewAction: environmentOperation(review),
    tryAction: environmentOperation(async (env, body) => { await review(env, body, undefined, { trial: true }); }),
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
    applyAction: environmentOperation((env, body) => apply(env, body.planId, { expectedReviewDigest: body.expectedReviewDigest })),
    runDiagnostic: environmentOperation(diagnostic),
    cancelJob: environmentOperation(cancelJob),
    getPackVersions: environmentOperation((env, body) => operations.versions(env, body.name)),
    findNodeOwner: environmentOperation((env, body) => operations.ownerOf(body.type)),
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
    const errors = [];
    const recordErrors = results => { for (const result of results) if (result.status === 'rejected') errors.push(result.reason); };
    recordErrors(await Promise.allSettled([
      ...[...children].map(async ([id, child]) => { const job = jobs.find(value => value.id === id); if (job) job.cancelRequested = true; await terminateOwned(child); }),
    ]));
    recordErrors(await Promise.allSettled([...tasks]));
    // A failed task or termination must not skip recording the other exits.
    try { await persist(); await stateStore.flush(); } catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError([...new Set(errors)], 'ComfyUI environment management could not finish every shutdown operation.');
  }
  function close() {
    if (!closing) { closed = true; closing = shutdown(); }
    return closing;
  }
  return { handle, operations: management, diagnosticOperations, hasActiveAction: id => locks.has(id) || inspections.has(id), jobs: () => jobs.slice(-100).map(publicJob), changes: id => keptJobs().filter(job => job.environmentId === id).map(job => { const { output: _output, ...rest } = job; return structuredClone(rest); }), close };
}
