import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { comfyManagementJobLogSummary, comfyManagementOperationSummary } from '../backend/comfy-management-mcp-projections.mjs';

const secret = 'management-fixture-private';
const date = '2026-10-02T00:00:00.000Z';
test('browser managed-stop readiness keeps the existing bounded MCP runtime prerequisite', () => {
  for (const [kind, code] of [
    ['runtime','runtime_unowned'],['runtime','runtime_transition'],['runtime','runtime_changed'],
    ['runtime','update_readiness_unavailable'],['generation','generation_busy'],
  ]) {
    const source={runtime:{state:'running',owned:true},blocker:{kind,code,message:secret},canReview:true,canApply:false,canStopForUpdate:false};
    assert.deepEqual(comfyManagementOperationSummary(source),{runtime:{state:'running',owned:true},blocker:{kind:'runtime',code:'runtime_running'},canReview:true,canApply:false});
    assert.equal(source.blocker.code,code,'projection must not rewrite browser readiness');
  }
  for (const blocker of [{kind:'runtime',code:'unknown_update_reason'}, {kind:'generation',code:'unknown_generation_reason'}, {kind:'management',code:'generation_busy'}])
    assert.throws(()=>comfyManagementOperationSummary({runtime:{state:'running',owned:true},blocker}),{statusCode:502});
});
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

function job(index, environmentId = 'first') {
  return { id: `job_${index}`, environmentId, kind: index === 44 ? 'console' : 'core-update',
    name: `python C:\\private\\${secret}.py --token ${secret}`, status: index === 43 ? 'failed' : 'complete',
    startedAt: date, finishedAt: date, canCancel: false, output: `token=${secret}\nC:\\private\\explicit-log.txt\n`,
    commands: [['python', secret]], target: `C:\\private\\${secret}`, error: index === 43 ? secret : '',
    backup: secret, sourceRecovery: [{ path: secret }], recovery: 'retained' };
}

