import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyResourceMonitor, parseNvidiaResources } from '../backend/comfy-resources.mjs';
import { createComfyService } from '../backend/comfy.mjs';

const MiB = 1024 ** 2, GiB = 1024 ** 3;
const core = (user, idle, extra = {}) => ({ times: { user, idle, nice: 0, sys: 0, irq: 0, ...extra } });
const gpuOutput = 'GPU-first, NVIDIA Example, 25, 1024, 16384, 41\n';
function fixture({ platform = 'win32', output = gpuOutput, error, deferred = false, timeoutMs = 1500 } = {}) {
  let elapsed = 0, cores = [core(100, 900), core(100, 900)], memoryFree = 24 * GiB, reads = 0;
  const commands = [], replies = [];
  const systemOs = { platform: () => platform, cpus: () => { reads++; return cores; }, totalmem: () => 32 * GiB, freemem: () => memoryFree };
  const execFileImpl = (file, args, options, callback) => {
    const child = new EventEmitter(); child.exitCode = null; child.kills = 0;
    child.kill = () => { child.kills++; queueMicrotask(() => { child.exitCode = 1; child.emit('close', 1); }); return true; };
    commands.push({ file, args, options, child });
    const reply = (failure = error, stdout = output) => { callback(failure, stdout); child.exitCode = failure ? 1 : 0; child.emit('close', child.exitCode); };
    replies.push(reply); if (!deferred) queueMicrotask(() => reply());
    return child;
  };
  const monitor = createComfyResourceMonitor({ systemOs, execFileImpl, clock: () => elapsed, now: () => new Date(Date.UTC(2026, 8, 24) + elapsed), gpuTimeoutMs: timeoutMs });
  return { monitor, commands, replies, get reads() { return reads; }, advance(ms, nextCores = cores) { elapsed += ms; cores = nextCores; }, setFree(value) { memoryFree = value; } };
}

test('CPU uses elapsed counters across all cores; first sample and reset/hotplug are unavailable', async () => {
  const f = fixture({ platform: 'darwin' });
  let value = await f.monitor.snapshot(); assert.equal(value.cpu.usagePercent, null);
  assert.deepEqual(value.memory, { usedBytes: 8 * GiB, totalBytes: 32 * GiB });
  f.advance(2000, [core(150, 950), core(100, 1000)]); value = await f.monitor.snapshot();
  assert.equal(value.cpu.usagePercent, 25); assert.equal(value.intervalMs, 2000);
  f.advance(2000); assert.equal((await f.monitor.snapshot()).cpu.usagePercent, null, 'unchanged counters have no measurable interval');
  f.advance(2000, [core(1, 1), core(1, 1)]); assert.equal((await f.monitor.snapshot()).cpu.usagePercent, null);
  f.advance(2000, [core(2, 2)]); assert.equal((await f.monitor.snapshot()).cpu.usagePercent, null);
  assert.equal(f.commands.length, 0, 'non-NVIDIA platforms have no command polling');
  await f.monitor.close();
});

test('GPU CSV preserves separate adapters, quoted names and unknown sensor values', () => {
  const rows = parseNvidiaResources('GPU-1, "NVIDIA, Example", 30, 2048, 32768, 45\nGPU-2, NVIDIA Example, [N/A], N/A, 8192, [Not Supported]\nmalformed\n');
  assert.deepEqual(rows, [
    { id: 'GPU-1', name: 'NVIDIA, Example', usagePercent: 30, memoryUsedBytes: 2048 * MiB, memoryTotalBytes: 32768 * MiB, temperatureC: 45 },
    { id: 'GPU-2', name: 'NVIDIA Example', usagePercent: null, memoryUsedBytes: null, memoryTotalBytes: 8192 * MiB, temperatureC: null },
  ]);
  const invalid = parseNvidiaResources('GPU-x, Example, 999, -1, 1e999, hot\nGPU-y, Example, 0, 4096, 2048, 400\n');
  assert.equal(invalid[0].usagePercent, null); assert.equal(invalid[0].memoryTotalBytes, null);
  assert.equal(invalid[1].memoryUsedBytes, null); assert.equal(invalid[1].temperatureC, null);
  for (const output of ['', 'No devices were found', 'one,two,three', 'GPU-a,"unclosed, 30, 1, 2, 40', 'x'.repeat(65537)]) assert.deepEqual(parseNvidiaResources(output), []);
});

test('CPU sampling resumes with a fresh baseline after a long hidden or inactive period', async () => {
  const f = fixture({ platform: 'darwin' }); await f.monitor.snapshot();
  f.advance(2000, [core(150, 950), core(150, 950)]); assert.equal((await f.monitor.snapshot()).cpu.usagePercent, 50);
  f.advance(11000, [core(600, 2000), core(600, 2000)]); assert.equal((await f.monitor.snapshot()).cpu.usagePercent, null);
  f.advance(2000, [core(700, 2100), core(700, 2100)]); assert.equal((await f.monitor.snapshot()).cpu.usagePercent, 50);
  await f.monitor.close();
});

