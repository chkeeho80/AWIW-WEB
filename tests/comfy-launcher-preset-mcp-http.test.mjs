import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';

const requestId = '11111111-1111-4111-8111-111111111111';
const flags = ['--cpu', '--normalvram', '--highvram', '--disable-dynamic-vram', '--lowvram', '--novram', '--gpu-only',
  '--enable-manager', '--disable-manager-ui', '--enable-manager-legacy-ui', '--use-sage-attention', '--use-flash-attention',
  '--use-pytorch-cross-attention', '--use-split-cross-attention', '--use-quad-cross-attention', '--use-ck-attention',
  '--disable-smart-memory', '--output-directory', '--models-directory', '--extra-model-paths-config', '--preview-method'];

async function fixture(t, options = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-launch-preset-')), root = join(temp, 'ComfyUI'), dir = join(temp, 'state');
  const output = join(temp, 'private-output'), models = join(temp, 'private-models'), yaml = join(temp, 'private.yaml');
  await mkdir(join(root, 'comfy'), { recursive: true });
  await mkdir(output); await mkdir(models); await mkdir(dir);
  await writeFile(join(root, 'main.py'), '# never executed');
  await writeFile(join(root, 'comfy', 'cli_args.py'), flags.map(flag => `parser.add_argument(${JSON.stringify(flag)})`).join('\n'));
  await writeFile(yaml, 'private: data\n');
  const environments = new Map([['env', { id: 'env', name: 'Fixture', root, python: process.execPath, url: 'http://127.0.0.1:1/', kind: 'local' }]]);
  const config = { memory: 'cpu', manager: 'disabled', attention: 'automatic', disableSmartMemory: false,
    outputDirectory: output, modelsDirectory: models, extraModelPathsConfigs: [yaml], advancedArguments: '--preview-method auto' };
  await writeFile(join(dir, 'runtime.json'), JSON.stringify({ environments: { env: { selectedPresetId: 'saved', defaultPresetId: 'saved',
    presets: [{ id: 'saved', name: 'Stored fixture', config, updatedAt: '2026-10-02T00:00:00Z' }] } }, runs: [] }));
  let service;
  async function reopen() {
    if (service) await service.close();
    service = await createComfyRuntime({ dir, getEnv: id => environments.get(id), spawnProcess() { assert.fail('Preset tests cannot spawn a process.'); }, ...options });
    return service;
  }
  await reopen();
  t.after(async () => {
    await service.close();
    const path = relative(tmpdir(), temp);
    assert.ok(path && !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep));
    await rm(temp, { recursive: true, force: true });
  });
  const call = (target, body, extras = {}) => service.handle({ method: body === undefined ? 'GET' : 'POST',
    path: `/api/comfy/environments/env/launch-options/mcp/presets/${target}`, body, ...extras }).then(value => value?.data);
  return { temp, root, dir, environments, config, call, reopen, get service() { return service; } };
}

test('named preset detail and preview share owner validation without exposing retained execution data', async t => {
  const f = await fixture(t), detail = await f.call('saved');
  assert.deepEqual(detail, await f.service.operations.readLaunchPreset({ environmentId: 'env', presetId: 'saved' }));
  assert.deepEqual(detail.settings, { memory: 'cpu', manager: 'disabled', attention: 'automatic', previewMethod: 'default', disableSmartMemory: false });
  assert.deepEqual(detail.retained, { outputDirectory: true, modelsDirectory: true, extraModelPathsConfigCount: 1, advancedArguments: true });
  assert.match(detail.revision, /^[a-f0-9]{64}$/);
  assert.equal(detail.capabilities.memory.length, 7); assert.equal(detail.capabilities.manager.length, 4);
  assert.equal(detail.capabilities.attention.length, 7); assert.equal(detail.capabilities.dependencyCheck, 'not-performed');
  const preview = await f.call('preview', { presetId: 'saved', expectedRevision: detail.revision, settings: { memory: 'high_vram', manager: 'enabled' } });
  assert.equal(preview.valid, true); assert.equal(preview.settings.memory, 'high_vram');
  assert.equal(preview.revision, detail.revision); assert.equal(preview.warnings.length, 1);
  assert.doesNotMatch(JSON.stringify([detail, preview]), /private-output|private-models|private\.yaml|main\.py|preview-method|"command"|"python"|"root"/);
  assert.deepEqual((await f.service.operations.readLaunchOptions({ environmentId: 'env' })).config, f.config);
  await assert.rejects(f.call('preview', { presetId: 'saved', expectedRevision: detail.revision, settings: { memory: 'cpu', attention: 'sage' } }), { statusCode: 400 });
});

