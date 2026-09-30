import test from 'node:test';
import assert from 'node:assert/strict';
import { buildComfyRecommendation, createComfySystemInspector } from '../backend/comfy-system.mjs';

const GiB = 1024 ** 3;
function fixture({ platform = 'win32', arch = 'x64', replies = {}, fs = {} } = {}) {
  const calls = [], paths = [], selectedPath = platform === 'win32' ? 'D:\\Selected folder' : '/selected/folder';
  const systemOs = { platform: () => platform, arch: () => arch, version: () => 'Fixture OS', cpus: () => Array.from({ length: 8 }, () => ({ model: 'Fixture CPU' })), totalmem: () => 32 * GiB, availableParallelism: () => 8 };
  const fileSystem = {
    async realpath(value) { paths.push(value); return value; },
    async stat() { return { isDirectory: () => true }; },
    async statfs() { return { bsize: 4096n, blocks: 1000000n, bavail: 200000n, bfree: 250000n }; },
    ...fs,
  };
  const execFileImpl = (file, args, options, callback) => {
    calls.push({ file, args, options });
    const reply = replies[file];
    queueMicrotask(() => reply instanceof Error ? callback(reply) : reply === undefined ? callback(Object.assign(new Error('Not installed'), { code: 'ENOENT' })) : callback(null, reply));
  };
  return { inspect: createComfySystemInspector({ systemOs, execFileImpl, fileSystem, cwd: () => selectedPath }), calls, paths, selectedPath };
}

test('Windows combines NVIDIA accurate VRAM and adapter inventory without collapsing identical physical GPUs', async () => {
  const f = fixture({ replies: {
    'nvidia-smi': 'NVIDIA GeForce RTX 5090, 32607, 616.92\nNVIDIA GeForce RTX 5090, 32607, 616.92\n',
    'powershell.exe': JSON.stringify([{ Name: 'NVIDIA GeForce RTX 5090', AdapterRAM: 4293918720 }, { Name: 'NVIDIA GeForce RTX 5090', AdapterRAM: 4293918720 }, { Name: 'AMD Radeon Graphics', AdapterCompatibility: 'Advanced Micro Devices, Inc.', DriverVersion: '32.0' }]),
  } });
  const result = await f.inspect({ path: f.selectedPath });
  assert.equal(result.gpus.length, 3); assert.equal(result.gpus[0].vramBytes, 32607 * 1024 ** 2);
  assert.equal(result.gpus[1].vramBytes, result.gpus[0].vramBytes); assert.equal(result.gpus[2].vramBytes, null);
  assert.equal(result.recommendation.method, 'portable'); assert.equal(result.recommendation.accelerator, 'nvidia');
  assert.equal(result.cpu.cores, 8); assert.equal(result.memory.totalBytes, 32 * GiB);
  assert.ok(result.issues.some(issue => issue.code === 'gpu-memory-unavailable'));
});

test('failed NVIDIA query falls back to Windows inventory and never trusts wrapped AdapterRAM', async () => {
  const f = fixture({ replies: { 'powershell.exe': JSON.stringify({ Name: 'NVIDIA RTX 4090', AdapterCompatibility: 'NVIDIA', AdapterRAM: 4293918720, DriverVersion: '31.0' }) } });
  const result = await f.inspect();
  assert.equal(result.gpus[0].vendor, 'nvidia'); assert.equal(result.gpus[0].vramBytes, null);
  assert.equal(result.recommendation.method, 'portable'); assert.equal(result.gpus[0].driverVersion, '31.0');
});

test('partial NVIDIA detection matches a named adapter before consuming a different NVIDIA device', async () => {
  const f = fixture({ replies: {
    'nvidia-smi': 'NVIDIA RTX A4000, 16376, 570.1\n',
    'powershell.exe': JSON.stringify([{ Name: 'NVIDIA GeForce RTX 4090' }, { Name: 'NVIDIA RTX A4000' }]),
  } });
  const result = await f.inspect();
  assert.deepEqual(result.gpus.map(gpu => gpu.name), ['NVIDIA RTX A4000', 'NVIDIA GeForce RTX 4090']);
  assert.equal(result.gpus[0].vramBytes, 16376 * 1024 ** 2); assert.equal(result.gpus[1].vramBytes, null);
});

test('unavailable or timed-out GPU tools keep memory/storage usable and never label the machine CPU-only', async () => {
  const f = fixture({ replies: { 'powershell.exe': Object.assign(new Error('Timed out'), { killed: true }) } });
  const result = await f.inspect();
  assert.deepEqual(result.gpus, []); assert.equal(result.recommendation.accelerator, 'unknown');
  assert.equal(result.recommendation.method, 'review'); assert.equal(result.recommendation.reason, 'unknown-gpu');
  assert.ok(result.issues.some(issue => issue.code === 'gpu-scan-timeout'));
  assert.ok(result.storage.freeBytes > 0); assert.equal(result.memory.totalBytes, 32 * GiB);
});

test('a successful empty inventory is still unknown and malformed responses do not fail the entire scan', async () => {
  for (const response of ['[]', '{bad json']) {
    const f = fixture({ replies: { 'powershell.exe': response, 'nvidia-smi': '' } });
    const result = await f.inspect(); assert.equal(result.recommendation.accelerator, 'unknown');
    assert.ok(result.issues.some(issue => issue.code === 'gpu-unknown'));
  }
});