async function fixture(t, options = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-management-summary-'));
  const dir = join(temp, 'state'), root = join(temp, 'ComfyUI');
  await mkdir(dir);
  await mkdir(join(root, 'custom_nodes', 'registry-node'), { recursive: true });
  await mkdir(join(root, 'custom_nodes', '.disabled', 'disabled-node'), { recursive: true });
  await mkdir(join(root, 'venv', 'Lib', 'site-packages', 'torch-2.5.0+cu124.dist-info'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# Never execute this isolated fixture.');
  await writeFile(join(root, 'comfyui_version.py'), '__version__ = "1.0.0"');
  await writeFile(join(root, 'custom_nodes', 'worker.py'), 'raise RuntimeError("must not execute")');
  await writeFile(join(root, 'custom_nodes', 'registry-node', '__init__.py'), 'raise RuntimeError("must not import")');
  await writeFile(join(root, 'custom_nodes', 'registry-node', '.awiw-registry.json'), JSON.stringify({ nodeId: 'fixture-node', version: '1.2.3', token: secret }));
  const statePath = join(dir, 'management.json');
  await writeFile(statePath, JSON.stringify({ jobs: [...Array.from({ length: 45 }, (_, index) => job(index)), job('foreign', 'second')] }));
  const environments = new Map(['first', 'second', 'empty'].map(id => [id, { id,
    root: id === 'empty' ? '' : root, python: join(root, 'venv', 'Scripts', 'python.exe'), url: 'http://127.0.0.1:1/' }]));
  const calls = { provider: [], activity: [], inventory: 0, mutations: 0 };
  const state = { runtime: 'stopped', hook: null,
    search: { nodes: [{ id: 'fixture-node', name: 'Fixture Node', description: 'A public description.',
      publisher: { id: 'fixture-publisher', name: 'Publisher', token: secret }, repository: `https://user:${secret}@private.invalid/repo`, token: secret }], total: 1 },
    node: { id: 'fixture-node', name: 'Fixture Node', description: 'A public description.', publisher: 'publisher', downloadUrl: secret },
    versions: [{ version: '1.2.3', status: 'NodeVersionStatusActive', deprecated: false, changelog: 'A public change.',
      dependencies: [`https://private.invalid/?token=${secret}`], downloadUrl: secret }],
    included: [{ name: 'FixtureClass', display_name: 'Fixture Display', path: secret, raw: { token: secret } }] };
  async function fetchImpl(url, request) {
    calls.provider.push({ url: String(url), redirect: request.redirect });
    if (state.hook) await state.hook(url, request);
    const parsed = new URL(url);
    if (parsed.hostname === 'api.github.com') return Response.json({ tag_name: 'v2.0.0', draft: false, prerelease: false });
    if (parsed.pathname === '/nodes/search') return Response.json(state.search);
    if (parsed.pathname.endsWith('/comfy-nodes')) return Response.json({ comfy_nodes: state.included });
    if (parsed.pathname.endsWith('/versions/1.2.3')) return Response.json(state.versions[0]);
    if (parsed.pathname.endsWith('/versions')) return Response.json({ versions: state.versions });
    return Response.json(state.node);
  }
  const service = await createComfyManagement({ dir, getEnv(id) {
    const environment = environments.get(id);
    if (!environment) throw Object.assign(new Error(secret), { statusCode: 404 });
    return environment;
  }, saveEnvironments: async () => { calls.mutations++; }, log() {}, fetchImpl,
  getEnvironmentActivity: () => ({ runtime: { state: state.runtime, owned: false } }),
  onActivity: event => calls.activity.push(event),
  ...(options.inventory ? { createOperations: () => ({ inventory: async () => {
    calls.inventory++;
    return options.inventory;
  } }) } : {}) });
  const server = http.createServer(async (request, response) => {
    const controller = new AbortController();
    response.once('close', () => { if (!response.writableEnded) controller.abort(); });
    try {
      let body = '';
      for await (const chunk of request) body += chunk;
      const url = new URL(request.url, 'http://127.0.0.1');
      const result = await service.handle({ method: request.method, path: url.pathname, query: url.searchParams,
        body: body ? JSON.parse(body) : {}, signal: controller.signal });
      if (response.destroyed) return;
      response.writeHead(result?.status ?? (result ? 200 : 404), { 'Content-Type': 'application/json', Connection: 'close' });
      response.end(JSON.stringify(result?.data ?? null));
    } catch (error) {
      if (response.destroyed) return;
      response.writeHead(error.statusCode || 500, { 'Content-Type': 'application/json', Connection: 'close' });
      response.end(JSON.stringify({ error: error.message }));
    }
  });
  // Native node:http clients are not subject to fetch's forbidden-port list.
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const send = (suffix = '', { method = 'GET', body, environmentId = 'first', raw = false } = {}) => new Promise((resolve, reject) => {
    const bytes = body === undefined ? undefined : JSON.stringify(body);
    const path = `/api/comfy/environments/${environmentId}/${raw ? '' : 'management/mcp'}${suffix}`;
    const request = http.request({ host: '127.0.0.1', port: server.address().port, path, method,
      headers: { 'Content-Type': 'application/json', ...(bytes === undefined ? {} : { 'Content-Length': Buffer.byteLength(bytes) }) } }, response => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: text ? JSON.parse(text) : null, bytes: Buffer.byteLength(text) }));
    });
    request.once('error', reject);
    request.end(bytes);
  });
  t.after(async () => {
    state.release?.();
    state.hook = null;
    await service.close();
    await new Promise(resolve => server.close(resolve));
    await rm(temp, { recursive: true, force: true });
  });
  return { temp, dir, root, statePath, state, calls, environments, service, server, send };
}

function privateFieldsAbsent(value) {
  assert.doesNotMatch(JSON.stringify(value), /management-fixture-private|"(?:path|root|python|command|commands|target|output|error|repository|downloadUrl|backup|sourceRecovery)"/);
}

test('real local inventory pages exact .py/disabled identities without provider, execution, audit or persistence writes', async t => {
  const f = await fixture(t), before = await readFile(f.statePath, 'utf8');
  const first = await f.send('?limit=1');
  assert.equal(first.status, 200);
  assert.equal(first.body.nodeCount, 3);
  assert.equal(first.body.limit, 1);
  assert.equal(first.body.nextOffset, 1);
  const collected = [...first.body.nodes];
  for (let offset = 1; offset < 3; offset++) collected.push(...(await f.send(`?offset=${offset}&limit=1`)).body.nodes);
  assert.deepEqual(collected.map(item => item.id).sort(), ['.disabled/disabled-node', 'registry-node', 'worker.py'].sort());
  assert.equal(collected.find(item => item.id === 'registry-node').version, '1.2.3');
  assert.equal(first.body.core.version, '1.0.0');
  assert.equal(first.body.core.update, null);
  assert.equal(first.body.components[0].version, '2.5.0+cu124');
  assert.equal(first.body.check, null);
  privateFieldsAbsent(first.body);
  assert.deepEqual(f.calls.provider, []);
  assert.deepEqual(f.calls.activity, []);
  assert.equal(f.calls.mutations, 0);
  assert.equal(await readFile(f.statePath, 'utf8'), before);
  const empty = await f.send('', { environmentId: 'empty' });
  assert.equal(empty.status, 200);
  assert.equal(empty.body.installed, false);
  assert.equal(empty.body.core, null);
  const raw = await f.send('management', { raw: true });
  assert.equal(raw.body.root, f.root);
  assert.ok(raw.body.nodes.some(item => item.path));
});