test('snapshots share in-flight GPU work, cache for two seconds and never mutate cached results', async () => {
  const f = fixture({ deferred: true });
  const first = f.monitor.snapshot(), second = f.monitor.snapshot();
  assert.equal(f.commands.length, 1); assert.equal(f.reads, 1);
  const invocation = f.commands[0]; assert.equal(invocation.file, 'nvidia-smi');
  assert.deepEqual(invocation.args, ['--query-gpu=uuid,name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits']);
  assert.equal(invocation.options.shell, false); assert.equal(invocation.options.windowsHide, true);
  assert.equal(invocation.options.timeout, 1500); assert.equal(invocation.options.maxBuffer, 65536);
  f.replies[0](); const one = await first, two = await second;
  assert.deepEqual(one, two); assert.notEqual(one, two);
  one.gpus[0].name = 'mutated'; f.advance(1999);
  assert.equal((await f.monitor.snapshot()).gpus[0].name, 'NVIDIA Example'); assert.equal(f.commands.length, 1);
  f.advance(1); const refreshed = f.monitor.snapshot(); assert.equal(f.commands.length, 2); f.replies[1]();
  assert.notEqual((await refreshed).sampledAt, two.sampledAt);
  f.advance(20000); await new Promise(done => setTimeout(done, 10)); assert.equal(f.commands.length, 2, 'no background timer launches work');
  await f.monitor.close();
});

test('missing or malformed GPU data backs off while CPU and RAM still update', async () => {
  for (const settings of [{ error: Object.assign(new Error('missing'), { code: 'ENOENT' }) }, { output: 'invalid CSV' }]) {
    const f = fixture(settings); let value = await f.monitor.snapshot();
    assert.equal(value.gpuStatus, 'unavailable'); assert.deepEqual(value.gpus, []);
    f.advance(2000, [core(150, 950), core(150, 950)]); f.setFree(20 * GiB);
    value = await f.monitor.snapshot(); assert.equal(value.cpu.usagePercent, 50); assert.equal(value.memory.usedBytes, 12 * GiB); assert.equal(f.commands.length, 1);
    f.advance(28000); await f.monitor.snapshot(); assert.equal(f.commands.length, 2, 'first retry is after 30 seconds');
    f.advance(30000); await f.monitor.snapshot(); assert.equal(f.commands.length, 2, 'second failure waits 60 seconds');
    f.advance(30000); await f.monitor.snapshot(); assert.equal(f.commands.length, 3);
    await f.monitor.close();
  }
});

test('GPU query duration does not turn two-second browser polling into four-second telemetry', async () => {
  const f = fixture({ deferred: true }); const first = f.monitor.snapshot();
  f.advance(100); f.replies[0](); await first;
  f.advance(1900, [core(150, 950), core(150, 950)]);
  const second = f.monitor.snapshot(); assert.equal(f.commands.length, 2);
  f.replies[1](); assert.equal((await second).cpu.usagePercent, 50);
  await f.monitor.close();
});

test('GPU timeout is bounded, terminates only its query and does not block CPU/memory snapshots', async () => {
  const f = fixture({ deferred: true, timeoutMs: 10 });
  const result = await f.monitor.snapshot();
  assert.equal(result.gpuStatus, 'unavailable'); assert.equal(result.memory.totalBytes, 32 * GiB);
  assert.equal(f.commands[0].child.kills, 1);
  await f.monitor.close();
});

test('closing aborts an in-flight query and closes without starting new monitoring work', async () => {
  const f = fixture({ deferred: true }); const pending = f.monitor.snapshot();
  await f.monitor.close(); assert.equal((await pending).gpuStatus, 'unavailable');
  assert.ok(f.commands[0].child.kills >= 1); assert.equal(f.commands[0].child.exitCode, 1);
  await assert.rejects(f.monitor.snapshot(), error => error.statusCode === 503); assert.equal(f.commands.length, 1);
});

test('local resources route works without an environment or Comfy connection and persists no samples', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-resources-')); let calls = 0, closes = 0, closed = false;
  const expected = { sampledAt: '2026-09-24T00:00:00.000Z', cpu: { usagePercent: 12 }, memory: { usedBytes: GiB, totalBytes: 32 * GiB }, gpus: [], gpuStatus: 'unavailable', intervalMs: 2000 };
  const service = await createComfyService({ dataDir, resourceMonitor: { snapshot: async () => { calls++; return expected; }, close: async () => { closes++; } } });
  t.after(async () => { if (!closed) await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const filesBefore = await readdir(join(dataDir, 'comfy'));
  assert.deepEqual(await service.handle({ method: 'GET', path: '/api/comfy/system/resources' }), { data: expected });
  assert.equal(calls, 1); assert.deepEqual(await readdir(join(dataDir, 'comfy')), filesBefore);
  await assert.rejects(service.handle({ method: 'POST', path: '/api/comfy/system/resources', body: {} }), error => error.statusCode === 405);
  assert.equal(calls, 1); await service.close(); closed = true; assert.equal(closes, 1);
});
