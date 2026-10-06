import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyResourceOperations } from '../backend/comfy-resource-operations.mjs';
import { createComfyResourceHttpHandler } from '../backend/comfy-http.mjs';
import { createComfyResourceMonitor } from '../backend/comfy-resources.mjs';
import { createComfyService } from '../backend/comfy.mjs';

const sample = () => ({ sampledAt: '2026-10-01T00:00:00.000Z', cpu: { usagePercent: 12 },
  memory: { usedBytes: 1024, totalBytes: 4096 }, gpus: [], gpuStatus: 'unavailable', intervalMs: 2000 });
const status = code => error => error.statusCode === code;

test('resource operations reject invalid and pre-cancelled requests before touching the sampler', async () => {
  let reads = 0, closing = false;
  const operations = createComfyResourceOperations({ readSnapshot: () => { reads++; return sample(); }, isClosing: () => closing });
  assert.equal(Object.isFrozen(operations), true);
  for (const input of [null, [], 'value', { environmentId: 'environment' }, { path: '/arbitrary' }]) {
    await assert.rejects(operations.readResources(input), status(400));
  }
  for (const options of [null, [], { signal: {} }, { force: true }]) await assert.rejects(operations.readResources({}, options), status(400));
  let getterReads = 0;
  await assert.rejects(operations.readResources({}, { get signal() { getterReads++; throw new Error('Do not execute'); } }), status(400));
  await assert.rejects(operations.readResources({ [Symbol('field')]: 1 }), status(400));
  assert.equal(getterReads, 0);
  await assert.rejects(operations.readResources({}, { signal: AbortSignal.abort() }), status(499));
  assert.equal(reads, 0);
  await operations.readResources(); assert.equal(reads, 1);
  closing = true;
  await assert.rejects(operations.readResources(), status(503)); assert.equal(reads, 1);
});

test('direct resource reads and HTTP share detached results and propagate sampler failures', async () => {
  const value = sample(); let reads = 0, failure;
  const operations = createComfyResourceOperations({ readSnapshot: () => { reads++; if (failure) throw failure; return value; } });
  const handle = createComfyResourceHttpHandler({ operations });
  const direct = await operations.readResources();
  const response = await handle({ method: 'GET', path: '/api/comfy/system/resources' });
  assert.deepEqual(response.data, direct);
  direct.cpu.usagePercent = 100; response.data.memory.usedBytes = 999;
  assert.deepEqual(value, sample());
  const before = reads;
  assert.equal(await handle({ method: 'GET', path: '/api/unrelated' }), null);
  await assert.rejects(handle({ method: 'POST', path: '/api/comfy/system/resources' }), status(405));
  assert.equal(reads, before);
  failure = Object.assign(new Error('Owner is closing'), { statusCode: 503 });
  await assert.rejects(operations.readResources(), error => error === failure);
  await assert.rejects(handle({ method: 'GET', path: '/api/comfy/system/resources' }), error => error === failure);
});

test('cancelled direct and HTTP readers leave the shared GPU query running for remaining callers', async t => {
  let callback, child, queries = 0;
  const monitor = createComfyResourceMonitor({
    systemOs: { platform: () => 'win32', cpus: () => [], totalmem: () => 4096, freemem: () => 1024 },
    execFileImpl: (_file, _args, _options, finish) => {
      queries++; callback = finish; child = new EventEmitter(); child.exitCode = null; child.kills = 0;
      child.kill = () => { child.kills++; child.exitCode = 1; child.emit('close'); return true; };
      return child;
    }, clock: () => 0,
  });
  t.after(() => monitor.close());
  const operations = createComfyResourceOperations({ readSnapshot: () => monitor.snapshot() });
  const handle = createComfyResourceHttpHandler({ operations });
  const directController = new AbortController(), httpController = new AbortController();
  const direct = operations.readResources({}, { signal: directController.signal });
  const http = handle({ method: 'GET', path: '/api/comfy/system/resources', signal: httpController.signal });
  const remaining = operations.readResources();
  assert.equal(queries, 1);
  const directRejected = assert.rejects(direct, status(499)), httpRejected = assert.rejects(http, status(499));
  directController.abort(); httpController.abort();
  await Promise.all([directRejected, httpRejected]); assert.equal(child.kills, 0);
  callback(null, 'GPU-test, Test GPU, 30, 1024, 8192, 40\n'); child.exitCode = 0; child.emit('close');
  const result = await remaining;
  assert.equal(result.gpus[0].usagePercent, 30);
  const cached = await operations.readResources(); cached.gpus[0].usagePercent = 99;
  assert.equal((await operations.readResources()).gpus[0].usagePercent, 30);
  assert.equal(queries, 1);
});

test('cancelled waiting callers consume late sampler errors and release abort listeners', async () => {
  let rejectSample, listenerCount = 0;
  const controller = new AbortController(), signal = controller.signal;
  const add = signal.addEventListener.bind(signal), remove = signal.removeEventListener.bind(signal);
  signal.addEventListener = (name, callback, options) => { listenerCount++; return add(name, callback, options); };
  signal.removeEventListener = (name, callback) => { listenerCount--; return remove(name, callback); };
  const operations = createComfyResourceOperations({ readSnapshot: () => new Promise((_, reject) => { rejectSample = reject; }) });
  const call = operations.readResources({}, { signal });
  const rejected = assert.rejects(call, status(499)); controller.abort(); await rejected;
  assert.equal(listenerCount, 0);
  rejectSample(new Error('Late owner failure')); await new Promise(resolve => setImmediate(resolve));
  assert.equal(listenerCount, 0);
});

test('Comfy public resources require no environment, preserve HTTP and reject new reads when stopping', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-resource-port-'));
  let reads = 0, closes = 0;
  const service = await createComfyService({ dataDir, resourceMonitor: {
    snapshot: async () => { reads++; return sample(); }, close: async () => { closes++; },
  } });
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const files = await readdir(join(dataDir, 'comfy'));
  assert.equal(Object.isFrozen(service.resources), true);
  assert.deepEqual(await service.resources.readResources(), sample());
  assert.deepEqual(await service.handle({ method: 'GET', path: '/api/comfy/system/resources' }), { data: sample() });
  assert.deepEqual(await readdir(join(dataDir, 'comfy')), files);
  assert.equal(reads, 2);
  service.stop();
  await assert.rejects(service.resources.readResources(), status(503));
  await assert.rejects(service.handle({ method: 'GET', path: '/api/comfy/system/resources' }), status(503));
  assert.equal(reads, 2);
  const first = service.close(); assert.equal(first, service.close()); await first;
  assert.equal(closes, 1);
});