test('cached core and node update state is available without repeating an explicit provider check', async t => {
  const f = await fixture(t);
  await f.service.operations.checkUpdates('first');
  const requests = f.calls.provider.length;
  const response = await f.send();
  assert.equal(response.status, 200);
  assert.equal(response.body.core.update.availability, 'available');
  assert.equal(response.body.core.update.latestVersion, '2.0.0');
  assert.equal(response.body.core.update.reasonCode, 'not_git');
  assert.equal(response.body.nodes.find(item => item.id === 'registry-node').update.reasonCode, 'not_git');
  assert.equal(response.body.check.rowCount, 4);
  assert.equal(f.calls.provider.length, requests);
  privateFieldsAbsent(response.body);
});

test('jobs list/get honor the environment and explicit forty-record retention while raw output remains intact', async t => {
  const f = await fixture(t), before = await readFile(f.statePath, 'utf8');
  const all = await f.send('/jobs');
  assert.equal(all.status, 200);
  assert.equal(all.body.jobs.length, 40);
  assert.equal(all.body.jobs[0].id, 'job_5');
  assert.equal(all.body.retainedLimit, 40);
  privateFieldsAbsent(all.body);
  const filtered = await f.send('/jobs?status=failed');
  assert.deepEqual(filtered.body.jobs.map(item => item.id), ['job_43']);
  assert.equal(filtered.body.jobs[0].hasError, true);
  const detail = await f.send('/jobs/job_44');
  assert.equal(detail.body.job.kind, 'console');
  assert.equal(Object.hasOwn(detail.body.job, 'name'), false);
  assert.equal((await f.send('/jobs/job_4')).status, 404);
  assert.equal((await f.send('/jobs/job_foreign')).status, 404);
  assert.equal((await f.send('/jobs/job_44', { environmentId: 'second' })).status, 404);
  const raw = await f.send('jobs', { raw: true });
  assert.ok(raw.body.jobs[0].output.includes(secret));
  assert.ok(raw.body.jobs[0].target.includes(secret));
  assert.equal(await readFile(f.statePath, 'utf8'), before);
  assert.deepEqual(f.calls.activity, []);
});

test('log pages redact the complete retained text first, preserve Unicode, pin revisions and reject foreign/missing identities', async t => {
  const f = await fixture(t);
  const full = await f.send('/jobs/job_44/log?limit=1');
  assert.equal(full.status, 200);
  assert.equal(full.body.text, 't');
  const tail = await f.send(`/jobs/job_44/log?offset=1&limit=16000&revision=${full.body.revision}`);
  assert.equal(tail.status, 200);
  assert.equal(tail.body.complete, true);
  assert.equal(tail.body.nextOffset, null);
  assert.doesNotMatch(full.body.text + tail.body.text, /management-fixture-private/);
  assert.match(tail.body.text, /\[redacted\]/);
  assert.match(tail.body.text, /C:\\private\\explicit-log\.txt/);
  assert.equal((await f.send('/jobs/job_44/log?offset=1')).status, 400);
  assert.equal((await f.send(`/jobs/job_44/log?offset=1&revision=${'0'.repeat(64)}`)).status, 409);
  assert.equal((await f.send(`/jobs/job_44/log?offset=60000&revision=${full.body.revision}`)).status, 409);
  assert.equal((await f.send('/jobs/job_foreign/log')).status, 404);
  const source = { ...job('emoji'), output: `🙂 token=${secret} https://user:${secret}@example.invalid Basic ${secret}` };
  const emoji = comfyManagementJobLogSummary(source, 'first', { limit: 1 });
  assert.equal(emoji.text, '🙂');
  assert.equal(emoji.nextOffset, 2);
  assert.throws(() => comfyManagementJobLogSummary(source, 'first', { offset: 1, revision: emoji.revision }), { statusCode: 409 });
  const rest = comfyManagementJobLogSummary(source, 'first', { offset: 2, limit: 16000, revision: emoji.revision });
  assert.doesNotMatch(rest.text, /management-fixture-private/);
  const changed = { ...source, output: source.output + '\nnext' };
  assert.throws(() => comfyManagementJobLogSummary(changed, 'first', { revision: emoji.revision }), { statusCode: 409 });
});

