import assert from 'node:assert/strict';
import test from 'node:test';
import { assessImageEditResources } from '../backend/comfy-image-edit-resources.mjs';

const GIB = 1024 ** 3, now = Date.parse('2026-10-03T00:00:00Z'), at = new Date(now).toISOString();
function fixture({ ramFree = 32 * GIB, vramFree = 8 * GIB, argv = ['main.py'], url = 'http://127.0.0.1:8188', checkedAt = at } = {}) {
  return { now, engine: 'native-inpaint', connection: { connection: 'connected', url, checkedAt,
    system: { system: { ram_total: 64 * GIB, ram_free: ramFree, argv },
      devices: [{ name: 'cuda:0 NVIDIA GeForce RTX 5090', type: 'cuda', index: 0,
        vram_total: 32 * GIB, vram_free: vramFree, torch_vram_total: 25 * GIB, torch_vram_free: 5 * GIB }] } },
    host: { sampledAt: at, memory: { totalBytes: 64 * GIB, usedBytes: 32 * GIB }, cpu: { usagePercent: 10 },
      gpus: [{ name: 'NVIDIA GeForce RTX 5090', memoryTotalBytes: 32 * GIB, memoryUsedBytes: 24 * GIB }] } };
}
const codes = result => result.issues.map(issue => issue.code);

test('available hardware permits editing; minimum requirements remain unpublished and app thresholds are identified', () => {
  const result = assessImageEditResources(fixture());
  assert.equal(result.canGenerate, true); assert.equal(result.status, 'ready');
  assert.equal(result.memoryMode.id, 'automatic'); assert.equal(result.memoryMode.offloadEnabled, true);
  assert.equal(result.guidance.officialMinimumVramGiB, null); assert.equal(result.guidance.officialMinimumRamGiB, null);
  assert.equal(result.guidance.samplingResolution, 1024); assert.equal(result.policy.source, 'AWIW safety heuristic');
});

test('almost full VRAM and reusable torch memory never block same-model reuse', () => {
  const result = assessImageEditResources(fixture({ vramFree: GIB / 8 }));
  assert.equal(result.canGenerate, true); assert.equal(result.status, 'caution');
  assert.deepEqual(codes(result), ['vram_pressure']); assert.equal(result.hardware.gpu.torchReusableBytes, 5 * GIB);
});

test('FLUX.3 resource guidance names its actual reference workflow without inheriting Union weights or limits', () => {
  const result = assessImageEditResources({ ...fixture({ argv: ['main.py', '--gpu-only'] }), engine: 'flux3-reference-edit' });
  assert.equal(result.canGenerate, true);
  assert.equal(result.engine, 'flux3-reference-edit');
  assert.equal(result.guidance.controlBranchApproxBytes, 0);
  assert.equal(result.guidance.samplingMegapixels, 1);
  assert.equal(result.guidance.officialMinimumVramGiB, null);
  assert.equal(result.guidance.officialMinimumRamGiB, null);
  assert.match(result.guidance.sourceUrl, /image_flux3_klein_distilled_image_edit/);
  assert.ok(!codes(result).includes('union_offload_disabled'));
  const pressure = assessImageEditResources({ ...fixture({ ramFree: GIB }), engine: 'flux3-reference-edit' });
  assert.equal(pressure.canGenerate, false, 'Live host pressure still uses the existing common policy');
});

test('fresh RAM danger blocks at 95 percent or less than 2 GiB free, with elevation at 85 percent', () => {
  let result = assessImageEditResources(fixture({ ramFree: 3 * GIB }));
  assert.equal(result.canGenerate, false); assert.equal(result.status, 'blocked'); assert.ok(codes(result).includes('ram_pressure_high'));
  const small = fixture({ ramFree: Math.round(1.9 * GIB) }); small.connection.system.system.ram_total = 8 * GIB;
  assert.equal(assessImageEditResources(small).canGenerate, false);
  result = assessImageEditResources(fixture({ ramFree: 9 * GIB }));
  assert.equal(result.canGenerate, true); assert.ok(codes(result).includes('ram_pressure_elevated'));
});

test('Fun Union with actual high VRAM or GPU only flags blocks at 32 GiB, but reference edit is unaffected by that rule', () => {
  for (const flag of ['--highvram', '--gpu-only']) {
    const input = fixture({ argv: ['main.py', flag] });
    input.launchConfig = { memory: 'conserve_vram' }; input.launchContext = { configSource: 'running' };
    const result = assessImageEditResources(input);
    assert.equal(result.canGenerate, false); assert.equal(result.memoryMode.source, 'comfy-system-argv');
    assert.ok(codes(result).includes('union_offload_disabled'));
    assert.equal(assessImageEditResources({ ...input, engine: 'reference-edit' }).canGenerate, true);
  }
});

