import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const environmentId = 'fixture', nodeId = 'fixture-node', secret = 'maintenance-protocol-private-secret';
const flags = ['--allow-comfy-update-check', '--allow-comfy-maintenance'];
const allFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control',
  '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads', '--allow-curate-write',
  '--allow-studio-write', '--allow-studio-submit', '--allow-updates-refresh', '--allow-source-sync', ...flags, '--allow-launcher-presets', '--allow-comfy-environments', '--allow-comfy-node-pack', '--allow-console-records', '--allow-comfy-diagnostics', '--allow-studio-refresh', '--allow-curate-queries'];

// Actual shared owner, atomic jobs store and node-directory changes. Only
// remote update providers are fixtures; no user's Comfy installation is used.
async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-maintenance-'))), root = join(base, 'ComfyUI');
  const nodes = join(root, 'custom_nodes'), activity = { value: {} }, calls = [], requests = [];
  await mkdir(join(nodes, nodeId), { recursive: true });
  await writeFile(join(root, 'main.py'), '# temporary Comfy installation\n');
  await writeFile(join(nodes, nodeId, '__init__.py'), '# retained source\n');
  const statePath = join(base, 'management.json');
  let cached = null, service, dropApplyReply = false;
  const options = { dir: base, log() {}, saveEnvironments: async () => assert.fail('No environment edits'),
    getEnv: id => { if (![environmentId, 'other'].includes(id)) throw Object.assign(new Error(secret), { statusCode: 404 });
      return { id, root, name: 'Temporary Comfy', python: process.execPath, url: 'http://127.0.0.1:1/' }; },
    getEnvironmentActivity: () => activity.value,
    createOperations: () => ({
      async inventory() { calls.push('inventory'); return { root, customNodesPath: nodes,
        core: { id: 'core', name: 'ComfyUI', git: false, version: '0.6.0', path: root },
        nodes: (await readdir(nodes)).map(id => ({ id, name: id, git: false, version: '1.0.0', path: join(nodes, id),
          sourceKind: 'local', disabled: id.endsWith('.disabled'), capabilities: { canDisable: !id.endsWith('.disabled'), canEnable: id.endsWith('.disabled'), canRemove: true } })),
        components: [], check: cached }; },
      async check() { calls.push('check'); cached = { checkedAt: new Date().toISOString(), rows: [
        { id: 'core', state: 'excluded', availability: 'unsupported', reasonCode: 'not_git', installed: '0.6.0' },
        { id: nodeId, state: 'failed', availability: 'check_failed', reasonCode: 'check_failed', error: secret },
      ] }; return cached; },
      review: () => assert.fail('Lifecycle changes do not use an update provider'),
      execute: () => assert.fail('Lifecycle changes use the real filesystem owner'),
    }),
  };
  service = await createComfyManagement(options);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    requests.push({ method: req.method, path: url.pathname, body });
    const send = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json', ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(data)); };
    try {
      const response = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (dropApplyReply && url.pathname.endsWith('/mcp/apply')) { dropApplyReply = false; res.destroy(); return; }
      if (!response) return send({ error: secret }, 404);
      send(response.data, response.status ?? 200);
    } catch (error) { send({ error: { message: secret, path: root } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), base); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(base, { recursive: true, force: true }); });
  return { get service() { return service; }, nodes, root, calls, requests, activity, statePath,
    dropNextApplyReply() { dropApplyReply = true; },
    async restart() { await service.close(); service = await createComfyManagement(options); },
    url: `http://127.0.0.1:${server.address().port}` };
}
async function connect(t, url, mode = 'legacy', selectedFlags = flags) {
  const client = new Client({ name: 'awiw-maintenance-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...selectedFlags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; }); t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}) => client.callTool({ name: `awiw_comfy_management_${name}`, arguments: { environmentId, ...args } });
  const data = async (name, args = {}) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); assertPublic(result); return result.structuredContent.data; };
  async function finished(planId) {
    const end = Date.now() + 5000;
    while (Date.now() < end) { const receipt = await data('review_get', { planId });
      if (!['queued', 'running'].includes(receipt.job?.status)) return receipt;
      await new Promise(resolve => setTimeout(resolve, 10)); }
    assert.fail('Temporary maintenance job did not finish');
  }
  return { client, call, data, finished, stderr: () => stderr };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /maintenance-protocol-private-secret|"(?:root|path|python|commands|target|output|remote|repository|downloadUrl)":/); }