test('log redaction expansion remains within the traversable retained window and repairs discarded surrogate halves', () => {
  const source = { ...job('expansion'), output: 'token=x '.repeat(7000) + '\udc00' };
  const first = comfyManagementJobLogSummary(source, 'first', { limit: 16000 });
  assert.ok(first.totalLength <= 60000);
  assert.equal(first.retainedMayBeTruncated, true);
  let reconstructed = first.text, page = first;
  while (page.hasMore) {
    page = comfyManagementJobLogSummary(source, 'first', { offset: page.nextOffset, limit: 16000, revision: first.revision });
    reconstructed += page.text;
  }
  assert.equal(reconstructed.length, first.totalLength);
  assert.ok(reconstructed.isWellFormed());
  assert.ok(reconstructed.endsWith('\ufffd'));
  assert.doesNotMatch(reconstructed, /token=x/);
});

test('strict read inputs reject unknown, duplicate, control, path and mutation fields before provider or inventory admission', async t => {
  const f = await fixture(t);
  const invalid = ['?view=summary', '?offset=01', '?offset=-1', '?offset=100001', '?limit=101', '?limit=0', '?limit=1&limit=2',
    '/jobs?status=unknown', '/jobs?status=complete&status=failed', '/jobs?offset=0', '/jobs/job_44?secret=1',
    '/jobs/job_44/log?revision=' + 'a'.repeat(64) + '%0A',
    '/jobs/job_44/log?revision=' + 'a'.repeat(63) + '%0A', '/jobs/job_44/log?limit=16001',
    '/registry?query=x', '/registry?query=%0Abc', '/registry?query=abc&query=def',
    '/registry/fixture-node?version=1.2.3%0A', '/registry/fixture-node?version=v1.2.3',
    '/registry/fixture-node?version=1.2', '/registry/a%2Fb?version=1.2.3', '/registry/fixture-node?url=https://private.invalid'];
  for (const route of invalid) assert.equal((await f.send(route)).status, 400, route);
  assert.equal((await f.send('', { method: 'POST', body: { action: 'checkUpdates' } })).status, 405);
  assert.equal((await f.send('', { body: { install: true } })).status, 400);
  assert.equal((await f.send('/review')).status, 405);
  assert.equal((await f.send('', { environmentId: 'missing' })).status, 404);
  assert.deepEqual(f.calls.provider, []);
  assert.deepEqual(f.calls.activity, []);
  const signal = AbortSignal.abort();
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/comfy/environments/first/management/mcp/registry',
    query: new URLSearchParams({ query: 'Fixture' }), signal }), { statusCode: 499 });
  assert.deepEqual(f.calls.provider, []);
});

test('Registry reads use exact official provider requests and bounded selected metadata without archive/dependency URLs', async t => {
  const f = await fixture(t);
  f.state.search = { nodes: Array.from({ length: 30 }, (_, index) => ({ ...f.state.node, id: `node-${index}` })), total: 100 };
  const search = await f.send('/registry?query=%20Fixture%20Node%20');
  assert.equal(search.status, 200);
  assert.equal(search.body.query, 'Fixture Node');
  assert.equal(search.body.nodes.length, 30);
  assert.equal(search.body.nodesTruncated, true);
  const request = new URL(f.calls.provider[0].url);
  assert.equal(request.origin, 'https://api.comfy.org');
  assert.equal(request.searchParams.get('search'), 'Fixture Node');
  assert.equal(request.searchParams.get('limit'), '30');
  assert.equal(f.calls.provider[0].redirect, 'error');
  const detail = await f.send('/registry/fixture-node');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.versions[0].version, '1.2.3');
  assert.equal(detail.body.versions[0].dependencyCount, 1);
  assert.equal(detail.body.selectedVersion, null);
  f.state.included = Array.from({ length: 100 }, (_, index) => ({ name: `Class${index}`, display_name: `Display${index}`, path: secret }));
  const selected = await f.send('/registry/fixture-node?version=1.2.3');
  assert.equal(selected.status, 200);
  assert.equal(selected.body.selectedVersion.version, '1.2.3');
  assert.equal(selected.body.includedNodes.length, 100);
  assert.equal(selected.body.includedNodesTruncated, true);
  privateFieldsAbsent(search.body);
  privateFieldsAbsent(detail.body);
  privateFieldsAbsent(selected.body);
  assert.ok(f.calls.provider.every(item => !item.url.includes('private.invalid')));
  f.state.node.id = 'wrong-node';
  assert.equal((await f.send('/registry/fixture-node')).status, 502);
  f.state.node.id = 'fixture-node';
  f.state.versions[0].version = '9.9.9';
  assert.equal((await f.send('/registry/fixture-node?version=1.2.3')).status, 502);
});

