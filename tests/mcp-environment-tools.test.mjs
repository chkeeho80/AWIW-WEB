import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createEnvironmentTools } from '../mcp/environment-tools.mjs';
import { createComfyEnvironmentOperations } from '../backend/comfy-environment-operations.mjs';
import { createComfyEnvironmentMcpHttpHandler } from '../backend/comfy-environment-mcp-http.mjs';
import { inspectComfyInstallation } from '../backend/comfy-inspection.mjs';

const environmentId = 'fixture-environment', reviewId = '11111111-1111-4111-8111-111111111111';
const requestId = 'abcdef22-2222-4222-8222-222222222222', revision = 'a'.repeat(64), catalogRevision = 'b'.repeat(64);
const prefix = '/api/comfy/environment-management/mcp', secret = 'environment-private-value C:/private/python.exe token=fixture-secret';
const names = ['get', 'check', 'update', 'remove', 'setup_system', 'setup_inspect', 'setup_register'];
const localPath = join(tmpdir(), 'fixture-installation');
const target = { environmentId, expectedRevision: revision };
const create = { mode: 'create', reviewId, reviewDigest: revision, expectedCatalogRevision: catalogRevision,
  requestId, name: 'New environment', port: 8188 };
const inputs = { get: { environmentId }, check: target, update: { ...target, settings: { name: 'Renamed', port: 8189 } },
  remove: target, setup_system: {}, setup_inspect: { path: localPath, python: process.execPath }, setup_register: create };
const detail = patch => ({ environmentId, name: 'Fixture environment', revision, catalogRevision, local: true,
  hasRoot: true, hasPython: true, hasToken: false, connection: 'unchecked', checkedAt: null, hasError: false, websocket: false,
  createdAt: '2026-10-02T00:00:00.000Z', endpoint: { protocol: 'http', port: 8188 }, ...patch });
const inspection = patch => ({ reviewId, reviewDigest: revision, expiresAt: '2026-10-02T00:10:00.000Z', catalogRevision,
  installation: { installationType: 'manual', version: '0.5.0', hasPython: true, pythonSource: 'explicit', candidateCount: 1,
    customNodeCount: 2, customNodesTruncated: false, extraModelConfigCount: 1, scriptCount: 1,
    issueCodes: ['external-paths-not-resolved', 'launch-settings-not-imported'] }, ...patch });
const system = patch => ({ platform: 'win32', arch: 'x64', cpu: { name: 'Fixture CPU', cores: 16 }, memory: { totalBytes: 64 * 1024 ** 3 },
  gpus: [{ name: 'Fixture GPU', vendor: 'nvidia', vramBytes: 32 * 1024 ** 3, driverVersion: '590.0' }],
  storage: { totalBytes: 1024 ** 4, freeBytes: 512 * 1024 ** 3 }, issueCodes: [], ...patch });
const removed = patch => ({ environmentId, removed: true, catalogRevision, ...patch });
const find = (tools, suffix) => { const tool = tools.find(tool => tool.name === 'awiw_environment_' + suffix); assert.ok(tool, suffix); return tool; };
const poisoned = value => Array.isArray(value) ? value.map(poisoned) : value && typeof value === 'object'
  ? { ...Object.fromEntries(Object.entries(value).map(([key, row]) => [key, poisoned(row)])), path: secret, root: secret,
    python: secret, token: secret, scripts: [{ text: secret }], command: secret, config: { private: secret }, error: secret, raw: secret } : value;
const assertPublic = value => assert.doesNotMatch(JSON.stringify(value), /environment-private-value|fixture-secret|"(?:path|root|python|token|scripts|command|config|raw)":/);
const unsupported = error => error.statusCode === 502;

