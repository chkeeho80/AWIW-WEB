import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createComfyEnvironmentOperations } from '../backend/comfy-environment-operations.mjs';
import { createComfyEnvironmentMcpHttpHandler } from '../backend/comfy-environment-mcp-http.mjs';
import { inspectComfyInstallation } from '../backend/comfy-inspection.mjs';
import { MCP_SCOPE_FLAGS } from '../mcp/scopes.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const environmentId = 'existing-environment', privateValue = 'environment-protocol-private-value';
const prefix = '/api/comfy/environment-management/mcp';

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-environment-protocol-')));
  const original = join(base, 'original'), root = join(base, 'ComfyUI'), file = join(base, 'catalog.json');
  await mkdir(original); await mkdir(root);
  for (const path of [original, root]) await writeFile(join(path, 'main.py'), '# temporary inspection only; never execute\n');
  await writeFile(join(root, 'run.bat'), '@echo off\necho private-launch-script\n');
  let state = { environments: [{ id: environmentId, clientId: 'private-client-id', name: 'Existing environment',
    root: original, python: process.execPath, token: privateValue, url: 'http://127.0.0.1:8188/',
    createdAt: '2026-10-02T00:00:00.000Z', customManualField: { path: base, value: privateValue } }],
    workflows: [{ id: 'saved-workflow', name: 'Saved workflow' }], jobs: [] };
  await writeFile(file, JSON.stringify(state));
  const live = new Map(), requests = [], checks = [];
  let service, dropRegister = false;
  const open = () => createComfyEnvironmentOperations({ getState: () => state,
    save: async candidate => writeFile(file, JSON.stringify(candidate)), live,
    publicEnvironment: item => ({ ...item, ...(live.get(item.id) ?? {}) }),
    setupInstallationInspector: inspectComfyInstallation,
    setupSystemInspector: async () => ({ platform: 'win32', arch: 'x64', cpu: { name: 'Fixture CPU', cores: 16 },
      memory: { totalBytes: 64 * 1024 ** 3 }, gpus: [{ name: 'Fixture GPU', vendor: 'nvidia', vramBytes: 32 * 1024 ** 3, driverVersion: '590.0' }],
      storage: { path: base, totalBytes: 1024 ** 4, freeBytes: 512 * 1024 ** 3 }, issues: [{ code: 'gpu-memory-unavailable', message: privateValue }],
      recommendation: { script: privateValue } }),
    checkEnvironment: async item => { checks.push(structuredClone(item)); live.set(item.id, {
      connection: 'connected', checkedAt: '2026-10-02T00:00:01.000Z', websocket: true, system: { private: privateValue },
    }); } });
  service = open();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'); let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ method: req.method, path: url.pathname, body });
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json', ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(value)); };
    try {
      const handle = createComfyEnvironmentMcpHttpHandler({ operations: service.environments });
      const reply = await handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (!reply) return send({ error: privateValue }, 404);
      if (dropRegister && url.pathname === prefix + '/register') { dropRegister = false; res.destroy(); return; }
      send({ ...reply.data, path: base, token: privateValue, scripts: [{ text: privateValue }] }, reply.status ?? 200);
    } catch (error) { send({ error: { message: privateValue, path: base, token: privateValue } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), await realpath(base));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true });
  });
  return { root, base, requests, checks, url: `http://127.0.0.1:${server.address().port}`,
    dropNextRegister() { dropRegister = true; }, async restart() { await service.close(); state = JSON.parse(await readFile(file, 'utf8')); live.clear(); service = open(); },
    async stored() { return JSON.parse(await readFile(file, 'utf8')); } };
}

