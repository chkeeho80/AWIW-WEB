import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';

const environmentId = 'boundary-environment';
const conflict = error => [404, 409].includes(error.statusCode);
const deferred = () => {
  let release;
  const promise = new Promise(resolvePromise => { release = resolvePromise; });
  return { promise, release };
};

async function fixture(t, options = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-launcher-preset-boundary-'));
  const root = join(temp, 'ComfyUI'), dir = join(temp, 'state');
  const output = join(temp, 'private-output'), models = join(temp, 'private-models');
  const yaml = join(temp, 'private-model-paths.yaml');
  await Promise.all([root, dir, output, models].map(path => mkdir(path, { recursive: true })));
  await mkdir(join(root, 'comfy'));
  await writeFile(join(root, 'main.py'), '# No process may run this fixture.');
  await writeFile(join(root, 'comfy', 'cli_args.py'), [
    '--cpu', '--normalvram', '--highvram', '--disable-dynamic-vram', '--lowvram',
    '--novram', '--gpu-only', '--enable-manager', '--disable-manager-ui', '--enable-manager-legacy-ui',
    '--use-sage-attention', '--use-flash-attention', '--use-pytorch-cross-attention',
    '--use-split-cross-attention', '--use-quad-cross-attention', '--use-ck-attention',
    '--disable-smart-memory', '--output-directory', '--models-directory',
    '--extra-model-paths-config', '--preview-method',
  ].map(flag => `parser.add_argument(${JSON.stringify(flag)})`).join('\n'));
  await writeFile(yaml, 'models:\n  checkpoints: private\n');
  const envs = new Map([[environmentId, { id: environmentId, name: 'Boundary fixture', root,
    python: process.execPath, url: 'http://127.0.0.1:1/', token: 'private-connection-token',
    clientId: 'boundary-client', createdAt: '2026-10-02T00:00:00.000Z' }]]);
  if (options.seedPreferences) await writeFile(join(dir, 'runtime.json'), JSON.stringify({
    environments: { [environmentId]: options.seedPreferences }, runs: [],
  }));
  const services = [];
  const open = async () => {
    const service = await createComfyRuntime({ dir, getEnv: id => envs.get(id),
      spawnProcess() { assert.fail('Preset operations must never execute a process.'); }, ...options });
    services.push(service);
    return service;
  };
  const service = await open();
  t.after(async () => {
    await Promise.allSettled(services.map(item => item.close()));
    const child = relative(resolve(tmpdir()), resolve(temp));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child)
      && basename(temp).startsWith('awiw-launcher-preset-boundary-'));
    await rm(temp, { recursive: true, force: true });
  });
  const detail = (presetId = 'default', owner = service) => owner.operations.readLaunchPreset({ environmentId, presetId });
  const raw = (owner = service) => owner.operations.readLaunchOptions({ environmentId });
  const savedState = async () => JSON.parse(await readFile(join(dir, 'runtime.json'), 'utf8'));
  const legacySave = async (name = 'Existing private preset', config = {}, id) => {
    const saved = await service.operations.updateLaunchPreset({ environmentId, action: 'save', name,
      ...(id ? { id } : {}), config });
    return saved.selectedPresetId;
  };
  return { temp, root, dir, output, models, yaml, envs, service, open, detail, raw, savedState, legacySave };
}

test('named preset edits preserve private paths and arguments while rejecting injected settings', async t => {
  const f = await fixture(t);
  const config = { outputDirectory: f.output, modelsDirectory: f.models,
    extraModelPathsConfigs: [f.yaml], advancedArguments: '--preview-method auto' };
  const presetId = await f.legacySave('Private settings retained', config);
  const before = await f.detail(presetId);
  const preview = await f.service.operations.previewLaunchPreset({ environmentId, presetId,
    expectedRevision: before.revision, settings: { memory: 'cpu' } });
  for (const result of [before, preview]) {
    const serialized = JSON.stringify(result);
    for (const privateText of [f.temp, f.output, f.models, f.yaml, '--preview-method', 'private-connection-token'])
      assert.ok(!serialized.includes(privateText), `Private configuration leaked: ${privateText}`);
    assert.ok(Buffer.byteLength(serialized) <= 32_000, 'Preset responses must remain bounded.');
  }
  for (const settings of [
    { advancedArguments: '--cpu' }, { outputDirectory: f.output },
    { extraModelPathsConfigs: [f.yaml] }, { memory: 'cpu', unknown: true },
  ]) await assert.rejects(f.service.operations.previewLaunchPreset({ environmentId, presetId,
    expectedRevision: before.revision, settings }), { statusCode: 400 });
  await f.service.operations.saveLaunchPreset({ environmentId, mode: 'update', presetId,
    expectedRevision: before.revision, name: 'Only named settings changed', settings: { memory: 'cpu' } });
  const saved = (await f.raw()).presets.find(item => item.id === presetId).config;
  assert.equal(saved.memory, 'cpu');
  for (const [key, value] of Object.entries(config)) assert.deepEqual(saved[key], value);
});

