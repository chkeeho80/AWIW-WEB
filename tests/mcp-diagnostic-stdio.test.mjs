import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { createAtomicStateStore } from '../backend/atomic-state-store.mjs';
import { comfyEnvironmentIdentity } from '../backend/comfy-environment-identity.mjs';
import { MCP_SCOPE_FLAGS } from '../mcp/scopes.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url)), cwd = fileURLToPath(new URL('../', import.meta.url));
const environmentId = 'diagnostic-environment', legacyId = 'legacy-diagnostic', stamp = '2026-10-02T00:00:00.000Z';
const privateValue = 'diagnostic-protocol-private-credential';
const contentSecrets = /diagnostic-protocol-private-credential|output-secret|provider-private-value/;
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), contentSecrets);
const assertError = (reply, status) => { assert.equal(reply.isError, true); if (status !== undefined) assert.equal(reply.structuredContent.error.status, status); publicOnly(reply); };
const helpers = ['python', 'dependencies', 'packages', 'torch'];
const commands = [['--version'], ['-I', '-m', 'pip', 'check'], ['-I', '-m', 'pip', 'list', '--format=json'],
  ['-I', '-c', 'import json,torch; print(json.dumps({"version":torch.__version__,"cuda":torch.version.cuda,"available":torch.cuda.is_available(),"devices":torch.cuda.device_count()}))']];

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-diagnostic-protocol-'))), root = join(base, 'ComfyUI'), dir = join(base, 'data');
  await mkdir(root); await mkdir(dir); await writeFile(join(root, 'main.py'), 'raise RuntimeError("never execute ComfyUI")\n');
  const file = join(dir, 'management.json'), requests = [], runs = [];
  const environments = [{ id: environmentId, root, python: process.execPath, token: privateValue, name: 'Fixture environment', url: 'http://127.0.0.1:8188/' },
    { id: 'other-environment', root, python: process.execPath, token: privateValue, name: 'Other environment', url: 'http://127.0.0.1:8189/' }];
  const rawOutput = `🌿A token=output-secret\n${privateValue}\nC:/private/diagnostic.log\nfinished`;
  await writeFile(file, JSON.stringify({ jobs: [
    { id: legacyId, environmentId, kind: 'diagnostic', name: 'python', status: 'complete', startedAt: stamp, finishedAt: stamp,
      target: root, python: process.execPath, pid: 1234, output: rawOutput, error: 'provider-private-value', canCancel: true },
    { id: 'long-diagnostic', environmentId, kind: 'diagnostic', name: 'old-helper', status: 'failed', startedAt: stamp, finishedAt: stamp,
      output: 'x'.repeat(100001), outputTruncated: true, error: 'provider-private-value' },
    { id: 'not-diagnostic', environmentId, kind: 'install', name: 'Private install job', status: 'complete', output: 'provider-private-value' },
    { id: 'other-diagnostic', environmentId: 'other-environment', kind: 'diagnostic', name: 'python', status: 'complete', startedAt: stamp,
      finishedAt: stamp, output: 'other environment output' },
  ] }));
  let service, dropped = null, holdNext = false, busy = false, afterSave = null;
  const createStateStore = options => {
    const store = createAtomicStateStore(options);
    return { ...store, async save(value) { await store.save(value); if (afterSave) { const hook = afterSave; afterSave = null; hook(value); } } };
  };
  const commandRunner = (job, executable, args, runCwd, options) => {
    const held = holdNext; holdNext = false;
    const row = { job, executable, args, cwd: runCwd, timeout: options.timeout, append: text => options.append(job, text) };
    runs.push(row); options.append(job, `🌿A token=output-secret\n${privateValue}\nfixed probe finished\n`);
    if (!held) return Promise.resolve({ exitCode: 0 });
    return new Promise((resolve, reject) => { row.finish = () => resolve({ exitCode: 0 }); row.fail = () => reject(new Error('provider-private-value')); });
  };
  const open = async () => service = await createComfyManagement({ dir, getEnv: id => {
    const environment = environments.find(row => row.id === id);
    if (!environment) throw Object.assign(new Error('provider-private-value'), { statusCode: 404 }); return environment;
  }, saveEnvironments() { assert.fail('Fixed diagnostics must not save environment settings.'); }, commandRunner, createStateStore,
  isEnvironmentBusy: () => busy, createOperations: () => ({ inventory() { assert.fail('Fixed diagnostics must not query a custom-node manager.'); } }) });
  await open();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'); let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body });
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json',
      ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(value)); };
    try {
      const reply = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (!reply) return send({ error: 'provider-private-value' }, 404);
      if (dropped && url.pathname.endsWith(dropped)) { dropped = null; res.destroy(); return; }
      send({ ...reply.data, path: base, token: privateValue, pid: 1234, raw: 'provider-private-value' }, reply.status);
    } catch (error) { send({ error: { message: 'provider-private-value', path: base, token: privateValue } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  const finishHeld = () => runs.forEach(row => { if (row.finish) { row.finish(); delete row.finish; } });
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); finishHeld(); await service.close();
    const child = relative(await realpath(tmpdir()), await realpath(base));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true });
  });
  return { base, root, file, requests, runs, rawOutput, url: `http://127.0.0.1:${server.address().port}`,
    service: () => service, environments, holdNext() { holdNext = true; }, dropNext(suffix) { dropped = suffix; }, busy(value) { busy = value; },
    changeCredential() { environments[0].token += '-changed'; }, changeEnvironment() { environments[0].name += ' changed'; },
    changeAfterSave(hook) { afterSave = hook; },
    async restart(change) { finishHeld(); await service.close(); if (change) await change(); await open(); },
    async stored() { return JSON.parse(await readFile(file, 'utf8')); },
    async ended(jobId) {
      for (let i = 0; i < 200; i++) {
        const job = await service.diagnosticOperations.get(environmentId, { jobId });
        if (!['queued', 'running'].includes(job.status)) return job;
        await new Promise(resolve => setTimeout(resolve, 2));
      }
      assert.fail('Mock diagnostic did not finish.');
    },
  };
}