function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /environment-protocol-private-value|private-launch-script|private-client-id|"(?:path|root|python|token|scripts|command|config|raw)":/); }
function assertError(reply, status) { assert.equal(reply.isError, true); assert.equal(reply.structuredContent.error.status, status); assertPublic(reply); }
async function connect(t, url, mode = 'legacy', flags = ['--allow-comfy-environments']) {
  const client = new Client({ name: 'awiw-environment-protocol-test', version: '1' }, { versionNegotiation: { mode } });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, ...flags], cwd, stderr: 'pipe' });
  transport.stderr.on('data', () => {}); t.after(() => client.close()); await client.connect(transport);
  const call = (suffix, args = {}) => client.callTool({ name: 'awiw_environment_' + suffix, arguments: args });
  const data = async (suffix, args = {}) => { const reply = await call(suffix, args); assert.notEqual(reply.isError, true, JSON.stringify(reply)); assertPublic(reply); return reply.structuredContent.data; };
  return { client, call, data };
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) test(`official ${era} SDK manages real environment owner without private path or process leakage`, async t => {
  const f = await fixture(t), { client, call, data } = await connect(t, f.url, mode);
  assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
  assert.equal((await client.listTools()).tools.length, 87); assert.equal(f.requests.length, 0);
  const initial = await data('get', { environmentId }); assert.equal(initial.hasToken, true); assert.equal(initial.connection, 'unchecked');
  const hardware = await data('setup_system'); assert.equal(hardware.gpus[0].vramBytes, 32 * 1024 ** 3);
  assert.deepEqual(hardware.issueCodes, ['gpu-memory-unavailable']);
  const review = await data('setup_inspect', { path: f.root, python: process.execPath });
  assert.equal(review.installation.hasPython, true); assert.equal(review.installation.scriptCount, 1);
  assert.ok(review.installation.issueCodes.includes('launch-settings-not-imported'));
  const requestId = randomUUID(), registration = { mode: 'create', reviewId: review.reviewId, reviewDigest: review.reviewDigest,
    expectedCatalogRevision: review.catalogRevision, requestId, name: 'Registered fixture', port: 8190 };
  const created = await data('setup_register', registration); assert.equal(created.environmentId, requestId); assert.equal(created.local, true);
  const checked = await data('check', { environmentId: requestId, expectedRevision: created.revision });
  assert.equal(checked.connection, 'connected'); assert.equal(checked.websocket, true); assert.equal(checked.revision, created.revision);
  assert.equal(f.checks.length, 1); assert.equal(f.checks[0].id, requestId);
  const updated = await data('update', { environmentId: requestId, expectedRevision: checked.revision, settings: { name: 'Changed name', port: 8191 } });
  assert.equal(updated.name, 'Changed name'); assert.equal(updated.endpoint.port, 8191);
  assertError(await call('remove', { environmentId: requestId, expectedRevision: created.revision }), 409);
  const reinspection = await data('setup_inspect', { path: f.root, python: process.execPath });
  const reregistered = await data('setup_register', { mode: 'update', reviewId: reinspection.reviewId, reviewDigest: reinspection.reviewDigest,
    expectedCatalogRevision: reinspection.catalogRevision, environmentId: requestId, expectedRevision: updated.revision, name: 'Reinspected fixture', port: 8192 });
  assert.equal(reregistered.environmentId, requestId); assert.equal(reregistered.endpoint.port, 8192);
  const original = await data('get', { environmentId });
  await data('update', { environmentId, expectedRevision: original.revision, settings: { name: 'Preserved manual values' } });
  const persisted = await f.stored(), manual = persisted.environments.find(row => row.id === environmentId);
  assert.equal(manual.token, privateValue); assert.deepEqual(manual.customManualField, { path: f.base, value: privateValue });
  assert.equal(manual.clientId, 'private-client-id'); assert.equal(manual.python, process.execPath);
  assert.deepEqual(persisted.workflows, [{ id: 'saved-workflow', name: 'Saved workflow' }]); assert.deepEqual(persisted.jobs, []);
  await f.restart(); const restored = await data('get', { environmentId: requestId }); assert.equal(restored.name, 'Reinspected fixture');
  const removed = await data('remove', { environmentId: requestId, expectedRevision: restored.revision }); assert.equal(removed.removed, true);
  assertError(await call('get', { environmentId: requestId }), 404);
  assert.match(await readFile(join(f.root, 'main.py'), 'utf8'), /temporary inspection only/);
});

test('official SDK scope discovery keeps environment configuration independent from every process and maintenance grant', async t => {
  const f = await fixture(t), defaults = await connect(t, f.url, 'legacy', []);
  const first = (await defaults.client.listTools()).tools.map(tool => tool.name);
  assert.equal(first.length, 81); assert.ok(first.includes('awiw_environment_get'));
  assert.equal(first.includes('awiw_environment_setup_register'), false);
  const unrelated = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS).filter(flag => flag !== '--allow-comfy-environments'));
  assert.equal((await unrelated.client.listTools()).tools.some(tool => tool.name === 'awiw_environment_check'), false);
  const all = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS)); assert.equal((await all.client.listTools()).tools.length, 155);
  assert.equal(f.requests.length, 0); assert.equal(f.checks.length, 0);
});

test('lost setup-create reply recovers its original caller UUID after restart without a duplicate registration', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const review = await data('setup_inspect', { path: f.root, python: process.execPath }), requestId = randomUUID();
  const input = { mode: 'create', reviewId: review.reviewId, reviewDigest: review.reviewDigest,
    expectedCatalogRevision: review.catalogRevision, requestId, name: 'Recoverable environment', port: 8190 };
  f.dropNextRegister(); const lost = await call('setup_register', input); assert.equal(lost.isError, true); assertPublic(lost);
  assert.match(lost.structuredContent.error.message, /original requestId/);
  assert.equal(f.requests.filter(row => row.path === prefix + '/register').length, 1);
  await f.restart(); const accepted = await data('get', { environmentId: requestId }); assert.equal(accepted.name, input.name);
  assertError(await call('setup_register', input), 409);
  const rows = (await f.stored()).environments; assert.equal(rows.length, 2); assert.equal(rows.filter(row => row.id === requestId).length, 1);
});

test('official SDK rejects paths outside inspection, invalid revisions and mixed setup modes before HTTP', async t => {
  const f = await fixture(t), { call } = await connect(t, f.url), revision = 'a'.repeat(64);
  const create = { mode: 'create', reviewId: randomUUID(), reviewDigest: revision, expectedCatalogRevision: revision,
    requestId: randomUUID(), name: 'Name', port: 8188 };
  const invalid = [
    ['get', { environmentId: '../other' }], ['check', { environmentId, expectedRevision: revision.toUpperCase() }],
    ['update', { environmentId, expectedRevision: revision, settings: { python: process.execPath } }],
    ['remove', { environmentId, expectedRevision: revision, root: f.root }], ['setup_system', { path: f.root }],
    ['setup_inspect', { path: '\\\\server\\share' }], ['setup_inspect', { path: f.root, command: privateValue }],
    ['setup_register', { ...create, environmentId }], ['setup_register', { ...create, mode: 'update' }],
    ['setup_register', { ...create, url: 'https://other.example' }], ['setup_register', { ...create, token: privateValue }],
  ];
  for (const [suffix, args] of invalid) { const reply = await call(suffix, args); assert.equal(reply.isError, true); assertPublic(reply); }
  assert.equal(f.requests.length, 0); assert.equal(f.checks.length, 0);
});
