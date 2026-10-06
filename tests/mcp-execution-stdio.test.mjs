import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { parseMcpArgs } from '../mcp/cli.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const workflow = { '1': { class_type: 'FixtureNode', inputs: { text: 'A local test' } } };
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

async function fixture(t) {
  const calls = [], jobs = new Map(), accepted = defer(), disconnected = defer();
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined, url = new URL(req.url, 'http://127.0.0.1');
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method,
      body, marker: req.headers['x-awiw-request'] });
    const json = (value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    const summary = { id: 'workflow-fixture', name: 'Saved test', nodeCount: 1, hasPrompt: true, hasWorkflow: false };
    if (url.pathname === '/api/comfy/workflows' && req.method === 'POST') return json({ created: !body.id, item: { ...summary, rawGraph: workflow, token: 'hidden' } }, body.id ? 200 : 201);
    if (url.pathname === '/api/comfy/workflows/workflow-fixture') return json({ ...summary, prompt: workflow, graph: null, private: 'hidden' });
    if (url.pathname === '/api/comfy/workflows/large-workflow') return json({ ...summary, id: 'large-workflow',
      prompt: { '1': { class_type: 'FixtureNode', inputs: { text: '\\"'.repeat(350000) } } }, graph: null });
    if (url.pathname === '/api/comfy/environments/env/workflow-jobs/submit') {
      if (body.requestId === 'upstream-error') return json({ error: 'token=hidden https://private.invalid' }, 500);
      let job = jobs.get(body.requestId), reused = Boolean(job);
      if (!job) { job = { id: 'job-' + (jobs.size + 1), promptId: 'job-' + (jobs.size + 1),
        environmentId: 'env', requestId: body.requestId, name: body.name ?? 'Saved test', status: 'queued',
        outputCount: 0, error: 'hidden', prompt: workflow }; jobs.set(body.requestId, job); }
      if (body.requestId === 'wait-request' && !reused) {
        res.once('close', () => disconnected.resolve()); accepted.resolve(); return;
      }
      return json({ job, reused }, 202);
    }
    const match = /^\/api\/comfy\/environments\/env\/workflow-jobs\/([^/]+)(?:\/(outputs|cancel))?$/.exec(url.pathname);
    if (match) {
      const job = [...jobs.values()].find(item => item.promptId === match[1]);
      if (!job) return json({ error: 'Not owned' }, 404);
      if (match[2] === 'cancel') { job.status = 'canceled'; return json({ requested: true, job }); }
      if (match[2] === 'outputs') return json({ items: [{ index: 0, kind: 'images', filename: 'result.png',
        url: 'https://private.invalid?token=hidden', subfolder: 'private' }], total: 1, offset: 0, limit: 30,
        hasMore: false, observation: { state: 'history', error: 'hidden' } });
      job.status = 'complete'; job.outputCount = 1;
      return json({ job: { ...job, progress: { status: 'complete', completed: 1, total: 1, percent: 100,
        node: { id: '1', label: 'Fixture node', value: 1, max: 1, percent: 100, secret: 'hidden' } } },
        observation: { state: 'history', private: 'hidden' } });
    }
    if (url.pathname === '/api/comfy/environments/env/workflow-jobs') return json({ environmentId: 'env',
      items: [...jobs.values()], total: jobs.size, offset: 0, limit: 30, hasMore: false });
    return json({ error: 'Unknown fixture route' }, 404);
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { url: `http://127.0.0.1:${server.address().port}`, calls, jobs, accepted, disconnected };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-scoped-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => client.close()); await client.connect(transport);
  const call = async (name, args, options) => client.callTool({ name: 'awiw_' + name, arguments: args }, options);
  return { client, call, errors, stderr: () => stderr };
}

test('CLI scopes require explicit flags, reject duplicates and cannot be supplied as arbitrary values', () => {
  assert.deepEqual(parseMcpArgs(['--allow-execution', '--url', 'http://localhost:4173', '--allow-workflow-write']),
    { allowExecution: true, url: 'http://localhost:4173', allowWorkflowWrite: true });
  for (const args of [['--allow-execution', 'false'], ['--allow-workflow-write', 'true'],
    ['--allow-execution', '--allow-execution'], ['--allow-workflow-write', '--allow-workflow-write'],
    ['--allow-shell'], ['--help', '--allow-execution']]) assert.throws(() => parseMcpArgs(args));
});