test('awaited preview and save reject replaced or removed environment identity before persisting', async t => {
  const f = await fixture(t);
  const initial = await f.detail();
  const originalEnvironment = structuredClone(f.envs.get(environmentId));
  const before = await readFile(join(f.dir, 'runtime.json'), 'utf8');
  for (const kind of ['preview', 'create']) {
    const body = { environmentId, expectedRevision: initial.revision, settings: { memory: 'cpu' } };
    const pending = kind === 'preview'
      ? f.service.operations.previewLaunchPreset({ ...body, presetId: 'default' })
      : f.service.operations.saveLaunchPreset({ ...body, mode: 'create', basePresetId: 'default',
        requestId: randomUUID(), name: 'Must not save under replaced environment' });
    f.envs.set(environmentId, { ...originalEnvironment, url: 'http://127.0.0.1:2/' });
    await assert.rejects(pending, conflict);
    f.envs.set(environmentId, structuredClone(originalEnvironment));
  }
  const pending = f.service.operations.previewLaunchPreset({ environmentId, presetId: 'default',
    expectedRevision: initial.revision, settings: {} });
  f.envs.delete(environmentId);
  await assert.rejects(pending, conflict);
  f.envs.set(environmentId, originalEnvironment);
  assert.equal(await readFile(join(f.dir, 'runtime.json'), 'utf8'), before);
});

test('an exact preset read does not return stale identity after an awaited capability read', async t => {
  const f = await fixture(t), original = structuredClone(f.envs.get(environmentId));
  const pending = f.detail();
  f.envs.set(environmentId, { ...original, root: join(f.temp, 'replacement-root') });
  await assert.rejects(pending, conflict);
  f.envs.set(environmentId, original);
});

test('private connection identity changes during staged writes reject and restore committed preferences', async t => {
  for (const phase of ['write', 'rename']) await t.test(phase, async child => {
    let armed = false;
    const entered = deferred(), finish = deferred();
    const f = await fixture(child, { stateStoreFs: {
      async writeFile(...args) {
        if (phase === 'write' && armed) { armed = false; entered.release(); await finish.promise; }
        return writeFile(...args);
      },
      async rename(...args) {
        if (phase === 'rename' && armed) { armed = false; entered.release(); await finish.promise; }
        return rename(...args);
      },
    } });
    const before = await f.detail(), stateBefore = await f.savedState(), requestId = randomUUID();
    const original = structuredClone(f.envs.get(environmentId));
    armed = true;
    const pending = f.service.operations.saveLaunchPreset({ environmentId, mode: 'create', basePresetId: 'default',
      expectedRevision: before.revision, requestId, name: 'Rejected after identity change', settings: { memory: 'cpu' } });
    const rejected = assert.rejects(pending, conflict);
    await entered.promise;
    f.envs.set(environmentId, { ...original, token: 'replacement-credential' });
    finish.release();
    await rejected;
    f.envs.set(environmentId, original);
    assert.deepEqual(await f.savedState(), stateBefore);
    assert.deepEqual(await f.detail(), before);
    await assert.rejects(f.detail(requestId), { statusCode: 404 });
  });
});