test('environment registration grant is independent and literal true; discovery performs no HTTP', () => {
  const http = { request() { assert.fail('Discovery cannot call HTTP.'); } };
  const defaults = ['awiw_environment_get'];
  assert.deepEqual(createEnvironmentTools(http).map(tool => tool.name), defaults);
  for (const allowComfyEnvironments of [false, 'true', 1, 0, null, {}, []])
    assert.deepEqual(createEnvironmentTools(http, { allowComfyEnvironments }).map(tool => tool.name), defaults);
  assert.deepEqual(createEnvironmentTools(http, { allowLauncherPresets: true, allowRuntimeControl: true,
    allowComfyMaintenance: true, allowConsoleExecution: true, allowSettingsWrite: true }).map(tool => tool.name), defaults);
  const tools = createEnvironmentTools(http, { allowComfyEnvironments: true });
  assert.deepEqual(tools.map(tool => tool.name), names.map(name => 'awiw_environment_' + name));
  for (const suffix of names) {
    const tool = find(tools, suffix), readonly = ['get', 'setup_system'].includes(suffix);
    assert.deepEqual(tool.annotations, { readOnlyHint: readonly, destructiveHint: suffix === 'remove', idempotentHint: readonly, openWorldHint: false });
  }
  assert.match(find(tools, 'setup_inspect').description, /never executed/);
  assert.match(find(tools, 'setup_system').description, /may execute nvidia-smi/);
  assert.match(find(tools, 'check').description, /still report disconnected/);
  assert.match(find(tools, 'setup_register').description, /do not automatically repeat creation or change requestId/);
});

test('environment schemas expose only exact named capabilities and discriminated registration modes', () => {
  const tools = createEnvironmentTools({}, { allowComfyEnvironments: true });
  for (const suffix of names) {
    const schema = z.toJSONSchema(find(tools, suffix).inputSchema), variants = schema.oneOf ?? [schema];
    assert.ok(variants.every(value => value.type === 'object' && value.additionalProperties === false));
    assert.doesNotMatch(JSON.stringify(schema), /"(?:url|token|command|root|script|config|method|headers|scope)":/);
  }
  const settings = z.toJSONSchema(find(tools, 'update').inputSchema).properties.settings;
  assert.equal(settings.additionalProperties, false); assert.deepEqual(Object.keys(settings.properties), ['name', 'port']);
  const modes = z.toJSONSchema(find(tools, 'setup_register').inputSchema).oneOf;
  assert.deepEqual(modes.map(value => value.properties.mode.const), ['create', 'update']);
  assert.ok(modes[0].required.includes('requestId')); assert.ok(!modes[0].properties.environmentId);
  assert.ok(modes[1].required.includes('environmentId')); assert.ok(modes[1].required.includes('expectedRevision'));
  assert.ok(!modes[1].properties.requestId);
});

test('all routes, request bodies and cancellation signals match the environment owner', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createEnvironmentTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path.endsWith('/system')) return system();
    if (request.path.endsWith('/inspect')) return inspection();
    if (request.path.endsWith('/register')) return detail({ environmentId: request.body.requestId ?? request.body.environmentId,
      name: request.body.name.trim(), endpoint: { protocol: 'http', port: request.body.port } });
    if (request.path.endsWith('/remove')) return removed();
    if (request.path.endsWith('/update')) return detail({ name: request.body.settings.name.trim(), endpoint: { protocol: 'http', port: request.body.settings.port } });
    return detail();
  } }, { allowComfyEnvironments: true });
  for (const suffix of names) assertPublic(await find(tools, suffix).execute(inputs[suffix], { signal }));
  const update = { mode: 'update', reviewId, reviewDigest: revision, expectedCatalogRevision: catalogRevision,
    ...target, name: ' Updated ', port: 8190 };
  await find(tools, 'setup_register').execute(update, { signal });
  assert.deepEqual(calls.map(value => value.request), [
    { path: prefix + '/' + environmentId },
    ...['check', 'update', 'remove'].map(suffix => ({ method: 'POST', path: prefix + '/' + environmentId + '/' + suffix,
      body: Object.fromEntries(Object.entries(inputs[suffix]).filter(([key]) => key !== 'environmentId')) })),
    { method: 'POST', path: prefix + '/system', body: {} },
    { method: 'POST', path: prefix + '/inspect', body: inputs.setup_inspect },
    { method: 'POST', path: prefix + '/register', body: create },
    { method: 'POST', path: prefix + '/register', body: update },
  ]);
  assert.ok(calls.every(value => value.signal === signal && !value.request.query && !value.request.headers));
});

