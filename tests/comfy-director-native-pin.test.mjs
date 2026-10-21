import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { createExternalDirectorNativePins } from '../backend/comfy-video-director-external.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const requestId = 'b2021021-2222-4000-8000-222222222222';
const input = environmentId => ({ kind: 'video', environmentId, requestId, operationId: requestId, workId: 'film-work', fingerprint: 'e'.repeat(64) });
const rowFor = value => ({ mcpComposerRequest: true, mcpComposerKind: value.kind, environmentId: value.environmentId,
  requestId: value.requestId, requestFingerprint: value.fingerprint, status: 'submitting' });
const workflow = { 1: { class_type: 'FixtureOutput', inputs: { text: 'Only a mocked native prompt' } } };
async function fixture(t) {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-stage-b2-2026-10-21', 'native-pin-tests');
  const dataDir = await mkdtemp(path.join(parent, 'native-'));
  let submitted = 0;
  const server = createServer(async (req, res) => {
    for await (const _ of req) { /* Drain the synthetic request. */ }
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/object_info') return res.end(JSON.stringify({ FixtureOutput: { input: { required: { text: ['STRING'] } }, output: [], output_node: true } }));
    if (req.url === '/system_stats') return res.end(JSON.stringify({ system: { comfyui_version: 'fixture' }, devices: [] }));
    if (req.url === '/prompt') return res.end(JSON.stringify({ prompt_id: 'fixture-' + ++submitted, number: submitted }));
    if (req.url.startsWith('/history')) return res.end('{}');
    if (req.url === '/queue') return res.end(JSON.stringify({ queue_pending: [], queue_running: [] }));
    res.statusCode = 404; res.end('{}');
  });
  await listenForFetch(server);
  let service = await createComfyService({ dataDir });
  const environment = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Native pin fixture', url: `http://127.0.0.1:${server.address().port}` } })).data;
  const statePath = path.join(dataDir, 'comfy', 'state.json');
  t.after(async () => { await service.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    assert.equal(path.dirname(dataDir), parent); assert.ok(path.basename(dataDir).startsWith('native-')); await rm(dataDir, { recursive: true, force: true }); });
  return { get service() { return service; }, environment, statePath,
    async restart(patch) { await service.close(); if (patch) { const state = JSON.parse(await readFile(statePath, 'utf8')); patch(state); await writeFile(statePath, JSON.stringify(state)); }
      service = await createComfyService({ dataDir }); },
    submit: body => service.handle({ method: 'POST', path: `/api/comfy/environments/${environment.id}/submit`, body: { workflow, ...body } }),
    read: async () => JSON.parse(await readFile(statePath, 'utf8')) };
}

test('native Director pins survive restart and the real bounded history prune until exact settlement', { timeout: 30000 }, async t => {
  const f = await fixture(t), value = input(f.environment.id);
  const row = await f.service.mcpComposerAdmission.reserve(value);
  await f.service.mcpComposerAdmission.pinDirector(value);
  row.status = 'complete'; row.promptId = 'retained-exact-native'; await f.service.mcpComposerAdmission.persist();
  await f.restart(state => { state.jobs.push(...Array.from({ length: 2001 }, (_, n) => ({ id: 'old-' + n, promptId: 'old-' + n,
    environmentId: f.environment.id, status: 'complete' }))); });
  assert.equal(f.service.mcpComposerAdmission.find(value).retainUntilDirectorSettled, true);
  await f.submit({ directorOwner: { forged: true }, retainUntilDirectorSettled: true });
  let stored = await f.read();
  assert.equal(stored.jobs.find(item => item.requestId === requestId).promptId, 'retained-exact-native');
  assert.equal(stored.jobs.some(item => item.id === 'old-0'), false, 'Ordinary history still uses its existing retention window.');
  const ordinary = stored.jobs.find(item => item.promptId === 'fixture-1');
  assert.equal(ordinary.directorOwner, undefined); assert.equal(ordinary.retainUntilDirectorSettled, undefined, 'Public submit data cannot pin a job.');
  await f.service.mcpComposerAdmission.unpinDirector(value);
  await f.submit(); stored = await f.read();
  assert.equal(stored.jobs.some(item => item.requestId === requestId), false, 'After owner settlement the exact old terminal row becomes eligible for ordinary pruning.');
});

test('private pin identity is exact, idempotent, cannot reserve missing jobs, and failed unpin remains retained', async () => {
  const value = input('env'), row = rowFor(value); let saves = 0, failSave = false;
  const pins = createExternalDirectorNativePins({ find: key => key.requestId === requestId ? row : undefined,
    assertEnvironment: id => assert.equal(id, 'env'), save: async () => { saves++; if (failSave) throw Error('fixture storage unavailable'); } });
  await pins.pinDirector(value); await pins.pinDirector(value);
  assert.deepEqual(row.directorOwner, { workId: value.workId, operationId: requestId, fingerprint: value.fingerprint });
  assert.equal(row.retainUntilDirectorSettled, true); assert.equal(saves, 2);
  await assert.rejects(pins.pinDirector({ ...value, kind: 'music' }), { statusCode: 400 });
  await assert.rejects(pins.pinDirector({ ...value, operationId: 'b2021021-3333-4000-8000-333333333333' }), { statusCode: 400 });
  await assert.rejects(pins.pinDirector({ ...value, workId: 'another-work' }), { statusCode: 409 });
  await assert.rejects(pins.pinDirector({ ...value, fingerprint: 'f'.repeat(64) }), { statusCode: 409 });
  const missing = 'b2021021-3333-4000-8000-333333333333';
  await assert.rejects(pins.pinDirector({ ...value, requestId: missing, operationId: missing }), { statusCode: 404 });
  failSave = true; await assert.rejects(pins.unpinDirector(value), /fixture storage unavailable/); assert.equal(row.retainUntilDirectorSettled, true);
  row.mcpComposerDispatchPrepared = true; await assert.rejects(pins.unpinDirector({ ...value, provenNotSubmitted: true, outcome: 'failed' }), { statusCode: 409 });
  delete row.mcpComposerDispatchPrepared;
  failSave = false; await pins.unpinDirector(value); await pins.unpinDirector(value); assert.equal(row.retainUntilDirectorSettled, false);
});

test('only trusted proven no-dispatch settlement makes an unacknowledged native reservation terminal', { timeout: 30000 }, async t => {
  const f = await fixture(t), value = input(f.environment.id), row = await f.service.mcpComposerAdmission.reserve(value);
  await f.service.mcpComposerAdmission.pinDirector(value); await f.restart();
  assert.equal(f.service.mcpComposerAdmission.find(value).status, 'unknown');
  await assert.rejects(f.service.mcpComposerAdmission.unpinDirector({ ...value, provenNotSubmitted: true }), { statusCode: 400 });
  await f.service.mcpComposerAdmission.unpinDirector({ ...value, provenNotSubmitted: true, outcome: 'canceled' });
  const settled = f.service.mcpComposerAdmission.find(value);
  assert.equal(settled.status, 'canceled'); assert.equal(settled.directorProvenNotSubmitted, true); assert.equal(settled.retainUntilDirectorSettled, false);
  settled.status = 'complete'; settled.promptId = 'acknowledged-native'; await f.service.mcpComposerAdmission.pinDirector(value);
  await assert.rejects(f.service.mcpComposerAdmission.unpinDirector({ ...value, provenNotSubmitted: true, outcome: 'failed' }), { statusCode: 409 });
  assert.equal(settled.retainUntilDirectorSettled, true); assert.equal(row.promptId, undefined);
});
