import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';

const prompt = { '1': { class_type: 'TestNode', inputs: { text: 'Keep the actual input' } } };
const schema = { TestNode: { input: { required: { text: ['STRING'] } }, output: ['STRING'] } };
const conflict = error => error.statusCode === 409;
const unavailable = error => error.statusCode === 503;

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-operations-'));
  const calls = [], registered = [], submitted = [], queue = [];
  let busy = false, complete = false, handedOff, queueResponse;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let text = ''; for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : {};
    calls.push({ path: url.pathname, method: req.method, body, token: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/object_info') return res.end(JSON.stringify(schema));
    if (url.pathname === '/system_stats') return res.end(JSON.stringify({ system: { comfyui_version: 'fixture' }, devices: [{ name: 'Fixture GPU' }] }));
    if (url.pathname === '/prompt') {
      const id = `job-${submitted.length + 1}`;
      submitted.push(body); queue.push([submitted.length, id]);
      return res.end(JSON.stringify({ prompt_id: id, number: submitted.length }));
    }
    if (url.pathname === '/queue') {
      if (req.method === 'POST') { for (const id of body.delete || []) queue.splice(queue.findIndex(row => row[1] === id), 1); return res.end('{}'); }
      if (queueResponse !== undefined) return res.end(JSON.stringify(queueResponse));
      return res.end(JSON.stringify({ queue_pending: [...queue, [99, 'foreign-job']], queue_running: [] }));
    }
    if (url.pathname.startsWith('/history')) return res.end(JSON.stringify(complete ? {
      'job-1': { prompt: [0, 'job-1', prompt], status: { completed: true },
        outputs: { '1': { images: [{ filename: 'result.png', type: 'output' }] } } },
    } : {}));
    if (url.pathname === '/view') { res.setHeader('Content-Type', 'image/png'); return res.end(Buffer.from([137, 80, 78, 71])); }
    if (url.pathname.startsWith('/userdata/')) { handedOff = body; return res.end('{}'); }
    res.statusCode = 404; res.end('{}');
  });
  await listenForFetch(server);
  let service;
  t.after(async () => {
    await service?.close(); server.closeAllConnections(); await new Promise(done => server.close(done));
    await rm(dataDir, { recursive: true, force: true });
  });
  service = await createComfyService({ dataDir, externalEnvironmentBusy: () => busy,
    onEnvironmentRegistered: item => { registered.push(structuredClone(item)); item.name = 'Callback must not change the catalog'; },
  });
  const call = (path, body, method = body ? 'POST' : 'GET', query) => service.handle({ path: '/api/comfy' + path, method, body, query });
  const url = `http://127.0.0.1:${server.address().port}/`;
  return { service, dataDir, calls, registered, submitted, call, url,
    setBusy: value => { busy = value; }, complete: () => { complete = true; },
    setQueueResponse: value => { queueResponse = value; },
    get handedOff() { return handedOff; },
  };
}