test('Linux PCI inventory includes AMD and Intel, preserves NVIDIA VRAM, and recommends manual setup', async () => {
  const f = fixture({ platform: 'linux', replies: {
    'nvidia-smi': 'NVIDIA RTX A4000, 16376, 570.1\n',
    lspci: '01:00.0 "VGA compatible controller" "NVIDIA Corporation" "GA104 [RTX A4000]"\n02:00.0 "Display controller" "Advanced Micro Devices, Inc. [AMD/ATI]" "Navi 31"\n03:00.0 "VGA compatible controller" "Intel Corporation" "Arc A770"\n04:00.0 "Audio device" "Intel Corporation" "Audio"',
  } });
  const result = await f.inspect(); assert.deepEqual(result.gpus.map(gpu => gpu.vendor), ['nvidia', 'amd', 'intel']);
  assert.equal(result.gpus[0].vramBytes, 16376 * 1024 ** 2); assert.equal(result.recommendation.method, 'manual');
  assert.equal(result.recommendation.reason, 'linux');
});

test('Apple Silicon unified RAM is not presented as dedicated VRAM', async () => {
  const f = fixture({ platform: 'darwin', arch: 'arm64', replies: { '/usr/sbin/system_profiler': JSON.stringify({ SPDisplaysDataType: [{ sppci_model: 'Apple M4', spdisplays_vendor: 'sppci_vendor_Apple', spdisplays_vram_shared: '32 GB' }] }) } });
  const result = await f.inspect(); assert.equal(result.gpus[0].vendor, 'apple'); assert.equal(result.gpus[0].vramBytes, null);
  assert.equal(result.memory.totalBytes, 32 * GiB); assert.equal(result.recommendation.reason, 'apple-silicon');
  assert.ok(result.issues.some(issue => issue.code === 'gpu-unified-memory'));
});

test('storage reports the selected existing filesystem and user-available blocks rather than all free blocks', async () => {
  const f = fixture(); const result = await f.inspect({ path: f.selectedPath });
  assert.deepEqual(f.paths, [f.selectedPath]); assert.equal(result.storage.path, f.selectedPath);
  assert.equal(result.storage.totalBytes, 4096 * 1000000); assert.equal(result.storage.freeBytes, 4096 * 200000);
});

test('missing, non-directory and unavailable storage return explicit partial-result issues without creating folders', async () => {
  for (const [fs, code] of [
    [{ realpath: async () => { throw Object.assign(new Error('Missing'), { code: 'ENOENT' }); } }, 'storage-path-not-found'],
    [{ stat: async () => ({ isDirectory: () => false }) }, 'storage-not-directory'],
    [{ statfs: async () => { throw Object.assign(new Error('Denied'), { code: 'EACCES' }); } }, 'storage-unavailable'],
  ]) {
    const f = fixture({ fs }); const result = await f.inspect(); assert.equal(result.storage, null);
    assert.ok(result.issues.some(issue => issue.code === code));
  }
});

test('only fixed command arguments run, paths never reach commands, and subprocesses are bounded and hidden', async () => {
  const f = fixture(); const selected = 'D:\\Folder; Write-Output hacked'; await f.inspect({ path: selected });
  assert.ok(f.calls.length === 2);
  for (const call of f.calls) {
    assert.equal(call.options.shell, false); assert.equal(call.options.windowsHide, true);
    assert.equal(call.options.timeout, 5000); assert.equal(call.options.maxBuffer, 1024 ** 2);
    assert.ok(!call.args.some(arg => arg.includes(selected)));
    assert.ok(!call.args.some(arg => /AdapterRAM/.test(arg)));
  }
  assert.deepEqual(f.calls.find(call => call.file === 'nvidia-smi').args, ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits']);
});

test('relative, network and invalid storage paths are rejected without being resolved', async () => {
  const f = fixture();
  for (const value of ['relative', '\\\\server\\share', '//server/share', 'D:\\x\0y', 42]) await assert.rejects(f.inspect({ path: value }), error => error.statusCode === 400 && error.code === 'invalid-storage-path');
  assert.deepEqual(f.paths, []);
  assert.deepEqual(f.calls, []);
});

test('pure recommendations separate known vendors, Apple Silicon, explicit CPU confirmation and unsupported platforms', () => {
  for (const accelerator of ['nvidia', 'amd', 'intel']) {
    const result = buildComfyRecommendation({ platform: 'win32', arch: 'x64', gpus: [{ vendor: accelerator }] });
    assert.equal(result.method, 'portable'); assert.equal(result.accelerator, accelerator); assert.equal(result.reason, 'windows-gpu');
    assert.match(result.guideUrl, /^https:\/\/docs\.comfy\.org\//);
  }
  assert.equal(buildComfyRecommendation({ platform: 'win32', arch: 'arm64', gpus: [{ vendor: 'intel' }] }).method, 'review');
  assert.equal(buildComfyRecommendation({ platform: 'darwin', arch: 'arm64' }).accelerator, 'apple');
  assert.equal(buildComfyRecommendation({ platform: 'linux', arch: 'x64', cpuOnlyConfirmed: true }).reason, 'cpu-only');
  assert.equal(buildComfyRecommendation({ platform: 'linux', arch: 'x64' }).accelerator, 'unknown');
  assert.equal(buildComfyRecommendation({ platform: 'freebsd', arch: 'x64' }).reason, 'unsupported-platform');
});