for (const flags of [[], ['--allow-workflow-write'], ['--allow-execution']]) {
  test(`stdio scope catalog and call enforcement: ${flags.join(' ') || 'read-only'}`, { timeout: 15000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags);
    const names = (await client.listTools()).tools.map(tool => tool.name);
    assert.equal(names.length, flags.length ? flags[0] === '--allow-execution' ? 83 : 82 : 81);
    assert.equal(f.calls.length, 0);
    for (const [name, args, enabled] of [
      ['saved_workflow_save', { name: 'Saved test', workflow }, flags.includes('--allow-workflow-write')],
      ['workflow_submit', { environmentId: 'env', requestId: 'request-one', workflow }, flags.includes('--allow-execution')],
    ]) {
      if (enabled) continue;
      assert.equal(names.includes('awiw_' + name), false);
      const before = f.calls.length;
      await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
      assert.equal(f.calls.length, before, 'disabled mutation is not routed to HTTP');
    }
  });
}

for (const mode of ['legacy', { pin: '2026-07-28' }]) {
  test(`scoped stdio save-submit-state-output-cancel through ${typeof mode === 'string' ? mode : 'modern'} SDK`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call, errors, stderr } = await connect(t, f.url, ['--allow-workflow-write', '--allow-execution'], mode);
    assert.equal((await client.listTools()).tools.length, 84);
    const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
    const saved = await data('saved_workflow_save', { name: 'Saved test', workflow });
    assert.equal(saved.created, true); assert.equal(saved.item.id, 'workflow-fixture');
    assert.doesNotMatch(JSON.stringify(saved), /hidden|rawGraph/);
    const read = await data('saved_workflow_get', { workflowId: saved.item.id }); assert.deepEqual(read.prompt, workflow);
    const large = await call('saved_workflow_get', { workflowId: 'large-workflow' });
    assert.equal(large.isError, undefined); assert.equal(large.structuredContent.data.prompt['1'].inputs.text.length, 700000);
    assert.ok(large.content[0].text.length < 500, 'full graphs are not serialized a second time in text content');
    const submitted = await data('workflow_submit', { environmentId: 'env', requestId: 'request-one', savedWorkflowId: saved.item.id });
    const again = await data('workflow_submit', { environmentId: 'env', requestId: 'request-one', savedWorkflowId: saved.item.id });
    assert.equal(submitted.reused, false); assert.equal(again.reused, true); assert.equal(f.jobs.size, 1);
    const input = { environmentId: 'env', promptId: submitted.job.promptId };
    const job = await data('job_get', input); assert.equal(job.job.status, 'complete'); assert.equal(job.observation.state, 'history');
    assert.equal(job.job.progress.node.label, 'Fixture node');
    const outputs = await data('job_outputs', input);
    assert.equal(outputs.items[0].url, `/api/comfy/environments/env/output?promptId=${input.promptId}&index=0`);
    assert.doesNotMatch(JSON.stringify([submitted, job, outputs]), /hidden|private\.invalid|subfolder|"prompt"/);
    const list = await data('jobs_list', { environmentId: 'env', query: 'test' }); assert.equal(list.total, 1);
    const canceled = await data('job_cancel', input); assert.equal(canceled.requested, true); assert.equal(canceled.job.status, 'canceled');
    const before = f.calls.length;
    const invalid = await call('workflow_submit', { environmentId: 'env', requestId: 'bad', workflow, savedWorkflowId: saved.item.id });
    assert.equal(invalid.isError, true); assert.equal(f.calls.length, before);
    const upstream = await call('workflow_submit', { environmentId: 'env', requestId: 'upstream-error', workflow });
    assert.equal(upstream.isError, true); assert.match(upstream.structuredContent.error.message, /same requestId/);
    assert.doesNotMatch(JSON.stringify(upstream), /hidden|private\.invalid/);
    assert.ok(f.calls.every(item => item.marker === '1'));
    assert.equal(stderr(), ''); assert.deepEqual(errors, []);
  });
}

test('canceling the stdio wait preserves an accepted job and reusing requestId recovers it', { timeout: 15000 }, async t => {
  const f = await fixture(t), { call, errors } = await connect(t, f.url, ['--allow-execution']);
  const input = { environmentId: 'env', requestId: 'wait-request', workflow }, controller = new AbortController();
  const pending = call('workflow_submit', input, { signal: controller.signal });
  const rejection = assert.rejects(pending, /stop waiting/);
  await f.accepted.promise; controller.abort('stop waiting'); await rejection; await f.disconnected.promise;
  const recovered = await call('workflow_submit', input);
  assert.equal(recovered.isError, undefined); assert.equal(recovered.structuredContent.data.reused, true);
  assert.equal(f.jobs.size, 1); assert.equal(f.calls.some(item => item.path.endsWith('/cancel')), false);
  assert.deepEqual(errors, []);
});
