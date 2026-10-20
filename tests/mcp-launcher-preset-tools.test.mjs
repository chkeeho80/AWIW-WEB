import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, relative, isAbsolute, sep } from 'node:path';
import { createLauncherPresetTools } from '../mcp/launcher-preset-tools.mjs';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';
import { launchPresetDetail, launchPresetModes } from '../backend/comfy-launcher-preset-projections.mjs';

const environmentId = 'fixture-env', presetId = 'fixture-preset';
const requestId = '11111111-1111-4111-8111-111111111111', expectedRevision = 'a'.repeat(64), afterRevision = 'b'.repeat(64);
const secret = 'preset-private-fixture C:/private/python.exe token=fixture-secret';
const names = ['get', 'preview', 'save', 'select', 'default', 'delete'];
const target = { environmentId, presetId, expectedRevision };
const settings = { memory: 'normal_vram', manager: 'enabled', attention: 'pytorch', previewMethod: 'default', disableSmartMemory: true };
const inputs = { get: { environmentId, presetId }, preview: { ...target, settings },
  save: { environmentId, mode: 'create', basePresetId: presetId, expectedRevision, requestId, name: 'New preset', settings },
  select: target, default: target, delete: target };
const capabilities = () => ({ known: true, ...Object.fromEntries(Object.entries(launchPresetModes).map(([key, ids]) =>
  [key, ids.map(id => ({ id, available: true, missingCount: 0 }))])), disableSmartMemory: true, dependencyCheck: 'not-performed' });
const detail = patch => ({ environmentId, presetId, name: 'Fixture preset', builtin: false, selected: true, default: false,
  revision: expectedRevision, settings: { ...settings }, retained: { outputDirectory: true, modelsDirectory: true,
    extraModelPathsConfigCount: 2, advancedArguments: true }, capabilities: capabilities(), ...patch });
const preview = patch => detail({ valid: true, warnings: [
  'The installed command-line option is supported; availability of optional Python packages is checked by ComfyUI at startup.',
], warningsTruncated: false, ...patch });
const deletion = patch => ({ environmentId, presetId, revision: afterRevision, deleted: true,
  selectedPresetId: 'default', defaultPresetId: 'default', ...patch });
const find = (tools, suffix) => { const value = tools.find(tool => tool.name === 'awiw_runtime_preset_' + suffix); assert.ok(value, suffix); return value; };
const poisoned = value => Array.isArray(value) ? value.map(poisoned) : value && typeof value === 'object'
  ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poisoned(item)])), path: secret, command: [secret],
    token: secret, python: secret, config: { outputDirectory: secret }, source: secret, error: secret, raw: secret } : value;
const assertPublic = value => assert.doesNotMatch(JSON.stringify(value), /preset-private-fixture|fixture-secret|"(?:path|command|token|python|config|source|error|raw)":/);
const unsupported = error => error.statusCode === 502;

test('Launcher preset discovery and writes are separate from every existing MCP grant', () => {
  const http = { request() { throw Error('Discovery must not call HTTP.'); } };
  const defaultNames = ['awiw_runtime_preset_get', 'awiw_runtime_preset_preview'];
  assert.deepEqual(createLauncherPresetTools(http).map(tool => tool.name), defaultNames);
  for (const allowLauncherPresets of [false, 'true', 1, 0, null, {}, []])
    assert.deepEqual(createLauncherPresetTools(http, { allowLauncherPresets }).map(tool => tool.name), defaultNames);
  assert.deepEqual(createLauncherPresetTools(http, { allowRuntimeControl: true, allowSettingsWrite: true,
    allowExecution: true, allowComfyMaintenance: true }).map(tool => tool.name), defaultNames);
  const tools = createLauncherPresetTools(http, { allowLauncherPresets: true });
  assert.deepEqual(tools.map(tool => tool.name), names.map(name => 'awiw_runtime_preset_' + name));
  for (const suffix of names) {
    const tool = find(tools, suffix), readonly = ['get', 'preview'].includes(suffix);
    assert.deepEqual(tool.annotations, { readOnlyHint: readonly, destructiveHint: suffix === 'delete', idempotentHint: readonly, openWorldHint: false });
    assert.ok(tool.title); assert.ok(tool.description);
  }
  assert.match(find(tools, 'save').description, /also selects/);
  assert.match(find(tools, 'save').description, /Do not automatically repeat creation or change requestId/);
  assert.match(find(tools, 'default').description, /default and current selected choice/);
  assert.match(find(tools, 'preview').description, /preserved without exposing/);
});