test('environment service and HTTP share credential redaction, token-preserving edits and busy checks', async t => {
  const f = await fixture(t);
  const created = await f.service.environments.save({ name: 'Private environment', url: f.url, token: 'private-token' });
  assert.equal(created.created, true);
  const id = created.item.id;
  assert.equal(created.item.hasToken, true);
  for (const item of [created.item, f.registered[0], f.service.environments.get(id)]) {
    assert.equal(item.token, undefined); assert.equal(item.clientId, undefined);
    assert.equal(item.name, 'Private environment');
  }
  const runtimeRows = (await f.call('/environments')).data.items;
  assert.deepEqual(runtimeRows.map(({ runtimeState, runtimeCheckedAt, currentForNewWork, ...registration }) => registration), f.service.environments.list());
  assert.equal(runtimeRows[0].runtimeState, 'ready');
  assert.ok(Number.isFinite(Date.parse(runtimeRows[0].runtimeCheckedAt)));
  assert.equal(runtimeRows[0].currentForNewWork, true, 'HTTP annotates the live choice without changing its saved registration');
  assert.equal(f.service.environments.list()[0].runtimeState, undefined);
  const checked = await f.service.execution.check(id);
  checked.system.devices[0].name = 'Untrusted caller';
  created.item.name = 'Untrusted caller';
  const list = f.service.environments.list(); list[0].system.devices[0].name = 'Another caller';
  assert.equal(f.service.environments.get(id).name, 'Private environment');
  assert.equal(f.service.environments.get(id).system.devices[0].name, 'Fixture GPU');
  const edited = await f.call('/environments', { id, name: 'Renamed', url: f.url });
  assert.equal(edited.status, 200); assert.equal(edited.data.id, id); assert.equal(edited.data.hasToken, true);
  const stored = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(stored.environments[0].token, 'private-token'); assert.ok(stored.environments[0].clientId);
  f.setBusy(true);
  const body = { id, name: 'Not allowed', url: f.url };
  await assert.rejects(f.service.environments.save(body), conflict);
  await assert.rejects(f.call('/environments', body), conflict);
  await assert.rejects(f.service.environments.remove(id), conflict);
  await assert.rejects(f.call(`/environments/${id}`, null, 'DELETE'), conflict);
  assert.equal(f.service.environments.get(id).name, 'Renamed');
  f.setBusy(false);
  assert.deepEqual(await f.service.environments.remove(id), { removed: true });
  assert.deepEqual((await f.call('/environments')).data.items, []);
});

test('workflow services preserve graph inputs and saved snapshots across both adapters and reload', async t => {
  const f = await fixture(t), environment = (await f.service.environments.save({ url: f.url })).item;
  const graph = { nodes: [{ id: 1, type: 'TestNode', pos: [123, 45], widgets_values: ['Original graph text'] }], links: [], extra: { layout: 'preserve' } };
  const body = { name: 'Draft', environmentId: environment.id, workflow: graph };
  const saving = f.service.workflows.save(body);
  body.workflow.nodes[0].widgets_values[0] = 'Caller changed the input during schema lookup';
  const first = await saving;
  assert.equal(first.created, true); assert.equal(first.item.prompt['1'].inputs.text, 'Original graph text');
  assert.equal(first.item.graph.nodes[0].widgets_values[0], 'Original graph text');
  first.item.prompt['1'].inputs.text = 'Caller changed the returned snapshot';
  const list = f.service.workflows.list(); list[0].graph.extra.layout = 'Caller changed the listing';
  assert.equal(f.service.workflows.list()[0].graph.extra.layout, 'preserve');
  const edit = await f.call('/workflows', { id: first.item.id, name: 'Updated draft', workflow: prompt });
  assert.equal(edit.status, 200); assert.deepEqual(edit.data.prompt, prompt);
  assert.deepEqual((await f.call('/workflows')).data.items, f.service.workflows.list());
  await f.service.close();
  const reloaded = await createComfyService({ dataDir: f.dataDir });
  try {
    assert.equal(reloaded.workflows.list()[0].name, 'Updated draft');
    assert.deepEqual(reloaded.workflows.list()[0].prompt, prompt);
    assert.deepEqual(await reloaded.workflows.remove(first.item.id), { removed: true });
    await assert.rejects(reloaded.workflows.remove(first.item.id), error => error.statusCode === 404);
  } finally { await reloaded.close(); }
});

