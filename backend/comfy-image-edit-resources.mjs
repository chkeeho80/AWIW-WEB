const GIB = 1024 ** 3;
const POLICY = Object.freeze({
  source: 'AWIW safety heuristic', staleAfterMs: 15000, ramWarningPercent: 85,
  ramBlockPercent: 95, ramBlockFreeBytes: 2 * GIB, vramWarningPercent: 85,
  unionOffloadRequiredAtOrBelowBytes: 32 * GIB,
});
const GUIDANCE = Object.freeze({
  sourceUrl: 'https://huggingface.co/alibaba-pai/Qwen-Image-2.1-Fun-Controlnet-Union',
  officialMinimumVramGiB: null, officialMinimumRamGiB: null,
  controlBranchApproxBytes: 7_000_000_000, offloadRecommended: true,
  samplingResolution: 1024,
  note: 'Both editing engines load the large Qwen Image 2.1 base model and Qwen3-VL encoder. The official Union model card recommends offloading them on a single consumer GPU; the Union branch is additional. No fixed minimum VRAM or RAM is published. Weight file size does not measure peak runtime memory, and this check cannot guarantee a peak fits. Small editing crops still sample at approximately 1024 resolution.',
});
const FLUX3_GUIDANCE = Object.freeze({
  sourceUrl: 'https://github.com/Comfy-Org/workflow_templates/blob/main/templates/image_flux3_klein_distilled_image_edit.json',
  officialMinimumVramGiB: null, officialMinimumRamGiB: null,
  controlBranchApproxBytes: 0, offloadRecommended: null,
  samplingResolution: 1024, samplingMegapixels: 1,
  note: 'FLUX.3 reference editing uses the installed FLUX.3 model, Qwen3-VL encoder and Flux.2 VAE, without the Qwen Fun Union control branch. The distilled example resizes references to about one megapixel. This live memory check is not a benchmark or a guaranteed minimum hardware requirement; model precision, image size and the running ComfyUI memory mode affect runtime memory.',
});
const IDEOGRAM_GUIDANCE = Object.freeze({
  sourceUrl: 'https://github.com/Comfy-Org/ComfyUI', officialMinimumVramGiB: null, officialMinimumRamGiB: null,
  controlBranchApproxBytes: 0, offloadRecommended: null, samplingResolution: 1024, samplingMegapixels: 1,
  note: 'Ideogram 4.6 editing loads its diffusion model, the Qwen3-VL 8B encoder and the Flux.2 VAE. This live memory check is not a promise that it fits.',
});
const MOSS_GUIDANCE = Object.freeze({
  sourceUrl: 'https://github.com/Chenkin-x/ComfyUI-Moss-Image-Edit/blob/main/README.en.md',
  officialMinimumVramGiB: null, officialMinimumRamGiB: null, controlBranchApproxBytes: 0,
  offloadRecommended: null, samplingResolution: 1024, samplingMegapixels: 1,
  note: 'MOSS instruction editing loads the MOSS-Image-SFT diffusion model, separate Qwen3.5-9B encoder, Flux.2 VAE and Edit LoRA. The 5B diffusion backbone is not the whole runtime memory requirement. The source is given at the size it is drawn at (about one megapixel): given smaller, the edit LoRA ignored it. The final image is restored to the source dimensions. This live pressure check cannot guarantee that inference fits or that image contents stay unchanged.',
});
const bytes = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const percent = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
const text = value => typeof value === 'string' ? value.slice(0, 240) : '';