test('Launcher preset schemas expose only five settings and exact revision-bound modes', () => {
  const tools = createLauncherPresetTools({}, { allowLauncherPresets: true });
  for (const suffix of names) {
    const schema = z.toJSONSchema(find(tools, suffix).inputSchema), variants = schema.oneOf ?? [schema];
    assert.ok(variants.every(item => item.type === 'object' && item.additionalProperties === false));
    assert.doesNotMatch(JSON.stringify(schema), /"(?:path|command|url|python|advancedArguments|outputDirectory|modelsDirectory|scope|method|headers)":/);
    for (const variant of variants.filter(item => item.properties.settings)) {
      assert.equal(variant.properties.settings.additionalProperties, false);
      assert.deepEqual(Object.keys(variant.properties.settings.properties), ['memory', 'manager', 'attention', 'previewMethod', 'disableSmartMemory']);
    }
  }
  const variants = z.toJSONSchema(find(tools, 'save').inputSchema).oneOf;
  assert.equal(variants.length, 2);
  assert.deepEqual(variants.map(item => item.properties.mode.const), ['create', 'update']);
  assert.ok(variants[0].required.includes('requestId'));
  assert.ok(!variants[1].properties.requestId);
});

test('Launcher preset routes, request bodies and signals match the shared owner', async () => {
  const base = `/api/comfy/environments/${environmentId}/launch-options/mcp/presets`, calls = [];
  const signal = new AbortController().signal;
  const tools = createLauncherPresetTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path.endsWith('/preview')) return preview();
    if (request.path.endsWith('/delete')) return deletion();
    if (request.path.endsWith('/save')) return detail({ presetId: request.body.mode === 'create' ? request.body.requestId : request.body.presetId,
      name: request.body.name.trim(), revision: afterRevision });
    return detail({ default: request.path.endsWith('/default') });
  } }, { allowLauncherPresets: true });
  for (const suffix of names) await find(tools, suffix).execute(inputs[suffix], { signal });
  const update = { ...target, mode: 'update', name: ' Renamed ', settings };
  await find(tools, 'save').execute(update, { signal });
  const withoutEnvironment = input => Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'environmentId'));
  assert.deepEqual(calls.map(item => item.request), [
    { path: base + '/' + presetId },
    ...['preview', 'save', 'select', 'default', 'delete'].map(suffix => ({ method: 'POST', path: base + '/' + suffix, body: withoutEnvironment(inputs[suffix]) })),
    { method: 'POST', path: base + '/save', body: withoutEnvironment(update) },
  ]);
  assert.ok(calls.every(item => item.signal === signal && !item.request.query && !item.request.headers));
});

test('invalid identifiers, revisions, modes and hidden configuration fail before HTTP', async () => {
  let calls = 0; const tools = createLauncherPresetTools({ async request() { calls++; return {}; } }, { allowLauncherPresets: true });
  for (const suffix of names) {
    for (const extra of [{ path: secret }, { command: secret }, { url: secret }, { python: secret }, { method: 'POST' }, { scope: true }])
      await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], ...extra }));
    for (const id of ['', '../env', 'env/other', 'env%2Fother', 'env\n', 'env\u200b', '\ud800', 'a'.repeat(201), undefined, null, 1])
      await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], environmentId: id }));
    const field = suffix === 'save' ? 'basePresetId' : 'presetId';
    for (const id of ['', '../preset', 'preset/other', 'preset\r\n', '\ud800', 'a'.repeat(201), undefined, null])
      await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], [field]: id }));
  }
  for (const suffix of names.filter(value => value !== 'get')) for (const revision of ['', 'A'.repeat(64), 'a'.repeat(63), expectedRevision + '\n', undefined, null])
    await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], expectedRevision: revision }));
  for (const suffix of ['preview', 'save']) for (const patch of [{ advancedArguments: '--cpu' }, { outputDirectory: secret }, { modelsDirectory: secret },
    { memory: 'lowvram' }, { manager: 'unknown' }, { attention: 'unknown' }, { previewMethod: 'unknown' }, { disableSmartMemory: 1 }, { disableSmartMemory: 'false' }, null, [], 'settings'])
    await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], settings: patch }));
  for (const requestId of ['', 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', 'not-uuid', inputs.save.requestId + '\n', undefined, null])
    await assert.rejects(find(tools, 'save').execute({ ...inputs.save, requestId }));
  for (const name of ['', '   ', 'Preset\n', 'Preset\u200b', '\ud800', 'a'.repeat(101), null])
    await assert.rejects(find(tools, 'save').execute({ ...inputs.save, name }));
  for (const mode of ['', 'delete', 'CREATE', undefined, null])
    await assert.rejects(find(tools, 'save').execute({ ...inputs.save, mode }));
  await assert.rejects(find(tools, 'save').execute({ ...inputs.save, presetId }));
  await assert.rejects(find(tools, 'save').execute({ mode: 'update', ...target, name: 'Update', settings: {}, requestId }));
  assert.equal(calls, 0);
  assert.equal(find(tools, 'preview').inputSchema.safeParse({ ...target, settings: {} }).success, true);
  assert.equal(find(tools, 'save').inputSchema.safeParse({ ...inputs.save, name: '🎼'.repeat(50) }).success, true);
});