test('execution services share submit provenance, queue ownership, completion and exact output validation with HTTP', async t => {
  const f = await fixture(t), id = (await f.service.environments.save({ url: f.url, token: 'fixture-token' })).item.id;
  assert.deepEqual(await f.service.execution.schema(id), (await f.call(`/environments/${id}/schema`)).data.nodes);
  const job = await f.service.execution.submit(id, { name: 'Direct submit', workflow: prompt, origin: 'composer-video', environmentId: 'forged' });
  assert.ok(job.prompt_id); assert.equal(job.job, undefined, 'Public submits cannot forge a Composer origin.');
  assert.deepEqual(f.submitted[0].prompt, prompt);
  const queued = await f.service.execution.queue(id);
  assert.deepEqual(queued, (await f.call(`/environments/${id}/queue`)).data);
  assert.equal(queued.items.find(row => row.promptId === job.prompt_id).own, true);
  assert.equal(queued.items.find(row => row.promptId === 'foreign-job').own, false);
  await assert.rejects(f.service.execution.cancel(id, { promptId: 'foreign-job' }), /Only jobs/);
  await assert.rejects(f.call(`/environments/${id}/cancel`, { promptId: 'foreign-job' }), /Only jobs/);
  const events = await f.service.execution.events({ environmentId: id });
  assert.equal(events.jobs[0].environmentId, id); assert.equal(events.jobs[0].origin, undefined); assert.equal(events.jobs[0].kind, 'execution');
  events.jobs[0].status = 'Caller changed events';
  f.complete();
  const finished = await f.service.execution.events({ environmentId: id });
  assert.equal(finished.jobs[0].status, 'complete'); assert.ok(finished.jobs[0].finishedAt);
  assert.deepEqual(await f.service.execution.history(id, job.prompt_id), (await f.call(`/environments/${id}/history`, null, 'GET', { promptId: job.prompt_id })).data.items);
  for (const invalid of [{ promptId: job.prompt_id, index: -1 }, { promptId: job.prompt_id, index: 1 }, { promptId: '', index: 0 }]) {
    await assert.rejects(f.service.execution.output(id, invalid), error => [400, 404].includes(error.statusCode));
  }
  const output = await f.service.execution.output(id, { promptId: job.prompt_id, index: 0 });
  assert.equal(output.file.mime, 'image/png'); assert.deepEqual(await output.file.handle.readFile(), Buffer.from([137, 80, 78, 71]));
  await output.file.handle.close();
  const second = await f.call(`/environments/${id}/submit`, { workflow: prompt, name: 'HTTP submit' });
  assert.equal(second.status, 202);
  assert.deepEqual(await f.service.execution.cancel(id, { promptId: second.data.prompt_id }), (await f.call(`/environments/${id}/cancel`, { promptId: second.data.prompt_id })).data);
});

test('malformed native queue responses fail explicitly instead of declaring an idle generation queue', async t => {
  const f = await fixture(t), id = (await f.service.environments.save({ url: f.url })).item.id;
  const unconfirmedQueue = error => error.statusCode === 502 && error.message === 'ComfyUI did not confirm its generation queue.';
  for (const response of [{}, { queue_running: [] }, { queue_pending: [] },
    { queue_running: null, queue_pending: [] }, { queue_running: [], queue_pending: {} }, null]) {
    f.setQueueResponse(response);
    await assert.rejects(f.service.execution.queue(id), unconfirmedQueue);
    await assert.rejects(f.call(`/environments/${id}/queue`), unconfirmedQueue);
  }
  f.setQueueResponse({ queue_running: [], queue_pending: [] });
  assert.deepEqual((await f.service.execution.queue(id)).items, []);
  assert.deepEqual((await f.call(`/environments/${id}/queue`)).data.items, []);
});

test('workspace handoff keeps native graph unchanged and uses a unique path through either adapter', async t => {
  const f = await fixture(t), id = (await f.service.environments.save({ url: f.url })).item.id;
  const graph = { nodes: [{ id: 1, type: 'CustomNode', widgets_values: ['unchanged'] }], links: [], extra: { layout: 'keep' } };
  const first = await f.service.workflows.sendToWorkspace(id, { workflow: graph, name: '../Original' });
  assert.deepEqual(f.handedOff, graph); assert.match(first.path, /^workflows\/AWIW\/[^/]+\.json$/);
  const next = await f.call(`/environments/${id}/workspace-workflow`, { workflow: graph, name: '../Original' });
  assert.equal(next.status, 201); assert.notEqual(first.path, next.data.path); assert.deepEqual(f.handedOff, graph);
  const transfers = f.calls.filter(row => row.path.startsWith('/userdata/'));
  assert.equal(transfers.length, 2);
  await assert.rejects(f.service.workflows.sendToWorkspace(id, { workflow: [] }), error => error.statusCode === 400);
});

