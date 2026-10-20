import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, lstat, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function fixture(t, { managedFactory, runtimeFactory, library, runtimeConfig = { memory: 'high_vram', attention: 'automatic' } } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-managed-integration-'));
  const events = [], launches = [], stops = [], presetUpdates = [], presets = new Map(), root = join(dataDir, 'managed-comfy');
  let hooks;
  const runtime = {
    operations: {
      startRuntime: async input => { launches.push(input); return { runtime: { state: 'starting', owned: true } }; },
      stopRuntime: async input => { stops.push(input); return { runtime: { state: 'stopped', owned: false } }; },
      readLaunchOptions: async input => ({ presets: presets.get(input.environmentId) || [] }),
      updateLaunchPreset: async input => {
        presetUpdates.push(input);
        const id = input.id || 'managed-preset';
        if (input.action === 'save') presets.set(input.environmentId, [{ id, name: input.name, config: input.config }]);
        return { selectedPresetId: id };
      },
    },
    modelHubConfig: () => structuredClone(runtimeConfig),
    isActive: () => false, activity: () => ({ state: 'stopped', owned: false, pid: null }),
    activityRuns: () => [], handle: async () => null, close: async () => { events.push('runtime'); },
  };
  const systemInspector = async input => ({ platform: 'test', input });
  const service = await createComfyService({ dataDir, library, setupSystemInspector: systemInspector,
    setupInstallationInspector: async input => ({ root: input.path, python: { path: input.python, exists: true } }),
    resourceMonitor: { snapshot: async () => ({}), close: async () => { events.push('resources'); } },
    serviceFactories: {
      runtime: options => runtimeFactory?.(options) || runtime,
      managedSetup: options => {
        hooks = options;
        return managedFactory?.(options, events) || {
          handle: async request => request.path === '/api/comfy/setup/managed/status' ? { data: { state: 'ready' } } : null,
          close: async () => { events.push('managed-setup'); },
        };
      },
    },
  });
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { service, dataDir, root, hooks, events, launches, stops, presetUpdates, runtime, systemInspector };
}

test('managed setup uses catalog registration and the normal owned runtime without altering existing connections', async t => {
  const f = await fixture(t);
  const existing = (await f.service.environments.save({ name: 'Existing', url: 'http://127.0.0.1:8111/' })).item;
  assert.equal(f.hooks.dir, join(resolve(f.dataDir), 'comfy'));
  assert.equal(f.hooks.appRoot, fileURLToPath(new URL('..', import.meta.url)));
  assert.equal(f.hooks.systemInspector, f.systemInspector);
  assert.equal(typeof f.hooks.pack.install, 'function');
  assert.equal((await f.hooks.getManagedModelPaths()).content, '');
  assert.deepEqual(f.hooks.getEnvironments(), [existing]);

  const registered = await f.hooks.registerLocal({ name: 'Managed', root: f.root,
    python: join(f.root, '.venv', 'Scripts', 'python.exe'), port: 8188 });
  assert.equal(registered.created, true);
  assert.equal(registered.item.root, f.root);
  assert.equal(f.hooks.getEnvironments().length, 2);
  assert.deepEqual(f.service.environments.get(existing.id), existing);
  const stored = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(stored.environments.length, 2);
  assert.equal(stored.environments.find(item => item.id === existing.id).name, 'Existing');

  await f.hooks.startRuntime(registered.item.id, 'cpu');
  await f.hooks.startRuntime(registered.item.id, 'nvidia');
  assert.deepEqual(f.launches, [
    { environmentId: registered.item.id, presetId: 'managed-preset' },
    { environmentId: registered.item.id, presetId: 'managed-preset' },
  ]);
  const saves = f.presetUpdates.filter(input => input.action === 'save');
  assert.deepEqual(saves.map(input => input.config.memory), ['cpu', 'automatic']);
  assert.equal(saves[1].id, 'managed-preset', 'Retrying updates the managed preset instead of adding another.');
  assert.equal(f.presetUpdates.filter(input => input.action === 'default').length, 2);
});

for (const status of ['ready', 'failed']) test(`accelerator ${status} restores the actual launch without overwriting saved presets`, async t => {
  const f = await fixture(t);
  const item = (await f.hooks.registerLocal({ name: 'Managed', root: f.root,
    python: join(f.root, 'venv', 'Scripts', 'python.exe'), port: 8188 })).item;
  await f.runtime.operations.updateLaunchPreset({ environmentId: item.id, action: 'save', id: 'user-preset', name: 'User preset',
    config: { memory: 'automatic', attention: 'automatic' } });
  const restoreLaunch = { presetId: 'user-preset', config: { memory: 'conserve_vram', attention: 'sage', previewMethod: 'auto',
    advancedArguments: '--reserve-vram 2', outputDirectory: 'C:/user-output' } };
  const before = structuredClone(f.presetUpdates);
  await f.hooks.startRuntime(item.id, 'nvidia', { accelerators: { status }, restoreLaunch });
  assert.deepEqual(f.launches, [{ environmentId: item.id, presetId: 'user-preset',
    config: { ...restoreLaunch.config, attention: status === 'ready' ? 'sage' : 'automatic' } }]);
  assert.deepEqual(f.presetUpdates, before);
  assert.equal(restoreLaunch.config.attention, 'sage');
});