async function connect(t, url, mode = 'legacy', flags = ['--allow-comfy-diagnostics']) {
  const client = new Client({ name: 'awiw-diagnostic-protocol-test', version: '1' }, { versionNegotiation: { mode } });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += String(chunk); });
  t.after(async () => { await client.close(); assert.equal(stderr, ''); }); await client.connect(transport);
  const call = (suffix, args = { environmentId }) => client.callTool({ name: 'awiw_comfy_' + suffix, arguments: args });
  const data = async (suffix, args) => { const reply = await call(suffix, args); assert.notEqual(reply.isError, true, JSON.stringify(reply));
    publicOnly(reply); return reply.structuredContent.data; };
  return { client, call, data };
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]])
  test(`official ${era} SDK executes only four fixed injected probes and replays persisted request IDs without another process`, async t => {
    const f = await fixture(t), { client, call, data } = await connect(t, f.url, mode);
    assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
    assert.equal((await client.listTools()).tools.length, 83); assert.equal(f.requests.length, 0);
    const list = await data('diagnostics_list'); assert.equal(list.total, 2); assert.equal(list.retainedLimit, 100);
    const legacy = await data('diagnostic_get', { environmentId, jobId: legacyId });
    assert.equal(legacy.origin, 'legacy'); assert.equal(legacy.requestId, null); assert.equal(legacy.canCancel, false); assert.equal(legacy.hasError, true);
    assert.equal(Object.hasOwn(legacy, 'output'), false); assert.equal(Object.hasOwn(legacy, 'target'), false);
    for (const [index, helper] of helpers.entries()) {
      const requestId = randomUUID(), result = await data('diagnostic_run', { environmentId, helper, requestId });
      assert.equal(result.jobId, requestId); assert.equal(result.requestId, requestId); assert.equal(result.helper, helper); assert.equal(result.reused, false);
      await f.ended(requestId);
      assert.deepEqual(f.runs[index].args, commands[index]); assert.equal(f.runs[index].executable, process.execPath);
      assert.equal(f.runs[index].cwd, f.root); assert.equal(f.runs[index].timeout, 120000);
      const replay = await data('diagnostic_run', { environmentId, helper, requestId }); assert.equal(replay.reused, true); assert.equal(replay.status, 'complete');
      assertError(await call('diagnostic_run', { environmentId, helper: helpers[(index + 1) % 4], requestId }), 409);
      assertError(await call('diagnostic_run', { environmentId: 'other-environment', helper, requestId }), 409);
      await f.restart(); const persisted = await data('diagnostic_run', { environmentId, helper, requestId }); assert.equal(persisted.reused, true);
      assert.equal(f.runs.length, index + 1); assert.equal((await f.stored()).jobs.find(job => job.id === requestId).diagnosticRequest.helper, helper);
    }
    assertError(await call('diagnostic_get', { environmentId: 'other-environment', jobId: legacyId }), 404);
    assertError(await call('diagnostic_get', { environmentId, jobId: 'not-diagnostic' }), 404);
    assertError(await call('diagnostic_cancel', { environmentId, jobId: legacyId }), 409);
    assert.equal(f.runs.length, 4); assert.equal((await f.stored()).jobs.find(job => job.id === legacyId).output, f.rawOutput);
  });

