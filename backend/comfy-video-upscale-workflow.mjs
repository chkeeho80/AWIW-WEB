import { isObject as plain } from './plain-values.mjs';
import { graphFor, choices, definitions, kind } from './comfy-composer-graph.mjs';
import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { fail as appFail } from './app-error.mjs';
import { filledPart, largerFrame } from '../shared/image-enlarge.js';

export const VIDEO_UPSCALE_LIMITS = Object.freeze({ maxSide: 2048, maxPixels: 2097152, maxFrames: 216000,
  maxDuration: 3600, maxWorkingBytes: 4 * 1024 ** 3, maxStagedBytes: 64 * 1024 ** 2,
  memoryEstimate: 'float32 RGB: source plus four output-size buffers', maxFps: 60, maxSeed: 0xffffffff });
export const VIDEO_UPSCALE_PROCESSING = Object.freeze({ mode: 'whole-clip', nativeTemporalChunkFrames: 0,
  vaeTileSize: 512, vaeTileOverlap: 128, colorCorrection: 'none' });
export const VIDEO_UPSCALE_RTX_ENGINE = 'rtx-vsr';
export const VIDEO_UPSCALE_RELAY_ENGINE = 'relayvsr';
export const VIDEO_UPSCALE_RTX_NODE = 'RTXVideoSuperResolution';
// Upscale Video of the AWIW node pack runs all three engines; its id is from the time when RTX was the only one.
export const VIDEO_UPSCALE_NODE_ID = 'Anythingwhatiwant_RTXVideoUpscale';
export const VIDEO_UPSCALE_RTX_QUALITIES = Object.freeze(['ULTRA', 'HIGHBITRATE_ULTRA']);
export const VIDEO_UPSCALE_RTX_LIMITS = Object.freeze({ ...VIDEO_UPSCALE_LIMITS,
  maxSide: 4096, maxPixels: 16777216, maxStagedBytes: 2 * 1024 ** 3,
  memoryEstimate: 'bounded sequential frames: source plus four output-size buffers' });
// SeedVR2 advertises its window rule so clients admit long ranges the same way the server splits them.
const RELAY_LIMITS = Object.freeze({ ...VIDEO_UPSCALE_RTX_LIMITS, memoryEstimate: 'bounded stretches between keyframes' });
const SEEDVR2_LIMITS = Object.freeze({ ...VIDEO_UPSCALE_LIMITS, windowOverlap: 8, minWindowFrames: 17 });
/** RTX and RelayVSR read the file as they go, so length costs no memory; SeedVR2 holds its frames. */
export const videoUpscaleStreams = engine => engine === VIDEO_UPSCALE_RTX_ENGINE || engine === VIDEO_UPSCALE_RELAY_ENGINE;
export const videoUpscaleLimits = engine => engine === VIDEO_UPSCALE_RTX_ENGINE ? VIDEO_UPSCALE_RTX_LIMITS : engine === VIDEO_UPSCALE_RELAY_ENGINE ? RELAY_LIMITS : SEEDVR2_LIMITS;
const rtxProcessing = Object.freeze({ mode: 'streaming-frames', version: 1, backend: VIDEO_UPSCALE_NODE_ID,
  nativeBackend: VIDEO_UPSCALE_RTX_NODE, imageEncoding: '8-bit RGB', framesInMemory: 1, canvasFit: 'contain-black' });
const relayProcessing = Object.freeze({ mode: 'streaming-keyframes', version: 1, backend: VIDEO_UPSCALE_NODE_ID, canvasFit: 'contain-black' });
export const videoUpscaleProcessing = engine => ({ ...(engine === VIDEO_UPSCALE_RTX_ENGINE ? rtxProcessing : engine === VIDEO_UPSCALE_RELAY_ENGINE ? relayProcessing : VIDEO_UPSCALE_PROCESSING) });
// This is an AWIW host working-set budget, not a model duration or VRAM limit.
// Keep the full decoded source, resized input, padded input, decoded output and
// final postprocessed RGB output bounded even when sampling is spatially tiled.
export const estimateVideoUpscaleWorkingBytes = ({ sourceWidth, sourceHeight, width, height, frames }) =>
  frames * 3 * Float32Array.BYTES_PER_ELEMENT * (sourceWidth * sourceHeight + 4 * width * height);