function freshness(sampledAt, now) {
  const at = typeof sampledAt === 'string' ? Date.parse(sampledAt) : NaN;
  return Number.isFinite(at) && at <= now + 1000 && now - at <= POLICY.staleAfterMs;
}
function memory(total, free, source, sampledAt, fresh) {
  const totalBytes = bytes(total), freeBytes = bytes(free);
  const valid = totalBytes > 0 && freeBytes !== null && freeBytes <= totalBytes;
  return { totalBytes: totalBytes > 0 ? totalBytes : null, freeBytes: valid ? freeBytes : null,
    usedBytes: valid ? totalBytes - freeBytes : null,
    usedPercent: valid ? Math.round((1 - freeBytes / totalBytes) * 1000) / 10 : null,
    source, sampledAt: sampledAt || null, fresh: Boolean(fresh && valid) };
}
function localEnvironment(connection) {
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(connection?.url).hostname); }
  catch { return false; }
}
function modeOfArgs(argv) {
  const flags = new Set(argv.map(value => value.split('=')[0]));
  // These priorities mirror ComfyUI: CPU overrides GPU state, then low/novram
  // take precedence over highvram/gpu-only. Smart memory disabling increases
  // unloading; it does not disable CPU offloading.
  if (flags.has('--cpu')) return 'cpu';
  if (flags.has('--lowvram')) return 'conserve_vram';
  if (flags.has('--novram')) return 'no_vram';
  if (flags.has('--gpu-only')) return 'gpu_only';
  if (flags.has('--highvram')) return 'high_vram';
  if (flags.has('--normalvram')) return 'normal_vram';
  return 'automatic';
}
function actualMemoryMode({ connection, launchConfig, launchContext, systemFresh }) {
  const argv = connection?.system?.system?.argv;
  if (systemFresh && Array.isArray(argv) && argv.length && argv.length <= 256
      && argv.every(value => typeof value === 'string' && value.length <= 8000)) {
    const id = modeOfArgs(argv);
    return { id, source: 'comfy-system-argv', offloadEnabled: !['high_vram', 'gpu_only'].includes(id) };
  }
  const id = launchConfig?.memory === 'dynamic_off' ? 'automatic' : launchConfig?.memory; // (classic loading still offloads like automatic)
  if (launchContext?.configSource === 'running'
      && ['automatic', 'normal_vram', 'conserve_vram', 'no_vram', 'cpu', 'gpu_only', 'high_vram'].includes(id)) {
    return { id, source: 'awiw-running-config', offloadEnabled: !['high_vram', 'gpu_only'].includes(id) };
  }
  return { id: 'unknown', source: 'unknown', offloadEnabled: null };
}