test('preset projections retain only bounded safe settings, availability and configuration indicators', async () => {
  let response = poisoned(detail()); const tools = createLauncherPresetTools({ async request() { return response; } }, { allowLauncherPresets: true });
  const value = await find(tools, 'get').execute(inputs.get); assertPublic(value);
  assert.equal(value.retained.extraModelPathsConfigCount, 2);
  assert.deepEqual(value.settings, settings);
  assert.equal(value.capabilities.memory.length, 7);
  assert.equal(value.capabilities.dependencyCheck, 'not-performed');
  response = poisoned(preview()); assertPublic(await find(tools, 'preview').execute(inputs.preview));
  response = poisoned(detail({ presetId: requestId, name: inputs.save.name, revision: afterRevision }));
  assertPublic(await find(tools, 'save').execute(inputs.save));
  response = poisoned(deletion()); assertPublic(await find(tools, 'delete').execute(inputs.delete));
  response = detail({ name: '🎼'.repeat(50), retained: { outputDirectory: true, modelsDirectory: true,
    extraModelPathsConfigCount: 24, advancedArguments: true } });
  assert.ok(Buffer.byteLength(JSON.stringify(await find(tools, 'get').execute(inputs.get))) < 8192);
});

test('managed Sage capability projections distinguish supported flags from verified dependencies without leaking installation paths', async () => {
  const caps = capabilities();
  caps.dependencyCheck = 'sage-managed-receipt';
  caps.attention = caps.attention.map(row => row.id === 'sage' ? { ...row, available: false, flagSupported: true, dependencyReady: false } : row);
  caps.accelerators = { sage: { status: 'failed', revision: 'sage-test-v1', version: null, kernel: null, checkedAt: null,
    validation: null, reason: secret, path: secret } };
  let response = poisoned(detail({ capabilities: caps }));
  const tools = createLauncherPresetTools({ async request() { return response; } });
  const value = await find(tools, 'get').execute(inputs.get);
  assertPublic(value);
  assert.equal(value.capabilities.dependencyCheck, 'sage-managed-receipt');
  assert.deepEqual(value.capabilities.attention.find(row => row.id === 'sage'),
    { id: 'sage', available: false, missingCount: 0, flagSupported: true, dependencyReady: false });
  response.capabilities.attention.find(row => row.id === 'sage').available = true;
  await assert.rejects(find(tools, 'get').execute(inputs.get), unsupported);
});