test('escaped Unicode inventory pages stay below512000 bytes without silently clipping installed identities', async t => {
  const nodes = Array.from({ length: 512 }, (_, index) => ({ id: `.disabled/${String(index).padStart(3, '0')}${'\ud800'.repeat(252)}`,
    name: '\ud800'.repeat(255), sourceKind: 'registry', registryId: 'x'.repeat(180), version: '1'.repeat(80),
    head: 'a'.repeat(64), git: true, dirty: true, disabled: true, linked: false, conflict: false }));
  const f = await fixture(t, { inventory: { root: secret, core: { version: '1.0.0', git: false }, nodes, truncated: true,
    components: Array.from({ length: 101 }, () => ({ name: '\ud800'.repeat(255), version: '1'.repeat(80), status: 'installed', updateMode: 'node-update', path: secret })),
    check: { checkedAt: date, rows: nodes.map(item => ({ id: item.id, state: 'available', availability: 'available',
      latestVersion: '1'.repeat(80), reasonCode: 'update_available', canReview: true, message: secret })) } } });
  const page = await f.send('?limit=100');
  assert.equal(page.status, 200);
  assert.equal(page.body.nodes.length, 100);
  assert.equal(page.body.nodes[0].id, nodes[0].id);
  assert.equal(page.body.nodes[0].textTruncated, true);
  assert.equal(page.body.nextOffset, 100);
  assert.equal(page.body.nodeCount, 512);
  assert.equal(page.body.nodesTruncated, true);
  assert.equal(page.body.componentCount, 101);
  assert.equal(page.body.componentsTruncated, true);
  assert.ok(page.bytes <= 512000, `${page.bytes} bytes`);
  const end = await f.send('?offset=500&limit=100');
  assert.equal(end.body.nodes.length, 12);
  assert.equal(end.body.nextOffset, null);
  assert.equal(end.body.hasMore, false);
  const beyond = await f.send('?offset=900');
  assert.deepEqual(beyond.body.nodes, []);
  assert.equal(beyond.body.hasMore, false);
  privateFieldsAbsent(page.body);
});

test('escaped Unicode Registry pages bound all public text and disclose retained version/included-node limits', async t => {
  const f = await fixture(t), escaped = '\ud800'.repeat(1000);
  f.state.node = { ...f.state.node, name: escaped, description: escaped,
    publisher: { id: escaped, name: escaped, token: secret } };
  f.state.search = { nodes: Array.from({ length: 30 }, (_, index) => ({ ...f.state.node, id: `node-${index}` })), total: 30 };
  const search = await f.send('/registry?query=Fixture');
  assert.equal(search.status, 200);
  assert.equal(search.body.nodesTruncated, false);
  assert.ok(search.body.nodes.every(item => item.textTruncated));
  assert.ok(search.bytes <= 512000, `${search.bytes} bytes`);
  f.state.versions = Array.from({ length: 300 }, (_, index) => ({ version: `1.2.${String(index).padStart(96, '0')}`,
    status: escaped, changelog: escaped, dependencies: [secret], downloadUrl: secret }));
  const detail = await f.send('/registry/fixture-node');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.versions.length, 100);
  assert.equal(detail.body.versionCount, 300);
  assert.equal(detail.body.versionsTruncated, true);
  assert.ok(detail.body.versions.every(item => item.version.length === 100 && item.textTruncated));
  assert.ok(detail.bytes <= 512000, `${detail.bytes} bytes`);
  f.state.versions = [{ version: '1.2.3', status: escaped, changelog: escaped, dependencies: [secret] }];
  f.state.included = Array.from({ length: 110 }, () => ({ name: escaped, display_name: escaped, path: secret }));
  const selected = await f.send('/registry/fixture-node?version=1.2.3');
  assert.equal(selected.status, 200);
  assert.equal(selected.body.includedNodes.length, 100);
  assert.equal(selected.body.includedNodeCount, 110);
  assert.equal(selected.body.includedNodesTruncated, true);
  assert.ok(selected.body.includedNodes.every(item => item.textTruncated));
  assert.ok(selected.bytes <= 512000, `${selected.bytes} bytes`);
  privateFieldsAbsent(search.body);
  privateFieldsAbsent(detail.body);
  privateFieldsAbsent(selected.body);
});