test('official SDK catalog separates fixed diagnostics from execution, console, runtime and maintenance grants', async t => {
  const f = await fixture(t), defaults = await connect(t, f.url, 'legacy', []), names = (await defaults.client.listTools()).tools.map(tool => tool.name);
  assert.equal(names.length, 81); assert.ok(names.includes('awiw_comfy_diagnostic_log_read')); assert.equal(names.includes('awiw_comfy_diagnostic_run'), false);
  const other = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS).filter(flag => flag !== '--allow-comfy-diagnostics'));
  const otherNames = (await other.client.listTools()).tools.map(tool => tool.name);
  assert.equal(otherNames.length, 153); assert.equal(otherNames.includes('awiw_comfy_diagnostic_cancel'), false);
  const all = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS)); assert.equal((await all.client.listTools()).tools.length, 155);
  assert.equal(f.requests.length, 0); assert.equal(f.runs.length, 0);
});

test('official SDK rejects arbitrary probe code and malformed identities or unpinned pages before HTTP', async t => {
  const f = await fixture(t), { call } = await connect(t, f.url), requestId = randomUUID();
  for (const [name, input] of [['diagnostics_list', { environmentId, path: f.base }], ['diagnostics_list', { environmentId, offset: 1 }],
    ['diagnostic_get', { environmentId, jobId: '../job' }], ['diagnostic_log_read', { environmentId, jobId: legacyId, limit: 16001 }],
    ['diagnostic_log_read', { environmentId, jobId: legacyId, offset: 1 }], ['diagnostic_run', { environmentId, helper: 'constructor', requestId }],
    ['diagnostic_run', { environmentId, helper: 'python', requestId: requestId.toUpperCase() }],
    ['diagnostic_run', { environmentId, helper: 'torch', requestId, code: 'print(1)' }],
    ['diagnostic_run', { environmentId, helper: 'packages', requestId, args: ['install'] }],
    ['diagnostic_cancel', { environmentId, jobId: legacyId, pid: 1234 }]]) assertError(await call(name, input));
  assert.equal(f.requests.length, 0); assert.equal(f.runs.length, 0);
});

test('ended and active log pages preserve complete characters, redact before paging and pin stored credential changes', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const list = await data('diagnostics_list', { environmentId, limit: 1 }); assert.equal(list.hasMore, true);
  const second = await data('diagnostics_list', { environmentId, limit: 1, offset: 1, revision: list.revision }); assert.equal(second.hasMore, false);
  const first = await data('diagnostic_log_read', { environmentId, jobId: legacyId, limit: 3 });
  assert.equal(first.text, '🌿A'); assert.equal(first.hasMore, true); assert.equal(first.complete, true);
  let transcript = first.text, page = first;
  while (page.hasMore) {
    page = await data('diagnostic_log_read', { environmentId, jobId: legacyId, offset: page.nextOffset, revision: first.revision, limit: 7 }); transcript += page.text;
  }
  assert.match(transcript, /token=\[redacted\]/); assert.match(transcript, /C:\/private\/diagnostic\.log/); assert.match(transcript, /finished$/);
  assertError(await call('diagnostic_log_read', { environmentId, jobId: legacyId, offset: 1, revision: first.revision }), 400);
  assertError(await call('diagnostic_log_read', { environmentId, jobId: legacyId, limit: 1 }), 400);
  const truncated = await data('diagnostic_log_read', { environmentId, jobId: 'long-diagnostic', limit: 16000 });
  assert.equal(truncated.totalLength, 60000); assert.equal(truncated.retainedTruncated, true); assert.equal(truncated.complete, true); assert.equal(truncated.hasMore, true);
  f.holdNext(); const requestId = randomUUID(); await data('diagnostic_run', { environmentId, helper: 'python', requestId });
  const active = await data('diagnostic_log_read', { environmentId, jobId: requestId }); assert.equal(active.hasMore, false); assert.equal(active.complete, false);
  const activeMeta = await data('diagnostic_get', { environmentId, jobId: requestId }); assert.equal(activeMeta.canCancel, true);
  f.runs.at(-1).append('additional output');
  assertError(await call('diagnostic_log_read', { environmentId, jobId: requestId, offset: active.nextOffset, revision: active.revision }), 409);
  f.changeCredential();
  assertError(await call('diagnostics_list', { environmentId, limit: 1, offset: 1, revision: list.revision }), 409);
  assertError(await call('diagnostic_log_read', { environmentId, jobId: legacyId, offset: first.nextOffset, revision: first.revision }), 409);
  assert.notEqual((await data('diagnostic_get', { environmentId, jobId: legacyId })).revision, first.revision);
});