test('managed model reuse reads only scoped source roots and explicit component roots through async library hooks', async t => {
  const calls = [];
  let sources = [], roots = [];
  const library = {
    listSources: async ({ scope }) => { calls.push(scope); return sources; },
    listComponentRoots: async () => roots,
    listModels: () => { throw new Error('Setup must not enumerate indexed models.'); },
    listResourceModels: () => { throw new Error('Setup must not enumerate indexed models.'); },
  };
  const f = await fixture(t, { library }), folder = join(f.dataDir, 'Assets'), component = join(folder, 'custom patch folder');
  await mkdir(component, { recursive: true });
  sources = [{ id: 'source', path: folder }]; roots = [{ sourceId: 'source', path: component, kind: 'model-patch' }];
  const result = await f.hooks.getManagedModelPaths();
  assert.deepEqual(calls, ['models', 'components']);
  assert.deepEqual(result.folders, [{ path: component, role: 'model_patches', sourceId: 'source' }]);
});

test('managed routes are dispatched before legacy management while retired install reviews remain unavailable', async t => {
  const f = await fixture(t);
  const response = await f.service.handle({ method: 'GET', path: '/api/comfy/setup/managed/status' });
  assert.deepEqual(response, { data: { state: 'ready' } });
  await assert.rejects(f.service.handle({ method: 'POST', path: '/api/comfy/environments/unused/review',
    body: { kind: 'install', target: f.root } }), error => error.statusCode === 410);
  assert.deepEqual(f.service.environments.list(), []);
  assert.deepEqual(f.launches, []);
});

test('managed readiness cleanup stops only a runtime owned by AWIW', async t => {
  const f = await fixture(t);
  await f.hooks.stopRuntime('external');
  assert.deepEqual(f.stops, []);
  f.runtime.activity = id => ({ state: 'running', owned: id === 'managed', pid: 123 });
  await f.hooks.stopRuntime('external');
  assert.deepEqual(f.stops, []);
  await f.hooks.stopRuntime('managed');
  assert.deepEqual(f.stops, [{ environmentId: 'managed' }]);
});

test('a managed CPU environment keeps its default CPU preset after stop, retry and runtime reload', async t => {
  const f = await fixture(t, { runtimeFactory: options => createComfyRuntime(options) });
  await mkdir(join(f.root, 'comfy'), { recursive: true });
  await writeFile(join(f.root, 'main.py'), 'setInterval(() => {}, 1000);');
  await writeFile(join(f.root, 'comfy', 'cli_args.py'), 'parser.add_argument("--cpu")');
  const listener = createServer();
  await new Promise(done => listener.listen(0, '127.0.0.1', done));
  const port = listener.address().port;
  await new Promise(done => listener.close(done));
  const item = (await f.hooks.registerLocal({ name: 'Managed CPU fixture', root: f.root,
    python: process.execPath, port })).item;

  await f.hooks.startRuntime(item.id, 'cpu');
  await f.hooks.stopRuntime(item.id);
  let options = await f.service.runtime.readLaunchOptions({ environmentId: item.id });
  const presetId = options.selectedPresetId;
  assert.equal(options.config.memory, 'cpu');
  assert.equal(options.defaultPresetId, presetId);
  assert.equal(options.presets.find(preset => preset.id === presetId).name, 'AWIW managed runtime');

  const ordinaryStart = await f.service.runtime.startRuntime({ environmentId: item.id });
  assert.ok(ordinaryStart.runtime.command.includes('--cpu'));
  await f.hooks.stopRuntime(item.id);
  await f.hooks.startRuntime(item.id, 'cpu');
  await f.hooks.stopRuntime(item.id);
  options = await f.service.runtime.readLaunchOptions({ environmentId: item.id });
  assert.equal(options.selectedPresetId, presetId);
  assert.equal(options.presets.filter(preset => !preset.builtin).length, 1);
  await f.service.close();

  const restored = await createComfyRuntime({ dir: join(f.dataDir, 'comfy'), getEnv: () => item });
  try {
    const reloaded = await restored.operations.readLaunchOptions({ environmentId: item.id });
    assert.equal(reloaded.config.memory, 'cpu');
    assert.equal(reloaded.defaultPresetId, presetId);
    assert.equal(reloaded.selectedPresetId, presetId);
  } finally { await restored.close(); }
});