test('malformed identities, private fields, paths and mixed registration modes fail before HTTP', async () => {
  let calls = 0;
  const tools = createEnvironmentTools({ async request() { calls++; return {}; } }, { allowComfyEnvironments: true });
  for (const suffix of names) for (const extra of [{ url: 'https://other.example' }, { token: secret }, { command: secret },
    { root: localPath }, { method: 'POST' }, { headers: {} }, { scope: true }])
    await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], ...extra }));
  for (const suffix of ['get', 'check', 'update', 'remove']) for (const id of ['', '../env', 'env/other', 'env%2Fother', 'env\n', 'env\u200b', '\ud800', 'a'.repeat(201), undefined, null, 1])
    await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], environmentId: id }));
  for (const suffix of ['check', 'update', 'remove']) for (const value of ['', 'A'.repeat(64), 'a'.repeat(63), revision + '\n', undefined, null])
    await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], expectedRevision: value }));
  for (const path of ['', 'relative/ComfyUI', '..', '\\server\share', '\\\\server\share', '//server/share', '\\\\?\\C:\\private',
    'C:relative', localPath + '\n', localPath + '\u200b', '\ud800', 'a'.repeat(32769), null])
    for (const field of ['path', 'python']) await assert.rejects(find(tools, 'setup_inspect').execute({ ...inputs.setup_inspect, [field]: path }));
  for (const settings of [{}, { name: '' }, { name: ' \t ' }, { name: 'Bad\u200b' }, { name: '\ud800' }, { name: 'a'.repeat(121) },
    { port: 0 }, { port: 65536 }, { port: 8.5 }, { port: '8188' }, { python: process.execPath }, null, [], 'settings'])
    await assert.rejects(find(tools, 'update').execute({ ...target, settings }));
  for (const field of ['reviewId', 'requestId']) for (const id of ['not-uuid', requestId.toUpperCase(), requestId + '\n', null, undefined])
    await assert.rejects(find(tools, 'setup_register').execute({ ...create, [field]: id }));
  for (const field of ['reviewDigest', 'expectedCatalogRevision']) for (const value of ['', 'A'.repeat(64), revision + '\n', null, undefined])
    await assert.rejects(find(tools, 'setup_register').execute({ ...create, [field]: value }));
  await assert.rejects(find(tools, 'setup_register').execute({ ...create, environmentId }));
  await assert.rejects(find(tools, 'setup_register').execute({ ...create, mode: 'update' }));
  await assert.rejects(find(tools, 'setup_system').execute({ path: localPath }));
  assert.equal(calls, 0);
});

