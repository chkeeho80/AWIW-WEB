import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { createApp } from '../server.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyManagedSetup } from '../backend/comfy-managed-install.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

async function fixture(t, { legacyJob = false } = {}) {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs');
  const root = await mkdtemp(join(parent, 'execution-app-test-')), dataDir = join(root, 'application-data');
  const source = join(root, 'external-source'), replacement = join(root, 'replacement-source');
  for (const directory of [source, replacement]) {
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'python.exe'), 'Fixture metadata only; never execute.');
    await writeFile(join(directory, 'user-material.txt'), 'Original external material must remain.');
  }
  if (legacyJob) {
    await mkdir(join(dataDir, 'comfy'), { recursive: true });
    await writeFile(join(dataDir, 'comfy', 'state.json'), JSON.stringify({ environments: [], workflows: [],
      jobs: [{ id: 'saved-job', environmentId: 'retired-environment', promptId: 'saved-prompt', status: 'complete', name: 'Saved generation history' }] }));
  }
  let app, base, preparations = 0;
  const rejectNetwork = async () => { throw new Error('Environment replacement fixture must remain offline.'); };
  const start = async () => {
    app = await createApp({ dataDir, civitaiOptions: { fetchImpl: rejectNetwork }, nativeFolderPicker: { close() {} },
      serviceFactories: { comfy: options => createComfyService({ ...options,
        setupInstallationInspector: async ({ path, python }) => {
          assert.ok((await lstat(path)).isDirectory()); assert.ok((await lstat(python)).isFile());
          return { root: resolve(path), python: { exists: true, path: resolve(python) } };
        },
        serviceFactories: { managedSetup: async options => {
          const service = await createComfyManagedSetup(options);
          return { ...service, prepareDefault: async () => { preparations++; throw new Error('App construction must not install an engine.'); } };
        } },
      }) },
    });
    await listenForFetch(app.server); base = 'http://127.0.0.1:' + app.server.address().port;
  };
  await start();
  t.after(async () => {
    await app?.close();
    const local = relative(parent, resolve(root));
    assert.ok(local.startsWith('execution-app-test-') && !local.includes(sep) && !local.includes('..'));
    await rm(root, { recursive: true, force: true });
  });
  return { root, dataDir, source, replacement, get app() { return app; }, get preparations() { return preparations; },
    async request(path, method = 'GET', body) {
      const response = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' } : {}, body: body ? JSON.stringify(body) : undefined });
      return { status: response.status, data: await response.json() };
    },
    async register(directory, extra = {}, setup) {
      return (await app.comfy.environments.registerLocal({ name: 'Fixture connection', root: directory, python: join(directory, 'python.exe'), port: 8188, ...extra }, setup ? { setup } : undefined)).item;
    },
    async restart() { await app.close(); await start(); },
  };
}

test('fresh application exposes the unified environment API without constructor engine installation', async t => {
  const f = await fixture(t);
  const listed = await f.request('/api/execution/environments');
  assert.equal(listed.status, 200); assert.deepEqual(listed.data.items.filter(row => row.adapterId === 'comfy'), []);
  assert.ok(listed.data.items.every(row => row.adapterId === 'local-ai' && row.defaultEligible === false));
  assert.equal(listed.data.default.registryId, '');
  assert.equal(f.preparations, 0);
  assert.deepEqual(f.app.comfy.listEnvironments(), []);
  // An untouched empty registry need not write a state file. Empty startup is
  // still safe after a restart and does not turn into engine installation.
  await f.restart();
  const restarted = (await f.request('/api/execution/environments')).data;
  assert.deepEqual(restarted.items.filter(row => row.adapterId === 'comfy'), []);
  assert.equal(restarted.default.registryId, '');
  assert.equal(f.preparations, 0);
  const runtime = await f.request('/api/app/runtime'); assert.equal(runtime.status, 200); assert.equal(runtime.data.state, 'running');
});