test('busy admission and environment change after durable save prevent the injected process from starting', async t => {
  const f = await fixture(t), { call } = await connect(t, f.url);
  f.busy(true); assertError(await call('diagnostic_run', { environmentId, helper: 'python', requestId: randomUUID() }), 409);
  f.busy(false); f.changeAfterSave(() => f.changeEnvironment());
  assertError(await call('diagnostic_run', { environmentId, helper: 'python', requestId: randomUUID() }), 409);
  assert.equal(f.runs.length, 0); assert.equal((await f.stored()).jobs.filter(job => job.diagnosticRequest).length, 0);
});

test('concurrent identical requests admit one fixed process and cancellation stays scoped to its exact retained MCP job', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url), requestId = randomUUID(); f.holdNext();
  const results = await Promise.all([data('diagnostic_run', { environmentId, helper: 'python', requestId }), data('diagnostic_run', { environmentId, helper: 'python', requestId })]);
  assert.equal(f.runs.length, 1); assert.deepEqual(results.map(result => result.reused).sort(), [false, true]);
  assertError(await call('diagnostic_run', { environmentId, helper: 'packages', requestId: randomUUID() }), 409);
  assertError(await call('diagnostic_cancel', { environmentId: 'other-environment', jobId: requestId }), 404);
  const canceled = await data('diagnostic_cancel', { environmentId, jobId: requestId });
  assert.equal(canceled.requested, true); assert.equal(canceled.cancelRequested, true); assert.equal(canceled.canCancel, false);
  f.runs[0].fail(); const ended = await f.ended(requestId); assert.equal(ended.status, 'canceled');
  assertError(await call('diagnostic_cancel', { environmentId, jobId: requestId }), 409);
  await f.restart(); const replay = await data('diagnostic_run', { environmentId, helper: 'python', requestId });
  assert.equal(replay.reused, true); assert.equal(replay.status, 'canceled'); assert.equal(f.runs.length, 1);
});

test('lost accepted run and cancel replies recover using the same durable job ID without creating a replacement request', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url), requestId = randomUUID(); f.holdNext(); f.dropNext('/run');
  const lost = await call('diagnostic_run', { environmentId, helper: 'python', requestId });
  assertError(lost); assert.match(lost.structuredContent.error.message, /diagnostic_get/); assert.match(lost.structuredContent.error.message, /requestId/);
  const accepted = await data('diagnostic_get', { environmentId, jobId: requestId }); assert.equal(accepted.origin, 'mcp');
  const replay = await data('diagnostic_run', { environmentId, helper: 'python', requestId }); assert.equal(replay.reused, true); assert.equal(f.runs.length, 1);
  f.dropNext('/cancel'); const cancelLost = await call('diagnostic_cancel', { environmentId, jobId: requestId });
  assertError(cancelLost); assert.match(cancelLost.structuredContent.error.message, /diagnostic_get/);
  assert.equal((await data('diagnostic_get', { environmentId, jobId: requestId })).cancelRequested, true);
  f.runs[0].fail(); await f.ended(requestId); await f.restart();
  assert.equal((await data('diagnostic_get', { environmentId, jobId: requestId })).status, 'canceled');
  assert.equal(f.requests.filter(row => row.path.endsWith('/cancel')).length, 1); assert.equal(f.runs.length, 1);
});

test('retained interrupted diagnostics after restart remain durable receipts and credential changes reject the old intent', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url), requestId = randomUUID();
  await f.restart(async () => {
    const saved = await f.stored(); saved.jobs.push({ id: requestId, environmentId, kind: 'diagnostic', name: 'python', status: 'running',
      startedAt: stamp, output: '', canCancel: true, diagnosticRequest: { requestId, helper: 'python', environmentIdentity: comfyEnvironmentIdentity(f.environments[0]) } });
    await writeFile(f.file, JSON.stringify(saved));
  });
  const replay = await data('diagnostic_run', { environmentId, helper: 'python', requestId }); assert.equal(replay.reused, true); assert.equal(replay.status, 'interrupted');
  assert.equal(replay.canCancel, false); assert.equal(f.runs.length, 0);
  f.changeCredential(); assertError(await call('diagnostic_run', { environmentId, helper: 'python', requestId }), 409);
  const missing = await call('diagnostic_get', { environmentId, jobId: randomUUID() }); assertError(missing, 404);
  assert.match(missing.structuredContent.error.message, /missing|retained|not found/i); assert.equal(f.runs.length, 0);
});
