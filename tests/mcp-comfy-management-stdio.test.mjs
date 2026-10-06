import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const names = ['comfy_management_read', 'comfy_management_jobs_list', 'comfy_management_job_get',
  'comfy_management_job_log_read', 'comfy_registry_search', 'comfy_registry_package_get'];
const secret = 'management-protocol-private-secret';
const env = 'fixture', jobId = 'job_44';
const allFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control',
  '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads', '--allow-curate-write',
  '--allow-studio-write', '--allow-studio-submit', '--allow-updates-refresh', '--allow-source-sync'];

// Real shared management owner and HTTP projection; provider engines use
// deterministic fixtures. No user installation or Comfy process is changed.
async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-management-'))), root = join(base, 'ComfyUI');
  await mkdir(root);
  const statePath = join(base, 'management.json');
  const jobs = Array.from({ length: 45 }, (_, i) => ({ id: `job_${i}`, environmentId: env,
    kind: 'nodes-update', name: 'Installed nodes', status: i === 44 ? 'failed' : 'complete',
    startedAt: '2026-10-02T00:00:00.000Z', finishedAt: '2026-10-02T00:00:01.000Z',
    target: root, commands: [[process.execPath, '--token', secret]], output: `a😀\nauthorization: Bearer ${secret}\n${root}\n`,
    error: i === 44 ? `token=${secret}` : undefined }));
  await writeFile(statePath, JSON.stringify({ jobs, sessions: [], commands: [] }));
  const before = await readFile(statePath), requests = [], engines = [], activity = { value: {} };
  const core = { id: 'core', name: 'ComfyUI', version: '0.6.0', git: true, head: 'a'.repeat(40),
    branch: 'main', changes: [], path: root, remote: `https://name:${secret}@private.invalid/core` };
  const installed = { id: 'Fixture', name: 'Fixture', version: '1.0.0', versionSource: 'manifest',
    git: false, path: root, disabled: false, linked: false, sourceKind: 'local',
    capabilities: { canEnable: false, canDisable: true, canRemove: true, canUpdate: false } };
  const service = await createComfyManagement({ dir: base, log() {}, saveEnvironments: async () => assert.fail('No environment saves'),
    getEnv: id => { if (![env, 'other'].includes(id)) throw Object.assign(new Error(secret), { statusCode: 404 });
      return { id, root, name: 'Fixture', python: process.execPath, url: 'http://127.0.0.1:1/' }; },
    getEnvironmentActivity: () => activity.value,
    createOperations: () => ({
      async inventory() { engines.push('inventory'); return { core, nodes: [installed], root, customNodesPath: root,
        components: [{ name: 'torch', version: '2.9.0', status: 'installed', updateMode: 'preserved-runtime', path: root }],
        check: { checkedAt: '2026-10-01T00:00:00.000Z', rows: [{ id: 'core', name: 'ComfyUI', installed: '0.6.0',
          latestVersion: '0.7.0', availability: 'available', reasonCode: 'update_available', state: 'available', canReview: true }] } }; },
      async search(query) { engines.push('search'); return { nodes: [{ id: 'fixture-node', name: query,
        description: 'Registry description', repository: `https://${secret}@private.invalid`, status: 'active',
        latest_version: { version: '1.0.0', downloadUrl: `https://private.invalid?token=${secret}` } }], total: 1 }; },
      async registry(id, version) { engines.push('registry'); const node = { id, name: 'Fixture Registry', description: 'Plain source data', status: 'active', repository: root };
        return version ? { node, version: { version, status: 'active', downloadUrl: root }, includedNodes: [{ name: 'FixtureNode' }], includedNodesUnavailable: false }
          : { node, versions: [{ version: '1.0.0', status: 'active', downloadUrl: root }] }; },
      check: () => assert.fail('Read tools cannot check remote updates'),
      review: () => assert.fail('Read tools cannot review an install'),
      execute: () => assert.fail('Read tools cannot execute a mutation'),
    }),
  });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'); requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams) });
    const send = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json', ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(data)); };
    try { const response = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams });
      if (!response) return send({ error: secret }, 404); send(response.data, response.status ?? 200);
    } catch (error) { send({ error: { message: secret, path: root } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), base); assert.ok(child && child !== '..' && !child.startsWith('..') && !isAbsolute(child));
    await rm(base, { recursive: true, force: true }); });
  return { service, requests, engines, activity, statePath, before, url: `http://127.0.0.1:${server.address().port}` };
}
async function connect(t, url, mode = 'legacy', flags = []) {
  const client = new Client({ name: 'awiw-management-protocol-fixture', version: '1' }, { versionNegotiation: { mode } }), errors = [];
  client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; }); t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}) => client.callTool({ name: `awiw_${name}`, arguments: args });
  const data = async (name, args = {}) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /management-protocol-private-secret|private\.invalid|"(?:root|path|python|commands|target|output|remote|repository|downloadUrl|error)":/); }
