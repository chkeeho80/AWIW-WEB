import { mkdir, readFile, writeFile, rename, lstat, realpath } from 'node:fs/promises';
import { resolve, join, dirname, parse, relative, isAbsolute, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createComfyManagedProvision, MANAGED_COMFY_PROFILE } from './comfy-managed-provision.mjs';
import { resolveManagedComfyRelease, managedFallbackSelection, validateManagedSoftware } from './comfy-managed-release.mjs';
import { managedComfyPaths } from './comfy-managed-paths.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const active = job => ['queued', 'running'].includes(job.status);
const retryable = job => ['failed', 'canceled', 'interrupted'].includes(job.status);
const key = value => process.platform === 'win32' ? value.toLowerCase() : value;
const ids = ['tools', 'source', 'python', 'dependencies', 'nodes', 'verify', 'register', 'start'];
const snapshot = value => structuredClone(value);
const ownershipFile = '.awiw-managed-install.json';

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
      throw fail(409, 'Installation folders cannot contain links or redirected directories.');
  }
  return target;
}

export async function createComfyManagedSetup({ dir, appRoot, systemInspector, pack, getEnvironments = () => [],
  getManagedModelPaths = null,
  registerLocal, startRuntime, stopRuntime = async () => {}, onActivity = () => {}, platform = process.platform, arch = process.arch,
  provision = createComfyManagedProvision({ pack }), resolveRelease = null, now = Date.now, createStateStore = createAtomicStateStore } = {}) {
  const path = join(dir, 'managed-setup.json');
  let stored;
  try { stored = JSON.parse(await readFile(path, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; stored = { jobs: [] }; }
  const jobs = stored.jobs || [], reviews = new Map(), tasks = new Set(), controllers = new Map(), releaseControllers = new Set();
  // Test/custom provisioners can remain offline. The product provisioner
  // resolves latest official stable only on explicit installation admission.
  const selectRelease = resolveRelease || (provision.prepareFallback
    ? options => resolveManagedComfyRelease({ fallback: MANAGED_COMFY_PROFILE, now, ...options })
    : async () => ({ software: structuredClone(MANAGED_COMFY_PROFILE), release: { selection: 'bundled-fallback', policy: 'injected-provisioner', compatibility: 'pending-installation-check' } }));
  let closed = false, closing, admitting = false;
  const store = createStateStore({ path, initialState: { jobs }, records: value => value.jobs,
    onRecordCommitted: job => { try { onActivity({ kind: 'comfy-job', data: { ...publicJob(job), kind: 'managed-install', environmentName: job.name } }); } catch {} } });
  const persist = () => store.save({ jobs: snapshot(jobs) });
  for (const job of jobs) if (active(job)) {
    job.status = 'interrupted'; job.error = 'Installation was interrupted. Resume it to check the saved files and continue.';
    delete job.pid;
  }
  if (jobs.length) await persist();
  const supported = platform === 'win32' && arch === 'x64';
  const available = () => { if (closed) throw fail(503, 'AWIW is shutting down.'); };
  const find = id => { const job = jobs.find(item => item.id === id); if (!job) throw fail(404, 'Installation record not found.'); return job; };
  const publicJob = job => { const { ownerToken, ...value } = job; return snapshot({ ...value, outputDirectory: managedComfyPaths(appRoot).outputDirectory }); };
  const checkCanceled = job => { if (controllers.get(job.id)?.signal.aborted) throw fail(409, 'Installation canceled.'); };
  const profiles = [{ id: 'nvidia-cu130', label: 'NVIDIA · CUDA 13.0' }, { id: 'nvidia-cu128', label: 'NVIDIA · CUDA 12.8' }, { id: 'cpu', label: 'CPU' }];
  const owned = async job => {
    await managedInstallPath(job.target);
    const record = JSON.parse(await readFile(join(job.target, ownershipFile), 'utf8'));
    if (record.id !== job.id || record.ownerToken !== job.ownerToken || key(record.target) !== key(job.target)
      || record.root !== job.root || record.profile !== job.profile)
      throw fail(409, 'The installation ownership record changed. Choose another new folder.');
    if (record.software && JSON.stringify(record.software) !== JSON.stringify(job.software || MANAGED_COMFY_PROFILE))
      throw fail(409, 'The owned installation release selection changed.');
    for (const child of ['tools', 'ComfyUI', 'downloads', 'source-stage']) await managedInstallPath(join(job.target, child));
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
      modelPathsDigest: job.modelPathsDigest || null };
    const file = join(job.target, ownershipFile);
    await writeFile(file + '.tmp', JSON.stringify(record, null, 2)); await rename(file + '.tmp', file);
  };
  async function info() {
    available();
    const system = supported ? await systemInspector({ path: appRoot }) : null;
    const nvidia = system?.gpus?.find(item => item.vendor === 'nvidia');
    const driverMajor = Number(String(nvidia?.driverVersion || '').split('.')[0]);
    const modernGpu = /RTX\s*(?:[2-5]\d{3}|[A-Z]?\d+)|GTX\s*16\d{2}|\b(?:[AHL]\d{2,3}|L4|T4)\b/i.test(nvidia?.name || '');
    let port = 8188;
    const taken = new Set(getEnvironments().map(item => { try { return Number(new URL(item.url).port || 80); } catch { return 0; } }));
    while (taken.has(port)) port++;
    const paths = managedComfyPaths(appRoot);
    const builtinJob = jobs.filter(job => typeof job.target === 'string' && key(job.target) === key(paths.target)).at(-1);
    const builtinEnvironment = builtinJob?.environmentId && getEnvironments().find(item => item.id === builtinJob.environmentId
      && typeof item.root === 'string' && typeof item.python === 'string'
      && key(resolve(item.root)) === key(builtinJob.root) && key(resolve(item.python)) === key(builtinJob.python));
    return { supported, ...(supported ? {} : { reason: 'Automatic installation currently supports Windows x64. Existing installations can still be connected.' }),
      defaults: { target: paths.target, name: 'AWIW built-in ComfyUI', port, outputDirectory: paths.outputDirectory,
        profile: nvidia ? driverMajor >= 580 && modernGpu ? 'nvidia-cu130' : 'nvidia-cu128' : 'cpu' }, profiles,
      policy: { builtinRequired: true, externalOptional: true, release: 'latest-official-stable-with-verified-fallback', modelsIncluded: false },
      builtin: { status: !supported ? 'unsupported' : !builtinJob ? 'not-prepared' : builtinJob.status === 'complete' && !builtinEnvironment ? 'registration-missing' : builtinJob.status,
        environmentId: builtinEnvironment?.id || null, jobId: builtinJob?.id || null, required: true,
        compatibility: builtinJob?.compatibility || null },
      comfyVersion: MANAGED_COMFY_PROFILE.comfyVersion, pythonVersion: MANAGED_COMFY_PROFILE.pythonVersion,
      system, jobs: jobs.slice(-20).reverse().map(publicJob) };
  }
  async function review(body = {}, { signal } = {}) {
    available();
    if (!supported) throw fail(400, 'Automatic installation currently supports Windows x64.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Provide installation settings.');
    if (admitting || jobs.some(active)) throw fail(409, 'An installation is already running.');
    const prior = body.resumeJobId ? find(body.resumeJobId) : null;
    if (prior && !retryable(prior)) throw fail(409, 'Only an interrupted or failed installation can be resumed.');
    const target = await managedInstallPath(prior?.target || body.target);
    if (prior) registeredEnvironment(prior, await owned(prior), true);
    else if (await lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; }))
      throw fail(409, 'Choose a new installation folder. Existing folders are preserved.');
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
      outputDirectory: managedComfyPaths(appRoot).outputDirectory,
      comfyVersion: selection.software.comfyVersion, software: selection.software, release: selection.release, steps: ids.map(id => ({ id, label: id })),
      expiresAt: now() + 10 * 60_000, ...(prior ? { resumeJobId: prior.id } : {}) };
    reviews.set(result.reviewId, result);
    for (const [id, value] of reviews) if (value.expiresAt < now()) reviews.delete(id);
    return snapshot(result);
  }
  async function run(job, resumed) {
    const controller = controllers.get(job.id);
    const append = text => { job.output = (job.output + text).slice(-60_000); };
    const control = { signal: controller.signal, append, guard: async () => { checkCanceled(job); await owned(job); },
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
      for (let index = 0; index < ids.length; index++) {
        const id = ids[index];
        await control.guard();
        job.stage = id; const step = job.steps.find(item => item.id === id); step.status = 'running'; await persist();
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
          await startRuntime(job.environmentId, job.profile);
          await provision.ready(job, control);
        } else {
          const result = await provision[id](job, control);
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
        step.status = 'complete'; await writeReceipt(job); await persist();
      }
      job.status = 'complete'; job.finishedAt = new Date(now()).toISOString(); job.error = '';
      if (job.release) job.release.compatibility = job.compatibility?.status === 'ready' ? 'api-and-node-schemas-ready' : 'provisioner-check-complete';
      await writeReceipt(job); await persist();
    } catch (error) {
      if (job.stage === 'start' && job.environmentId) await stopRuntime(job.environmentId).catch(stopError => append(`Runtime cleanup: ${stopError.message}\n`));
      const step = job.steps.find(item => item.id === job.stage); if (step) step.status = 'failed';
      job.status = controller.signal.aborted ? closed ? 'interrupted' : 'canceled' : 'failed';
      job.error = error.message; job.finishedAt = new Date(now()).toISOString(); delete job.pid;
      // A target may have appeared between review and exclusive mkdir. Never
      // publish even a failure receipt into a directory we did not acquire.
      await owned(job).then(() => writeReceipt(job)).catch(() => {}); await persist();
    } finally { controllers.delete(job.id); }
  }
  async function start(body = {}) {
    available();
    const plan = reviews.get(body?.reviewId);
    if (!plan || plan.expiresAt < now()) throw fail(409, 'Review the installation again before installing.');
    if (admitting || jobs.some(active)) throw fail(409, 'An installation is already running.');
    admitting = true;
    try {
    reviews.delete(plan.reviewId);
    const previous = plan.resumeJobId && find(plan.resumeJobId);
    if (previous && !retryable(previous)) throw fail(409, 'This installation can no longer be resumed.');
    await provision.checkPort(plan.port);
    available();
    const job = previous || { id: randomUUID(), ownerToken: randomUUID(), target: plan.target, root: plan.root, python: plan.python,
      name: plan.name, port: plan.port, profile: plan.profile,
      createdAt: new Date(now()).toISOString(), output: '', steps: ids.map(id => ({ id, status: 'pending' })) };
    if (!previous) { job.software = plan.software; job.release = plan.release; }
    // Verification and the final AWIW-managed runtime use the same node data
    // root. A resumed older job receives the current app-owned location too.
    job.nodeDataDir = resolve(dir, '..', 'node-data');
    job.status = 'queued'; job.error = ''; delete job.finishedAt;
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
    if (!active(job)) return publicJob(job);
    if (['register', 'start'].includes(job.stage)) throw fail(409, 'Installation is finishing registration. Wait for it to finish.');
    controllers.get(id)?.abort(); return publicJob(job);
  }
  async function prepareDefault() {
    available();
    const current = await info();
    if (!current.supported) throw fail(400, current.reason);
    if (current.builtin.status === 'complete') return publicJob(find(current.builtin.jobId));
    const saved = current.builtin.jobId && find(current.builtin.jobId);
    if (saved && active(saved)) return publicJob(saved);
    if (saved && !retryable(saved)) throw fail(409, 'The built-in registration is missing. Restore its registration before reinstalling.');
    const plan = await review(saved ? { resumeJobId: saved.id } : current.defaults);
    return start({ reviewId: plan.reviewId });
  }
  async function handle({ method, path, body, signal }) {
    const base = '/api/comfy/setup/managed';
    if (path === base && method === 'GET') return { data: await info() };
    if (path === base + '/review' && method === 'POST') return { data: await review(body, { signal }) };
    if (path === base + '/start' && method === 'POST') return { status: 202, data: await start(body) };
    if (path === base + '/prepare-default' && method === 'POST') return { status: 202, data: await prepareDefault() };
    const match = path.match(/^\/api\/comfy\/setup\/managed\/jobs\/([A-Za-z0-9-]+)(\/cancel)?$/);
    if (match && method === (match[2] ? 'POST' : 'GET')) return { data: match[2] ? await cancel(match[1]) : publicJob(find(match[1])) };
    return null;
  }
  function close() {
    if (!closing) {
      closed = true;
      for (const controller of releaseControllers) controller.abort();
      for (const [id, controller] of controllers) if (!['register', 'start'].includes(find(id).stage)) controller.abort();
      closing = Promise.resolve().then(async () => {
        while (admitting) await new Promise(resolve => setTimeout(resolve, 10));
        await Promise.allSettled([...tasks]); await store.flush();
      });
    }
    return closing;
  }
  return { handle, close, info, review, start, cancel, prepareDefault, job: id => publicJob(find(id)),
    isEnvironmentBusy: id => jobs.some(job => active(job) && job.environmentId === id),
    activityJobs: () => jobs.map(job => ({ ...publicJob(job), kind: 'managed-install', action: 'managed-install',
      titleEn: 'Install ComfyUI', titleKo: 'ComfyUI 설치' })) };
}
