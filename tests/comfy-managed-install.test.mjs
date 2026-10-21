import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { createComfyManagedSetup, managedInstallPath } from '../backend/comfy-managed-install.mjs';
import { createAtomicStateStore } from '../backend/atomic-state-store.mjs';
import { MANAGED_COMFY_PROFILE } from '../backend/comfy-managed-provision.mjs';
import { MANAGED_SAGE_REVISION } from '../backend/comfy-managed-sage.mjs';

const stages = ['tools', 'source', 'python', 'dependencies', 'nodes', 'verify', 'register', 'start'];
const sageReady = () => ({ revision: MANAGED_SAGE_REVISION, status: 'ready', version: '2.2.0', checkedAt: '2026-10-07T00:00:00.000Z' });
const receiptName = '.awiw-managed-install.json';
const rejected = code => error => error.statusCode === code;
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function waitForFixtureCancellation(control, prepare, admitted) {
  const aborted = deferred(), onAbort = () => aborted.resolve();
  control.signal.addEventListener('abort', onAbort, { once: true });
  try {
    if (control.signal.aborted) await control.guard();
    await prepare();
    await control.guard();
    admitted();
    await aborted.promise;
    await control.guard();
  } finally { control.signal.removeEventListener('abort', onAbort); }
}
async function until(read, predicate = value => Boolean(value)) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) { const value = await read(); if (predicate(value)) return value; await new Promise(done => setTimeout(done, 5)); }
  assert.fail('The fake installation did not reach the expected state.');
}
async function fixture(t, { hooks = {}, setup = {}, beforeCreate } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-managed-install-test-')));
  const dir = join(base, 'state'), target = join(base, 'runtime'), calls = [], environments = [], releases = [], committed = new Map(), commitWaiters = new Map();
  await mkdir(dir);
  const put = async (file, value) => { await mkdir(dirname(file), { recursive: true }); await writeFile(file, value); };
  const gate = () => { const item = deferred(); releases.push(item.resolve); return item; };
  if (beforeCreate) await beforeCreate({ base, dir, target, put, environments });
  let clock = 1000;
  const provision = {
    checkPort: async port => { if (hooks.checkPort) await hooks.checkPort(port); },
    ready: async (job, control) => { calls.push('ready'); await control.guard(); if (hooks.ready) await hooks.ready(job, control); },
  };
  if (hooks.prepareFallback) provision.prepareFallback = hooks.prepareFallback;
  if (hooks.accelerators) provision.accelerators = async (job, control) => {
    calls.push('accelerators'); await control.guard(); return hooks.accelerators(job, control);
  };
  for (const stage of stages.filter(value => !['register', 'start'].includes(value))) provision[stage] = async (job, control) => {
    calls.push(stage); await control.guard();
    if (stage === 'source') await put(join(job.root, 'main.py'), '# Never execute a real runtime in this fixture.');
    if (hooks[stage]) await hooks[stage](job, control);
    return stage === 'nodes' ? { version: 'fixture', path: join(job.root, 'custom_nodes', 'Anythingwhatiwant') } : undefined;
  };
  const service = await createComfyManagedSetup({ dir, appRoot: base, platform: 'win32', arch: 'x64', provision,
    systemInspector: async () => ({ gpus: [] }), getEnvironments: () => environments, now: () => clock,
    createStateStore: options => createAtomicStateStore({ ...options,
      fs: { writeFile: async (...args) => { if (hooks.beforeStateWrite) await hooks.beforeStateWrite(...args); return writeFile(...args); }, rename },
      onRecordCommitted: job => {
      committed.set(job.id, job);
      const waiters = commitWaiters.get(job.id);
      for (const waiter of waiters || []) if (waiter.predicate(job)) { waiters.delete(waiter); waiter.resolve(structuredClone(job)); }
      if (!waiters?.size) commitWaiters.delete(job.id);
      options.onRecordCommitted(job);
    } }),
    registerLocal: async input => { calls.push('register'); if (hooks.register) await hooks.register(input);
      const item = { id: 'fixture-environment', ...input, url: `http://127.0.0.1:${input.port}/` }; environments.push(item); return { item }; },
    startRuntime: async (id, profile, options) => { calls.push('start'); if (hooks.start) await hooks.start(id, profile, options); }, ...setup,
    stopRuntime: async id => { calls.push('stop'); if (hooks.stop) await hooks.stop(id); },
  });
  t.after(async () => {
    for (const release of releases) release();
    await service.close();
    const temp = await realpath(tmpdir());
    assert.ok(resolve(base).startsWith(resolve(temp) + sep));
    await rm(base, { recursive: true, force: true });
  });
  const review = body => service.review({ target, name: 'Fixture Comfy', port: 48188, profile: 'cpu', ...body });
  const terminal = id => until(() => {
    const job = committed.get(id);
    return job && !['queued', 'running'].includes(job.status) ? service.job(id) : null;
  });
  // The caller's test timeout bounds this exact post-commit event, not filesystem
  // throughput. A completed core job can still have a queued/running accelerator.
  const committedWhere = (id, predicate) => {
    const job = committed.get(id);
    if (job && predicate(job)) return Promise.resolve(structuredClone(job));
    const waiter = { ...deferred(), predicate }, waiters = commitWaiters.get(id) || new Set();
    waiters.add(waiter); commitWaiters.set(id, waiters); return waiter.promise;
  };
  const committedTerminal = id => committedWhere(id, job => !['queued', 'running'].includes(job.status));
  return { base, dir, target, calls, environments, service, review, terminal, committedWhere, committedTerminal, put, gate, hooks, setClock: value => { clock = value; } };
}

