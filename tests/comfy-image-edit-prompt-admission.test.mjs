import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyService } from '../backend/comfy.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const workflow = { '1': { class_type: 'FixtureNode', inputs: {} } };
async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-edit-admission-'));
  let busy = false, guidanceBusy = false, becomeBusy = false, guidanceBecomeBusy = false, graphReads = 0, systemReads = 0, posted = 0, editOptions;
  const server = createServer(async (request, response) => {
    for await (const unused of request) { /* consume fixture body */ }
    response.setHeader('Content-Type', 'application/json');
    if (request.url === '/object_info') { graphReads++; if (becomeBusy) busy = true; if (guidanceBecomeBusy) guidanceBusy = true; return response.end(JSON.stringify({ FixtureNode: { input: {}, output: [] } })); }
    if (request.url === '/system_stats') { systemReads++; return response.end(JSON.stringify({ system: {}, devices: [] })); }
    if (request.url === '/prompt') { posted++; return response.end(JSON.stringify({ prompt_id: 'fixture-job', number: 0 })); }
    response.statusCode = 404; response.end('{}');
  });
  await listenForFetch(server);
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget { readyState = 1; close() { this.readyState = 3; } };
  const service = await createComfyService({ dataDir, promptAssist: () => ({ busy: () => busy }), imageEditGuidance: () => ({ busy: () => guidanceBusy }),
    resourceMonitor: { snapshot: async () => ({}), close() {} },
    serviceFactories: { imageEdits: options => { editOptions = options; return { handle: () => null, close() {} }; } } });
  const { item } = await service.environments.save({ name: 'Prompt admission fixture', url: `http://127.0.0.1:${server.address().port}/` });
  t.after(async () => { await service.close(); globalThis.WebSocket = originalWebSocket; server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.ok(resolve(dataDir).startsWith(resolve(tmpdir()) + sep)); await rm(dataDir, { recursive: true, force: true }); });
  return { service, item, editOptions, busy: value => { busy = value; }, becomeBusy: value => { becomeBusy = value; },
    guidanceBusy: value => { guidanceBusy = value; }, guidanceBecomeBusy: value => { guidanceBecomeBusy = value; },
    counts: () => ({ graphReads, systemReads, posted }) };
}

test('Comfy submission admission blocks while local edit translation reserves memory, including a race during graph reads', async t => {
  const f = await fixture(t); f.busy(true);
  await assert.rejects(f.service.execution.submit(f.item.id, { workflow }), { code: 'prompt_assist_busy' });
  assert.deepEqual(f.counts(), { graphReads: 0, systemReads: 0, posted: 0 });
  f.busy(false); f.becomeBusy(true);
  await assert.rejects(f.service.execution.submit(f.item.id, { workflow }), { code: 'prompt_assist_busy' });
  assert.equal(f.counts().posted, 0);
  f.busy(false); f.becomeBusy(false);
  assert.equal((await f.service.execution.submit(f.item.id, { workflow })).prompt_id, 'fixture-job');
  assert.equal(f.counts().posted, 1);
});

test('Comfy submission cannot overlap optional editing-image analysis, including a dispatch preparation race', async t => {
  const f = await fixture(t); f.guidanceBusy(true);
  await assert.rejects(f.service.execution.submit(f.item.id, { workflow }), { code: 'edit_guidance_busy' });
  assert.deepEqual(f.counts(), { graphReads: 0, systemReads: 0, posted: 0 });
  f.guidanceBusy(false); f.guidanceBecomeBusy(true);
  await assert.rejects(f.service.execution.submit(f.item.id, { workflow }), { code: 'edit_guidance_busy' }); assert.equal(f.counts().posted, 0);
  f.guidanceBusy(false); f.guidanceBecomeBusy(false);
  assert.equal((await f.service.execution.submit(f.item.id, { workflow })).prompt_id, 'fixture-job'); assert.equal(f.counts().posted, 1);
});

test('immediate image-edit resource preflight always reads fresh Comfy system stats rather than a supplied inspection snapshot', async t => {
  const f = await fixture(t);
  await f.editOptions.readResourceAssessment(f.item.id, 'native-inpaint', { ...f.item, connection: 'connected', checkedAt: new Date().toISOString(), system: { system: {}, devices: [] } });
  assert.equal(f.counts().systemReads, 1);
  await f.editOptions.readResourceAssessment(f.item.id, 'native-inpaint', { ...f.item, connection: 'connected' });
  assert.equal(f.counts().systemReads, 2);
});