test('large GPU without offloading cautions; app never declares a hardware benchmark', () => {
  const input = fixture({ argv: ['main.py', '--highvram'] }); input.connection.system.devices[0].vram_total = 48 * GIB;
  const result = assessImageEditResources(input);
  assert.equal(result.canGenerate, true); assert.ok(codes(result).includes('union_memory_caution'));
  assert.equal(result.guidance.officialMinimumVramGiB, null);
});

test('normal, low, no VRAM and smart-memory disabling preserve offloading with Comfy flag priority', () => {
  for (const [flag, id] of [['--normalvram', 'normal_vram'], ['--lowvram', 'conserve_vram'], ['--novram', 'no_vram'], ['--disable-smart-memory', 'automatic']]) {
    const result = assessImageEditResources(fixture({ argv: ['main.py', flag] }));
    assert.equal(result.memoryMode.id, id); assert.equal(result.memoryMode.offloadEnabled, true); assert.equal(result.canGenerate, true);
  }
  assert.equal(assessImageEditResources(fixture({ argv: ['main.py', '--lowvram', '--gpu-only'] })).memoryMode.id, 'conserve_vram');
});

test('remote readings use remote RAM; local PC pressure and CPU usage are never attributed to remote Comfy', () => {
  const input = fixture({ url: 'http://192.168.1.2:8188' }); input.host.memory.usedBytes = 63 * GIB; input.host.cpu.usagePercent = 100;
  let result = assessImageEditResources(input);
  assert.equal(result.canGenerate, true); assert.equal(result.hardware.ram.source, 'comfy-system-stats');
  assert.equal(result.hardware.cpu.usagePercent, null); assert.equal(result.hardware.ram.freeBytes, 32 * GIB);
  delete input.connection.system.system.ram_free;
  result = assessImageEditResources(input); assert.equal(result.status, 'unknown'); assert.equal(result.hardware.ram.fresh, false);
  assert.equal(result.canGenerate, true);
});

test('stale and malformed measurements cannot block or imply checked compatibility; live host can rescue local RAM', () => {
  const stale = new Date(now - 16000).toISOString();
  const input = fixture({ ramFree: GIB, argv: ['main.py', '--highvram'], checkedAt: stale }); input.host.sampledAt = stale;
  const result = assessImageEditResources(input);
  assert.equal(result.canGenerate, true); assert.equal(result.status, 'unknown'); assert.equal(result.memoryMode.id, 'unknown');
  assert.ok(!codes(result).includes('ram_pressure_high')); assert.ok(!codes(result).includes('union_offload_disabled'));
  input.host.sampledAt = at;
  assert.equal(assessImageEditResources(input).hardware.ram.source, 'local-host');
  input.connection.checkedAt = at; input.connection.system.system.ram_free = NaN;
  input.connection.system.devices[0].vram_free = -1;
  assert.equal(assessImageEditResources(input).status, 'unknown');
});

test('saved presets cannot masquerade as actual mode; owned running config is a fallback when argv is absent', () => {
  const input = fixture(); delete input.connection.system.system.argv;
  input.launchConfig = { memory: 'high_vram' }; input.launchContext = { configSource: 'preset' };
  assert.equal(assessImageEditResources(input).memoryMode.id, 'unknown');
  input.launchContext.configSource = 'running';
  assert.equal(assessImageEditResources(input).canGenerate, false);
});

test('CPU mode checks RAM and does not treat RAM-backed CPU device stats as dedicated VRAM', () => {
  const input = fixture({ argv: ['main.py', '--cpu'], ramFree: GIB });
  input.connection.system.devices = [{ name: 'cpu', type: 'cpu', vram_total: 64 * GIB, vram_free: GIB }];
  let result = assessImageEditResources(input);
  assert.equal(result.canGenerate, false); assert.equal(result.hardware.gpu.totalBytes, null);
  assert.ok(codes(result).includes('cpu_mode')); assert.ok(!codes(result).includes('vram_pressure'));
  input.connection.system.system.ram_free = 32 * GIB;
  result = assessImageEditResources(input); assert.equal(result.canGenerate, true); assert.equal(result.status, 'caution');
});

test('the observed RTX 5090 automatic-mode state is a VRAM caution with healthy RAM, not insufficient hardware', () => {
  const input = fixture({ argv: ['main.py', '--listen', '127.0.0.1', '--port', '8188', '--enable-manager', '--use-sage-attention'] });
  Object.assign(input.connection.system.system, { ram_total: 66094223360, ram_free: 38649536512 });
  Object.assign(input.connection.system.devices[0], { vram_total: 34162016256, vram_free: 2533172140 });
  const result = assessImageEditResources(input);
  assert.equal(result.canGenerate, true); assert.equal(result.status, 'caution');
  assert.equal(result.memoryMode.id, 'automatic'); assert.deepEqual(codes(result), ['vram_pressure']);
  assert.equal(result.hardware.gpu.usedPercent, 92.6); assert.equal(result.hardware.ram.usedPercent, 41.5);
});