function assertError(value, status) { assert.equal(value.isError, true); assert.equal(value.structuredContent.error.status, status); assert.doesNotMatch(JSON.stringify(value), /management-protocol-private-secret/); }

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) test(`official ${era} SDK reads shared Comfy inventory, cached checks, jobs and Registry`, { timeout: 25000 }, async t => {
  const f = await fixture(t), { client, data, errors, stderr } = await connect(t, f.url, mode);
  assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
  const tools = (await client.listTools()).tools; assert.equal(tools.length, 81);
  for (const name of names) { const tool = tools.find(item => item.name === `awiw_${name}`); assert.ok(tool); assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, true); }
  assert.equal(f.requests.length, 0); assert.equal(f.engines.length, 0);
  const inventory = await data('comfy_management_read', { environmentId: env }); assertPublic(inventory);
  assert.equal(inventory.core.version, '0.6.0'); assert.equal(inventory.nodes[0].version, '1.0.0');
  assert.equal(inventory.core.update.availability, 'available'); assert.equal(inventory.core.update.latestVersion, '0.7.0');
  const jobs = await data('comfy_management_jobs_list', { environmentId: env }); assertPublic(jobs);
  assert.equal(jobs.retainedLimit, 40); assert.equal(jobs.jobs.length, 40);
  assert.equal((await data('comfy_management_jobs_list', { environmentId: env, status: 'failed' })).jobs.length, 1);
  const detail = await data('comfy_management_job_get', { environmentId: env, jobId }); assertPublic(detail); assert.equal(detail.job.status, 'failed');
  f.activity.value = { runtime: { state: 'running', owned: true, pid: 123 } };
  const running = await data('comfy_management_read', { environmentId: env }); assert.equal(running.operation.canApply, false); assertPublic(running);
  f.activity.value = { runtime: { state: 'failed', owned: false } };
  const failed = await data('comfy_management_read', { environmentId: env }); assert.equal(failed.operation.runtime.state, 'failed'); assert.equal(failed.operation.canApply, true);
  const search = await data('comfy_registry_search', { environmentId: env, query: 'Fixture' }); assert.equal(search.nodes[0].id, 'fixture-node'); assertPublic(search);
  const pack = await data('comfy_registry_package_get', { environmentId: env, packageId: 'fixture-node' }); assert.equal(pack.package.id, 'fixture-node'); assertPublic(pack);
  const version = await data('comfy_registry_package_get', { environmentId: env, packageId: 'fixture-node', version: '1.0.0' }); assert.equal(version.selectedVersion.version, '1.0.0'); assertPublic(version);
  assert.ok(f.requests.every(request => request.method === 'GET')); assert.ok(!f.engines.includes('check'));
  assert.deepEqual(await readFile(f.statePath), f.before); assert.deepEqual(errors, []); assert.doesNotMatch(stderr(), /management-protocol-private-secret/);
});

test('explicit log pages pin sanitized output, preserve Unicode and cannot read another environment or evicted job', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url);
  const first = await data('comfy_management_job_log_read', { environmentId: env, jobId, limit: 2 });
  assert.equal(first.text, 'a😀'); assert.match(first.revision, /^[a-f0-9]{64}$/);
  let text = first.text, offset = first.nextOffset;
  while (offset !== null) { const page = await data('comfy_management_job_log_read', { environmentId: env, jobId, offset, limit: 16000, revision: first.revision }); text += page.text; offset = page.nextOffset; }
  assert.match(text, /\[redacted\]/); assert.doesNotMatch(text, /management-protocol-private-secret/);
  assertError(await call('comfy_management_job_log_read', { environmentId: env, jobId, revision: 'b'.repeat(64) }), 409);
  assertError(await call('comfy_management_job_get', { environmentId: 'other', jobId }), 404);
  assertError(await call('comfy_management_job_get', { environmentId: env, jobId: 'job_0' }), 404);
  assertError(await call('comfy_management_read', { environmentId: 'missing' }), 404);
});

test('all existing scopes keep maintenance commands absent and strict inputs fail before HTTP', { timeout: 25000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, 'legacy', allFlags);
  const tools = (await client.listTools()).tools; assert.equal(tools.length, 130);
  for (const name of ['comfy_management_apply', 'comfy_management_update_check', 'comfy_registry_install', 'comfy_console_execute']) {
    assert.equal(tools.some(tool => tool.name === `awiw_${name}`), false);
  }
  for (const [name, args] of [
    ['comfy_management_read', { environmentId: env, path: 'C:/private' }],
    ['comfy_management_jobs_list', { environmentId: env, status: 'invented' }],
    ['comfy_management_job_get', { environmentId: env, jobId: '../escape' }],
    ['comfy_management_job_log_read', { environmentId: env, jobId, offset: 1 }],
    ['comfy_registry_search', { environmentId: env, query: 'a' }],
    ['comfy_registry_package_get', { environmentId: env, packageId: '../escape' }],
    ['comfy_registry_package_get', { environmentId: env, packageId: 'fixture-node', version: 'latest' }],
  ]) { const before = f.requests.length; await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|schema|argument|validation/i)); assert.equal(f.requests.length, before); }
});
