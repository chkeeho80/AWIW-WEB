import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyImageMcp } from '../backend/comfy-image-mcp.mjs';

const requestId = '019a021b-65db-7000-8000-111111111111';
const settings = () => ({ recipeId: 'fixture-image', prompt: '햇살이 드는 서점에서 책을 읽는 고양이', width: 1024, height: 1024,
  generation: { seed: 42, steps: 4, cfg: 1, sampler: 'euler', scheduler: 'normal' } });
const input = () => ({ requestId, settings: settings(), name: 'MCP image fixture' });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

async function fixture(t, { loseReply = false, prepareFailure = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-mcp-image-')), output = join(directory, 'output'), statePath = join(directory, 'state.json');
  await mkdir(join(output, 'MCP Images'), { recursive: true });
  await writeFile(join(output, 'MCP Images', 'result.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  let state = { jobs: [] }, service, prepareHold = null, indexHold = null;
  const calls = { prepared: [], generated: [], indexed: [], observed: [], native: 0 };
  const persist = async () => writeFile(statePath, JSON.stringify(state));
  const images = {
    catalog: async environmentId => ({ environment: { id: environmentId, name: 'Fixture', connection: 'connected' }, recipes: [{ id: 'fixture-image', available: true }], options: { output: { root: output } } }),
    prepare: async (environmentId, body) => { calls.prepared.push({ environmentId, body }); await prepareHold?.promise;
      if (prepareFailure) throw Object.assign(new Error('No compatible image model'), { statusCode: 409 });
      return { settings: { width: 1024, height: 1024, generation: { seed: 0, steps: 4, cfg: 1 }, ...body.settings } }; },
    generate: async (environmentId, body, admission) => {
      calls.generated.push({ environmentId, body });
      await admission.assertExecutionAdmission();
      const persisted = JSON.parse(await readFile(statePath, 'utf8'));
      assert.equal(persisted.jobs.find(row => row.mcpImageRequest === true).mcpImageDispatchPrepared, true, 'dispatch guard is durable before POST');
      calls.native++;
      if (loseReply) throw Object.assign(new Error('Native acknowledgement lost'), { statusCode: 504 });
      Object.assign(admission.jobReservation, { promptId: 'fixture-prompt', id: 'fixture-prompt', status: 'queued', origin: 'composer-image', recipeId: body.settings.recipeId,
        settings: body.settings, prompt: { private: 'raw graph' }, graph: { private: 'raw graph' }, files: [] });
      await persist(); return { prompt_id: 'fixture-prompt', job: admission.jobReservation };
    },
    getJob: async (environmentId, promptId) => { calls.observed.push({ environmentId, promptId }); return state.jobs.find(row => row.promptId === promptId); },
  };
  const create = () => createComfyImageMcp({ images, getEnvironment: id => { if (id !== 'env') throw Object.assign(new Error('Missing environment'), { statusCode: 404 }); return { id }; },
    getState: () => state, saveState: persist, getOutputLocation: async () => ({ root: output, browseable: true }),
    indexImage: async (filename, options) => { calls.indexed.push({ filename, options }); await indexHold?.promise; return { assetId: 'image_fixture', sourceId: 'gallery_source_fixture', path: filename }; } });
  service = create();
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { calls, output, directory, statePath, get service() { return service; }, get state() { return state; },
    holdPrepare() { prepareHold = deferred(); return prepareHold; }, holdIndex() { indexHold = deferred(); return indexHold; },
    finish() { Object.assign(state.jobs[0], { status: 'complete', outputsFinalized: true, files: [{ filename: 'result.png', subfolder: 'MCP Images', type: 'output', kind: 'images' }] }); },
    async restart() { await service.close(); state = JSON.parse(await readFile(statePath, 'utf8')); service = create(); },
  };
}

test('recipe-only generation uses the existing Image port and durably reuses the exact request across restart', async t => {
  const f = await fixture(t);
  const first = await f.service.generate('env', input());
  assert.equal(first.reused, false); assert.equal(first.status, 'queued'); assert.equal(first.promptId, 'fixture-prompt');
  assert.deepEqual(first.outputs, []); assert.equal(f.calls.native, 1);
  assert.equal(f.calls.generated[0].body.settings.output.format, 'png');
  assert.equal(f.calls.generated[0].body.settings.output.embedWorkflow, true);
  assert.equal(f.calls.generated[0].body.settings.output.subfolder, 'MCP Images');
  assert.equal(f.calls.generated[0].body.settings.includeUpscale, false);
  assert.equal(f.calls.generated[0].body.settings.includeRefiner, false);
  assert.doesNotMatch(JSON.stringify(first), /raw graph|private|output.*root|MCP Images/);
  await f.restart();
  const repeated = await f.service.generate('env', input());
  assert.equal(repeated.reused, true); assert.equal(repeated.promptId, 'fixture-prompt'); assert.equal(f.calls.native, 1);
  await assert.rejects(f.service.generate('env', { ...input(), settings: { ...settings(), prompt: 'Different intent' } }), { statusCode: 409 });
  assert.equal(f.calls.native, 1);
});

test('concurrent same-ID requests have one admission and preserve the generated job identity', async t => {
  const f = await fixture(t), gate = f.holdPrepare();
  const first = f.service.generate('env', input()), second = f.service.generate('env', input());
  gate.resolve();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.reused, false); assert.equal(b.reused, true); assert.equal(f.calls.native, 1);
  assert.equal(f.state.jobs.length, 1); assert.equal(f.state.jobs[0].mcpImageRequest, true);
});

test('lost native acknowledgement remains unknown and is never resubmitted after restart', async t => {
  const f = await fixture(t, { loseReply: true });
  await assert.rejects(f.service.generate('env', input()), { statusCode: 504 });
  await f.restart();
  const retained = await f.service.get('env', requestId);
  assert.equal(retained.status, 'unknown'); assert.equal(retained.promptId, null);
  assert.equal((await f.service.generate('env', input())).reused, true); assert.equal(f.calls.native, 1);
});

test('known preparation failure is retained without native dispatch and cannot become an implicit retry', async t => {
  const f = await fixture(t, { prepareFailure: true });
  await assert.rejects(f.service.generate('env', input()), { statusCode: 409 });
  assert.equal(f.calls.native, 0); await f.restart();
  assert.equal((await f.service.generate('env', input())).status, 'failed'); assert.equal(f.calls.native, 0);
});

test('strict inputs reject graph, paths, arbitrary outputs, processing and overlarge requests before work', async t => {
  const f = await fixture(t);
  const bad = [
    { ...input(), workflow: {} }, { ...input(), requestId: requestId.toUpperCase() },
    ...[{ output: { subfolder: '../elsewhere' } }, { loras: [] }, { includeUpscale: true }, { includeRefiner: true }, { width: 2056 }, { width: 257 },
      { prompt: '' }, { prompt: ' '.repeat(3) }, { modelName: 'C:\\private\\model.safetensors' }, { clipName1: '../private' }, { vaeName: 'https://example.com/a' },
      { generation: { batch_size: 20 } }, { generation: { steps: 101 } }, { generation: { cfg: 31 } }, { generation: { seed: -1 } },
    ].map(patch => ({ ...input(), settings: { ...settings(), ...patch } })),
  ];
  for (const body of bad) await assert.rejects(f.service.generate('env', body), { statusCode: 400 });
  await assert.rejects(f.service.generate('missing', input()), { statusCode: 404 });
  assert.equal(f.state.jobs.length, 0); assert.equal(f.calls.prepared.length, 0); assert.equal(f.calls.native, 0);
});

test('state and outputs are limited to exact MCP-admitted image requests', async t => {
  const f = await fixture(t); f.state.jobs.push({ environmentId: 'env', requestId, promptId: 'foreign', status: 'complete', origin: 'composer-image' });
  await assert.rejects(f.service.get('env', requestId), { statusCode: 404 });
  await assert.rejects(f.service.save('env', { requestId, fileIndex: 0 }), { statusCode: 404 });
  await f.service.generate('env', input());
  assert.equal((await f.service.get('env', requestId)).promptId, 'fixture-prompt');
  assert.equal(f.calls.observed.length, 1);
});

test('completed output registration verifies the real file and retains only an asset receipt', async t => {
  const f = await fixture(t); await f.service.generate('env', input());
  await assert.rejects(f.service.save('env', { requestId, fileIndex: 0 }), { statusCode: 409 });
  f.finish();
  const [a, b] = await Promise.all([f.service.save('env', { requestId, fileIndex: 0 }), f.service.save('env', { requestId, fileIndex: 0 })]);
  assert.deepEqual(a, b); assert.equal(f.calls.indexed.length, 1);
  assert.equal(a.outputs[0].url, '/api/comfy/environments/env/output?promptId=fixture-prompt&index=0');
  assert.deepEqual(a.asset, { assetId: 'image_fixture', sourceId: 'gallery_source_fixture', fileIndex: 0, url: '#assets/images?asset=image_fixture' });
  assert.ok(f.calls.indexed[0].options.expectedSignature); assert.equal(f.calls.indexed[0].options.outputRoot, f.output);
  assert.doesNotMatch(JSON.stringify(a), /raw graph|private|signature|outputRoot/);
  await f.restart();
  assert.equal((await f.service.get('env', requestId)).asset.assetId, 'image_fixture');
  await writeFile(join(f.output, 'MCP Images', 'result.png'), 'replacement image bytes');
  await assert.rejects(f.service.save('env', { requestId, fileIndex: 0 }), { statusCode: 409 });
  assert.equal(f.calls.indexed.length, 1);
});

test('registration rejects missing, preview, traversal, overlarge index and caller file locations', async t => {
  const f = await fixture(t); await f.service.generate('env', input()); f.finish();
  for (const body of [{ requestId, fileIndex: -1 }, { requestId, fileIndex: 100 }, { requestId, fileIndex: 0, path: 'elsewhere' }]) await assert.rejects(f.service.save('env', body), { statusCode: 400 });
  await assert.rejects(f.service.save('env', { requestId, fileIndex: 1 }), { statusCode: 404 });
  f.state.jobs[0].files[0].type = 'temp'; await assert.rejects(f.service.save('env', { requestId, fileIndex: 0 }), { statusCode: 404 });
  f.state.jobs[0].files[0].type = 'output'; f.state.jobs[0].files[0].subfolder = '../outside';
  await assert.rejects(f.service.save('env', { requestId, fileIndex: 0 }), { statusCode: 409 });
  f.state.jobs[0].files[0].subfolder = 'MCP Images';
  await rm(join(f.output, 'MCP Images', 'result.png'));
  await assert.rejects(f.service.save('env', { requestId, fileIndex: 0 }), { statusCode: 409 });
  assert.equal(f.calls.indexed.length, 0);
});

test('linked output directories are rejected before indexing', async t => {
  const f = await fixture(t); await f.service.generate('env', input()); f.finish();
  const elsewhere = join(f.directory, 'elsewhere'); await mkdir(elsewhere); await writeFile(join(elsewhere, 'result.png'), 'linked image');
  await symlink(elsewhere, join(f.output, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  f.state.jobs[0].files[0].subfolder = 'linked';
  await assert.rejects(f.service.save('env', { requestId, fileIndex: 0 }), { statusCode: 403 });
  assert.equal(f.calls.indexed.length, 0);
});

test('single-image save rejects a second output and changed bytes during registration', async t => {
  const f = await fixture(t); await f.service.generate('env', input()); f.finish();
  const hold = f.holdIndex(), pending = f.service.save('env', { requestId, fileIndex: 0 });
  while (!f.calls.indexed.length) await new Promise(done => setImmediate(done));
  await writeFile(join(f.output, 'MCP Images', 'result.png'), 'changed during indexing'); hold.resolve();
  await assert.rejects(pending, { statusCode: 409 }); assert.equal(f.state.jobs[0].mcpImageAsset, undefined);
});

test('deduplication truthfully describes the shared retained-job history without a generation quota', async t => {
  const f = await fixture(t); await f.service.generate('env', input());
  assert.equal((await f.service.generate('env', input())).deduplication, 'retained-job-history');
  assert.equal((await f.service.generate('env', input())).reused, true); assert.equal(f.calls.native, 1);
});

test('HTTP adapter recognizes only exact bounded routes and supported methods', async t => {
  const f = await fixture(t), base = '/api/comfy/environments/env/mcp-image';
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/comfy/environments/env/image/catalog' }), null);
  assert.equal((await f.service.handle({ method: 'GET', path: base + '/catalog' })).data.recipes[0].id, 'fixture-image');
  await assert.rejects(f.service.handle({ method: 'POST', path: base + '/catalog' }), { statusCode: 405 });
  await assert.rejects(f.service.handle({ method: 'GET', path: base + '/catalog', query: { path: 'private' } }), { statusCode: 400 });
  const result = await f.service.handle({ method: 'POST', path: base + '/generate', body: input() });
  assert.equal(result.status, 202); assert.equal(result.data.status, 'queued');
  assert.equal((await f.service.handle({ method: 'GET', path: base + '/jobs/' + requestId })).data.promptId, 'fixture-prompt');
  await f.service.close(); await assert.rejects(f.service.get('env', requestId), { statusCode: 503 });
});