test('create ID is durable lookup target; update preserves private settings and original selection rules', async t => {
  const f = await fixture(t), before = await f.call('saved');
  const created = await f.call('save', { mode: 'create', basePresetId: 'saved', expectedRevision: before.revision, requestId,
    name: 'Copied', settings: { memory: 'normal_vram' } });
  assert.equal(created.presetId, requestId); assert.equal(created.selected, true); assert.equal(created.default, false);
  assert.notEqual(created.revision, before.revision);
  const raw = (await f.service.operations.readLaunchOptions({ environmentId: 'env' })).presets.find(item => item.id === requestId);
  assert.deepEqual(raw.config, { ...f.config, previewMethod: 'default', memory: 'normal_vram' });
  await f.reopen();
  const recovered = await f.call(requestId);
  assert.deepEqual(recovered, created);
  await assert.rejects(f.call('save', { mode: 'create', basePresetId: 'saved', expectedRevision: recovered.revision, requestId,
    name: 'Conflicting duplicate', settings: {} }), { statusCode: 409 });
  const updated = await f.call('save', { mode: 'update', presetId: requestId, expectedRevision: recovered.revision,
    name: 'Renamed', settings: { disableSmartMemory: true } });
  assert.equal(updated.name, 'Renamed'); assert.equal(updated.settings.disableSmartMemory, true);
  const madeDefault = await f.call('default', { presetId: requestId, expectedRevision: updated.revision });
  assert.equal(madeDefault.selected, true); assert.equal(madeDefault.default, true);
  const selected = await f.call('select', { presetId: 'saved', expectedRevision: madeDefault.revision });
  assert.equal(selected.selected, true); assert.equal(selected.default, false);
  const deleted = await f.call('delete', { presetId: requestId, expectedRevision: selected.revision });
  assert.deepEqual(deleted, { environmentId: 'env', presetId: requestId, deleted: true, selectedPresetId: 'saved', defaultPresetId: 'default', revision: deleted.revision });
  await assert.rejects(f.call(requestId), { statusCode: 404 });
  const original = await f.call('default');
  assert.equal(original.builtin, true);
  await assert.rejects(f.call('delete', { presetId: 'default', expectedRevision: original.revision }), { statusCode: 400 });
});

test('UI hidden-setting edits and environment replacement invalidate named-setting revisions', async t => {
  const f = await fixture(t), before = await f.call('saved');
  await f.service.operations.updateLaunchPreset({ environmentId: 'env', action: 'save', id: 'saved', name: 'Stored fixture',
    config: { ...f.config, advancedArguments: '--preview-method none' } });
  await assert.rejects(f.call('save', { mode: 'update', presetId: 'saved', expectedRevision: before.revision, name: 'Stale', settings: {} }), { statusCode: 409 });
  const fresh = await f.call('saved');
  f.environments.get('env').kind = 'replaced';
  await assert.rejects(f.call('select', { presetId: 'saved', expectedRevision: fresh.revision }), { statusCode: 409 });
  assert.equal((await f.call('saved')).name, 'Stored fixture');
});

test('strict HTTP and direct requests reject unknown fields, commands, paths and method/query ambiguity', async t => {
  const f = await fixture(t), before = await f.call('saved');
  const preview = { presetId: 'saved', expectedRevision: before.revision, settings: {} };
  for (const extra of [{ command: 'private' }, { path: 'private' }, { config: {} }, { environmentId: 'other' }])
    await assert.rejects(f.call('preview', { ...preview, ...extra }), { statusCode: 400 });
  for (const settings of [{ advancedArguments: '--cpu' }, { outputDirectory: f.temp }, { disableSmartMemory: 1 }, { memory: 'unknown' }])
    await assert.rejects(f.call('preview', { ...preview, settings }), { statusCode: 400 });
  for (const query of [new URLSearchParams('view=summary'), { view: 'summary' }, [], 'unsupported'])
    await assert.rejects(f.call('saved', undefined, { query }), { statusCode: 400 });
  await assert.rejects(f.call('saved', {}, { method: 'DELETE' }), { statusCode: 405 });
  await assert.rejects(f.call('saved', { injected: true }, { method: 'GET' }), /route/);
  await assert.rejects(f.service.operations.readLaunchPreset({ environmentId: 'env', presetId: 'saved', view: 'summary' }), { statusCode: 400 });
  for (const presetId of ['../saved', 'saved/extra', 'saved\0', '💥'])
    await assert.rejects(f.service.operations.readLaunchPreset({ environmentId: 'env', presetId }), { statusCode: 400 });
});

