import { mkdir, readFile, writeFile, lstat, realpath } from 'node:fs/promises';
import { resolve, join, dirname, parse, relative, isAbsolute, sep } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createComfyManagedProvision, MANAGED_COMFY_PROFILE, managedInstallFailure, managedInstallMinimumFreeBytes } from './comfy-managed-provision.mjs';
import { resolveManagedComfyRelease, managedFallbackSelection, validateManagedSoftware } from './comfy-managed-release.mjs';
import { managedComfyPaths } from './comfy-managed-paths.mjs';
import { MANAGED_SAGE_REVISION } from './comfy-managed-sage.mjs';
import { fail } from './app-error.mjs';
import { caseKey as key, containsPath } from './file-paths.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { managedVcRuntimeStatuses } from '../shared/comfy-managed-codes.js';

const active = job => ['queued', 'running'].includes(job.status);
const retryable = job => ['failed', 'canceled', 'interrupted'].includes(job.status);
const acceleratorActive = job => job.status === 'complete' && ['queued', 'running'].includes(job.accelerators?.status);
const ids = ['tools', 'source', 'python', 'dependencies', 'nodes', 'verify', 'register', 'start'];
const snapshot = value => structuredClone(value);
const ownershipFile = '.awiw-managed-install.json';
const progressPhases = new Set(['working', 'checking', 'downloading', 'verifying', 'extracting', 'installing', 'checking-runtime', 'ready']);
const progressComponents = new Set(['git', 'python', 'visual-cpp', 'torch', 'comfy', 'awiw-nodes', 'accelerators', 'runtime']);
const progressBytes = value => Number.isSafeInteger(value) && value >= 0 && value <= 1024 ** 4;

// Display only the current bounded observation. It is not a readiness receipt,
// percentage of the whole installation, or a second installation journal.
export function managedPreparationProgress(job) {
  const value = job?.progress;
  if (!active(job || {}) || !value || ![...ids, 'accelerators'].includes(value.stage) || value.stage !== job.stage || !progressPhases.has(value.phase)
    || !progressComponents.has(value.component) || !progressBytes(value.receivedBytes)
    || typeof value.updatedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.updatedAt)
    || !Number.isFinite(Date.parse(value.updatedAt))) return null;
  const totalBytes = progressBytes(value.totalBytes) && value.totalBytes > 0 && value.receivedBytes <= value.totalBytes ? value.totalBytes : null;
  return { stage: value.stage, phase: value.phase, component: value.component,
    mode: ['downloading', 'installing'].includes(value.phase) && totalBytes !== null ? 'determinate' : 'indeterminate',
    receivedBytes: value.receivedBytes, totalBytes, updatedAt: value.updatedAt };
}

function preparationVcRuntime(job) {
  const value = job?.vcRuntime;
  if (!value || !managedVcRuntimeStatuses.includes(value.status)) return null;
  return { status: value.status, ready: value.status === 'ready' && value.after?.ready === true,
    rebootRequired: value.rebootRequired === true, exitCode: Number.isSafeInteger(value.exitCode) ? value.exitCode : null };
}

// Walk existing ancestors before creating anything. A junction must never turn
// a new app-owned runtime into an overwrite of another installation.
export async function managedInstallPath(value) {
  if (typeof value !== 'string' || !isAbsolute(value) || /[\p{Cc}\p{Cf}]/u.test(value) || /^[\\/]{2}/.test(value))
    throw fail(400, 'Choose an absolute local installation folder.');
  const target = resolve(value);
  if (target === parse(target).root) throw fail(400, 'Choose a new folder inside a drive.');
  let current = parse(target).root;
  for (const part of relative(current, target).split(sep).filter(Boolean)) {
    current = join(current, part);
    const info = await lstat(current).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!info) break;
    if (!info.isDirectory() || info.isSymbolicLink() || key(await realpath(current)) !== key(current))
      throw fail(409, 'Installation folders cannot contain links or redirected directories.', 'managed-install-target-conflict');
  }
  return target;
}