// This is a bounded readiness check, not a model benchmark or a promise that
// inference fits. Reuse live Comfy stats and the existing host resource sample;
// never start models, unload them, or equate cached VRAM with an OOM condition.
export function assessImageEditResources({ engine = 'reference-edit', connection, host,
  launchConfig, launchContext, now = Date.now() } = {}) {
  const checkedAt = connection?.checkedAt, system = connection?.system?.system;
  const systemFresh = connection?.connection === 'connected' && freshness(checkedAt, now);
  const local = localEnvironment(connection), hostFresh = local && freshness(host?.sampledAt, now);
  let ram = memory(system?.ram_total, system?.ram_free, 'comfy-system-stats', checkedAt, systemFresh);
  if (!ram.fresh && hostFresh) {
    const total = bytes(host?.memory?.totalBytes), used = bytes(host?.memory?.usedBytes);
    ram = memory(total, total !== null && used !== null && used <= total ? total - used : null,
      'local-host', host?.sampledAt, hostFresh);
  }
  const memoryMode = actualMemoryMode({ connection, launchConfig, launchContext, systemFresh });
  const primary = connection?.system?.devices?.[0];
  let gpu = { ...memory(primary?.type === 'cpu' ? null : primary?.vram_total,
    primary?.type === 'cpu' ? null : primary?.vram_free, 'comfy-system-stats', checkedAt, systemFresh),
    name: text(primary?.name), type: text(primary?.type),
    torchReservedBytes: primary?.type === 'cpu' ? null : bytes(primary?.torch_vram_total),
    torchReusableBytes: primary?.type === 'cpu' ? null : bytes(primary?.torch_vram_free) };
  // The first Comfy device is the selected device. Do not substitute a different
  // local GPU for it, or attach this PC's GPU/RAM to a remote Comfy environment.
  if (!primary && hostFresh && host?.gpus?.length === 1 && memoryMode.id !== 'cpu') {
    const sample = host.gpus[0], total = bytes(sample.memoryTotalBytes), used = bytes(sample.memoryUsedBytes);
    gpu = { ...memory(total, total !== null && used !== null && used <= total ? total - used : null,
      'local-host', host.sampledAt, hostFresh), name: text(sample.name), type: 'cuda',
      torchReservedBytes: null, torchReusableBytes: null };
  }
  const cpu = { usagePercent: hostFresh ? percent(host?.cpu?.usagePercent) : null,
    source: local ? 'local-host' : 'unavailable', sampledAt: local ? host?.sampledAt || null : null,
    fresh: Boolean(hostFresh && percent(host?.cpu?.usagePercent) !== null) };
  const issues = [];
  const add = (code, severity, message, action) => issues.push({ code, severity, message, action });
  if (ram.fresh && (ram.usedPercent >= POLICY.ramBlockPercent || ram.freeBytes < POLICY.ramBlockFreeBytes)) {
    add('ram_pressure_high', 'error', 'Available system RAM is critically low. Image editing is paused to reduce the risk of paging or an unresponsive computer.', 'closeApplications');
  } else if (ram.fresh && ram.usedPercent >= POLICY.ramWarningPercent) {
    add('ram_pressure_elevated', 'warning', 'System RAM usage is elevated. CPU offloading needs RAM as well as GPU memory.', 'closeApplications');
  }
  if (!ram.fresh || memoryMode.id !== 'cpu' && !gpu.fresh) {
    add('resource_data_unknown', 'warning', 'Current memory readings could not be confirmed. Refresh the check before editing; compatibility is not verified.', 'refresh');
  }
  if (memoryMode.id === 'unknown') {
    add('memory_mode_unknown', 'warning', 'The running ComfyUI memory mode could not be confirmed. Saved Launcher presets do not prove how this session was started.', 'openLauncher');
  }
  if (memoryMode.id === 'cpu') {
    add('cpu_mode', 'warning', 'ComfyUI is running on the CPU. Editing can be slow and model weights use system RAM.', 'openLauncher');
  }
  if (cpu.fresh && cpu.usagePercent >= 95) {
    add('cpu_pressure', 'warning', 'CPU usage is currently high. Editing and CPU offloading may respond slowly.', 'closeApplications');
  }
  if (gpu.fresh && gpu.usedPercent >= POLICY.vramWarningPercent) {
    add('vram_pressure', 'warning', 'GPU memory use is high. Some memory may hold reusable models or PyTorch caches, so this reading alone does not mean the edit cannot fit.', 'refresh');
  }
  if (engine === 'native-inpaint' && memoryMode.offloadEnabled === false) {
    if (gpu.fresh && gpu.totalBytes <= POLICY.unionOffloadRequiredAtOrBelowBytes) {
      add('union_offload_disabled', 'error', 'Fun Union is paused on this GPU because the running high VRAM / GPU only mode disables CPU offloading. Restart ComfyUI with Automatic, Normal VRAM or Conserve VRAM.', 'openLauncher');
    } else {
      add('union_memory_caution', 'warning', 'The running mode disables CPU offloading. Fun Union adds control weights to the base model and encoder; the official guide recommends offloading on a single consumer GPU.', 'openLauncher');
    }
  }
  const canGenerate = !issues.some(issue => issue.severity === 'error');
  const status = !canGenerate ? 'blocked' : !ram.fresh || memoryMode.id === 'unknown'
    || memoryMode.id !== 'cpu' && !gpu.fresh ? 'unknown' : issues.length ? 'caution' : 'ready';
  return { canGenerate, status, engine, checkedAt: new Date(now).toISOString(), issues,
    hardware: { ram, gpu, cpu }, memoryMode,
    guidance: { ...(engine === 'moss-reference-edit' ? MOSS_GUIDANCE : engine === 'ideogram-reference-edit' ? IDEOGRAM_GUIDANCE : engine === 'flux3-reference-edit' ? FLUX3_GUIDANCE : GUIDANCE) }, policy: { ...POLICY } };
}