test('bounded projections whitelist receipts and omit nested private fields from poisoned output', async () => {
  let response = poisoned(detail());
  const tools = createEnvironmentTools({ async request() { return response; } }, { allowComfyEnvironments: true });
  assert.deepEqual(await find(tools, 'get').execute(inputs.get), detail());
  response = poisoned(detail({ connection: 'disconnected', checkedAt: '2026-10-02T00:00:00Z', hasError: true }));
  const checked = await find(tools, 'check').execute(inputs.check); assertPublic(checked); assert.equal(checked.hasError, true);
  response = poisoned(removed()); assertPublic(await find(tools, 'remove').execute(inputs.remove));
  response = poisoned(inspection()); assert.deepEqual(await find(tools, 'setup_inspect').execute(inputs.setup_inspect), inspection());
  response = poisoned(system()); assert.deepEqual(await find(tools, 'setup_system').execute({}), system());
  response = system({ memory: { totalBytes: null }, gpus: [{ name: 'Unknown GPU', vendor: 'unknown', vramBytes: null, driverVersion: null }], storage: null,
    issueCodes: ['gpu-memory-unavailable'] });
  assert.deepEqual(await find(tools, 'setup_system').execute({}), response);
  response = detail({ name: '🎼'.repeat(60) }); assert.ok(Buffer.byteLength(JSON.stringify(await find(tools, 'get').execute(inputs.get))) <= 4096);
  response = system({ gpus: Array.from({ length: 16 }, () => ({ name: '🎼'.repeat(120), vendor: 'unknown', vramBytes: Number.MAX_SAFE_INTEGER,
    driverVersion: '🎼'.repeat(120) })) });
  assert.ok(Buffer.byteLength(JSON.stringify(await find(tools, 'setup_system').execute({}))) <= 65536);
});

test('poisoned or inconsistent receipts fail closed instead of broadening identity or exposing raw data', async () => {
  let response;
  const tools = createEnvironmentTools({ async request() { return response; } }, { allowComfyEnvironments: true });
  for (const patch of [{ environmentId: 'other' }, { revision: 'A'.repeat(64) }, { catalogRevision: 'short' }, { name: 'a'.repeat(121) },
    { name: 'Bad\n' }, { name: '\ud800' }, { local: 'true' }, { hasRoot: null }, { checkedAt: '2026-02-30T00:00:00.000Z' },
    { connection: 'ready' }, { hasError: secret }, { websocket: 1 }, { createdAt: 'a'.repeat(41) }, { endpoint: { protocol: 'ftp', port: 8188 } },
    { endpoint: { protocol: 'http', port: 0 } }]) {
    response = detail(patch); await assert.rejects(find(tools, 'get').execute(inputs.get), unsupported);
  }
  response = detail({ revision: catalogRevision }); await assert.rejects(find(tools, 'check').execute(inputs.check), unsupported);
  for (const patch of [{ environmentId }, { name: 'Wrong' }, { local: false }, { hasPython: false }, { hasToken: true },
    { endpoint: { protocol: 'https', port: 8188 } }, { endpoint: { protocol: 'http', port: 8190 } }]) {
    response = detail({ environmentId: requestId, name: create.name, ...patch });
    await assert.rejects(find(tools, 'setup_register').execute(create), unsupported);
  }
  for (const patch of [{ reviewId: 'unknown' }, { expiresAt: 'tomorrow' }, { installation: { ...inspection().installation, scriptCount: 9 } },
    { installation: { ...inspection().installation, customNodeCount: 513 } }, { installation: { ...inspection().installation, candidateCount: 17 } },
    { installation: { ...inspection().installation, extraModelConfigCount: 3 } }, { installation: { ...inspection().installation, pythonSource: secret } },
    { installation: { ...inspection().installation, issueCodes: [secret] } }, { installation: { ...inspection().installation, issueCodes: Array(25).fill('file-unreadable') } }]) {
    response = inspection(patch); await assert.rejects(find(tools, 'setup_inspect').execute(inputs.setup_inspect), unsupported);
  }
  for (const patch of [{ platform: secret }, { arch: 'a'.repeat(41) }, { cpu: { name: 'CPU', cores: 65537 } },
    { memory: { totalBytes: Infinity } }, { gpus: Array(17).fill(system().gpus[0]) },
    { gpus: [{ ...system().gpus[0], name: 'a'.repeat(241) }] }, { gpus: [{ ...system().gpus[0], vendor: secret }] },
    { gpus: [{ ...system().gpus[0], vramBytes: -1 }] }, { gpus: [{ ...system().gpus[0], driverVersion: 'a'.repeat(241) }] },
    { storage: { totalBytes: 1, freeBytes: 2 } }, { issueCodes: [secret] }]) {
    response = system(patch); await assert.rejects(find(tools, 'setup_system').execute({}), unsupported);
  }
  for (const patch of [{ environmentId: 'other' }, { removed: false }, { catalogRevision: 'A'.repeat(64) }]) {
    response = removed(patch); await assert.rejects(find(tools, 'remove').execute(inputs.remove), unsupported);
  }
});