test('parent service exposes management operations with the same HTTP checks and shutdown boundary', async t => {
  const f = await fixture(t), id = (await f.service.environments.save({ url: f.url })).item.id;
  assert.ok(Object.isFrozen(f.service.management));
  const direct = await f.service.management.getJobs(id);
  assert.deepEqual((await f.call(`/environments/${id}/jobs`)).data, direct);
  assert.deepEqual((await f.call(`/environments/${id}/management`)).data, await f.service.management.getInventory(id));
  for (const read of [f.service.management.getJobs, f.service.management.getInventory]) {
    await assert.rejects(read('missing'), error => error.statusCode === 404);
    await assert.rejects(read(id, []), error => error.statusCode === 400);
  }
  await assert.rejects(f.service.management.cancelJob(id, { jobId: 'missing' }), conflict);
  await assert.rejects(f.call(`/environments/${id}/cancel-job`, { jobId: 'missing' }), conflict);
  await f.service.close();
  await assert.rejects(f.service.management.getJobs(id), unavailable);
  await assert.rejects(f.service.management.getInventory(id), unavailable);
  await assert.rejects(f.call(`/environments/${id}/jobs`), unavailable);
});

test('parent service exposes console operations with shared snapshots, saved commands and closing guards', async t => {
  const f = await fixture(t), id = (await f.service.environments.save({ url: f.url })).item.id;
  assert.ok(Object.isFrozen(f.service.terminal));
  assert.deepEqual(await f.service.terminal.read(id), (await f.call(`/environments/${id}/terminal`)).data);
  await f.service.terminal.saveCommand(id, { name: 'Kept diagnostic', command: 'python --version' });
  const snapshot = await f.service.terminal.read(id);
  assert.equal(snapshot.savedCommands[0].command, 'python --version');
  snapshot.savedCommands[0].command = 'Caller changed the result';
  assert.equal((await f.call(`/environments/${id}/terminal`)).data.savedCommands[0].command, 'python --version');
  await assert.rejects(f.service.terminal.read('missing'), error => error.statusCode === 404);
  await assert.rejects(f.service.terminal.removeSession(id, { sessionId: 'missing' }), error => error.statusCode === 404);
  await f.service.close();
  await assert.rejects(f.service.terminal.read(id), unavailable);
  await assert.rejects(f.service.terminal.saveCommand(id, { command: 'python --version' }), unavailable);
  await assert.rejects(f.call(`/environments/${id}/terminal`), unavailable);
});

test('direct service calls enforce shutdown and malformed-input guards without routing through HTTP', async t => {
  const f = await fixture(t), id = (await f.service.environments.save({ url: f.url })).item.id;
  for (const value of [null, [], 'invalid']) {
    await assert.rejects(f.service.environments.save(value), error => error.statusCode === 400);
    await assert.rejects(f.service.workflows.save(value), error => error.statusCode === 400);
    await assert.rejects(f.service.execution.submit(id, value), error => error.statusCode === 400);
  }
  await f.service.close();
  assert.throws(() => f.service.environments.list(), unavailable);
  assert.throws(() => f.service.environments.get(id), unavailable);
  assert.throws(() => f.service.workflows.list(), unavailable);
  await assert.rejects(f.service.environments.save({ url: f.url }), unavailable);
  await assert.rejects(f.service.environments.remove(id), unavailable);
  await assert.rejects(f.service.workflows.save({ workflow: prompt }), unavailable);
  await assert.rejects(f.service.workflows.remove('missing'), unavailable);
  await assert.rejects(f.service.execution.schema(id), unavailable);
  await assert.rejects(f.service.execution.submit(id, { workflow: prompt }), unavailable);
  await assert.rejects(f.service.execution.cancel(id, { promptId: 'missing' }), unavailable);
  await assert.rejects(f.service.execution.events(), unavailable);
  await assert.rejects(f.call('/environments'), unavailable);
});
