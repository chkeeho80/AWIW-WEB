import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';

const prompt = { '1': { class_type: 'FixtureNode', inputs: { text: 'Original workflow text' } } };
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-state-'));
  const statePath = join(dataDir, 'comfy', 'state.json');
  await mkdir(join(dataDir, 'comfy'));
  const initial = { environments: [], workflows: [], jobs: Array.from({ length: 30 }, (_, index) => ({
    id: `older-${index}`, promptId: `older-${index}`, environmentId: 'removed-environment', status: 'complete',
    name: 'Saved history', prompt, graph: { nodes: [], links: [] },
  })) };
  await writeFile(statePath, JSON.stringify(initial));
  let completed = false;
  const server = createServer(async (request, response) => {
    for await (const unused of request) { /* Consume fixture request body. */ }
    response.setHeader('Content-Type', 'application/json');
    if (request.url === '/system_stats') return response.end(JSON.stringify({ system: {}, devices: [] }));
    if (request.url === '/object_info') return response.end(JSON.stringify({ FixtureNode: { input: {}, output: [] } }));
    if (request.url === '/prompt') return response.end(JSON.stringify({ prompt_id: 'new-job', number: 0 }));
    if (request.url.startsWith('/history')) return response.end(JSON.stringify(completed ? {
      'new-job': { status: { completed: true }, prompt: [0, 'new-job', prompt], outputs: {} },
    } : {}));
    if (request.url === '/queue') return response.end(JSON.stringify({ queue_pending: [], queue_running: [] }));
    response.statusCode = 404;
    response.end('{}');
  });
  await listenForFetch(server);
  const events = [];
  let service = await createComfyService({ dataDir, onActivity: event => events.push(event) });
  const call = (path, body, method = body ? 'POST' : 'GET') => service.handle({ method, path: '/api/comfy' + path, body });
  t.after(async () => {
    await service.close();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { statePath, initial, events, call, complete() { completed = true; },
    register: () => call('/environments', { name: 'Fixture', url: `http://127.0.0.1:${server.address().port}/`, token: 'fixture-token' }),
    async restart() { await service.close(); service = await createComfyService({ dataDir, onActivity: event => events.push(event) }); },
    read: async () => JSON.parse(await readFile(statePath, 'utf8')),
  };
}

test('Comfy emits only a changed job while connection/workflow saves preserve older history and restart data', async t => {
  const f = await fixture(t);
  const environment = (await f.register()).data;
  assert.deepEqual(f.events, [], 'registering a connection must not replay 30 older jobs');
  const workflow = (await f.call('/workflows', { name: 'Preserved', workflow: prompt })).data;
  assert.deepEqual(f.events, []);
  await f.call(`/environments/${environment.id}/submit`, { name: 'New job', workflow: prompt });
  assert.deepEqual(f.events.map(event => [event.kind, event.data.id, event.data.status]), [['comfy-job', 'new-job', 'queued']]);
  assert.equal(f.events[0].data.environmentName, 'Fixture');
  await f.call('/workflows', { id: workflow.id, name: 'Renamed workflow', workflow: prompt });
  assert.equal(f.events.length, 1, 'a workflow-only save cannot replay the queued job');
  f.complete();
  await f.call('/events');
  assert.deepEqual(f.events.map(event => event.data.status), ['queued', 'complete']);
  assert.equal(f.events[0].data.status, 'queued', 'previous Activity data remains a detached snapshot');
  const committed = await f.read();
  assert.deepEqual(committed.jobs.slice(0, 30), f.initial.jobs);
  assert.deepEqual(committed.workflows[0].prompt, prompt);
  assert.equal(committed.jobs.at(-1).status, 'complete');
  await f.restart();
  assert.deepEqual(await f.read(), committed);
  assert.equal((await f.call('/environments')).data.items[0].id, environment.id);
  assert.equal((await f.call('/workflows')).data.items[0].name, 'Renamed workflow');
  assert.equal((await f.call('/events')).data.jobs.at(-1).status, 'complete');
  assert.equal(f.events.length, 2, 'reopening the state keeps Activity reconstruction separate from save notifications');
});

test('Comfy can persist a later operation after an actual temporary-file write failure', async t => {
  const f = await fixture(t);
  await mkdir(f.statePath + '.tmp');
  await assert.rejects(f.register(), error => ['EISDIR', 'EACCES', 'EPERM'].includes(error.code));
  assert.deepEqual(await f.read(), f.initial, 'the previous state file remains readable after a failed write');
  assert.deepEqual((await f.call('/environments')).data.items, [], 'a failed registration is not published');
  await rm(f.statePath + '.tmp', { recursive: true });
  const workflow = await f.call('/workflows', { name: 'After retry', workflow: prompt });
  assert.equal(workflow.status, 201);
  const committed = await f.read();
  assert.equal(committed.workflows[0].name, 'After retry');
  assert.equal(committed.environments.length, 0, 'an unrelated save cannot commit the failed registration');
  assert.deepEqual(committed.jobs, f.initial.jobs);
  const environment = (await f.register()).data;
  await f.restart();
  assert.equal((await f.call('/environments')).data.items[0].id, environment.id, 'an explicit registration retry is persisted');
  assert.equal((await f.call('/workflows')).data.items[0].name, 'After retry');
});