test('an old revision cannot overwrite hidden configuration changed through the existing UI owner', async t => {
  const f = await fixture(t);
  const presetId = await f.legacySave('Before UI change', { advancedArguments: '--preview-method auto' });
  const before = await f.detail(presetId);
  await f.legacySave('After UI change', { advancedArguments: '--preview-method latent' }, presetId);
  await assert.rejects(f.service.operations.saveLaunchPreset({ environmentId, mode: 'update', presetId,
    expectedRevision: before.revision, name: 'Stale automation', settings: { memory: 'cpu' } }), { statusCode: 409 });
  const current = (await f.raw()).presets.find(item => item.id === presetId);
  assert.equal(current.name, 'After UI change');
  assert.equal(current.config.advancedArguments, '--preview-method latent');
});

test('a create requestId remains recoverable after restart and cannot create a second preset', async t => {
  const f = await fixture(t);
  const before = await f.detail(), requestId = randomUUID();
  const body = { environmentId, mode: 'create', basePresetId: 'default', expectedRevision: before.revision,
    requestId, name: 'Durable exact preset identity', settings: { memory: 'cpu' } };
  await f.service.operations.saveLaunchPreset(body);
  assert.equal((await f.detail(requestId)).presetId, requestId);
  assert.equal((await f.raw()).selectedPresetId, requestId);
  await f.service.close();
  const reopened = await f.open();
  assert.equal((await f.detail(requestId, reopened)).name, body.name);
  const repeated = await Promise.allSettled([reopened.operations.saveLaunchPreset(body),
    reopened.operations.saveLaunchPreset({ ...body, name: 'Conflicting request identity' })]);
  for (const result of repeated) if (result.status === 'rejected') assert.equal(result.reason.statusCode, 409);
  assert.equal(repeated[1].status, 'rejected', 'Conflicting request identity must not replace the saved record.');
  const rows = (await f.raw(reopened)).presets.filter(item => !item.builtin);
  assert.equal(rows.length, 1); assert.equal(rows[0].id, requestId); assert.equal(rows[0].name, body.name);
});

test('a failed durable create leaves memory, selection and request identity uncommitted', async t => {
  let failing = false, failedCommits = 0;
  const f = await fixture(t, { stateStoreFs: { writeFile, async rename(...args) {
    if (failing) { failedCommits++; throw Object.assign(new Error('Boundary disk full'), { code: 'ENOSPC' }); }
    return rename(...args);
  } } });
  const before = await f.detail(), stateBefore = await f.savedState(), requestId = randomUUID();
  const body = { environmentId, mode: 'create', basePresetId: 'default', expectedRevision: before.revision,
    requestId, name: 'Not committed', settings: { memory: 'cpu' } };
  failing = true;
  await assert.rejects(f.service.operations.saveLaunchPreset(body), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.message, 'Launcher preference rollback failed.');
    assert.equal(error.errors.length, 2);
    for (const cause of error.errors) {
      assert.equal(cause.code, 'ENOSPC');
      assert.match(cause.message, /disk full/);
    }
    return true;
  });
  assert.equal(failedCommits, 2, 'The candidate and recovery checkpoint failures must both be reported.');
  assert.deepEqual(await f.detail(), before);
  await assert.rejects(f.detail(requestId), { statusCode: 404 });
  assert.deepEqual(await f.savedState(), stateBefore);
  failing = false;
  await f.service.operations.saveLaunchPreset(body);
  assert.equal((await f.detail(requestId)).name, 'Not committed');
  assert.equal((await f.raw()).presets.filter(item => !item.builtin).length, 1);
  await f.service.close();
  const reopened = await f.open();
  assert.equal((await f.detail(requestId, reopened)).name, 'Not committed');
  assert.equal((await f.raw(reopened)).presets.filter(item => !item.builtin).length, 1);
});

test('a transient preset commit failure restores the checkpoint and reports the original cause', async t => {
  let failNextCommit = false, attempts = 0;
  const f = await fixture(t, { stateStoreFs: { writeFile, async rename(...args) {
    if (failNextCommit) {
      failNextCommit = false;
      attempts++;
      throw Object.assign(new Error('Transient disk full'), { code: 'ENOSPC' });
    }
    if (attempts) attempts++;
    return rename(...args);
  } } });
  const before = await f.detail(), stateBefore = await f.savedState(), requestId = randomUUID();
  failNextCommit = true;
  await assert.rejects(f.service.operations.saveLaunchPreset({ environmentId, mode: 'create', basePresetId: 'default',
    expectedRevision: before.revision, requestId, name: 'Rejected transient candidate', settings: { memory: 'cpu' } }),
  error => error.code === 'ENOSPC' && error.message === 'Transient disk full' && !(error instanceof AggregateError));
  assert.equal(attempts, 2, 'The last valid checkpoint must be saved after the failed candidate.');
  assert.deepEqual(await f.detail(), before);
  assert.deepEqual(await f.savedState(), stateBefore);
  await assert.rejects(f.detail(requestId), { statusCode: 404 });
  await f.service.close();
  const reopened = await f.open();
  assert.deepEqual(await f.detail('default', reopened), before);
  await assert.rejects(f.detail(requestId, reopened), { statusCode: 404 });
});