async function registrationCrashFixture(t, { jobFields = {}, receiptFields = {}, environmentFields = {}, duplicate = false } = {}) {
  let savedJob;
  const f = await fixture(t, { beforeCreate: async ({ dir, target, put, environments }) => {
    const root = join(target, 'ComfyUI'), python = join(root, 'venv', 'Scripts', 'python.exe');
    savedJob = { id: 'registration-crash-job', ownerToken: 'fixture-registration-owner', status: 'running', stage: 'register',
      target, root, python, profile: 'cpu', name: 'Owned Comfy', port: 48188, output: '',
      steps: stages.map(id => ({ id, status: id === 'register' ? 'running' : id === 'start' ? 'pending' : 'complete' })), ...jobFields };
    await put(join(root, 'main.py'), '# Never execute a real runtime.'); await put(python, 'fixture interpreter identity only');
    await put(join(target, receiptName), JSON.stringify({ schema: 1, id: savedJob.id, ownerToken: savedJob.ownerToken,
      target, root, python, profile: 'cpu', environmentId: null, status: 'running', ...receiptFields }));
    await put(join(dir, 'managed-setup.json'), JSON.stringify({ jobs: [savedJob] }));
    const environment = { id: 'persisted-registration-environment', name: savedJob.name, root, python, url: 'http://127.0.0.1:48188/', ...environmentFields };
    environments.push(environment); if (duplicate) environments.push({ ...environment, id: 'conflicting-registration-environment' });
  } });
  return { ...f, savedJob };
}

test('built-in provisioning is passive until explicitly invoked and is idempotent after completion', async t => {
  const f = await fixture(t);
  const initial = await f.service.info();
  assert.equal(initial.policy.builtinRequired, true); assert.equal(initial.policy.externalOptional, true);
  assert.equal(initial.builtin.status, 'not-prepared'); assert.deepEqual(f.calls, []);
  const admitted = await f.service.prepareDefault(), completed = await f.terminal(admitted.id);
  assert.equal(initial.defaults.target, join(f.base, 'runtimes', 'native'));
  assert.equal(completed.status, 'complete'); assert.equal(completed.target, join(f.base, 'runtimes', 'native'));
  assert.equal(completed.root, join(f.base, 'runtimes', 'native', 'ComfyUI'));
  assert.equal(completed.outputDirectory, join(f.base, 'output', 'comfy'));
  const before = f.calls.length, second = await f.service.prepareDefault();
  assert.equal(second.id, admitted.id); assert.equal(f.calls.length, before);
  assert.equal((await f.service.info()).builtin.environmentId, 'fixture-environment');
  assert.equal(f.environments[0].setup.managed, true);
  assert.equal(f.environments[0].setup.installationId, admitted.id);
  assert.equal(f.environments[0].setup.outputDirectory, undefined);
  assert.equal(JSON.parse(await readFile(join(completed.target, receiptName), 'utf8')).outputDirectory, undefined);
  assert.equal(completed.nodeDataDir, resolve(f.dir, '..', 'node-data'));
});

test('new installations prepare Sage before verification and retain its GPU result in the ownership receipt', async t => {
  const f = await fixture(t, { hooks: { accelerators: async () => sageReady() } });
  const admitted = await f.service.prepareDefault(), job = await f.terminal(admitted.id);
  assert.equal(job.status, 'complete');
  assert.ok(f.calls.indexOf('nodes') < f.calls.indexOf('accelerators'));
  assert.ok(f.calls.indexOf('accelerators') < f.calls.indexOf('verify'));
  assert.equal(job.steps.find(step => step.id === 'accelerators').status, 'complete');
  const receipt = JSON.parse(await readFile(join(job.target, receiptName), 'utf8'));
  assert.equal(receipt.accelerators.status, 'ready');
  assert.equal(receipt.accelerators.revision, MANAGED_SAGE_REVISION);
  const before = f.calls.length; await f.service.prepareDefault(); assert.equal(f.calls.length, before);
});

test('an optional accelerator failure preserves core readiness and only an explicit retry reruns Sage', { timeout: 120000 }, async t => {
  let attempts = 0;
  const f = await fixture(t, { hooks: { accelerators: async () => {
    if (++attempts === 1) throw new Error('GPU validation failed');
    return sageReady();
  } } });
  const admitted = await f.service.prepareDefault(), first = await f.committedTerminal(admitted.id);
  assert.equal(first.status, 'complete'); assert.equal(first.accelerators.status, 'failed');
  assert.equal(first.steps.find(step => step.id === 'accelerators').status, 'failed');
  await f.service.prepareDefault(); assert.equal(attempts, 1);
  const before = f.calls.length;
  await f.service.prepareDefault({ retryAccelerators: true });
  await f.committedWhere(admitted.id, job => job.status === 'complete' && job.accelerators?.status === 'ready');
  assert.deepEqual(f.calls.slice(before), ['accelerators']);
  assert.equal((await f.service.info()).builtin.status, 'complete');
});