test('actual HTTP disconnect does not detach the underlying Registry request from owner close', async t => {
  const f = await fixture(t), entered = deferred(), release = deferred();
  f.state.hook = async () => { entered.resolve(); await release.promise; };
  f.state.release = release.resolve;
  const request = http.request({ host: '127.0.0.1', port: f.server.address().port,
    path: '/api/comfy/environments/first/management/mcp/registry?query=Fixture' });
  request.on('error', () => {});
  request.end();
  await entered.promise;
  request.destroy();
  await tick();
  let finished = false;
  const closing = f.service.close().then(() => { finished = true; });
  await tick();
  assert.equal(finished, false);
  assert.equal((await f.send('/jobs')).status, 503);
  release.resolve();
  await closing;
  assert.equal(finished, true);
});

test('Registry source failures and invalid responses remain sanitized errors rather than successful empty results', async t => {
  const f = await fixture(t);
  f.state.hook = async () => { throw Object.assign(new Error(`https://user:${secret}@private.invalid`), { statusCode: 429 }); };
  let response = await f.send('/registry?query=Fixture');
  assert.equal(response.status, 429);
  assert.doesNotMatch(JSON.stringify(response.body), /management-fixture-private|private.invalid/);
  f.state.hook = null;
  f.state.search = { malformed: [], total: 0 };
  assert.equal((await f.send('/registry?query=Fixture')).status, 502);
  f.state.search = { nodes: [f.state.node], total: 0 };
  assert.equal((await f.send('/registry?query=Fixture')).status, 502);
  for (const state of ['failed', 'interrupted']) {
    f.state.runtime = state;
    response = await f.send('/jobs');
    assert.equal(response.status, 200);
    assert.equal(response.body.operation.runtime.state, state);
    assert.equal(response.body.operation.canApply, true);
  }
});

test('full Comfy facade routes summary reads and forwards cancellation through the shared management owner', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-management-facade-'));
  const root = join(temp, 'ComfyUI');
  await mkdir(join(root, 'custom_nodes'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# Isolated registration only.');
  const entered = deferred(), release = deferred();
  let requests = 0;
  const service = await createComfyService({ dataDir: join(temp, 'data'), serviceFactories: {
    management: options => createComfyManagement({ ...options, fetchImpl: async () => {
      requests++;
      entered.resolve();
      await release.promise;
      return Response.json({ nodes: [], total: 0 });
    } }),
  } });
  t.after(async () => { release.resolve(); await service.close(); await rm(temp, { recursive: true, force: true }); });
  const registered = await service.handle({ method: 'POST', path: '/api/comfy/environments',
    body: { name: 'Summary fixture', root, python: process.execPath, url: 'http://127.0.0.1:1' } });
  const prefix = `/api/comfy/environments/${registered.data.id}/management/mcp`;
  assert.equal((await service.handle({ method: 'GET', path: prefix, query: new URLSearchParams() })).data.installed, true);
  assert.equal((await service.handle({ method: 'GET', path: prefix + '/jobs', query: new URLSearchParams() })).data.retainedLimit, 40);
  assert.equal(requests, 0);
  assert.equal(Object.keys(service.management).length, 19);
  const controller = new AbortController();
  const reading = service.handle({ method: 'GET', path: prefix + '/registry', query: new URLSearchParams({ query: 'Fixture' }), signal: controller.signal });
  await entered.promise;
  controller.abort();
  await assert.rejects(reading, { statusCode: 499 });
  release.resolve();
});