test('failed preset commit preserves memory and disk and never publishes request ID', async t => {
  let rejectWrites = false, failedCommits = 0;
  const f = await fixture(t, { stateStoreFs: { writeFile, async rename(...args) {
    if (rejectWrites) { failedCommits++; throw Object.assign(new Error('fixture disk full'), { code: 'ENOSPC' }); }
    return rename(...args);
  } } });
  const before = await f.call('saved'), raw = await readFile(join(f.dir, 'runtime.json'), 'utf8');
  rejectWrites = true;
  await assert.rejects(f.call('save', { mode: 'create', basePresetId: 'saved', expectedRevision: before.revision, requestId,
    name: 'Never committed', settings: {} }), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.message, 'Launcher preference rollback failed.');
    assert.equal(error.errors.length, 2);
    for (const cause of error.errors) {
      assert.equal(cause.code, 'ENOSPC');
      assert.match(cause.message, /disk full/);
    }
    return true;
  });
  assert.equal(failedCommits, 2, 'Persistent disk failure also prevents the recovery checkpoint.');
  assert.deepEqual(await f.call('saved'), before);
  assert.equal(await readFile(join(f.dir, 'runtime.json'), 'utf8'), raw);
  await assert.rejects(f.call(requestId), { statusCode: 404 });
  rejectWrites = false;
  await f.service.operations.updateLaunchPreset({ environmentId: 'env', action: 'select', id: 'saved' });
  await f.reopen();
  assert.deepEqual(await f.call('saved'), before);
  await assert.rejects(f.call(requestId), { statusCode: 404 });
});

test('preset changes leave the already owned runtime configuration and child untouched', async t => {
  let child, spawns = 0;
  const f = await fixture(t, { probeIntervalMs: 3600000, startupTimeoutMs: 3600000, spawnProcess() {
    spawns++;
    child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.pid = undefined; child.exitCode = null; child.signalCode = null;
    child.kill = () => assert.fail('Preset configuration changes must not terminate the owned child.');
    return child;
  } });
  try {
    const launched = await f.service.operations.startRuntime({ environmentId: 'env', presetId: 'saved', view: 'summary' });
    const original = (await f.service.operations.readRuntime({ environmentId: 'env' })).runtime;
    const before = await f.call('saved');
    const changed = await f.call('save', { mode: 'update', presetId: 'saved', expectedRevision: before.revision,
      name: 'For future launches', settings: { memory: 'high_vram' } });
    const copied = await f.call('save', { mode: 'create', basePresetId: 'saved', expectedRevision: changed.revision,
      requestId, name: 'Next configuration', settings: {} });
    const selected = await f.call('select', { presetId: 'saved', expectedRevision: copied.revision });
    const nextDefault = await f.call('default', { presetId: requestId, expectedRevision: selected.revision });
    await f.call('delete', { presetId: 'saved', expectedRevision: nextDefault.revision });
    const active = (await f.service.operations.readRuntime({ environmentId: 'env' })).runtime;
    assert.equal(active.id, launched.runtime.id); assert.equal(active.owned, true); assert.equal(spawns, 1);
    assert.deepEqual(active.config, original.config); assert.deepEqual(active.command, original.command);
    assert.equal(active.presetId, 'saved'); assert.equal(active.presetName, 'Stored fixture');
    assert.equal(active.state, original.state); assert.equal(active.stopRequested, undefined);
    assert.equal(child.exitCode, null); assert.equal(child.listenerCount('close'), 1);
  } finally {
    if (child) { child.stdout.end(); child.stderr.end(); child.exitCode = 0; child.emit('close', 0, ''); }
  }
});