test('inconsistent or poisoned preset receipts cannot silently broaden operation identity', async () => {
  let response; const tools = createLauncherPresetTools({ async request() { return response; } }, { allowLauncherPresets: true });
  const patches = [
    { environmentId: 'other' }, { presetId: 'other' }, { revision: 'x'.repeat(64) }, { revision: expectedRevision + '\n' },
    { name: 'a'.repeat(101) }, { name: 'bad\nname' }, { name: '\ud800' }, { builtin: true }, { selected: 'true' }, { default: null },
    { settings: { ...settings, memory: 'unknown' } }, { settings: { ...settings, disableSmartMemory: 1 } },
    { retained: { ...detail().retained, extraModelPathsConfigCount: 25 } },
    { retained: { ...detail().retained, advancedArguments: secret } },
    { capabilities: { ...capabilities(), dependencyCheck: 'verified' } },
    { capabilities: { ...capabilities(), memory: [] } },
    { capabilities: { ...capabilities(), memory: capabilities().memory.map((item, index) => index === 0 ? { ...item, id: 'other' } : item) } },
    { capabilities: { ...capabilities(), manager: capabilities().manager.map((item, index) => index === 0 ? { ...item, missingCount: 1 } : item) } },
    { capabilities: { ...capabilities(), attention: capabilities().attention.map((item, index) => index === 0 ? { ...item, available: false, missingCount: 3 } : item) } },
  ];
  for (const patch of patches) { response = detail(patch); await assert.rejects(find(tools, 'get').execute(inputs.get), unsupported); }
  for (const patch of [{ revision: afterRevision }, { valid: false }, { warnings: [secret] }, { warnings: Array(9).fill(preview().warnings[0]) },
    { warningsTruncated: true }, { settings: { ...settings, memory: 'cpu' } }]) {
    response = preview(patch); await assert.rejects(find(tools, 'preview').execute(inputs.preview), unsupported);
  }
  for (const patch of [{ presetId }, { name: 'Wrong name' }, { selected: false }, { settings: { ...settings, memory: 'cpu' } }]) {
    response = detail({ presetId: requestId, name: inputs.save.name, revision: afterRevision, ...patch });
    await assert.rejects(find(tools, 'save').execute(inputs.save), unsupported);
  }
  response = detail({ selected: false }); await assert.rejects(find(tools, 'select').execute(inputs.select), unsupported);
  response = detail({ default: false }); await assert.rejects(find(tools, 'default').execute(inputs.default), unsupported);
  for (const patch of [{ presetId: 'other' }, { deleted: false }, { selectedPresetId: presetId }, { defaultPresetId: presetId }, { revision: 'A'.repeat(64) }]) {
    response = deletion(patch); await assert.rejects(find(tools, 'delete').execute(inputs.delete), unsupported);
  }
});

test('production backend detail projection remains compatible without revealing retained private settings', () => {
  const environment = { id: environmentId, name: secret, url: 'http://127.0.0.1:8188/', root: secret, python: secret };
  const config = { ...settings, outputDirectory: secret, modelsDirectory: secret,
    extraModelPathsConfigs: [secret], advancedArguments: secret };
  const preset = { id: presetId, name: 'Fixture preset', config }, preferences = { presets: [preset], selectedPresetId: presetId, defaultPresetId: 'default' };
  const rawCapabilities = { known: true, ...Object.fromEntries(Object.entries(launchPresetModes).map(([key, ids]) =>
    [key, ids.map(id => ({ id, available: true, missing: [], flags: [secret] }))])), source: secret, error: secret,
    flags: ['--disable-smart-memory'] };
  const response = launchPresetDetail(environment, preferences, preset, rawCapabilities);
  const tools = createLauncherPresetTools({ async request() { return response; } });
  return find(tools, 'get').execute(inputs.get).then(value => {
    assertPublic(value); assert.equal(value.retained.extraModelPathsConfigCount, 1); assert.match(value.revision, /^[a-f0-9]{64}$/);
  });
});