test('a finishing managed installation protects its connection and remains visible in active task records', async t => {
  const busy = new Set(), records = [];
  const f = await fixture(t, { managedFactory: () => ({
    handle: async () => null, close: async () => {},
    isEnvironmentBusy: id => busy.has(id), activityJobs: () => records,
  }) });
  const item = (await f.hooks.registerLocal({ name: 'Finishing', root: f.root,
    python: join(f.root, '.venv', 'Scripts', 'python.exe'), port: 8188 })).item;
  records.push({ id: 'managed-task', environmentId: item.id, kind: 'managed-install', status: 'running', stage: 'start' });
  busy.add(item.id);
  await assert.rejects(f.service.environments.remove(item.id), { statusCode: 409 });
  await assert.rejects(f.service.environments.save({ id: item.id, name: 'Too early' }), { statusCode: 409 });
  await assert.rejects(f.hooks.registerLocal({ id: item.id, name: 'Too early', root: f.root,
    python: item.python, port: 8188 }), { statusCode: 409 });
  assert.deepEqual(f.service.activityJobs().find(job => job.id === 'managed-task'), {
    ...records[0], environmentName: 'Finishing',
  });
  await f.hooks.startRuntime(item.id, 'cpu');
  assert.equal(f.launches.length, 1, 'The installer reservation must permit its own normal runtime launch.');
  busy.delete(item.id);
  assert.deepEqual(await f.service.environments.remove(item.id), { removed: true });
});

test('shutdown drains managed setup before closing runtime and resources and rejects late managed requests', async t => {
  const gate = deferred(), entered = deferred();
  const f = await fixture(t, { managedFactory: (options, events) => ({
    handle: async () => null,
    close: async () => { events.push('managed-setup'); entered.resolve(); await gate.promise; },
  }) });
  const closing = f.service.close();
  try {
    assert.equal(closing, f.service.close());
    await entered.promise;
    assert.deepEqual(f.events, ['managed-setup']);
    await assert.rejects(f.service.handle({ method: 'GET', path: '/api/comfy/setup/managed/status' }), { statusCode: 503 });
  } finally { gate.resolve(); }
  await closing;
  assert.equal(f.events[0], 'managed-setup');
  assert.ok(f.events.indexOf('runtime') > 0);
  assert.ok(f.events.indexOf('resources') > 0);
});

test('a managed setup initialization failure closes previously initialized owners without creating a connection', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-managed-startup-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const closed = [];
  await assert.rejects(createComfyService({ dataDir,
    resourceMonitor: { snapshot: async () => ({}), close: async () => { closed.push('resources'); } },
    serviceFactories: {
      runtime: () => ({ operations: {}, isActive: () => false, handle: async () => null,
        close: async () => { closed.push('runtime'); } }),
      managedSetup: () => { throw new Error('Managed setup state is unavailable.'); },
    },
  }), /Managed setup state is unavailable/);
  assert.equal(closed.filter(name => name === 'runtime').length, 1);
  assert.equal(closed.filter(name => name === 'resources').length, 1);
  await assert.rejects(readFile(join(dataDir, 'comfy', 'state.json')), { code: 'ENOENT' });
});

test('the default managed setup remains passive until installation is explicitly started', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-managed-passive-'));
  const previousFetch = globalThis.fetch, inspections = [];
  let service;
  globalThis.fetch = async () => { assert.fail('Passive setup must not download or contact ComfyUI.'); };
  try {
    service = await createComfyService({ dataDir,
      setupSystemInspector: async input => { inspections.push(input); return { platform: 'test', gpus: [] }; },
      resourceMonitor: { snapshot: async () => ({}), close: async () => {} },
    });
    assert.deepEqual(inspections, []);
    assert.deepEqual(service.environments.list(), []);
    assert.deepEqual(service.activityRuns(), []);
    await assert.rejects(lstat(join(dataDir, 'comfy', 'managed-setup.json')), { code: 'ENOENT' });
    const existing = (await service.environments.save({ name: 'Existing', url: 'http://127.0.0.1:8188/' })).item;
    const response = await service.handle({ method: 'GET', path: '/api/comfy/setup/managed' });
    assert.equal(response.data.defaults.port, 8189);
    assert.deepEqual(response.data.jobs, []);
    assert.deepEqual(service.environments.list(), [existing]);
    assert.deepEqual(service.activityRuns(), []);
    await assert.rejects(lstat(join(dataDir, 'comfy', 'managed-setup.json')), { code: 'ENOENT' });
  } finally {
    try { await service?.close(); }
    finally { globalThis.fetch = previousFetch; await rm(dataDir, { recursive: true, force: true }); }
  }
});