test('real environment owner preserves manual configuration, enforces CAS and recovers the caller UUID after restart', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-environment-'))), root = join(base, 'ComfyUI'), file = join(base, 'environments.json');
  await mkdir(root); await writeFile(join(root, 'main.py'), '# fixture; never execute\n');
  await writeFile(join(root, 'run.bat'), '@echo off\necho private-script-text\n');
  let state = { environments: [] }, owner;
  const live = new Map();
  const open = () => createComfyEnvironmentOperations({ getState: () => state,
    save: async next => writeFile(file, JSON.stringify(next)), live,
    publicEnvironment: item => ({ ...item, ...(live.get(item.id) ?? {}) }),
    setupInstallationInspector: inspectComfyInstallation, setupSystemInspector: async () => assert.fail('No system probe expected'),
    checkEnvironment: async item => live.set(item.id, { connection: 'disconnected', checkedAt: '2026-10-02T00:00:00.000Z', error: secret, websocket: false }) });
  owner = open();
  t.after(async () => { await owner.close(); const child = relative(await realpath(tmpdir()), await realpath(base));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true }); });
  const http = { async request(request) {
    const handle = createComfyEnvironmentMcpHttpHandler({ operations: owner.environments });
    return (await handle({ method: 'GET', ...request, query: new URLSearchParams() })).data;
  } };
  const tools = createEnvironmentTools(http, { allowComfyEnvironments: true });
  const review = await find(tools, 'setup_inspect').execute({ path: root, python: process.execPath }); assertPublic(review);
  const accepted = await find(tools, 'setup_register').execute({ ...create, reviewId: review.reviewId, reviewDigest: review.reviewDigest,
    expectedCatalogRevision: review.catalogRevision });
  assert.equal(accepted.environmentId, requestId); assert.equal(accepted.local, true);
  const stored = JSON.parse(await readFile(file, 'utf8')).environments[0];
  assert.equal(stored.root, await realpath(root)); assert.equal(stored.python, await realpath(process.execPath));
  await owner.close(); state = JSON.parse(await readFile(file, 'utf8')); owner = open();
  const restored = await find(tools, 'get').execute({ environmentId: requestId }); assert.deepEqual(restored, accepted);
  state.environments[0].token = 'private-retained-token'; state.environments[0].customManualField = { source: secret };
  const before = await find(tools, 'get').execute({ environmentId: requestId }); assert.equal(before.hasToken, true);
  const updated = await find(tools, 'update').execute({ environmentId: requestId, expectedRevision: before.revision, settings: { name: 'Updated only' } });
  assert.equal(updated.name, 'Updated only'); assert.equal(state.environments[0].token, 'private-retained-token');
  assert.equal(state.environments[0].root, stored.root); assert.equal(state.environments[0].python, stored.python);
  assert.deepEqual(state.environments[0].customManualField, { source: secret });
  await assert.rejects(find(tools, 'remove').execute({ environmentId: requestId, expectedRevision: before.revision }), { statusCode: 409 });
  const checked = await find(tools, 'check').execute({ environmentId: requestId, expectedRevision: updated.revision });
  assert.equal(checked.connection, 'disconnected'); assert.equal(checked.hasError, true); assert.equal(checked.revision, updated.revision); assertPublic(checked);
  const result = await find(tools, 'remove').execute({ environmentId: requestId, expectedRevision: checked.revision });
  assert.equal(result.removed, true); assert.equal(state.environments.length, 0);
  assert.match(await readFile(join(root, 'main.py'), 'utf8'), /fixture/);
});