test('real Launcher owner applies safe patches, preserves private configuration and recovers the durable created ID', async t => {
  const temporary = await mkdtemp(join(tmpdir(), 'awiw-mcp-preset-')), root = join(temporary, 'ComfyUI'), dir = join(temporary, 'awiw');
  await mkdir(join(root, 'comfy'), { recursive: true });
  await writeFile(join(root, 'main.py'), 'fixture');
  const flags = ['--listen', '--port', '--normalvram', '--highvram', '--cpu', '--lowvram', '--disable-dynamic-vram', '--novram', '--gpu-only',
    '--enable-manager', '--disable-manager-ui', '--enable-manager-legacy-ui', '--use-sage-attention', '--use-flash-attention',
    '--use-pytorch-cross-attention', '--use-split-cross-attention', '--use-quad-cross-attention', '--use-ck-attention',
    '--disable-smart-memory', '--output-directory', '--models-directory', '--extra-model-paths-config', '--preview-method'];
  await writeFile(join(root, 'comfy', 'cli_args.py'), flags.map(flag => `parser.add_argument("${flag}")`).join('\n'));
  const outputDirectory = join(temporary, 'output'), modelsDirectory = join(temporary, 'models'), yaml = join(temporary, 'models.yaml');
  await mkdir(outputDirectory); await mkdir(modelsDirectory); await writeFile(yaml, 'fixture:\n  base_path: .\n  checkpoints: models\n');
  const environment = { id: environmentId, name: 'Fixture', root, python: process.execPath, url: 'http://127.0.0.1:8188/' };
  let runtime = await createComfyRuntime({ dir, getEnv: id => id === environmentId ? environment : null });
  t.after(async () => {
    await runtime.close();
    const location = resolve(temporary), insideTemporary = relative(resolve(tmpdir()), location);
    assert.ok(insideTemporary && insideTemporary !== '..' && !insideTemporary.startsWith('..' + sep) && !isAbsolute(insideTemporary));
    await rm(location, { recursive: true, force: true });
  });
  const legacy = await runtime.handle({ method: 'POST', path: `/api/comfy/environments/${environmentId}/launch-options/presets`,
    body: { action: 'save', name: 'Private base', config: { memory: 'normal_vram', outputDirectory, modelsDirectory,
      extraModelPathsConfigs: [yaml], advancedArguments: '--preview-method auto' } } });
  const basePresetId = legacy.data.selectedPresetId;
  const http = { async request(request) { return (await runtime.handle({ method: 'GET', ...request, body: request.body ?? {}, query: new URLSearchParams() })).data; } };
  const tools = createLauncherPresetTools(http, { allowLauncherPresets: true });
  const get = presetId => find(tools, 'get').execute({ environmentId, presetId });
  const base = await get(basePresetId); assertPublic(base); assert.deepEqual(base.retained, {
    outputDirectory: true, modelsDirectory: true, extraModelPathsConfigCount: 1, advancedArguments: true });
  const proposed = await find(tools, 'preview').execute({ environmentId, presetId: basePresetId, expectedRevision: base.revision,
    settings: { memory: 'cpu' } });
  assert.equal(proposed.settings.memory, 'cpu'); assert.equal((await get(basePresetId)).settings.memory, 'normal_vram');
  const created = await find(tools, 'save').execute({ environmentId, mode: 'create', basePresetId, expectedRevision: base.revision,
    requestId, name: 'Created safely', settings: { memory: 'cpu' } });
  assert.equal(created.presetId, requestId); assert.equal(created.selected, true); assertPublic(created);
  const stored = JSON.parse(await readFile(join(dir, 'runtime.json'), 'utf8')).environments[environmentId].presets.find(item => item.id === requestId);
  assert.equal(stored.config.outputDirectory, outputDirectory); assert.equal(stored.config.modelsDirectory, modelsDirectory);
  assert.deepEqual(stored.config.extraModelPathsConfigs, [yaml]); assert.equal(stored.config.advancedArguments, '--preview-method auto');
  await runtime.close(); runtime = await createComfyRuntime({ dir, getEnv: id => id === environmentId ? environment : null });
  const recovered = await get(requestId); assert.equal(recovered.name, 'Created safely'); assert.equal(recovered.revision, created.revision);
  await assert.rejects(find(tools, 'save').execute({ ...target, mode: 'update', presetId: requestId,
    expectedRevision: base.revision, name: 'Stale edit', settings: {} }), error => error.statusCode === 409);
  const selected = await find(tools, 'select').execute({ environmentId, presetId: 'default', expectedRevision: recovered.revision });
  assert.equal(selected.builtin, true); assert.equal(selected.selected, true);
  const madeDefault = await find(tools, 'default').execute({ environmentId, presetId: requestId, expectedRevision: selected.revision });
  assert.equal(madeDefault.default, true); assert.equal(madeDefault.selected, true);
  const renamed = await find(tools, 'save').execute({ environmentId, mode: 'update', presetId: requestId,
    expectedRevision: madeDefault.revision, name: 'Renamed safely', settings: { memory: 'high_vram' } });
  assert.equal(renamed.settings.memory, 'high_vram');
  const deleted = await find(tools, 'delete').execute({ environmentId, presetId: requestId, expectedRevision: renamed.revision });
  assert.equal(deleted.deleted, true); assert.equal(deleted.defaultPresetId, 'default'); assert.equal(deleted.selectedPresetId, 'default');
  await assert.rejects(get(requestId), error => error.statusCode === 404);
});