test('admitted preset writes share the browser lock and drain after abort before close completes', async t => {
  let blocking = false;
  const entered = deferred(), finish = deferred();
  const f = await fixture(t, { stateStoreFs: { rename, async writeFile(...args) {
    if (blocking) { entered.release(); await finish.promise; }
    return writeFile(...args);
  } } });
  const before = await f.detail(), requestId = randomUUID(), controller = new AbortController();
  const body = { environmentId, mode: 'create', basePresetId: 'default', expectedRevision: before.revision,
    requestId, name: 'Accepted despite client abort', settings: {} };
  blocking = true;
  const admitted = f.service.operations.saveLaunchPreset(body, { signal: controller.signal });
  await entered.promise;
  assert.equal(f.service.isActive(environmentId), true);
  await assert.rejects(f.service.operations.updateLaunchPreset({ environmentId, action: 'save',
    name: 'Browser cannot race admitted save', config: {} }), { statusCode: 409 });
  controller.abort();
  let closed = false;
  const closing = f.service.close().then(() => { closed = true; });
  await assert.rejects(f.service.operations.readLaunchPreset({ environmentId, presetId: 'default' }), { statusCode: 503 });
  await Promise.resolve(); assert.equal(closed, false);
  finish.release();
  await admitted; await closing;
  const persisted = await f.savedState();
  assert.equal(persisted.environments[environmentId].presets.at(-1).id, requestId);
  assert.equal(persisted.environments[environmentId].selectedPresetId, requestId);
});

test('malformed identifiers and accessor inputs are rejected without evaluating getters or changing state', async t => {
  const f = await fixture(t);
  const before = await f.detail();
  let getters = 0;
  const accessor = { environmentId, presetId: 'default' };
  Object.defineProperty(accessor, 'extra', { enumerable: true, get() { getters++; return 'side effect'; } });
  await assert.rejects(f.service.operations.readLaunchPreset(accessor), { statusCode: 400 });
  assert.equal(getters, 0);
  for (const presetId of ['', '../default', 'default\u0000', 'default\u200b', 'default/other', 'x'.repeat(201)])
    await assert.rejects(f.service.operations.readLaunchPreset({ environmentId, presetId }), { statusCode: 400 });
  for (const settings of [Object.create({ memory: 'cpu' }), { disableSmartMemory: 'false' },
    { memory: 'constructor' }, { attention: 'toString' }])
    await assert.rejects(f.service.operations.previewLaunchPreset({ environmentId, presetId: 'default',
      expectedRevision: before.revision, settings }), { statusCode: 400 });
  await assert.rejects(f.service.operations.readLaunchPreset({ environmentId: 'constructor', presetId: 'default' }), { statusCode: 404 });
  for (const name of ['Hidden\u200bname', 'Unpaired\ud800'])
    await assert.rejects(f.service.operations.saveLaunchPreset({ environmentId, mode: 'create', basePresetId: 'default',
      expectedRevision: before.revision, requestId: randomUUID(), name, settings: {} }), { statusCode: 400 });
  assert.deepEqual(await f.detail(), before);
});

test('a malformed retained setting cannot escape the bounded detail as arbitrary object data', async t => {
  const presetId = randomUUID();
  const f = await fixture(t, { seedPreferences: { selectedPresetId: presetId, defaultPresetId: 'default',
    presets: [{ id: presetId, name: 'Malformed old configuration', config: {
      memory: { privateContent: 'must not leave the bounded endpoint'.repeat(10_000) },
      manager: 'disabled', attention: 'automatic', disableSmartMemory: false,
    } }],
  } });
  await assert.rejects(f.detail(presetId), { statusCode: 502 });
});