test('real app environment selection and folder replacement preserve drafts, asset roots and historical job environment IDs', async t => {
  const f = await fixture(t, { legacyJob: true });
  const first = await f.register(f.source, {}, { managed: true, software: { comfyVersion: 'fixture-supported' } });
  const second = await f.register(f.replacement);
  await f.app.executionEnvironments.refresh();
  const before = await f.app.executionEnvironments.bindNewWork(); assert.equal(before.environmentId, first.id);
  const works = { items: [{ id: 'work-one', title: 'Saved image work', snapshot: { draft: { prompt: 'Keep this draft', environmentId: first.id }, executionBinding: before }, updatedAt: '2026-10-06T00:00:00.000Z' }], openIds: ['work-one'], activeId: 'work-one' };
  assert.equal((await f.request('/api/composer/works/image', 'PUT', { revision: 0, state: works })).status, 200);
  const stableModels = join(f.root, 'user-models'); await mkdir(stableModels);
  const modelSource = await f.app.library.addSource(stableModels, { autoSync: false });
  assert.equal((await f.request('/api/execution/environments/default', 'PUT', { registryId: 'comfy:' + second.id })).status, 200);
  assert.equal((await f.app.executionEnvironments.bindNewWork()).environmentId, second.id);
  assert.equal(before.environmentId, first.id);
  assert.equal((await f.request('/api/composer/works/image')).data.state.items[0].snapshot.draft.environmentId, first.id);
  await f.restart();
  assert.equal(f.preparations, 0);
  assert.equal(f.app.executionEnvironments.selection().environment.environmentId, second.id);
  assert.deepEqual((await f.request('/api/composer/works/image')).data.state, works);
  assert.ok(f.app.library.listSources().some(source => source.id === modelSource.id && source.path === stableModels));
  await rename(f.source, join(f.root, 'preserved-original-source'));
  // Registration correctly refuses two aliases of the same existing folder.
  await assert.rejects(f.register(f.replacement, { id: first.id, port: 8190 }), error => error.statusCode === 409);
  const newRoot = join(f.root, 'fresh-installation'); await mkdir(newRoot);
  await writeFile(join(newRoot, 'python.exe'), 'Fixture metadata only; never execute.');
  await f.register(newRoot, { id: first.id, port: 8190 });
  await f.app.executionEnvironments.refresh();
  assert.throws(() => f.app.executionEnvironments.assertBinding(before), error => error.code === 'execution_binding_changed');
  assert.equal((await f.app.executionEnvironments.bindNewWork({ adapterId: 'comfy', environmentId: first.id })).environmentId, first.id);
  await f.restart();
  assert.deepEqual((await f.request('/api/composer/works/image')).data.state, works);
  const native = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(native.jobs.find(job => job.id === 'saved-job').environmentId, 'retired-environment');
  assert.equal(await readFile(join(f.root, 'preserved-original-source', 'user-material.txt'), 'utf8'), 'Original external material must remain.');
});

test('removing the chosen registration preserves external files and requires a new explicit default', async t => {
  const f = await fixture(t), first = await f.register(f.source), second = await f.register(f.replacement);
  await f.app.executionEnvironments.selectDefault({ adapterId: 'comfy', environmentId: first.id });
  await f.app.comfy.environments.remove(first.id);
  await f.app.executionEnvironments.refresh();
  assert.equal(f.app.executionEnvironments.selection().environment.availability, 'missing');
  await assert.rejects(f.app.executionEnvironments.bindNewWork(), error => error.code === 'execution_environment_unavailable');
  assert.equal(await readFile(join(f.source, 'user-material.txt'), 'utf8'), 'Original external material must remain.');
  await f.app.executionEnvironments.selectDefault({ adapterId: 'comfy', environmentId: second.id });
  assert.equal((await f.app.executionEnvironments.bindNewWork()).environmentId, second.id);
});

test('real app lazy migration owner resolves interrupted migration groups after restart while unknown prompts remain protected', async t => {
  const f = await fixture(t), old = await f.register(f.source), next = await f.register(f.replacement);
  const review = await f.app.environmentMigration.review({ sourceEnvironmentId: old.id, targetEnvironmentId: next.id });
  const group = await f.app.executionEnvironments.acquireMany({ consumer: 'comfy-migration', kind: 'environment-mutation',
    environments: [old.id, next.id].map(environmentId => ({ adapterId: 'comfy', environmentId })) });
  // The receipt exists before the first filesystem or owner callback mutation.
  await group.leases[0].attachOwner({ kind: 'migration', id: review.id });
  // Leave the second lease pre-owner to cover a crash between attach commits.
  await f.restart();
  const recovered = await f.app.executionEnvironments.listOperations();
  for (const lease of group.leases) {
    const row = recovered.items.find(item => item.id === lease.id);
    assert.equal(row.phase, 'released'); assert.equal(row.outcome.status, 'interrupted'); assert.equal(row.outcome.source, 'owner');
  }
  const owned = await f.app.executionEnvironments.acquire({ adapterId: 'comfy', environmentId: old.id, consumer: 'image', kind: 'generation' });
  await owned.attachOwner({ kind: 'prompt', id: 'fixture-unconfirmed-prompt' });
  const unowned = await f.app.executionEnvironments.acquire({ adapterId: 'comfy', environmentId: old.id, consumer: 'image', kind: 'generation' });
  await f.restart();
  // Keep every native observation confined to this test; do not contact an
  // actual Comfy server or infer ownership from an empty external queue.
  const nativeCalls = [];
  f.app.comfy.execution.queue = async id => { nativeCalls.push(['queue', id]); return { items: [] }; };
  f.app.comfy.execution.history = async (id, promptId) => { nativeCalls.push(['history', id, promptId]); return []; };
  const remaining = await f.app.executionEnvironments.listOperations();
  for (const lease of [owned, unowned]) assert.equal(remaining.items.find(item => item.id === lease.id).phase, 'reconciliation-required');
  assert.deepEqual(nativeCalls.map(row => row[0]), ['queue', 'history']);
  assert.equal(f.app.executionEnvironments.busy({ adapterId: 'comfy', environmentId: old.id }), true);
  assert.equal(await readFile(join(f.source, 'user-material.txt'), 'utf8'), 'Original external material must remain.');
});