test('the accelerator fixture gate ignores another job and waits for the exact ready commit rather than uncommitted memory', { timeout: 120000 }, async t => {
  let attempts = 0;
  const f = await fixture(t, { hooks: { accelerators: async () => ++attempts === 1
    ? { revision: MANAGED_SAGE_REVISION, status: 'failed' } : sageReady() } });
  const admitted = await f.service.prepareDefault(); await f.committedTerminal(admitted.id);
  let settled = false;
  const ready = f.committedWhere(admitted.id, job => job.status === 'complete' && job.accelerators?.status === 'ready')
    .then(job => { settled = true; return job; });
  f.hooks.tools = async () => { throw new Error('An unrelated fixture job fails before optional acceleration.'); };
  const other = await f.service.start({ reviewId: (await f.review()).reviewId });
  assert.notEqual(other.id, admitted.id); assert.equal((await f.committedTerminal(other.id)).status, 'failed');
  assert.equal(settled, false, 'A different job commit cannot resolve the original job predicate.');
  delete f.hooks.tools;
  const writingReady = deferred(), releaseWrite = f.gate();
  f.hooks.beforeStateWrite = async (_file, serialized) => {
    const job = JSON.parse(serialized).jobs.find(value => value.id === admitted.id);
    if (job?.accelerators?.status === 'ready') { writingReady.resolve(); await releaseWrite.promise; }
  };
  await f.service.prepareDefault({ retryAccelerators: true }); await writingReady.promise;
  assert.equal(f.service.job(admitted.id).accelerators.status, 'ready', 'The product memory is ready while the fixture commit is deliberately held.');
  assert.equal(settled, false, 'Neither the earlier complete+failed receipt nor queued/running retry commits can satisfy ready.');
  releaseWrite.resolve(); const saved = await ready;
  assert.equal(saved.id, admitted.id); assert.equal(saved.status, 'complete'); assert.equal(saved.accelerators.status, 'ready');
  assert.equal(JSON.parse(await readFile(join(f.dir, 'managed-setup.json'), 'utf8')).jobs.find(job => job.id === admitted.id).accelerators.status, 'ready');
  assert.equal(attempts, 2);
});

async function existingBuiltinFixture(t, { hooks = {}, setup = {}, accelerators } = {}) {
  return fixture(t, { hooks, setup, beforeCreate: async ({ base, dir, put, environments }) => {
    const target = join(base, 'runtimes', 'native'), root = join(target, 'ComfyUI'), python = join(root, 'venv', 'Scripts', 'python.exe');
    const job = { id: 'existing-builtin', ownerToken: 'owned-fixture', status: 'complete', stage: 'start',
      target, root, python, profile: 'nvidia-cu130', name: 'Existing built-in', port: 48188,
      environmentId: 'fixture-environment', output: '', steps: stages.map(id => ({ id, status: 'complete' })), accelerators };
    await put(join(root, 'main.py'), '# Fixture'); await put(python, 'Fixture');
    await put(join(target, receiptName), JSON.stringify({ schema: 1, ...job }));
    await put(join(dir, 'managed-setup.json'), JSON.stringify({ jobs: [job] }));
    environments.push({ id: job.environmentId, root, python, url: 'http://127.0.0.1:48188/' });
  } });
}

test('a completed owned built-in receives only missing accelerator setup, with duplicate admissions joined', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const f = await existingBuiltinFixture(t, { hooks: { accelerators: async () => { await gate; return sageReady(); } } });
  t.after(release);
  const admitted = await f.service.prepareDefault();
  await until(() => f.calls.includes('accelerators'));
  assert.equal(admitted.status, 'complete'); assert.equal(f.service.isAcceleratorBusy('fixture-environment'), true);
  await f.service.prepareDefault(); assert.deepEqual(f.calls, ['accelerators']);
  release(); await until(() => f.service.job(admitted.id), job => job.accelerators.status === 'ready');
  assert.equal(f.service.isAcceleratorBusy('fixture-environment'), false);
  assert.deepEqual(f.calls, ['accelerators']);
});

test('supplementary setup waits for idle and restores only the previously owned runtime', async t => {
  let busy = true;
  const f = await existingBuiltinFixture(t, { hooks: { accelerators: async () => sageReady() },
    setup: { acceleratorRetryDelayMs: 10, prepareAccelerators: async () => busy ? { deferred: true } : { restoreRuntime: true } } });
  const admitted = await f.service.prepareDefault();
  await until(() => f.service.job(admitted.id), job => job.accelerators.status === 'deferred');
  assert.deepEqual(f.calls, []); busy = false;
  await until(() => f.service.job(admitted.id), job => job.accelerators.status === 'ready' && job.accelerators.restoreRuntime === false);
  assert.deepEqual(f.calls, ['stop', 'accelerators', 'start']);
  assert.equal((await f.service.info()).builtin.status, 'complete');
});