// SeedVR2 sees several frames together (temporal context), so a whole clip is held in memory.
// A clip longer than the budget allows is upscaled in overlapping windows that each fit it;
// the overlapping frames are crossfaded so no seam shows. Windows are 4n+1 frames, matching
// the video VAE's four-frame temporal packing.
export const SEEDVR2_WINDOW_OVERLAP = 8;
// SeedVR2 runs as steps of its own inside the node (their ids are given in the pack's UpscaleStudio). Each says only how far it is
// itself, so a stretch of video is as far along as the steps before the present one, plus its share. Shares of the time measured
// on 2026-12-31 (RTX 5090, 832×480 and 1024×576 to twice the size).
const SEEDVR2_PARTS = [
  { part: 'reading', from: 0, to: .25, steps: /core_(?:resize|preprocess|encode|temporal_chunks)$/ },
  { part: 'drawing', from: .25, to: .45, steps: /core_(?:model_loader|conditioning|sampler|temporal_merge)$/ },
  { part: 'finishing', from: .45, to: 1, steps: /core_(?:decode|postprocess)$/ },
];
/** Which step of SeedVR2 a stretch is at, and how much of the stretch is done; null while neither is known. */
export function seedvr2Progress(node) {
  const step = SEEDVR2_PARTS.find(item => item.steps.test(node?.part || ''));
  if (!step) return null;
  const measured = node.max > 1 && Number.isFinite(node.value) ? Math.min(1, node.value / node.max) : 0;
  return { part: step.part, done: step.from + (step.to - step.from) * measured };
}
export function seedvr2WindowFrames({ sourceWidth, sourceHeight, width, height, budget = VIDEO_UPSCALE_LIMITS.maxWorkingBytes }) {
  const fit = Math.floor(budget / estimateVideoUpscaleWorkingBytes({ sourceWidth, sourceHeight, width, height, frames: 1 }));
  return fit >= 5 ? Math.floor((fit - 1) / 4) * 4 + 1 : 0;
}
export function videoUpscaleGeometry({ sourceWidth, sourceHeight, frames, fps, engine = 'seedvr2', target = '2x' }) {
  const limits = videoUpscaleLimits(engine), rtx = engine === VIDEO_UPSCALE_RTX_ENGINE, streams = videoUpscaleStreams(engine);
  if (!['seedvr2', VIDEO_UPSCALE_RTX_ENGINE, VIDEO_UPSCALE_RELAY_ENGINE].includes(engine) || !['2x', '4k'].includes(target) || !streams && target !== '2x'
    || ![sourceWidth, sourceHeight, frames].every(Number.isSafeInteger) || sourceWidth < 2 || sourceHeight < 2
    || sourceWidth * sourceHeight > 4194304 || frames < 1 || frames > limits.maxFrames
    || !Number.isFinite(fps) || fps < 1 || fps > limits.maxFps || frames / fps > limits.maxDuration)
    throw fail('invalid_video_upscale_settings', 'Choose a supported video size, frame rate and range up to one hour.');
  const { width, height } = largerFrame({ width: sourceWidth, height: sourceHeight }, target);
  const used = filledPart({ width: sourceWidth, height: sourceHeight }, target), requiredScale = Math.min(width / used.width, height / used.height);
  if (width > limits.maxSide || height > limits.maxSide || width * height > limits.maxPixels
    || streams && (width < 64 || height < 64 || requiredScale < 1 || requiredScale > 4) || rtx && (width % 8 || height % 8))
    throw fail('invalid_video_upscale_settings', rtx ? 'RTX VSR needs aligned output within 4096px per side and an enlargement from 1× to 4×. 4K keeps the shape of the picture.'
      : streams ? 'RelayVSR enlarges a video from 1× to 4×, up to 4096px per side.' : 'SeedVR2 output is limited to 2048px per side and 2 megapixels.');
  const contentWidth = Math.floor(used.width * requiredScale / 2 + 1e-8) * 2;
  const contentHeight = Math.floor(used.height * requiredScale / 2 + 1e-8) * 2;
  const aligned = (value, source) => Math.min(Math.ceil(value / 8) * 8, Math.floor(source * 4 / 8) * 8);
  const processingWidth = rtx ? aligned(contentWidth, used.width) : width;
  const processingHeight = rtx ? aligned(contentHeight, used.height) : height;
  // RTX and RelayVSR stream; SeedVR2 holds one window (the whole clip when it fits).
  const windowFrames = streams ? 1 : seedvr2WindowFrames({ sourceWidth, sourceHeight, width, height, budget: limits.maxWorkingBytes });
  if (!streams && windowFrames < 2 * SEEDVR2_WINDOW_OVERLAP + 1 && windowFrames < frames)
    throw Object.assign(fail('video_upscale_memory_limit', 'This frame size is too large for SeedVR2 to keep enough neighbouring frames in memory. Choose a smaller video.'), { statusCode: 413 });
  const workingBytes = estimateVideoUpscaleWorkingBytes({ sourceWidth, sourceHeight, width, height, frames: streams ? 1 : Math.min(frames, windowFrames) });
  if (!Number.isSafeInteger(workingBytes) || workingBytes > limits.maxWorkingBytes)
    throw Object.assign(fail('video_upscale_memory_limit', 'This selection exceeds the upscaler working-set budget. Choose a smaller size or a shorter SeedVR2 range.'), { statusCode: 413 });
  return { sourceWidth, sourceHeight, usedWidth: used.width, usedHeight: used.height, width, height, contentWidth, contentHeight, processingWidth, processingHeight,
    padX: Math.floor((width - contentWidth) / 2), padY: Math.floor((height - contentHeight) / 2), requiredScale,
    fps, frames, duration: frames / fps, workingBytes, target, windowFrames: streams ? null : Math.min(frames, windowFrames) };
}
export const VIDEO_UPSCALE_RECIPE_ID = 'seedvr2';
const documentation = 'https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_seedvr.py';
const fail = (code, message) => appFail(400, message, code);
const leaf = value => value.split(/[\\/]/).at(-1).toLowerCase();
const safeModelPath = value => typeof value === 'string' && value.length <= 500 && !/[<>:"|?*\x00-\x1f]/.test(value)
  && !value.split(/[\\/]/).some(part => !part || part === '.' || part === '..');
const seedModel = value => safeModelPath(value) && /^seedvr2_(?:(?:3b|7b)_(?:ema_)?(?:fp8_e4m3fn|fp16|bf16)|3b_int8_convrot)\.safetensors$/.test(leaf(value));
// An unrelated VAE can expose identical generic sockets. Require the explicit
// SeedVR2 filename; the ambiguous ema_vae_fp16 alias is not selected silently.
const seedVae = value => safeModelPath(value) && /^seedvr2_ema_vae_(?:fp16|bf16)\.safetensors$/.test(leaf(value));
const nativeModules = {
  LoadVideo: 'comfy_extras.nodes_video', GetVideoComponents: 'comfy_extras.nodes_video',
  UNETLoader: 'nodes', VAELoader: 'nodes', ImageScaleBy: 'nodes',
  SeedVR2Preprocess: 'comfy_extras.nodes_seedvr', VAEEncodeTiled: 'nodes',
  SeedVR2Conditioning: 'comfy_extras.nodes_seedvr', KSampler: 'nodes', VAEDecodeTiled: 'nodes',
  SeedVR2PostProcessing: 'comfy_extras.nodes_seedvr', CreateVideo: 'comfy_extras.nodes_video', VideoTrim: 'comfy_extras.nodes_video',
};
const contracts = {
  LoadVideo: { file: 'COMBO' }, GetVideoComponents: { video: 'VIDEO' },
  UNETLoader: { unet_name: 'COMBO', weight_dtype: 'COMBO' }, VAELoader: { vae_name: 'COMBO' },
  ImageScaleBy: { image: 'IMAGE', upscale_method: 'COMBO', scale_by: 'FLOAT' },
  SeedVR2Preprocess: { resized_images: 'IMAGE' },
  VAEEncodeTiled: { pixels: 'IMAGE', vae: 'VAE', tile_size: 'INT', overlap: 'INT', temporal_size: 'INT', temporal_overlap: 'INT' },
  SeedVR2Conditioning: { model: 'MODEL', vae_conditioning: 'LATENT' },
  KSampler: { model: 'MODEL', seed: 'INT', steps: 'INT', cfg: 'FLOAT', sampler_name: 'COMBO', scheduler: 'COMBO', positive: 'CONDITIONING', negative: 'CONDITIONING', latent_image: 'LATENT', denoise: 'FLOAT' },
  VAEDecodeTiled: { samples: 'LATENT', vae: 'VAE', tile_size: 'INT', overlap: 'INT', temporal_size: 'INT', temporal_overlap: 'INT' },
  SeedVR2PostProcessing: { images: 'IMAGE', original_resized_images: 'IMAGE', color_correction_method: 'COMBO' },
  CreateVideo: { images: 'IMAGE', fps: 'FLOAT' }, VideoTrim: { video: 'VIDEO', trim: 'VIDEO_EDIT', strict_duration: 'BOOLEAN' },
};
const outputs = {
  LoadVideo: ['VIDEO'], GetVideoComponents: ['IMAGE', 'AUDIO', 'FLOAT'], UNETLoader: ['MODEL'], VAELoader: ['VAE'],
  ImageScaleBy: ['IMAGE'], SeedVR2Preprocess: ['IMAGE'], VAEEncodeTiled: ['LATENT'], SeedVR2Conditioning: ['CONDITIONING', 'CONDITIONING'],
  KSampler: ['LATENT'], VAEDecodeTiled: ['IMAGE'], SeedVR2PostProcessing: ['IMAGE'], CreateVideo: ['VIDEO'], VideoTrim: ['VIDEO'],
};
const tileInputs = Object.freeze({ tile_size: 512, overlap: 128, temporal_size: 64, temporal_overlap: 8 });
const seedInputs = Object.freeze({ engine: VIDEO_UPSCALE_RECIPE_ID, size: '2x', color_correction: VIDEO_UPSCALE_PROCESSING.colorCorrection,
  tile_size: VIDEO_UPSCALE_PROCESSING.vaeTileSize, video_chunk_frames: VIDEO_UPSCALE_PROCESSING.nativeTemporalChunkFrames });
// The node asks for these whatever the engine; only RTX uses them.
const canvasInputs = Object.freeze({ width: 3840, height: 2160, quality: 'ULTRA', strength: 1 });
const accepts = (spec, value) => {
  const menu = choices(spec), type = kind(spec), options = spec?.[1] || {};
  if (menu) return Array.isArray(menu) && menu.includes(value);
  if (['INT', 'FLOAT'].includes(type)) return Number.isFinite(value) && (type !== 'INT' || Number.isSafeInteger(value))
    && (!Number.isFinite(options.min) || value >= options.min) && (!Number.isFinite(options.max) || value <= options.max);
  return type === 'STRING' && typeof value === 'string' || type === 'BOOLEAN' && typeof value === 'boolean';
};

function compatible(type, schema) {
  const input = definitions(schema), contract = contracts[type];
  if (!schema?.input || !Array.isArray(schema.output) || schema.python_module && schema.python_module !== nativeModules[type]
    || Object.keys(schema.input.required || {}).some(name => !Object.hasOwn(contract, name))
    || !Object.entries(contract).every(([name, expected]) => kind(input[name]) === expected)
    || !outputs[type].every((output, index) => schema.output[index] === output)
    || schema.output_is_list?.some(Boolean)) return false;
  if (type === 'VideoTrim') return schema.output_node === true && input.trim[1]?.socketless === true
    && input.trim[1]?.features?.includes('trim');
  const fixed = {
    ImageScaleBy: { upscale_method: 'lanczos', scale_by: 2 },
    VAEEncodeTiled: tileInputs, VAEDecodeTiled: tileInputs,
    KSampler: { steps: 1, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 },
    SeedVR2PostProcessing: { color_correction_method: 'none' },
  }[type] || {};
  if (!Object.entries(fixed).every(([name, value]) => accepts(input[name], value))) return false;
  if (type === 'CreateVideo') return !input.codec || accepts(input.codec, 'none');
  return true;
}

const videoNodeRequired = { video: 'VIDEO', width: 'INT', height: 'INT', quality: 'COMBO', strength: 'FLOAT' };
const videoNodeOptional = { engine: 'COMBO', size: 'COMBO', detail: 'FLOAT', core_model: 'COMBO', core_vae: 'COMBO', color_correction: 'COMBO',
  tile_size: 'INT', video_chunk_frames: 'INT', seed_value: 'INT' };
function compatibleVideoNode(schema) {
  const input = definitions(schema);
  return Boolean(schema?.input && schema.output?.length === 1 && schema.output[0] === 'VIDEO' && !schema.output_is_list?.some(Boolean)
    && (!schema.python_module || /^custom_nodes\.Anythingwhatiwant(?:\.|$)/.test(schema.python_module))
    && Object.keys(schema.input.required || {}).every(name => Object.hasOwn(videoNodeRequired, name))
    && Object.entries({ ...videoNodeRequired, ...videoNodeOptional }).every(([name, type]) => kind(input[name]) === type)
    && Object.entries({ ...canvasInputs, ...seedInputs, seed_value: 0 }).every(([name, value]) => accepts(input[name], value))
    && [[input.strength, 0], [input.detail, 0], [input.detail, 1], [input.engine, VIDEO_UPSCALE_RTX_ENGINE], [input.engine, VIDEO_UPSCALE_RELAY_ENGINE],
      [input.size, 'custom'], [input.size, '4k']].every(([spec, value]) => accepts(spec, value)));
}

export function inspectVideoUpscaleRtxHardware(systemStats) {
  const torchVersion = typeof systemStats?.system?.pytorch_version === 'string' ? systemStats.system.pytorch_version.slice(0, 100) : '';
  const cudaTag = torchVersion.match(/\+cu(\d{2,3})(?:\D|$)/i), cudaVersion = cudaTag ? Number(cudaTag[1]) / 10 : null;
  const devices = Array.isArray(systemStats?.devices) ? systemStats.devices.filter(device => device && typeof device.name === 'string')
    .map(device => ({ name: device.name.slice(0, 200), type: typeof device.type === 'string' ? device.type.slice(0, 30) : '' })) : null;
  const rtx = devices?.some(device => device.type === 'cuda' && /\b(?:NVIDIA|GeForce)\b/i.test(device.name) && /\bRTX\b/i.test(device.name));
  const status = cudaVersion === null || !devices ? 'unknown' : cudaVersion < 13 || !rtx ? 'unsupported' : 'ready';
  return { status, torchVersion, cudaVersion, devices: devices || [] };
}

function compatibleRtx(schema) {
  const input = definitions(schema), contract = { images: 'IMAGE', resize_type: 'COMFY_DYNAMICCOMBO_V3', quality: 'COMBO', strength: 'FLOAT', image_encoding: 'COMBO' };
  const resize = input.resize_type?.[1]?.options?.find(option => option.key === 'scale by multiplier');
  return Boolean(schema?.input && schema.output?.[0] === 'IMAGE' && !schema.output_is_list?.some(Boolean)
    && (!schema.python_module || /^custom_nodes\.ComfyUI_Nvidia_VFX_Nodes(?:\.|$)/.test(schema.python_module))
    && Object.keys(schema.input.required || {}).every(name => Object.hasOwn(contract, name))
    && Object.entries(contract).every(([name, type]) => kind(input[name]) === type)
    && accepts(definitions({ input: resize?.inputs }).scale, 2) && accepts(input.strength, 0) && accepts(input.strength, 1)
    && accepts(input.image_encoding, '8-bit RGB'));
}

export function inspectVideoUpscaleCatalog({ schemas = {}, systemStats } = {}) {
  const missingNodes = Object.keys(nativeModules).filter(type => !compatible(type, schemas[type]));
  const videoNode = compatibleVideoNode(schemas[VIDEO_UPSCALE_NODE_ID]);
  if (!videoNode) missingNodes.unshift(VIDEO_UPSCALE_NODE_ID);
  const awiwInput = definitions(schemas[VIDEO_UPSCALE_NODE_ID]);
  const dtype = choices(definitions(schemas.UNETLoader).weight_dtype) || [];
  const models = (choices(definitions(schemas.UNETLoader).unet_name) || []).filter(seedModel)
    .filter(model => dtype.includes(leaf(model).includes('fp8_') ? 'fp8_e4m3fn' : 'default')
      && (choices(awiwInput.core_model) || []).includes(model));
  const vaes = (choices(definitions(schemas.VAELoader).vae_name) || []).filter(seedVae)
    .filter(vae => (choices(awiwInput.core_vae) || []).includes(vae));
  const model = models.find(value => leaf(value) === 'seedvr2_7b_fp8_e4m3fn.safetensors') || models[0] || '';
  const vae = vaes.find(value => leaf(value) === 'seedvr2_ema_vae_fp16.safetensors') || vaes[0] || '';
  const engine = { id: VIDEO_UPSCALE_RECIPE_ID, name: 'SeedVR2', engine: VIDEO_UPSCALE_RECIPE_ID, recipeId: VIDEO_UPSCALE_RECIPE_ID,
    ready: !missingNodes.length && Boolean(models.length && vaes.length), missingNodes, models, vaes,
    defaults: { engine: VIDEO_UPSCALE_RECIPE_ID, model, vae, scale: 2, seed: 0 }, targetModes: ['2x'], limits: { ...SEEDVR2_LIMITS, scales: [2], targetModes: ['2x'] },
    reasonCode: missingNodes.includes(VIDEO_UPSCALE_NODE_ID) ? 'videoUpscaleAwiwNodes' : missingNodes.length ? 'videoUpscaleNodes' : !models.length ? 'videoUpscaleModel' : !vaes.length ? 'videoUpscaleVae' : '',
    reasonValues: missingNodes.length ? { nodes: [...missingNodes] } : {},
    reason: missingNodes.includes(VIDEO_UPSCALE_NODE_ID) ? 'Update the AWIW node pack for its Upscale Video node.'
      : missingNodes.length ? `Update ComfyUI for compatible native video restoration nodes: ${missingNodes.join(', ')}.`
      : !models.length ? 'Choose an installed native SeedVR2 3B or 7B model.'
        : !vaes.length ? 'Install the explicitly named SeedVR2 VAE before restoring video.' : '',
    nodeType: VIDEO_UPSCALE_NODE_ID, nodeMode: 'video', vaeMode: 'tiled', temporalWindows: true,
    processing: { ...VIDEO_UPSCALE_PROCESSING }, audioHandledByFinalAssembly: true, documentation };
  const rtxMissing = ['LoadVideo', 'VideoTrim'].filter(type => !compatible(type, schemas[type]));
  if (!videoNode) rtxMissing.unshift(VIDEO_UPSCALE_NODE_ID);
  if (!compatibleRtx(schemas[VIDEO_UPSCALE_RTX_NODE])) rtxMissing.push(VIDEO_UPSCALE_RTX_NODE);
  const hardware = inspectVideoUpscaleRtxHardware(systemStats);
  const qualities = VIDEO_UPSCALE_RTX_QUALITIES.filter(quality => (choices(definitions(schemas[VIDEO_UPSCALE_RTX_NODE]).quality) || []).includes(quality)
    && (choices(awiwInput.quality) || []).includes(quality));
  const rtxReasonCode = rtxMissing.includes(VIDEO_UPSCALE_NODE_ID) ? 'videoUpscaleAwiwNodes'
    : rtxMissing.length || !qualities.length ? 'videoUpscaleRtxNode' : hardware.status === 'unknown' ? 'videoUpscaleRtxHardwareUnknown'
      : hardware.status !== 'ready' ? 'videoUpscaleRtxHardware' : '';
  const rtx = { id: VIDEO_UPSCALE_RTX_ENGINE, name: 'NVIDIA RTX VSR', engine: VIDEO_UPSCALE_RTX_ENGINE, recipeId: VIDEO_UPSCALE_RTX_ENGINE,
    ready: !rtxReasonCode, optional: true, missingNodes: rtxMissing, models: [], vaes: [], qualities,
    defaults: { engine: VIDEO_UPSCALE_RTX_ENGINE, scale: 2, target: '2x', quality: qualities.includes('ULTRA') ? 'ULTRA' : qualities[0] || '', strength: 1 },
    targetModes: ['2x', '4k'], limits: { ...VIDEO_UPSCALE_RTX_LIMITS, scales: [2], targetModes: ['2x', '4k'], targetAlignment: 8, sourceAlignment: 4, maxScale: 4, strength: { min: 0, max: 1 } },
    reasonCode: rtxReasonCode, reasonValues: rtxMissing.length ? { nodes: [...rtxMissing] } : {},
    reason: rtxReasonCode === 'videoUpscaleAwiwNodes' ? 'Update the AWIW node pack for optional RTX VSR support.'
      : rtxReasonCode === 'videoUpscaleRtxNode' ? 'Install the optional official NVIDIA Video Effects nodes and SDK before choosing RTX VSR.'
        : rtxReasonCode === 'videoUpscaleRtxHardwareUnknown' ? 'The selected ComfyUI did not confirm a CUDA 13+ PyTorch build and NVIDIA RTX device.'
          : rtxReasonCode === 'videoUpscaleRtxHardware' ? 'RTX VSR requires a CUDA 13+ PyTorch build and an NVIDIA RTX device in the selected ComfyUI.' : '',
    hardware, readinessScope: 'node-schema-and-selected-server-cuda-device', executionValidated: false,
    nodeType: VIDEO_UPSCALE_NODE_ID, nodeMode: 'streaming-video', processing: videoUpscaleProcessing(VIDEO_UPSCALE_RTX_ENGINE),
    audioHandledByFinalAssembly: true, documentation: 'https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes' };
  const relayMissing = ['LoadVideo', 'VideoTrim'].filter(type => !compatible(type, schemas[type]));
  if (!videoNode) relayMissing.unshift(VIDEO_UPSCALE_NODE_ID);
  // The node says which of its 2× and 4× model pairs are installed. The 4× model also makes the smaller sizes.
  const factors = videoNode ? (awiwInput.engine[1]?.relay_factors || []).filter(factor => [2, 4].includes(factor)) : [];
  const relayReason = !videoNode ? 'videoUpscaleAwiwNodes' : relayMissing.length ? 'videoUpscaleNodes' : factors.length ? '' : 'videoUpscaleRelayModel';
  const relay = { id: VIDEO_UPSCALE_RELAY_ENGINE, name: 'RelayVSR', engine: VIDEO_UPSCALE_RELAY_ENGINE, recipeId: VIDEO_UPSCALE_RELAY_ENGINE,
    ready: !relayReason, missingNodes: relayMissing, models: [], vaes: [], factors,
    defaults: { engine: VIDEO_UPSCALE_RELAY_ENGINE, scale: 2, target: '2x', detail: awiwInput.detail?.[1]?.default ?? .6 },
    targetModes: ['2x', '4k'], limits: { ...RELAY_LIMITS, scales: [2], targetModes: ['2x', '4k'], maxScale: Math.max(0, ...factors), detail: { min: 0, max: 1 } },
    reasonCode: relayReason, reasonValues: relayMissing.length ? { nodes: [...relayMissing] } : {},
    reason: relayReason === 'videoUpscaleAwiwNodes' ? 'Update the AWIW node pack for its Upscale Video node.'
      : relayMissing.length ? `Update ComfyUI for compatible native video nodes: ${relayMissing.join(', ')}.`
        : relayReason ? 'Get RelayVSR from the Model Hub: 2× for doubling, 4× for 4K.' : '',
    nodeType: VIDEO_UPSCALE_NODE_ID, nodeMode: 'streaming-video', processing: videoUpscaleProcessing(VIDEO_UPSCALE_RELAY_ENGINE),
    audioHandledByFinalAssembly: true, documentation: 'https://huggingface.co/Comfy-Org/RelayVSR' };
  return { ...engine, engines: [structuredClone(engine), rtx, relay] };
}

export function normalizeVideoUpscaleSelection(settings, catalog, { privateFields = false } = {}) {
  if (!plain(settings)) throw fail('invalid_video_upscale_settings', 'Choose supported video restoration settings.');
  const engine = settings.engine ?? (privateFields ? VIDEO_UPSCALE_RECIPE_ID : undefined), scale = settings.scale ?? (privateFields ? 2 : undefined);
  const allowed = engine === VIDEO_UPSCALE_RTX_ENGINE ? ['engine', 'scale', 'target', 'quality', 'strength']
    : engine === VIDEO_UPSCALE_RELAY_ENGINE ? ['engine', 'scale', 'target', 'detail'] : ['engine', 'scale', 'target', 'model', 'vae'];
  if (privateFields) allowed.push('width', 'height', ...(engine === VIDEO_UPSCALE_RECIPE_ID ? ['seed'] : []));
  if (![VIDEO_UPSCALE_RECIPE_ID, VIDEO_UPSCALE_RTX_ENGINE, VIDEO_UPSCALE_RELAY_ENGINE].includes(engine) || scale !== 2 || Object.keys(settings).some(key => !allowed.includes(key)))
    throw fail('invalid_video_upscale_settings', 'Choose one upscaler with supported output settings; do not mix model settings with RTX quality settings.');
  const target = settings.target ?? '2x';
  if (!['2x', '4k'].includes(target) || !videoUpscaleStreams(engine) && target !== '2x')
    throw fail('invalid_video_upscale_settings', 'Choose 2X, or 4K with RelayVSR or RTX VSR.');
  const selected = catalog.engines.find(item => item.id === engine);
  if (!selected?.ready) throw withComposerHint(fail('video_upscale_setup_required', selected?.reason || 'This upscaler is unavailable.'), selected || {});
  if (engine === VIDEO_UPSCALE_RTX_ENGINE) {
    const quality = settings.quality ?? selected.defaults.quality, strength = settings.strength ?? selected.defaults.strength;
    if (!selected.qualities.includes(quality) || typeof strength !== 'number' || !Number.isFinite(strength) || strength < 0 || strength > 1)
      throw fail('invalid_video_upscale_settings', 'Choose an available RTX quality and strength from 0 to 1.');
    return { engine, scale, target, quality, strength };
  }
  if (engine === VIDEO_UPSCALE_RELAY_ENGINE) {
    const detail = settings.detail ?? selected.defaults.detail;
    if (typeof detail !== 'number' || !Number.isFinite(detail) || detail < 0 || detail > 1) throw fail('invalid_video_upscale_settings', 'Choose a RelayVSR detail from 0 to 1.');
    return { engine, scale, target, detail };
  }
  const model = settings.model ?? (privateFields ? selected.defaults.model : undefined), vae = settings.vae ?? (privateFields ? selected.defaults.vae : undefined);
  if (!selected.models.includes(model) || !selected.vaes.includes(vae)) throw withComposerHint(fail('invalid_video_upscale_models', 'Choose the installed native SeedVR2 model and its VAE.'), { reasonCode: 'videoUpscaleSelectFiles' });
  return { engine, scale, model, vae };
}

function normalize(settings, sourceVideo, catalog) {
  const selection = normalizeVideoUpscaleSelection(settings, catalog, { privateFields: true }), { engine } = selection;
  if (!plain(sourceVideo) || typeof sourceVideo.filename !== 'string' || !/^awiw_video_upscale_inputs\/[A-Za-z0-9_-]+\.(?:mp4|mkv)$/.test(sourceVideo.filename)
    || ![sourceVideo.width, sourceVideo.height, sourceVideo.frameCount].every(Number.isSafeInteger)
    || sourceVideo.width < 2 || sourceVideo.height < 2 || sourceVideo.width > 4096 || sourceVideo.height > 4096
    || sourceVideo.width * sourceVideo.height > 8388608 || sourceVideo.frameCount < 1 || sourceVideo.frameCount > VIDEO_UPSCALE_LIMITS.maxFrames
    || !Number.isFinite(sourceVideo.fps) || sourceVideo.fps < 1 || sourceVideo.fps > VIDEO_UPSCALE_LIMITS.maxFps
    || sourceVideo.frameCount / sourceVideo.fps > VIDEO_UPSCALE_LIMITS.maxDuration) {
    throw fail('invalid_video_upscale_source', 'Use a registered video clip with a valid frame count and frame rate, within one hour.');
  }
  const shape = videoUpscaleGeometry({ sourceWidth: sourceVideo.width, sourceHeight: sourceVideo.height, frames: sourceVideo.frameCount,
    fps: sourceVideo.fps, engine, target: selection.target });
  // One native SeedVR2 call holds all of its frames; long clips arrive here already split into windows.
  if (shape.windowFrames !== null && sourceVideo.frameCount > shape.windowFrames)
    throw Object.assign(fail('video_upscale_memory_limit', 'One SeedVR2 call exceeds the upscaler working-set budget. Send a shorter range; the app splits long clips into overlapping windows.'), { statusCode: 413 });
  if (engine === VIDEO_UPSCALE_RELAY_ENGINE && shape.requiredScale > Math.max(...catalog.engines.find(item => item.id === engine).factors))
    throw withComposerHint(Object.assign(fail('video_upscale_setup_required', 'This size needs RelayVSR 4×. Get it from the Model Hub.'), { statusCode: 409 }), { reasonCode: 'videoUpscaleRelayFour' });
  const { width, height } = shape, seed = settings.seed ?? 0;
  if (settings.width !== undefined && settings.width !== width || settings.height !== undefined && settings.height !== height
    || !Number.isSafeInteger(seed) || seed < 0 || seed > VIDEO_UPSCALE_LIMITS.maxSeed)
    throw fail('invalid_video_upscale_settings', 'Keep the chosen output geometry and a valid 32-bit seed.');
  return { ...selection, width, height, ...(engine === VIDEO_UPSCALE_RECIPE_ID ? { seed } : {}) };
}

export function compileVideoUpscaleWorkflow({ schemas = {}, systemStats, settings = {}, sourceVideo } = {}) {
  const catalog = inspectVideoUpscaleCatalog({ schemas, systemStats }), value = normalize(settings, sourceVideo, catalog);
  const prompt = {}, add = (class_type, inputs, title) => {
    const id = String(Object.keys(prompt).length + 1); prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0];
  };
  const video = add('LoadVideo', { file: sourceVideo.filename }, 'Bounded full video restoration clip');
  // The public node is the same on the canvas and in the app. The original sound is put back by the editor later.
  const nodeType = VIDEO_UPSCALE_NODE_ID, name = { [VIDEO_UPSCALE_RTX_ENGINE]: 'RTX VSR', [VIDEO_UPSCALE_RELAY_ENGINE]: 'RelayVSR', [VIDEO_UPSCALE_RECIPE_ID]: 'SeedVR2' }[value.engine];
  const own = value.engine === VIDEO_UPSCALE_RTX_ENGINE ? { engine: value.engine, size: 'custom', width: value.width, height: value.height, quality: value.quality, strength: value.strength }
    : value.engine === VIDEO_UPSCALE_RELAY_ENGINE ? { engine: value.engine, size: value.target, detail: value.detail }
      : { ...seedInputs, core_model: value.model, core_vae: value.vae, seed_value: value.seed };
  const restored = add(nodeType, { video, ...canvasInputs, ...own }, 'AWIW Upscale Video · ' + name);
  // A no-op native trim renders this newly created VIDEO to ComfyUI's temp
  // folder. The job owner must copy the exact outputNodeId's temporary MP4
  // immediately, before a restart cleans temp; chunk files are not user assets.
  const saved = add('VideoTrim', { video: restored, trim: {}, strict_duration: false }, 'Temporary restored video clip');
  validatePrompt(prompt);
  // LoadVideo lists only input-root files. Extend this compilation's menu with
  // the server-staged private subpath; shared environment schemas stay intact.
  const graphSchemas = structuredClone(Object.fromEntries(['LoadVideo', nodeType, 'VideoTrim'].map(type => [type, schemas[type]])));
  const fileSpec = definitions(graphSchemas.LoadVideo).file;
  if (Array.isArray(fileSpec[0])) fileSpec[0] = [...new Set([...fileSpec[0], sourceVideo.filename])];
  else fileSpec[1].options = [...new Set([...choices(fileSpec), sourceVideo.filename])];
  const graph = graphFor(prompt, graphSchemas);
  graph.extra.awiw_composer = { version: 1, kind: 'video-upscale', recipeId: value.engine,
    settings: structuredClone(value), processing: videoUpscaleProcessing(value.engine),
    sourceClip: { width: sourceVideo.width, height: sourceVideo.height, fps: sourceVideo.fps, frameCount: sourceVideo.frameCount } };
  return { prompt, graph, name: `AWIW · ${name} video restoration`, recipeId: value.engine,
    settings: value, outputNodeId: saved[0] };
}