function assertError(value, status) { assert.equal(value.isError, true); assert.equal(value.structuredContent.error.status, status); assertPublic(value); }
const applyInput = review => ({ planId: review.planId, reviewDigest: review.reviewDigest });

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) test(`official ${era} SDK checks, applies real node changes and recovers persisted receipts`, { timeout: 25000 }, async t => {
  const f = await fixture(t), { client, data, finished, stderr } = await connect(t, f.url, mode);
  assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
  assert.equal((await client.listTools()).tools.length, 85); assert.equal(f.requests.length, 0);
  const checked = await data('update_check'); assert.equal(checked.rowCount, 2); assert.equal(checked.stateCounts.failed, 1); assert.equal(checked.hasErrors, true);
  const review = await data('review', { kind: 'node-disable', nodeId });
  assert.equal(review.kind, 'node-disable'); assert.equal(review.targets[0].id, nodeId); assert.equal(review.reviewComplete, true);
  const accepted = await data('apply', applyInput(review)); assert.equal(accepted.replayed, false);
  assert.equal((await finished(review.planId)).job.status, 'complete');
  assert.equal((await stat(join(f.nodes, nodeId + '.disabled'))).isDirectory(), true);
  const replay = await data('apply', applyInput(review)); assert.equal(replay.replayed, true); assert.equal(replay.job.id, accepted.job.id);
  await f.restart();
  assert.equal((await data('review_get', { planId: review.planId })).job.id, accepted.job.id);
  assert.equal((await data('apply', applyInput(review))).job.id, accepted.job.id);
  const enabled = await data('review', { kind: 'node-enable', nodeId: nodeId + '.disabled' });
  await data('apply', applyInput(enabled)); assert.equal((await finished(enabled.planId)).job.status, 'complete');
  const removal = await data('review', { kind: 'node-remove', nodeId });
  const removed = await data('apply', applyInput(removal)); assert.equal((await finished(removal.planId)).job.status, 'complete');
  assert.equal(await stat(join(f.nodes, nodeId)).catch(() => null), null);
  const restore = await data('review', { kind: 'node-restore', jobId: removed.job.id });
  await data('apply', applyInput(restore)); assert.equal((await finished(restore.planId)).job.status, 'complete');
  assert.equal(await readFile(join(f.nodes, nodeId, '__init__.py'), 'utf8'), '# retained source\n');
  assert.equal(JSON.parse(await readFile(f.statePath, 'utf8')).jobs.length, 4);
  assert.doesNotMatch(stderr(), /maintenance-protocol-private-secret/);
});

test('default and all scopes preserve independent discovery and invalid inputs never reach HTTP', { timeout: 25000 }, async t => {
  const f = await fixture(t), defaults = await connect(t, f.url, 'legacy', []);
  const tools = (await defaults.client.listTools()).tools; assert.equal(tools.length, 81);
  assert.equal(tools.find(tool => tool.name === 'awiw_comfy_management_review_get').annotations.readOnlyHint, true);
  assert.equal(tools.some(tool => tool.name === 'awiw_comfy_management_apply'), false);
  const all = await connect(t, f.url, 'legacy', allFlags); assert.equal((await all.client.listTools()).tools.length, 155);
  for (const [name, args] of [
    ['review', { kind: 'node-git-install', repository: 'https://github.com/a/b' }],
    ['review', { kind: 'nodes-update', nodeIds: [nodeId, nodeId] }],
    ['review', { kind: 'node-disable', nodeId: '../escape' }],
    ['review', { kind: 'node-registry-install', packageId: nodeId, version: 'latest' }],
    ['apply', { planId: randomUUID(), reviewDigest: 'a'.repeat(64), command: 'pip install arbitrary' }],
    ['apply', { planId: randomUUID() + '\n', reviewDigest: 'a'.repeat(64) }],
    ['update_check', { force: true }], ['job_cancel', { jobId: '../escape' }],
  ]) { const before = f.requests.length; await all.call(name, args).then(value => assert.equal(value.isError, true), error => assert.match(error.message, /invalid|schema|argument|validation/i)); assert.equal(f.requests.length, before); }
});

test('legacy review, wrong digest, wrong environment and active runtime cannot authorize installation changes', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const legacy = await f.service.operations.reviewAction(environmentId, { kind: 'node-disable', name: nodeId });
  assertError(await call('apply', { planId: legacy.id, reviewDigest: 'a'.repeat(64) }), 409);
  assertError(await call('review_get', { planId: legacy.id }), 404);
  const review = await data('review', { kind: 'node-disable', nodeId });
  assertError(await call('apply', { ...applyInput(review), reviewDigest: 'a'.repeat(64) }), 409);
  assertError(await call('apply', { ...applyInput(review), environmentId: 'other' }), 409);
  f.activity.value = { runtime: { state: 'running', owned: true } };
  assertError(await call('apply', applyInput(review)), 409);
  assert.equal((await stat(join(f.nodes, nodeId))).isDirectory(), true);
  assert.equal(await stat(f.statePath).catch(() => null), null);
});

test('lost apply reply recovers the original durable job without a second mutation', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, finished } = await connect(t, f.url);
  const review = await data('review', { kind: 'node-disable', nodeId });
  f.dropNextApplyReply();
  const lost = await call('apply', applyInput(review)); assert.equal(lost.isError, true);
  assert.match(lost.structuredContent.error.message, /same planId|same retained/);
  const receipt = await finished(review.planId); assert.equal(receipt.job.status, 'complete');
  const replay = await data('apply', applyInput(review)); assert.equal(replay.replayed, true); assert.equal(replay.job.id, receipt.job.id);
  assert.equal(JSON.parse(await readFile(f.statePath, 'utf8')).jobs.length, 1);
});