test('closing supplementary setup cancels the subprocess without corrupting the completed core record', async t => {
  let started = false;
  const f = await existingBuiltinFixture(t, { hooks: { accelerators: async (job, control) => {
    control.signal.throwIfAborted(); started = true;
    await new Promise(resolve => control.signal.addEventListener('abort', resolve, { once: true }));
    control.signal.throwIfAborted();
  } } });
  const admitted = await f.service.prepareDefault(); await until(() => started);
  await f.service.close();
  const saved = JSON.parse(await readFile(join(f.dir, 'managed-setup.json'), 'utf8')).jobs[0];
  assert.equal(saved.id, admitted.id); assert.equal(saved.status, 'complete'); assert.equal(saved.accelerators.status, 'interrupted');
});

test('a saved ready accelerator receipt still resumes pending owned runtime restoration after shutdown', async t => {
  const restoreLaunch = { presetId: 'kept-user-preset', config: { memory: 'conserve_vram', attention: 'pytorch' } };
  let restored;
  const f = await existingBuiltinFixture(t, { accelerators: { ...sageReady(), restoreRuntime: true, restoreLaunch },
    hooks: { accelerators: async () => sageReady(), start: async (_id, _profile, options) => { restored = options.restoreLaunch; } } });
  const admitted = await f.service.prepareDefault();
  await until(() => f.service.job(admitted.id), job => job.accelerators.status === 'ready' && job.accelerators.restoreRuntime === false);
  assert.deepEqual(f.calls, ['accelerators', 'start']);
  assert.deepEqual(restored, restoreLaunch);
  assert.equal(f.service.job(admitted.id).accelerators.restoreLaunch, undefined);
  assert.equal((await f.service.info()).builtin.status, 'complete');
});

test('a user-selected installation remains ordinary history and never changes the canonical built-in target', async t => {
  let saved;
  const f = await fixture(t, { beforeCreate: async ({ base, dir, put, environments }) => {
    const target = join(base, 'user-selected-runtime'), root = join(target, 'ComfyUI'), python = join(root, 'venv', 'Scripts', 'python.exe');
    saved = { id: 'custom-installation', status: 'complete', stage: 'start', target, root, python, name: 'Custom installation', profile: 'cpu', port: 48188, environmentId: 'custom-env', steps: stages.map(id => ({ id, status: 'complete' })) };
    await put(join(target, 'preserved.txt'), 'Original managed installation');
    await put(join(dir, 'managed-setup.json'), JSON.stringify({ jobs: [saved] }));
    environments.push({ id: saved.environmentId, name: saved.name, root, python, url: 'http://127.0.0.1:48188/', setup: { managed: true, origin: 'awiw', target } });
  } });
  const current = await f.service.info();assert.equal(current.defaults.target, join(f.base, 'runtimes', 'native'));assert.equal(current.builtin.status, 'not-prepared');
  assert.equal(current.jobs[0].id, saved.id);assert.deepEqual(f.calls, []);
  assert.equal(await readFile(join(saved.target, 'preserved.txt'), 'utf8'), 'Original managed installation');
  assert.equal(f.environments[0].setup.outputDirectory, undefined);
  await assert.rejects(readFile(join(f.base, 'runtimes', 'native', receiptName)), error => error.code === 'ENOENT');
});