export async function createComfyManagedSetup({ dir, appRoot, systemInspector, pack, getEnvironments = () => [],
  getManagedModelPaths = null,
  prepareAccelerators = async () => ({}),
  acceleratorRetryDelayMs = 30_000,
  relocateEnvironment = async () => {}, registerLocal, startRuntime, stopRuntime = async () => {}, onActivity = () => {}, platform = process.platform, arch = process.arch,
  provision = createComfyManagedProvision({ pack }), resolveRelease = null, now = Date.now, createStateStore = createAtomicStateStore } = {}) {
  const path = join(dir, 'managed-setup.json');
  let stored;
  try { stored = JSON.parse(await readFile(path, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; stored = { jobs: [] }; }
  const jobs = stored.jobs || [], reviews = new Map(), tasks = new Set(), controllers = new Map(), releaseControllers = new Set();
  const acceleratorTimers = new Map();
  const stages = provision.accelerators ? [...ids.slice(0, 5), 'accelerators', ...ids.slice(5)] : ids;
  // Test/custom provisioners can remain offline. The product provisioner
  // resolves latest official stable only on explicit installation admission.
  const selectRelease = resolveRelease || (provision.prepareFallback
    ? options => resolveManagedComfyRelease({ fallback: MANAGED_COMFY_PROFILE, now, ...options })
    : async () => ({ software: structuredClone(MANAGED_COMFY_PROFILE), release: { selection: 'bundled-fallback', policy: 'injected-provisioner', compatibility: 'pending-installation-check' } }));
  let closed = false, closing, admitting = false, linkAfterInstall = false;
  const store = createStateStore({ path, initialState: { jobs }, records: value => value.jobs,
    onRecordCommitted: job => { try { onActivity({ kind: 'comfy-job', data: { ...publicJob(job), kind: 'managed-install', environmentName: job.name } }); } catch {} } });
  const persist = () => store.save({ jobs: snapshot(jobs) });
  for (const job of jobs) if (active(job)) {
    job.status = 'interrupted'; job.error = 'Installation was interrupted. Resume it to check the saved files and continue.';
    job.failure = managedInstallFailure({ code: 'managed-install-interrupted' }, job.stage);
    delete job.pid;
  }
  for (const job of jobs) if (acceleratorActive(job)) {
    job.accelerators.status = 'interrupted';
    job.accelerators.error = 'Accelerator preparation was interrupted and will resume.';
    delete job.pid;
  }
  if (jobs.length) await persist();
  await followMovedFolder().catch(error => console.error(`The built-in ComfyUI could not be followed to this folder: ${error.message}`));
  // The AWIW folder was moved, and its built-in ComfyUI with it: every saved path still names the old place. Only the
  // installation this AWIW made itself is followed (its own record lies in it), and only when nothing is left at the old place.
  // That record is written last: cut off in between, this is done again at the next start.
  async function followMovedFolder() {
    const { target } = managedComfyPaths(appRoot), file = join(target, ownershipFile);
    const record = JSON.parse(await readFile(file, 'utf8').catch(error => { if (error.code === 'ENOENT') return 'null'; throw error; }));
    if (typeof record?.target !== 'string' || !isAbsolute(record.target) || key(resolve(record.target)) === key(target)) return;
    const job = jobs.find(item => item.id === record.id && item.ownerToken && item.ownerToken === record.ownerToken);
    const from = resolve(record.target, '..', '..');
    if (!job || key(managedComfyPaths(from).target) !== key(resolve(record.target)) || await lstat(record.target).catch(() => null)) return;
    await managedInstallPath(target);
    const here = value => typeof value === 'string' && isAbsolute(value) && containsPath(from, value) ? join(resolve(appRoot), relative(from, value)) : value;
    const moved = value => JSON.parse(JSON.stringify(value), (_name, item) => here(item));
    if (job.environmentId) await relocateEnvironment(job.environmentId, moved);
    // Python finds its own files through this one.
    const python = join(target, 'ComfyUI', 'venv', 'pyvenv.cfg');
    const config = await readFile(python, 'utf8').catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (config !== null) {
      await writeFile(python + '.tmp', config.replaceAll(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=[\\\\/])', 'gi'), () => resolve(appRoot)));
      await replaceAtomicFile(python + '.tmp', python);
    }
    Object.assign(job, moved(job));
    // What was tried at the new place before is answered by this.
    for (const item of jobs) if (item.preparationOnly && key(item.target) === key(target)) item.supersededBy = job.id;
    await persist();
    await writeFile(file + '.tmp', JSON.stringify(moved(record), null, 2)); await replaceAtomicFile(file + '.tmp', file);
  }
  const supported = platform === 'win32' && arch === 'x64';
  const available = () => { if (closed) throw fail(503, 'AWIW is shutting down.'); };
  const find = id => { const job = jobs.find(item => item.id === id); if (!job) throw fail(404, 'Installation record not found.'); return job; };
  const publicJob = job => { const { ownerToken, ...value } = job; return snapshot({ ...value, progress: managedPreparationProgress(job), outputDirectory: managedComfyPaths(appRoot).outputDirectory }); };
  const checkCanceled = job => { if (controllers.get(job.id)?.signal.aborted) throw fail(409, 'Installation canceled.'); };
  const profiles = [{ id: 'nvidia-cu130', label: 'NVIDIA · CUDA 13.0' }, { id: 'nvidia-cu128', label: 'NVIDIA · CUDA 12.8' }, { id: 'cpu', label: 'CPU' }]
    .map(profile => ({ ...profile, minimumFreeBytes: managedInstallMinimumFreeBytes(profile.id) }));
  const canonicalJob = () => jobs.filter(job => typeof job.target === 'string' && key(job.target) === key(managedComfyPaths(appRoot).target)
    && !(job.preparationOnly && job.supersededBy)).at(-1);
  function preparationStatus() {
    available();
    const job = canonicalJob();
    const environment = job?.environmentId && getEnvironments().find(item => item.id === job.environmentId
      && typeof item.root === 'string' && typeof item.python === 'string'
      && key(resolve(item.root)) === key(job.root) && key(resolve(item.python)) === key(job.python));
    const status = !supported ? 'unsupported' : !job ? 'not-prepared' : job.status === 'complete' && !environment ? 'registration-missing' : job.status;
    const recovery = { action: status === 'complete' ? 'open-environment' : status === 'unsupported' ? 'open-manual-guide'
      : !job || status === 'registration-missing' || active(job) ? 'refresh-status'
        : job.preparationOnly ? 'retry-preparation' : retryable(job) ? 'resume-installation' : 'refresh-status', ...(job ? { jobId: job.id } : {}) };
    return snapshot({ required: true, status, jobId: job?.id || null, environmentId: environment?.id || null,
      stage: job?.stage || null, error: job?.error ? managedInstallFailure(job.failure || {}, job.stage) : null,
      recovery, modelsIncluded: false,
      steps: (job?.steps || []).filter(step => stages.includes(step.id)).map(step => ({ id: step.id,
        status: ['pending', 'running', 'complete', 'failed', 'skipped'].includes(step.status) ? step.status : 'pending' })),
      progress: managedPreparationProgress(job), vcRuntime: preparationVcRuntime(job) });
  }
  async function requirementsFor(target, profile, resuming = false) {
    try { if (provision.requirements) return await provision.requirements({ target, profile, resuming }); } catch {}
    return { target, profile, minimumFreeBytes: managedInstallMinimumFreeBytes(profile), freeBytes: null, checkedPath: null,
      checkedAt: new Date(now()).toISOString(), status: 'unavailable', scope: 'execution-environment-only', modelsIncluded: false };
  }
  const owned = async job => {
    await managedInstallPath(job.target);
    const record = JSON.parse(await readFile(join(job.target, ownershipFile), 'utf8'));
    if (record.id !== job.id || record.ownerToken !== job.ownerToken || key(record.target) !== key(job.target)
      || record.root !== job.root || record.profile !== job.profile)
      throw fail(409, 'The installation ownership record changed. Choose another new folder.', 'managed-install-ownership');
    if (record.software && JSON.stringify(record.software) !== JSON.stringify(job.software || MANAGED_COMFY_PROFILE))
      throw fail(409, 'The owned installation release selection changed.');
    for (const child of ['tools', 'ComfyUI', 'downloads', 'source-stage']) await managedInstallPath(join(job.target, child));
    if (key(job.root) !== key(join(job.target, 'ComfyUI')) || key(job.python) !== key(join(job.root, 'venv', 'Scripts', 'python.exe')))
      throw fail(409, 'The managed Python installation identity changed.');
    await managedInstallPath(dirname(job.python));
    return record;
  };
  const registeredEnvironment = (job, record, recover = false) => {
    const environments = getEnvironments();
    const sameRoot = environments.filter(item => typeof item.root === 'string' && key(resolve(item.root)) === key(job.root));
    const known = job.environmentId && environments.find(item => item.id === job.environmentId);
    if (sameRoot.length > 1) throw fail(409, 'This ComfyUI folder has conflicting registered environments.');
    const matches = item => {
      if (typeof item?.root !== 'string' || typeof item.python !== 'string' || !isAbsolute(item.python)
        || key(resolve(item.root)) !== key(job.root) || key(resolve(item.python)) !== key(job.python)) return false;
      try {
        const url = new URL(item.url);
        return url.protocol === 'http:' && url.hostname === '127.0.0.1' && Number(url.port || 80) === job.port
          && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
      } catch { return false; }
    };
    if (known) {
      if (!matches(known) || record.environmentId && record.environmentId !== known.id)
        throw fail(409, 'The registered installation changed.');
      return known;
    }
    if (!sameRoot.length) return null;
    const candidate = sameRoot[0];
    // Registration can persist its environment before the installer records
    // the returned ID. Only an owned resume from that final admission may
    // reconnect it; an ordinary install never adopts an existing environment.
    const registerStep = job.steps?.find(step => step.id === 'register');
    if (!recover || job.environmentId || !['register', 'start'].includes(job.stage)
      || !['running', 'failed', 'complete'].includes(registerStep?.status)
      || record.python !== job.python || !matches(candidate)
      || record.environmentId && record.environmentId !== candidate.id)
      throw fail(409, 'This ComfyUI folder is already registered.');
    return candidate;
  };
  const writeReceipt = async job => {
    const record = { schema: 1, id: job.id, ownerToken: job.ownerToken, target: job.target, root: job.root,
      profile: job.profile, python: job.python, software: job.software || MANAGED_COMFY_PROFILE, release: job.release || null,
      compatibility: job.compatibility || null, packageManifest: job.packageManifest || null, retainedCandidates: job.retainedCandidates || [], environmentId: job.environmentId || null,
      status: job.status, updatedAt: new Date(now()).toISOString(), installedNodes: job.installedNodes || null,
      modelPathsDigest: job.modelPathsDigest || null, accelerators: job.accelerators || null, vcRuntime: job.vcRuntime || null };
    const file = join(job.target, ownershipFile);
    await writeFile(file + '.tmp', JSON.stringify(record, null, 2)); await replaceAtomicFile(file + '.tmp', file);
  };
  async function info({ strictSystem = false } = {}) {
    available();
    let system = null;
    if (supported) try { system = await systemInspector({ path: appRoot }); }
    catch (error) { if (strictSystem) throw error; }
    const nvidia = system?.gpus?.find(item => item.vendor === 'nvidia');
    const driverMajor = Number(String(nvidia?.driverVersion || '').split('.')[0]);
    const modernGpu = /RTX\s*(?:[2-5]\d{3}|[A-Z]?\d+)|GTX\s*16\d{2}|\b(?:[AHL]\d{2,3}|L4|T4)\b/i.test(nvidia?.name || '');
    let port = 8188;
    const taken = new Set(getEnvironments().map(item => { try { return Number(new URL(item.url).port || 80); } catch { return 0; } }));
    // The first one nobody answers on: another ComfyUI that is open often holds 8188.
    const used = async value => taken.has(value) || await provision.checkPort(value).then(() => false, error => error.code === 'managed-install-port-in-use');
    while (port < 8288 && await used(port)) port++;
    const paths = managedComfyPaths(appRoot);
    const profile = nvidia ? driverMajor >= 580 && modernGpu ? 'nvidia-cu130' : 'nvidia-cu128' : 'cpu';
    return { supported, ...(supported ? {} : { reason: 'Automatic installation currently supports Windows x64. Existing installations can still be connected.' }),
      defaults: { target: paths.target, name: 'AWIW built-in ComfyUI', port, outputDirectory: paths.outputDirectory,
        profile }, profiles, requirements: await requirementsFor(paths.target, profile),
      policy: { builtinRequired: true, externalOptional: true, release: 'latest-official-stable-with-verified-fallback', modelsIncluded: false },
      builtin: { ...preparationStatus(), compatibility: canonicalJob()?.compatibility || null, accelerators: canonicalJob()?.accelerators || null },
      comfyVersion: MANAGED_COMFY_PROFILE.comfyVersion, pythonVersion: MANAGED_COMFY_PROFILE.pythonVersion,
      system, jobs: jobs.slice(-20).reverse().map(publicJob) };
  }
  async function review(body = {}, { signal } = {}) {
    available();
    if (!supported) throw fail(400, 'Automatic installation currently supports Windows x64.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Provide installation settings.');
    if (admitting || jobs.some(job => active(job) || acceleratorActive(job))) throw fail(409, 'An installation is already running.');
    const prior = body.resumeJobId ? find(body.resumeJobId) : null;
    if (prior?.preparationOnly) throw fail(409, 'Refresh the built-in preparation and retry it. This record does not own an installation folder.', 'managed-install-ownership');
    if (prior && !retryable(prior)) throw fail(409, 'Only an interrupted or failed installation can be resumed.');
    const target = await managedInstallPath(prior?.target || body.target);
    if (prior) registeredEnvironment(prior, await owned(prior), true);
    else if (await lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; }))
      throw fail(409, 'Choose a new installation folder. Existing folders are preserved.', 'managed-install-target-conflict');
    const root = join(target, 'ComfyUI');
    for (const env of prior ? [] : getEnvironments()) if (env.root && key(resolve(env.root)) === key(root))
      throw fail(409, 'This ComfyUI folder is already registered.');
    const profile = prior?.profile || body.profile;
    if (!profiles.some(item => item.id === profile)) throw fail(400, 'Choose an execution profile.');
    const port = Number(prior?.port || body.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw fail(400, 'Choose a local port between 1024 and 65535.');
    const name = prior?.name || String(body.name || 'AWIW ComfyUI').trim().slice(0, 120);
    if (!name || /[\p{Cc}\p{Cf}]/u.test(name)) throw fail(400, 'Choose an installation name.');
    await provision.checkPort(port);
    let selection;
    if (prior) selection = { software: prior.software || structuredClone(MANAGED_COMFY_PROFILE), release: prior.release || null };
    else {
      const controller = new AbortController(); releaseControllers.add(controller);
      try { selection = await selectRelease({ signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal }); }
      finally { releaseControllers.delete(controller); }
    }
    available(); signal?.throwIfAborted();
    validateManagedSoftware(selection.software, MANAGED_COMFY_PROFILE);
    const result = { reviewId: randomUUID(), target, root, python: join(root, 'venv', 'Scripts', 'python.exe'), name, port, profile,
      outputDirectory: managedComfyPaths(appRoot).outputDirectory, requirements: await requirementsFor(target, profile, Boolean(prior)),
      comfyVersion: selection.software.comfyVersion, software: selection.software, release: selection.release, steps: stages.map(id => ({ id, label: id })),
      expiresAt: now() + 10 * 60_000, ...(prior ? { resumeJobId: prior.id } : {}) };
    reviews.set(result.reviewId, result);
    for (const [id, value] of reviews) if (value.expiresAt < now()) reviews.delete(id);
    return snapshot(result);
  }
  async function run(job, resumed) {
    const controller = controllers.get(job.id);
    const append = text => { job.output = (job.output + text).slice(-60_000); };
    const control = { signal: controller.signal, append, guard: async () => { checkCanceled(job); await owned(job); },
      checkpoint: async () => { await owned(job); await writeReceipt(job); await persist(); },
      setProgress: value => {
        // Progress rendering cannot invalidate a valid installation or enqueue
        // a disk write for every network chunk. Only this latest value is kept.
        try {
          const candidate = { stage: job.stage, phase: value?.phase, component: value?.component || 'runtime',
            receivedBytes: value?.receivedBytes ?? 0, totalBytes: value?.totalBytes ?? null, updatedAt: new Date(now()).toISOString() };
          const next = managedPreparationProgress({ ...job, progress: candidate });
          if (next) job.progress = next;
        } catch { /* The observer must not change installation outcome. */ }
      },
      setPid: pid => { if (pid) job.pid = pid; else delete job.pid; } };
    try {
      if (resumed) {
        const existing = registeredEnvironment(job, await owned(job), true);
        if (existing && !job.environmentId) {
          job.environmentId = existing.id;
          await writeReceipt(job); await persist();
        }
      }
      else {
        await managedInstallPath(job.target); await mkdir(dirname(job.target), { recursive: true });
        await mkdir(job.target); // Exclusive creation: never adopt an existing folder.
        await writeFile(join(job.target, ownershipFile), JSON.stringify({ schema: 1, id: job.id, ownerToken: job.ownerToken,
          target: job.target, root: job.root, profile: job.profile, software: job.software || MANAGED_COMFY_PROFILE }), { flag: 'wx' });
      }
      job.status = 'running'; await persist();
      for (let index = 0; index < stages.length; index++) {
        const id = stages[index];
        await control.guard();
        job.stage = id;
        control.setProgress({ phase: 'working', component: id === 'tools' ? 'git' : id === 'source' ? 'comfy'
          : id === 'python' ? 'python' : id === 'dependencies' ? 'torch' : id === 'nodes' ? 'awiw-nodes' : id === 'accelerators' ? 'accelerators' : 'runtime' });
        const step = job.steps.find(item => item.id === id); step.status = 'running'; await persist();
        try {
        if (id === 'register') {
          // No awaits that can be canceled between registration admission and
          // durable publication. Cancellation is disabled for this final phase.
          const existing = registeredEnvironment(job, await owned(job));
          if (!existing) {
            const result = await registerLocal({ name: job.name, root: job.root, python: job.python, port: job.port,
              setup: { managed: true, origin: 'awiw', installationId: job.id, target: job.target, software: job.software || MANAGED_COMFY_PROFILE,
                release: job.release || null, compatibility: job.compatibility || null } });
            job.environmentId = result.item?.id || result.id;
            if (!job.environmentId) throw fail(500, 'Installation registration did not return an environment.');
            await writeReceipt(job); await persist();
          }
        } else if (id === 'start') {
          await startRuntime(job.environmentId, job.profile, { accelerators: job.accelerators });
          await provision.ready(job, control);
        } else {
          let result;
          try { result = await provision[id](job, control); }
          catch (error) {
            if (id !== 'accelerators' || controller.signal.aborted) throw error;
            result = { revision: MANAGED_SAGE_REVISION, status: 'failed', error: error.message, checkedAt: new Date(now()).toISOString() };
            append(`Optional SageAttention setup: ${error.message}\n`);
            await control.guard();
          }
          if (id === 'accelerators') job.accelerators = result;
          if (id === 'nodes') {
            job.installedNodes = result;
            if (getManagedModelPaths) {
              await control.guard();
              const paths = await getManagedModelPaths();
              await control.guard();
              await provision.modelPaths(job, control, paths);
            }
          }
        }
        } catch (error) {
          if (!controller.signal.aborted && error.compatibilityFailure && ['dependencies', 'nodes', 'verify'].includes(id)
            && job.software?.comfyCommit !== MANAGED_COMFY_PROFILE.comfyCommit && provision.prepareFallback && !job.fallbackAttempted) {
            await control.guard();
            const selection = managedFallbackSelection(job, MANAGED_COMFY_PROFILE, error.message, now);
            await provision.prepareFallback(job, control);
            Object.assign(job, selection, { fallbackAttempted: true });
            append(selection.release.reason + '\n');
            for (const item of job.steps) if (item.id !== 'tools') item.status = 'pending';
            await writeReceipt(job); await persist(); index = 0; continue;
          }
          throw error;
        }
        step.status = id === 'accelerators' && job.accelerators?.status === 'failed' ? 'failed'
          : id === 'accelerators' && job.accelerators?.status === 'unsupported' ? 'skipped' : 'complete';
        await writeReceipt(job); await persist();
      }
      job.status = 'complete'; job.finishedAt = new Date(now()).toISOString(); job.error = '';
      job.failure = null;
      if (job.release) job.release.compatibility = job.compatibility?.status === 'ready' ? 'api-and-node-schemas-ready' : 'provisioner-check-complete';
      await writeReceipt(job); await persist();
      if (job.retainedCandidates?.length) await provision.dropRejected?.(job).then(() => writeReceipt(job)).then(persist).catch(error => append(`Rejected version: ${error.message}\n`));
      if (linkAfterInstall) await linkModelFolders().catch(error => append(`Model folders: ${error.message}\n`));
    } catch (error) {
      if (job.stage === 'start' && job.environmentId) await stopRuntime(job.environmentId).catch(stopError => append(`Runtime cleanup: ${stopError.message}\n`));
      const step = job.steps.find(item => item.id === job.stage); if (step) step.status = 'failed';
      job.status = controller.signal.aborted ? closed ? 'interrupted' : 'canceled' : 'failed';
      job.error = error.message; job.finishedAt = new Date(now()).toISOString(); delete job.pid;
      job.failure = managedInstallFailure(controller.signal.aborted && error.code !== 'managed-install-vc-runtime-unknown'
        ? { code: closed ? 'managed-install-interrupted' : 'managed-install-canceled' } : error, job.stage);
      // A target may have appeared between review and exclusive mkdir. Never
      // publish even a failure receipt into a directory we did not acquire.
      await owned(job).then(() => writeReceipt(job)).catch(() => {}); await persist();
    } finally { controllers.delete(job.id); }
  }
  async function start(body = {}) {
    available();
    const plan = reviews.get(body?.reviewId);
    if (!plan || plan.expiresAt < now()) throw fail(409, 'Review the installation again before installing.');
    if (body.expectedReviewDigest !== undefined && body.expectedReviewDigest !== createHash('sha256').update(JSON.stringify(plan)).digest('hex'))
      throw fail(409, 'The managed installation review changed. Review and approve its current target again.');
    if (admitting || jobs.some(job => active(job) || acceleratorActive(job))) throw fail(409, 'An installation is already running.');
    admitting = true;
    try {
    reviews.delete(plan.reviewId);
    const previous = plan.resumeJobId && find(plan.resumeJobId);
    if (previous && !retryable(previous)) throw fail(409, 'This installation can no longer be resumed.');
    await provision.checkPort(plan.port);
    available();
    const job = previous || { id: randomUUID(), ownerToken: randomUUID(), target: plan.target, root: plan.root, python: plan.python,
      name: plan.name, port: plan.port, profile: plan.profile,
      createdAt: new Date(now()).toISOString(), output: '', steps: stages.map(id => ({ id, status: 'pending' })) };
    for (const id of stages) if (!job.steps.some(step => step.id === id)) job.steps.splice(stages.indexOf(id), 0, { id, status: 'pending' });
    if (!previous) { job.software = plan.software; job.release = plan.release; }
    job.requirements = plan.requirements;
    // Verification and the final AWIW-managed runtime use the same node data
    // root. A resumed older job receives the current app-owned location too.
    job.nodeDataDir = resolve(dir, '..', 'node-data');
    job.status = 'queued'; job.error = ''; job.failure = null; delete job.finishedAt; delete job.progress;
    if (!previous) jobs.push(job);
    controllers.set(job.id, new AbortController());
    try { await persist(); } catch (error) { controllers.delete(job.id); job.status = 'failed'; if (!previous) jobs.splice(jobs.indexOf(job), 1); throw error; }
    const task = run(job, Boolean(previous)); tasks.add(task);
    task.finally(() => tasks.delete(task)).catch(() => {});
    return publicJob(job);
    } finally { admitting = false; }
  }
  async function cancel(id) {
    available(); const job = find(id);
    if (!active(job) && !acceleratorActive(job)) return publicJob(job);
    if (job.vcRuntime?.status === 'installing') throw fail(409, 'The shared Windows runtime installer is running. Wait for it to finish; AWIW will not force-stop the Windows installation.', 'managed-install-vc-runtime-running');
    if (!acceleratorActive(job) && ['register', 'start'].includes(job.stage)) throw fail(409, 'Installation is finishing registration. Wait for it to finish.');
    controllers.get(id)?.abort(); return publicJob(job);
  }
  function deferAccelerators(job) {
    if (closed || acceleratorTimers.has(job.id)) return;
    const timer = setTimeout(() => {
      acceleratorTimers.delete(job.id);
      if (!closed) void prepareInstalledAccelerators(job).catch(error => {
        job.output = (job.output + `Accelerator preparation: ${error.message}\n`).slice(-60_000);
      });
    }, acceleratorRetryDelayMs);
    timer.unref?.(); acceleratorTimers.set(job.id, timer);
  }
  async function runInstalledAccelerators(job, controller) {
    const append = text => { job.output = (job.output + text).slice(-60_000); };
    const control = { signal: controller.signal, append,
      guard: async () => { controller.signal.throwIfAborted(); await owned(job); },
      setPid: pid => { if (pid) job.pid = pid; else delete job.pid; } };
    let restoreRuntime = Boolean(job.accelerators.restoreRuntime);
    let restoreLaunch = job.accelerators.restoreLaunch;
    try {
      await control.guard();
      registeredEnvironment(job, await owned(job));
      const preparation = await prepareAccelerators(job.environmentId);
      await control.guard();
      if (preparation.deferred) {
        job.accelerators = { ...job.accelerators, status: 'deferred', reason: preparation.reason || 'The environment is in use.' };
        await writeReceipt(job); await persist(); deferAccelerators(job); return;
      }
      restoreRuntime ||= Boolean(preparation.restoreRuntime);
      restoreLaunch ||= preparation.restoreLaunch;
      job.accelerators = { ...job.accelerators, status: 'running', restoreRuntime, ...(restoreLaunch ? { restoreLaunch } : {}) };
      await writeReceipt(job); await persist();
      if (preparation.restoreRuntime) await stopRuntime(job.environmentId);
      await control.guard();
      job.accelerators = { ...await provision.accelerators(job, control), restoreRuntime, ...(restoreLaunch ? { restoreLaunch } : {}) };
      await control.guard(); await writeReceipt(job); await persist();
      if (restoreRuntime && !closed) {
        try { await startRuntime(job.environmentId, job.profile, { accelerators: job.accelerators, restoreLaunch }); }
        catch (error) { job.accelerators.runtimeError = error.message; append(`Runtime restart: ${error.message}\n`); }
        job.accelerators.restoreRuntime = false;
        delete job.accelerators.restoreLaunch;
        await writeReceipt(job); await persist();
      }
    } catch (error) {
      job.accelerators = { ...job.accelerators, revision: MANAGED_SAGE_REVISION,
        status: controller.signal.aborted ? 'interrupted' : 'failed', error: error.message, restoreRuntime,
        ...(restoreLaunch ? { restoreLaunch } : {}), checkedAt: new Date(now()).toISOString() };
      append(`SageAttention preparation: ${error.message}\n`);
      await owned(job).then(() => writeReceipt(job)).catch(() => {});
      await persist();
      if (restoreRuntime && !closed) {
        try {
          await owned(job); registeredEnvironment(job, await owned(job));
          await startRuntime(job.environmentId, job.profile, { accelerators: job.accelerators, restoreLaunch });
          job.accelerators.restoreRuntime = false;
          delete job.accelerators.restoreLaunch;
        } catch (restartError) { job.accelerators.runtimeError = restartError.message; append(`Runtime restart: ${restartError.message}\n`); }
        await owned(job).then(() => writeReceipt(job)).catch(() => {}); await persist();
      }
    } finally { delete job.pid; controllers.delete(job.id); }
  }
  async function prepareInstalledAccelerators(job, retry = false) {
    if (!provision.accelerators || closed || controllers.has(job.id)) return publicJob(job);
    const receipt = job.accelerators;
    if (!receipt?.restoreRuntime && receipt?.revision === MANAGED_SAGE_REVISION
      && (['ready', 'unsupported'].includes(receipt.status) || receipt.status === 'failed' && !retry)) return publicJob(job);
    if (admitting || jobs.some(active)) { deferAccelerators(job); return publicJob(job); }
    admitting = true;
    try {
    // Only supplement the canonical, still-owned and registered environment.
    // Its successful core installation record is never rerun or replaced.
    await owned(job); registeredEnvironment(job, await owned(job));
    available();
    if (controllers.has(job.id)) return publicJob(job);
    const controller = new AbortController(); controllers.set(job.id, controller);
    job.accelerators = { revision: MANAGED_SAGE_REVISION, status: 'queued',
      restoreRuntime: Boolean(receipt?.restoreRuntime), ...(receipt?.restoreLaunch ? { restoreLaunch: receipt.restoreLaunch } : {}),
      queuedAt: new Date(now()).toISOString() };
    try { await writeReceipt(job); await persist(); }
    catch (error) { controllers.delete(job.id); job.accelerators = receipt; throw error; }
    const task = runInstalledAccelerators(job, controller); tasks.add(task);
    task.finally(() => tasks.delete(task)).catch(() => {});
    return publicJob(job);
    } finally { admitting = false; }
  }
  // Model folders registered after the installation reach the built-in ComfyUI here. It reads them only while starting,
  // so a running, idle one starts again; a busy one sees them the next time.
  async function linkModelFolders() {
    available();
    const job = canonicalJob();
    if (job?.status !== 'complete') { linkAfterInstall = Boolean(job && active(job)); return { status: 'with-installation' }; }
    linkAfterInstall = false;
    if (admitting || acceleratorActive(job)) throw fail(409, 'The built-in ComfyUI is being prepared. Try again in a moment.');
    admitting = true;
    try {
      registeredEnvironment(job, await owned(job));
      const paths = await getManagedModelPaths();
      if (!paths.folders.length || paths.digest === job.modelPathsDigest) return { status: 'unchanged' };
      await provision.modelPaths(job, { guard: () => owned(job), append: text => { job.output = (job.output + text).slice(-60_000); } }, paths);
      await writeReceipt(job); await persist();
      const { deferred, restoreRuntime, restoreLaunch } = await prepareAccelerators(job.environmentId);
      if (deferred) return { status: 'next-start' };
      if (restoreRuntime) {
        await stopRuntime(job.environmentId);
        await startRuntime(job.environmentId, job.profile, { accelerators: job.accelerators, restoreLaunch });
      }
      return { status: 'linked' };
    } finally { admitting = false; }
  }
  async function prepareDefault({ retryAccelerators = false } = {}) {
    available();
    let current, saved, resumeJobId;
    try {
      current = await info({ strictSystem: true });
      if (!current.supported) throw fail(400, current.reason);
      if (current.builtin.status === 'complete') return await prepareInstalledAccelerators(find(current.builtin.jobId), retryAccelerators);
      saved = current.builtin.jobId && find(current.builtin.jobId);
      if (saved && active(saved)) return publicJob(saved);
      if (saved && !retryable(saved)) throw fail(409, 'The built-in registration is missing. Restore its registration before reinstalling.', 'managed-install-ownership');
      resumeJobId = saved?.preparationOnly ? saved.resumeJobId : saved?.id;
      const plan = await review(resumeJobId ? { resumeJobId } : current.defaults);
      const result = await start({ reviewId: plan.reviewId });
      if (saved?.preparationOnly) { saved.supersededBy = result.id; await persist(); }
      return result;
    } catch (error) {
      // Admission may fail before an owned directory/receipt exists. Keep the
      // failure in this journal; never advertise it as an owned resume target.
      const latest = saved || canonicalJob();
      if (supported && !closed && !jobs.some(active) && latest?.status !== 'complete' && !['complete', 'registration-missing'].includes(current?.builtin?.status)) {
        const paths = managedComfyPaths(appRoot);
        const originalResumeId = resumeJobId || (latest?.preparationOnly ? latest.resumeJobId : latest && retryable(latest) ? latest.id : null);
        const resumeSource = originalResumeId && jobs.find(job => job.id === originalResumeId);
        const profile = resumeSource?.profile || current?.defaults?.profile || latest?.profile || null;
        const record = latest?.preparationOnly ? latest : { id: randomUUID(), preparationOnly: true, target: paths.target,
          root: paths.comfyRoot || join(paths.target, 'ComfyUI'), name: 'AWIW built-in ComfyUI',
          createdAt: new Date(now()).toISOString(), output: '', steps: [] };
        Object.assign(record, { status: 'failed', stage: 'preparation', profile,
          requirements: profile ? await requirementsFor(paths.target, profile) : null, error: error.message, failure: managedInstallFailure(error, 'preparation'),
          finishedAt: new Date(now()).toISOString(), ...(originalResumeId ? { resumeJobId: originalResumeId } : {}) });
        record.output = (record.output + `Preparation check: ${error.message}\n`).slice(-60_000);
        if (!jobs.includes(record)) jobs.push(record);
        await persist();
      }
      throw error;
    }
  }
  async function handle({ method, path, body, signal }) {
    const base = '/api/comfy/setup/managed';
    const reviewMatch = path.match(/^\/api\/comfy\/setup\/managed\/reviews\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/);
    if (reviewMatch) {
      if (method !== 'GET') throw fail(405, 'Use GET to read the exact installation review.');
      available();
      const plan = reviews.get(reviewMatch[1]);
      if (!plan || plan.expiresAt < now()) throw fail(409, 'Review the installation again before installing.');
      return { data: { reviewId: plan.reviewId, reviewDigest: createHash('sha256').update(JSON.stringify(plan)).digest('hex'), expiresAt: plan.expiresAt,
        intent: { target: plan.target, root: plan.root, python: plan.python, outputDirectory: plan.outputDirectory, name: plan.name, port: plan.port,
          profile: plan.profile, comfyVersion: plan.comfyVersion, resumeJobId: plan.resumeJobId || null,
          steps: plan.steps.map(step => ({ id: step.id, label: step.label })), downloadAndInstall: true, packageCodeExecution: true, modelsIncluded: false } } };
    }
    if (path === base && method === 'GET') return { data: await info() };
    if (path === base + '/review' && method === 'POST') return { data: await review(body, { signal }) };
    if (path === base + '/start' && method === 'POST') return { status: 202, data: await start(body) };
    if (path === base + '/link-models' && method === 'POST') return { data: await linkModelFolders() };
    if (path === base + '/prepare-default' && method === 'POST') {
      if (body?.retryAccelerators !== undefined && typeof body.retryAccelerators !== 'boolean') throw fail(400, 'Choose a valid accelerator retry option.');
      return { status: 202, data: await prepareDefault({ retryAccelerators: body?.retryAccelerators === true }) };
    }
    const match = path.match(/^\/api\/comfy\/setup\/managed\/jobs\/([A-Za-z0-9-]+)(\/cancel)?$/);
    if (match && method === (match[2] ? 'POST' : 'GET')) return { data: match[2] ? await cancel(match[1]) : publicJob(find(match[1])) };
    return null;
  }
  function close() {
    if (!closing) {
      closed = true;
      for (const timer of acceleratorTimers.values()) clearTimeout(timer);
      acceleratorTimers.clear();
      for (const controller of releaseControllers) controller.abort();
      for (const [id, controller] of controllers) if (acceleratorActive(find(id)) || !['register', 'start'].includes(find(id).stage)) controller.abort();
      closing = Promise.resolve().then(async () => {
        while (admitting) await new Promise(resolve => setTimeout(resolve, 10));
        await Promise.allSettled([...tasks]); await store.flush();
      });
    }
    return closing;
  }
  return { handle, close, info, review, start, cancel, prepareDefault, linkModelFolders, preparationStatus, job: id => publicJob(find(id)),
    isEnvironmentBusy: id => jobs.some(job => (active(job) || acceleratorActive(job)) && job.environmentId === id),
    isAcceleratorBusy: id => jobs.some(job => acceleratorActive(job) && job.environmentId === id),
    activityJobs: () => jobs.map(job => ({ ...publicJob(job), kind: 'managed-install', action: 'managed-install',
      ...(acceleratorActive(job) ? { status: job.accelerators.status, stage: 'accelerators' } : {}),
      titleEn: acceleratorActive(job) ? 'Prepare SageAttention 2' : 'Install ComfyUI',
      titleKo: acceleratorActive(job) ? 'SageAttention 2 준비' : 'ComfyUI 설치' })) };
}