test('resuming a failed installation preserves its admitted exact release instead of selecting a newer one', async t => {
  let lookups = 0, broken = true;
  const candidate = { ...MANAGED_COMFY_PROFILE, comfyVersion: '0.39.1', comfyTag: 'v0.39.1', comfyCommit: 'a'.repeat(40) };
  const f = await fixture(t, { setup: { resolveRelease: async () => { lookups++; return { software: candidate, release: { selection: 'latest-stable', tag: candidate.comfyTag } }; } },
    hooks: { dependencies: async () => { if (broken) throw new Error('Interrupted package transfer.'); } } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  assert.equal((await f.terminal(job.id)).status, 'failed'); broken = false;
  const review = await f.service.review({ resumeJobId: job.id });
  assert.equal(review.software.comfyCommit, candidate.comfyCommit); assert.equal(lookups, 1);
  await f.service.start({ reviewId: review.reviewId });
  assert.equal((await f.terminal(job.id)).software.comfyCommit, candidate.comfyCommit);
});

test('changing the built-in registration cannot leave initial setup falsely complete or overwrite the new environment', async t => {
  const f = await fixture(t); const admitted = await f.service.prepareDefault(); await f.terminal(admitted.id);
  const replacement = join(f.base, 'external-Comfy'); f.environments[0].root = replacement;
  assert.equal((await f.service.info()).builtin.status, 'registration-missing');
  await assert.rejects(f.service.prepareDefault(), error => error.statusCode === 409);
  assert.equal(f.environments[0].root, replacement); assert.equal(f.environments.length, 1);
});

test('only explicit candidate compatibility failure falls back and records the rejected revision before registration', async t => {
  const candidate = { ...MANAGED_COMFY_PROFILE, comfyVersion: '0.39.1', comfyTag: 'v0.39.1', comfyCommit: 'a'.repeat(40) };
  let sourceCount = 0, fallbackCount = 0;
  const f = await fixture(t, { setup: { resolveRelease: async () => ({ software: candidate, release: { selection: 'latest-stable', tag: candidate.comfyTag } }) }, hooks: {
    source: async () => { sourceCount++; },
    dependencies: async job => { if (job.software.comfyCommit === candidate.comfyCommit) throw Object.assign(new Error('Candidate requires incompatible Python.'), { compatibilityFailure: true }); },
    prepareFallback: async (job, control) => { await control.guard(); const retained = join(job.target, 'retained-candidate'); await rename(job.root, retained); job.retainedCandidates = [retained]; fallbackCount++; },
  } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  const final = await f.terminal(job.id);
  assert.equal(final.status, 'complete'); assert.equal(sourceCount, 2); assert.equal(fallbackCount, 1);
  assert.equal(final.software.comfyCommit, MANAGED_COMFY_PROFILE.comfyCommit);
  assert.equal(final.release.attempted.commit, candidate.comfyCommit); assert.match(final.release.reason, /incompatible Python/);
  const receipt = JSON.parse(await readFile(join(final.target, receiptName), 'utf8'));
  assert.equal(receipt.release.selection, 'bundled-fallback'); assert.equal(f.environments.length, 1);
  assert.equal(f.environments[0].setup.installationId, job.id);
});

test('ordinary candidate download failure stays resumable without fallback or environment registration', async t => {
  const candidate = { ...MANAGED_COMFY_PROFILE, comfyVersion: '0.39.1', comfyTag: 'v0.39.1', comfyCommit: 'a'.repeat(40) };
  const f = await fixture(t, { setup: { resolveRelease: async () => ({ software: candidate, release: { selection: 'latest-stable' } }) }, hooks: {
    dependencies: async () => { throw new Error('Network transfer timed out.'); }, prepareFallback: () => assert.fail('Network failures must not change release.'),
  } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  const final = await f.terminal(job.id); assert.equal(final.status, 'failed'); assert.equal(final.software.comfyCommit, candidate.comfyCommit); assert.equal(f.environments.length, 0);
});

test('managed installation verifies all prerequisites before registration and starts only its registered environment', async t => {
  let started;
  const f = await fixture(t, { hooks: { start: async (id, profile) => { started = { id, profile }; } } });
  const review = await f.review();
  assert.deepEqual(review.steps.map(step => step.id), stages);
  assert.deepEqual(f.calls, []);
  await assert.rejects(readFile(join(f.target, receiptName)), { code: 'ENOENT' });
  const job = await f.service.start({ reviewId: review.reviewId });
  assert.equal(job.ownerToken, undefined);
  const final = await f.terminal(job.id);
  assert.equal(final.status, 'complete');
  assert.deepEqual(f.calls, [...stages, 'ready']);
  assert.deepEqual(started, { id: 'fixture-environment', profile: 'cpu' });
  assert.ok(final.steps.every(step => step.status === 'complete'));
  const receipt = JSON.parse(await readFile(join(f.target, receiptName), 'utf8'));
  assert.equal(receipt.id, job.id); assert.equal(receipt.status, 'complete');
  assert.equal(receipt.environmentId, started.id); assert.equal(receipt.installedNodes.version, 'fixture');
  const publicInfo = await f.service.info();
  assert.equal(publicInfo.jobs[0].ownerToken, undefined);
  assert.equal(f.environments[0].root, join(f.target, 'ComfyUI'));
});

for (const failedStage of ['tools', 'dependencies', 'nodes', 'verify']) test(`failure in ${failedStage} preserves files and never registers or starts`, { timeout: 120000 }, async t => {
  const f = await fixture(t, { hooks: { [failedStage]: async job => {
    await writeFile(join(job.target, 'retained.txt'), 'Partial work can be inspected and resumed.'); throw new Error('fixture failure');
  } } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  const final = await f.committedTerminal(job.id);
  assert.equal(final.status, 'failed'); assert.equal(final.stage, failedStage); assert.match(final.error, /fixture failure/);
  assert.equal(final.steps.find(step => step.id === failedStage).status, 'failed');
  assert.equal(await readFile(join(f.target, 'retained.txt'), 'utf8'), 'Partial work can be inspected and resumed.');
  assert.ok(!f.calls.includes('register') && !f.calls.includes('start')); assert.deepEqual(f.environments, []);
});

test('canceling an admitted dependency operation waits for its cancellation and never registers', { timeout: 120000 }, async t => {
  const admitted = deferred();
  const f = await fixture(t, { hooks: { dependencies: (job, control) => waitForFixtureCancellation(control,
    () => writeFile(join(job.target, 'keep.txt'), 'Do not delete on cancel.'), admitted.resolve) } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  await admitted.promise;
  await f.service.cancel(job.id);
  const final = await f.committedTerminal(job.id);
  assert.equal(final.status, 'canceled'); assert.deepEqual(f.environments, []);
  assert.ok(!f.calls.includes('register') && !f.calls.includes('start'));
  assert.equal(await readFile(join(f.target, 'keep.txt'), 'utf8'), 'Do not delete on cancel.');
});

test('a terminal fixture barrier waits for the exact job commit after held verification', { timeout: 120000 }, async t => {
  const entered = deferred(), f = await fixture(t), release = f.gate();
  f.hooks.verify = async () => { entered.resolve(); await release.promise; throw new Error('fixture failure'); };
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  await entered.promise;
  let settled = false;
  const terminal = f.committedTerminal(job.id).then(value => { settled = true; return value; });
  await Promise.resolve();
  assert.equal(settled, false); assert.equal((await f.service.job(job.id)).status, 'running');
  release.resolve();
  const final = await terminal;
  assert.equal(final.id, job.id); assert.equal(final.status, 'failed'); assert.equal(final.stage, 'verify');
  assert.match(final.error, /fixture failure/); assert.deepEqual(f.environments, []);
  assert.equal((await f.committedTerminal(job.id)).id, job.id);
});

test('cancellation during a dependency file write cannot strand the fixture abort waiter', { timeout: 120000 }, async t => {
  const writing = deferred(); let admitted = false;
  const f = await fixture(t), finishWrite = f.gate();
  f.hooks.dependencies = (job, control) => waitForFixtureCancellation(control, async () => {
    writing.resolve(); await finishWrite.promise;
    await writeFile(join(job.target, 'keep.txt'), 'Do not delete on cancel.');
  }, () => { admitted = true; });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  await writing.promise;
  await f.service.cancel(job.id); finishWrite.resolve();
  const final = await f.committedTerminal(job.id);
  assert.equal(final.status, 'canceled'); assert.equal(admitted, false); assert.deepEqual(f.environments, []);
  assert.ok(!f.calls.includes('register') && !f.calls.includes('start'));
  assert.equal(await readFile(join(f.target, 'keep.txt'), 'utf8'), 'Do not delete on cancel.');
});

test('concurrent starts serialize admission even while their port check is pending', async t => {
  let blockPort = false;
  const f = await fixture(t);
  const portGate = f.gate(), toolsGate = f.gate();
  f.hooks.checkPort = async () => { if (blockPort) await portGate.promise; };
  f.hooks.tools = async () => toolsGate.promise;
  const one = await f.review(), two = await f.review({ target: join(f.base, 'runtime-two'), port: 48189 });
  blockPort = true;
  const first = f.service.start({ reviewId: one.reviewId }), second = f.service.start({ reviewId: two.reviewId });
  // Attach both rejection handlers before releasing the fake asynchronous boundary.
  const results = Promise.allSettled([first, second]);
  portGate.resolve();
  const settled = await results;
  assert.equal(settled.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(settled.filter(item => item.status === 'rejected' && item.reason.statusCode === 409).length, 1);
  assert.equal((await f.service.info()).jobs.length, 1);
  toolsGate.resolve();
});

test('expired installation reviews cannot create a target or execute prerequisites', async t => {
  const f = await fixture(t);
  const review = await f.review(); f.setClock(review.expiresAt + 1);
  await assert.rejects(f.service.start({ reviewId: review.reviewId }), rejected(409));
  assert.deepEqual(f.calls, []); assert.deepEqual((await f.service.info()).jobs, []);
  await assert.rejects(readFile(join(f.target, receiptName)), { code: 'ENOENT' });
});

test('shutdown during asynchronous start admission prevents a new installer worker', async t => {
  const f = await fixture(t), portGate = f.gate();
  const review = await f.review(); f.hooks.checkPort = async () => portGate.promise;
  const starting = f.service.start({ reviewId: review.reviewId });
  const rejectedStart = assert.rejects(starting, rejected(503));
  const closing = f.service.close(); portGate.resolve();
  await Promise.all([rejectedStart, closing]);
  assert.deepEqual(f.calls, []); assert.deepEqual(f.environments, []);
  await assert.rejects(readFile(join(f.target, receiptName)), { code: 'ENOENT' });
});

test('a failed final readiness check stops only the newly registered owned runtime', async t => {
  let stopped;
  const f = await fixture(t, { hooks: { ready: async () => { throw new Error('API did not become ready'); }, stop: async id => { stopped = id; } } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  const final = await f.terminal(job.id);
  assert.equal(final.status, 'failed'); assert.equal(final.stage, 'start'); assert.match(final.error, /API did not become ready/);
  assert.equal(stopped, final.environmentId); assert.equal(stopped, 'fixture-environment');
  assert.deepEqual(f.calls, [...stages, 'ready', 'stop']);
});

test('cancel is rejected after final registration admission so registration can publish durably', async t => {
  const f = await fixture(t), registration = f.gate(); f.hooks.register = async () => registration.promise;
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  await until(() => f.calls.includes('register'));
  await assert.rejects(f.service.cancel(job.id), rejected(409));
  registration.resolve(); assert.equal((await f.terminal(job.id)).status, 'complete');
  assert.equal(f.environments.length, 1); assert.ok(!f.calls.includes('stop'));
});

test('a target created after review remains unowned and never receives an installer receipt', async t => {
  const f = await fixture(t); const review = await f.review();
  await f.put(join(f.target, 'user-file.txt'), 'Unrelated existing installation.');
  const job = await f.service.start({ reviewId: review.reviewId });
  assert.equal((await f.terminal(job.id)).status, 'failed');
  assert.equal(await readFile(join(f.target, 'user-file.txt'), 'utf8'), 'Unrelated existing installation.');
  assert.deepEqual(await readdir(f.target), ['user-file.txt']);
  assert.deepEqual(f.calls, []);
});

test('an existing receipt appearing after review is preserved byte for byte', async t => {
  const f = await fixture(t); const review = await f.review();
  const userReceipt = '{"owner":"a different application"}\n';
  await f.put(join(f.target, receiptName), userReceipt);
  const job = await f.service.start({ reviewId: review.reviewId });
  assert.equal((await f.terminal(job.id)).status, 'failed');
  assert.equal(await readFile(join(f.target, receiptName), 'utf8'), userReceipt);
  assert.deepEqual(await readdir(f.target), [receiptName]);
});

test('a failed owned installation resumes the same job and preserves retained files', async t => {
  let failOnce = true;
  const f = await fixture(t, { hooks: { dependencies: async () => { if (failOnce) throw new Error('retry fixture'); } } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId });
  assert.equal((await f.terminal(job.id)).status, 'failed');
  await f.put(join(f.target, 'private-user-file.txt'), 'Preserve during retry.');
  failOnce = false;
  const plan = await f.review({ resumeJobId: job.id, target: join(f.base, 'ignored'), profile: 'nvidia-cu130', port: 12345 });
  assert.equal(plan.target, job.target); assert.equal(plan.profile, 'cpu'); assert.equal(plan.port, 48188);
  const resumed = await f.service.start({ reviewId: plan.reviewId });
  assert.equal(resumed.id, job.id); assert.equal((await f.terminal(job.id)).status, 'complete');
  assert.equal((await f.service.info()).jobs.length, 1);
  assert.equal(await readFile(join(f.target, 'private-user-file.txt'), 'utf8'), 'Preserve during retry.');
});

test('tampered ownership receipts block resume without rewriting the receipt', async t => {
  const f = await fixture(t, { hooks: { tools: async () => { throw new Error('retry fixture'); } } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId }); await f.terminal(job.id);
  const file = join(f.target, receiptName), receipt = JSON.parse(await readFile(file, 'utf8'));
  receipt.ownerToken = 'different-owner'; const changed = JSON.stringify(receipt);
  await writeFile(file, changed);
  await assert.rejects(f.review({ resumeJobId: job.id }), rejected(409));
  assert.equal(await readFile(file, 'utf8'), changed);
  assert.equal(f.calls.filter(item => item === 'tools').length, 1);
});

test('ownership changes between resume review and start prevent mutation and registration', async t => {
  const f = await fixture(t, { hooks: { tools: async () => { throw new Error('retry fixture'); } } });
  const job = await f.service.start({ reviewId: (await f.review()).reviewId }); await f.terminal(job.id);
  const review = await f.review({ resumeJobId: job.id });
  const file = join(f.target, receiptName), record = JSON.parse(await readFile(file, 'utf8'));
  record.ownerToken = 'new owner after review'; const changed = JSON.stringify(record); await writeFile(file, changed);
  const resumed = await f.service.start({ reviewId: review.reviewId });
  assert.equal((await f.terminal(resumed.id)).status, 'failed');
  assert.equal(await readFile(file, 'utf8'), changed); assert.deepEqual(f.environments, []);
  assert.equal(f.calls.filter(item => item === 'tools').length, 1);
});

test('resume reconnects a registration persisted immediately before the installer could record its environment ID', async t => {
  const f = await registrationCrashFixture(t);
  assert.equal(f.service.job(f.savedJob.id).status, 'interrupted');
  assert.equal(f.service.job(f.savedJob.id).environmentId, undefined);
  const review = await f.review({ resumeJobId: f.savedJob.id });
  // Reviewing recovery is read-only. The worker rechecks and publishes the association.
  assert.equal(f.service.job(f.savedJob.id).environmentId, undefined);
  const job = await f.service.start({ reviewId: review.reviewId });
  const final = await f.terminal(job.id);
  assert.equal(final.status, 'complete'); assert.equal(final.environmentId, 'persisted-registration-environment');
  assert.equal(f.environments.length, 1); assert.ok(!f.calls.includes('register'));
  assert.deepEqual(f.calls, ['tools', 'source', 'python', 'dependencies', 'nodes', 'verify', 'start', 'ready']);
  const receipt = JSON.parse(await readFile(join(f.target, receiptName), 'utf8'));
  assert.equal(receipt.environmentId, final.environmentId); assert.equal(receipt.status, 'complete');
  const state = JSON.parse(await readFile(join(f.dir, 'managed-setup.json'), 'utf8'));
  assert.equal(state.jobs[0].environmentId, final.environmentId);
});

for (const [name, options] of [
  ['different interpreter', { environmentFields: { python: join(tmpdir(), 'unrelated-python.exe') } }],
  ['different port', { environmentFields: { url: 'http://127.0.0.1:48189/' } }],
  ['remote host', { environmentFields: { url: 'http://remote.invalid:48188/' } }],
  ['credentialed URL', { environmentFields: { url: 'http://user:secret@127.0.0.1:48188/' } }],
  ['URL path', { environmentFields: { url: 'http://127.0.0.1:48188/other/' } }],
  ['duplicate root registration', { duplicate: true }],
  ['earlier unadmitted stage', { jobFields: { stage: 'dependencies' } }],
  ['pending registration step', { jobFields: { steps: stages.map(id => ({ id, status: 'pending' })) } }],
  ['wrong receipt interpreter', { receiptFields: { python: 'unrelated-receipt-python.exe' } }],
  ['conflicting receipt environment ID', { receiptFields: { environmentId: 'a-different-environment' } }],
  ['conflicting saved environment ID', { jobFields: { environmentId: 'a-different-environment' } }],
]) test(`registration recovery refuses ${name} without adopting or changing its environment`, async t => {
  const f = await registrationCrashFixture(t, options), before = structuredClone(f.environments);
  const receipt = await readFile(join(f.target, receiptName), 'utf8');
  await assert.rejects(f.review({ resumeJobId: f.savedJob.id }), rejected(409));
  assert.deepEqual(f.environments, before); assert.deepEqual(f.calls, []);
  assert.equal(await readFile(join(f.target, receiptName), 'utf8'), receipt);
});

test('registration recovery rechecks environment identity after review before any resumed prerequisite runs', async t => {
  const f = await registrationCrashFixture(t), review = await f.review({ resumeJobId: f.savedJob.id });
  f.environments[0].url = 'http://127.0.0.1:48189/'; const before = structuredClone(f.environments);
  const job = await f.service.start({ reviewId: review.reviewId });
  assert.equal((await f.terminal(job.id)).status, 'failed');
  assert.equal(f.service.job(job.id).environmentId, undefined); assert.deepEqual(f.calls, []); assert.deepEqual(f.environments, before);
});

test('an unrelated root remains untouched while the resumed job registers its own verified runtime', async t => {
  const f = await registrationCrashFixture(t);
  const other = join(f.base, 'unrelated', 'ComfyUI');
  f.environments[0].root = other; f.environments[0].python = join(other, 'venv', 'Scripts', 'python.exe');
  f.environments[0].url = 'http://127.0.0.1:48299/'; const unrelated = structuredClone(f.environments[0]);
  const job = await f.service.start({ reviewId: (await f.review({ resumeJobId: f.savedJob.id })).reviewId });
  const final = await f.terminal(job.id); assert.equal(final.status, 'complete');
  assert.equal(final.environmentId, 'fixture-environment'); assert.ok(f.calls.includes('register'));
  assert.equal(f.environments.length, 2); assert.deepEqual(f.environments[0], unrelated);
});

test('already associated environments must keep the owned root, interpreter and port when resumed', async t => {
  const f = await registrationCrashFixture(t, { jobFields: { environmentId: 'persisted-registration-environment' },
    receiptFields: { environmentId: 'persisted-registration-environment' }, environmentFields: { url: 'http://127.0.0.1:48189/' } });
  await assert.rejects(f.review({ resumeJobId: f.savedJob.id }), rejected(409)); assert.deepEqual(f.calls, []);
});

test('installation history returns the latest twenty created jobs newest first without changing persisted order', async t => {
  const saved = Array.from({ length: 25 }, (_, index) => ({ id: `history-${index}`, status: 'complete', ownerToken: 'private', createdAt: new Date(index * 1000).toISOString() }));
  const f = await fixture(t, { beforeCreate: async ({ dir, put }) => { await put(join(dir, 'managed-setup.json'), JSON.stringify({ jobs: saved })); } });
  const info = await f.service.info();
  assert.deepEqual(info.jobs.map(job => job.id), saved.slice(-20).reverse().map(job => job.id));
  assert.ok(info.jobs.every(job => job.ownerToken === undefined));
  const state = JSON.parse(await readFile(join(f.dir, 'managed-setup.json'), 'utf8'));
  assert.deepEqual(state.jobs.map(job => job.id), saved.map(job => job.id));
});

for (const status of ['queued', 'running']) test(`saved ${status} installations become interrupted on backend restart`, async t => {
  const job = { id: 'saved-job', ownerToken: 'saved-owner', status, pid: 12345, steps: stages.map(id => ({ id, status: 'pending' })) };
  const f = await fixture(t, { beforeCreate: async ({ dir, target, put }) => {
    Object.assign(job, { target, root: join(target, 'ComfyUI'), python: join(target, 'ComfyUI', 'venv', 'Scripts', 'python.exe'), profile: 'cpu', name: 'Saved Comfy', port: 48188 });
    await put(join(dir, 'managed-setup.json'), JSON.stringify({ jobs: [job] }));
  } });
  const restored = f.service.job(job.id);
  assert.equal(restored.status, 'interrupted'); assert.equal(restored.pid, undefined); assert.equal(restored.ownerToken, undefined);
  assert.match(restored.error, /interrupted/i); assert.deepEqual(f.calls, []);
  const stored = JSON.parse(await readFile(join(f.dir, 'managed-setup.json'), 'utf8'));
  assert.equal(stored.jobs[0].status, 'interrupted'); assert.equal(stored.jobs[0].pid, undefined);
});

test('existing installation folders and redirected ancestor folders cannot be adopted', async t => {
  const f = await fixture(t); await f.put(join(f.target, 'keep.txt'), 'Preserved.');
  await assert.rejects(f.review(), rejected(409));
  const outside = join(f.base, 'outside'), link = join(f.base, 'redirect'); await mkdir(outside);
  await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(managedInstallPath(join(link, 'runtime')), rejected(409));
  assert.equal(await readFile(join(f.target, 'keep.txt'), 'utf8'), 'Preserved.'); assert.deepEqual(await readdir(outside), []);
});

test('unsupported platforms allow inspection but cannot admit automatic installation', async t => {
  const f = await fixture(t, { setup: { platform: 'linux' } });
  assert.equal((await f.service.info()).supported, false);
  await assert.rejects(f.review(), rejected(400)); assert.deepEqual(f.calls, []);
});
