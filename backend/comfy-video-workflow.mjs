import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { expandAutogrowInputs } from './comfy-autogrow-inputs.mjs';
import { H3_REFERENCE_LIMITS, normalizeVideoReferenceIds, validateVideoReferenceMedia } from './comfy-video-reference-contract.mjs';
import { inspectH3ContextWindows, normalizeH3ContextWindows } from './comfy-video-context-windows.mjs';
import { assertCurrentVideoSettings } from './comfy-video-retired.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const definitions = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const files = (schemas, type, input) => (choices(definitions(schemas[type])[input]) ?? []).filter(value => typeof value === 'string');
const basename = name => name.split(/[\\/]/).pop().toLowerCase();
const exact = (list, names) => names.map(name => list.find(file => basename(file) === name)).find(Boolean) ?? '';

// This service consumes the native UNET loader for generation only. The
// original schema remains available to the separate upscale/control services.
export function filterVideoModelInputs({ schemas }, { diffusion_models: allowed } = {}) {
  const node = schemas?.UNETLoader;
  if (!Array.isArray(allowed) || !node) return { schemas };
  const names = new Set(allowed), updated = structuredClone(node);
  for (const group of ['required', 'optional']) {
    const spec = updated.input?.[group]?.unet_name;
    const values = choices(spec);
    if (!Array.isArray(values)) continue;
    const filtered = values.filter(name => names.has(name));
    if (Array.isArray(spec[0])) spec[0] = filtered;
    else spec[1].options = filtered;
  }
  return { schemas: { ...schemas, UNETLoader: updated } };
}

const COMMON = ['UNETLoader', 'VAELoader', 'CLIPTextEncode', 'VAEDecode', 'CreateVideo', 'SaveVideo'];
const H3_FILES = {
  primary: { name: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', directory: 'diffusion_models' },
  textEncoder: { name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', directory: 'text_encoders' },
  vae: { name: 'minimax_h3_video_vae_int8_convrot.safetensors', directory: 'vae' },
  audioVae: { name: 'minimax_h3_audio_vae_fp32.safetensors', directory: 'vae' },
};
for (const file of Object.values(H3_FILES)) file.url = `https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/${file.directory}/${file.name}`;
const FAST_H3_FILES = { ...H3_FILES, primary: { name: 'fasth3_omniref_8step_pruned_int8_convrot.safetensors', directory: 'diffusion_models', url: 'https://huggingface.co/FastVideo/FastH3-Omni-Comfy/resolve/main/diffusion_models/fasth3_omniref_8step_pruned_int8_convrot.safetensors' } };
// The base Ref2VA checkpoint (the model FastH3 Omni was distilled from): the same references (pictures, videos, voices), base
// sampling. FastH3 drew almost no rain where base H3 drew a downpour from the same picture and words. (Retired on 11-09 with a
// LightX2V 4-step LoRA after noise was heard in its sound; brought back without that LoRA to be tested properly.)
const REF_H3_FILES = { ...H3_FILES, primary: { name: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors', directory: 'diffusion_models', url: 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors' } };
const H3_MULTI_REFERENCE = new Set(['fasth3-omni', 'minimax-h3-ref2va']);
const FAST_H3_SAMPLING = { id: 'fasth3-omni-8step', name: 'FastH3 Omni · 8 steps', steps: 8, fixedSteps: true, sampler: 'euler', scheduler: 'simple', videoShift: 12, audioShift: 3, loraRequired: false, loraPattern: '' };
const H3_LIGHT_DECODER = 'lightvae-lite-h3-decoder-int8-convrot.safetensors';
const H3_DECODING_PROFILES = [
  { id: 'standard', name: 'Standard VAE', description: 'Uses the selected video VAE for full-detail decoding.' },
  { id: 'lightvae-lite-int8', name: 'LightVAE · fast decoding', modelFileName: H3_LIGHT_DECODER,
    description: 'Faster video decoding with lower memory use, with possible loss of fine detail. Requires ComfyUI 0.41.0 or later. Image conditioning keeps the original video VAE.' },
];
const H3_BASE_SAMPLING = { id: 'base', name: 'Base · custom steps', steps: 20, sampler: 'res_multistep', scheduler: 'simple', videoShift: null, audioShift: null, loraRequired: false, loraPattern: '' };
const H3_FL_RETIRED_SAMPLING = [4, 8].map(steps => ({
  id: `lightx2v-fl2va-v1-${steps}step`, replacementId: 'lightx2v-fl2va-v1.2-4step',
  loraPattern: '^minimax_h3_fl2v_turbo_8step_v1\\.0_comfyui_bf16\\.safetensors$',
}));
const H3_FL_TURBO_V12 = {
  id: 'lightx2v-fl2va-v1.2-4step', name: 'LightX2V FL2VA v1.2 · 4 steps', steps: 4, fixedSteps: true,
  sampler: 'euler', scheduler: 'simple', videoShift: 6, audioShift: 3, loraRequired: true,
  loraPattern: '^minimax_h3_fl2v_turbo_4step_v1\\.2_768p_comfyui_bf16\\.safetensors$',
  loraFileName: 'minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors',
  supportedModelBasename: H3_FILES.primary.name,
  documentation: 'https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/README.md',
};
const H3_NODES = {
  MiniMaxH3ImageToVideo: { inputs: { clip: ['CLIP'], vae: ['VAE'], prompt: ['STRING'], width: ['INT'], height: ['INT'], length: ['INT'], first_frame: ['IMAGE'], last_frame: ['IMAGE'] }, outputs: ['CONDITIONING', 'LATENT'] },
  BasicGuider: { inputs: { model: ['MODEL'], conditioning: ['CONDITIONING'] }, outputs: ['GUIDER'] },
  BasicScheduler: { inputs: { model: ['MODEL'], scheduler: ['COMBO'], steps: ['INT'], denoise: ['FLOAT'] }, outputs: ['SIGMAS'] },
};
const H3_REF_NODE = { inputs: { clip: ['CLIP'], vae: ['VAE'], audio_vae: ['VAE'], prompt: ['STRING'], width: ['INT'], height: ['INT'], length: ['INT'],
  ref_image_size: ['COMBO'], ref_images: ['COMFY_AUTOGROW_V3'], ref_videos: ['COMFY_AUTOGROW_V3'], ref_video_audios: ['COMFY_AUTOGROW_V3'], ref_audios: ['COMFY_AUTOGROW_V3'] }, outputs: ['CONDITIONING', 'LATENT'] };
const H3_GUIDE_NODE = { inputs: { positive: ['CONDITIONING'], latent: ['LATENT'], frame_idx: ['INT'], vae: ['VAE'], image: ['IMAGE'] }, outputs: ['CONDITIONING'] };
const PROFILES = [
  { id: 'wan22-i2v', name: 'Wan 2.2 · Image to video', family: 'wan22', modes: ['image'], frameStep: 4, spatialStep: 16,
    nodes: [...COMMON, 'CLIPLoader', 'LoadImage', 'WanImageToVideo', 'ModelSamplingSD3', 'KSamplerAdvanced'],
    requirements: ['Wan 2.2 I2V 14B high-noise and low-noise models from the same release', 'UMT5 XXL text encoder', 'Wan 2.1 VAE'],
    defaults: { mode: 'image', width: 640, height: 384, frames: 49, fps: 16, steps: 20, cfg: 3.5 },
    documentation: 'https://docs.comfy.org/tutorials/video/wan/wan2_2' },
  { id: 'ltx23', name: 'LTX 2.3 · Video', family: 'ltx23', modes: ['text', 'image'], frameStep: 8, spatialStep: 32,
    nodes: [...COMMON, 'DualCLIPLoader', 'LTXVConditioning', 'EmptyLTXVLatentVideo', 'LTXVScheduler', 'RandomNoise', 'CFGGuider', 'KSamplerSelect', 'SamplerCustomAdvanced'],
    requirements: ['LTX 2.3 development model (diffusion weights)', 'Gemma 3 12B and LTX 2.3 text projection', 'LTX 2.3 video VAE'],
    defaults: { mode: 'text', width: 640, height: 384, frames: 49, fps: 24, steps: 20, cfg: 3 },
    documentation: 'https://docs.comfy.org/tutorials/video/ltx/ltx-2-3' },
  { id: 'minimax-h3', name: 'MiniMax H3 · Video', family: 'h3', modes: ['text', 'image'], frameStep: 17, frameOffset: 5, spatialStep: 32,
    samplingProfiles: [H3_BASE_SAMPLING, H3_FL_TURBO_V12], retiredSamplingProfiles: H3_FL_RETIRED_SAMPLING,
    nodes: ['UNETLoader', 'VAELoader', 'CLIPLoader', 'MiniMaxH3ImageToVideo', 'BasicGuider', 'BasicScheduler', 'RandomNoise', 'KSamplerSelect', 'SamplerCustomAdvanced', 'VAEDecode', 'CreateVideo', 'SaveVideo'],
    requirements: ['MiniMax H3 FL2VA base diffusion model (text and first/last frames)', 'MiniMax H3 Qwen3-VL 32B text encoder', 'MiniMax H3 video VAE', 'MiniMax H3 audio VAE when audio output is enabled'],
    defaults: { mode: 'text', width: 1344, height: 768, frames: 124, fps: 24, steps: 20, cfg: 1 },
    limits: { width: { min: 256, max: 1344, step: 32 }, height: { min: 256, max: 1344, step: 32 }, maxPixels: 1344 * 768, frames: { min: 124, max: 362, step: 17, offset: 5 }, fps: { min: 24, max: 24 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 1 } },
    documentation: 'https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native' },
];
const h3Base = PROFILES.find(profile => profile.id === 'minimax-h3');
PROFILES.push({ ...h3Base, id: 'fasth3-omni', name: 'FastH3 Omni · Reference to video', conditioning: 'reference', modes: ['reference'],
  nodes: h3Base.nodes.filter(node => node !== 'MiniMaxH3ImageToVideo').concat('MiniMaxH3ReferenceToVideo', 'LoadImage', 'MiniMaxH3SigmaShift', 'ModelAttentionBackend', 'BlockSparseAttention'),
  samplingProfiles: [FAST_H3_SAMPLING], retiredSamplingProfiles: [], defaults: { ...h3Base.defaults, mode: 'reference', steps: 8 },
  limits: { ...h3Base.limits, frames: { ...h3Base.limits.frames, max: 719 }, steps: { min: 8, max: 8 } },
  durationPolicy: 'locally-tested-extension', documentation: 'https://huggingface.co/FastVideo/FastH3-Omni-Comfy',
  requirements: ['FastH3 Omni diffusion model', ...h3Base.requirements.slice(1), 'Native VSA attention at 10% keep and comfy kitchen attention'] });
PROFILES.push({ ...h3Base, id: 'minimax-h3-ref2va', name: 'MiniMax H3 · Reference to video', conditioning: 'reference', modes: ['reference'],
  nodes: h3Base.nodes.filter(node => node !== 'MiniMaxH3ImageToVideo').concat('MiniMaxH3ReferenceToVideo', 'LoadImage'),
  samplingProfiles: [H3_BASE_SAMPLING], retiredSamplingProfiles: [], defaults: { ...h3Base.defaults, mode: 'reference', steps: 20 },
  documentation: 'https://github.com/Comfy-Org/workflow_templates/blob/main/templates/video_minimax_h3_r2v.json',
  requirements: ['MiniMax H3 Ref2VA base diffusion model', ...h3Base.requirements.slice(1)] });
const SETTINGS = new Set(['recipeId', 'mode', 'prompt', 'negativePrompt', 'width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg', 'memoryMode', 'models', 'loras', 'sourceId', 'lastSourceId', 'output', 'generateAudio', 'samplingProfileId', 'decodingProfileId', 'referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds', 'refImageSize', 'guideSourceId', 'guideAudioSourceId', 'contextWindows']);
const MODEL_KEYS = ['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae'];
const OUTPUT_FORMATS = ['mp4', 'webm', 'avi', 'webp'];
const AUDIO_NODES = {
  LTXVEmptyLatentAudio: { inputs: { frames_number: ['INT'], frame_rate: ['FLOAT', 'FLOAT,INT', 'INT'], batch_size: ['INT'], audio_vae: ['VAE'] }, outputs: ['LATENT'] },
  LTXVConcatAVLatent: { inputs: { video_latent: ['LATENT'], audio_latent: ['LATENT'] }, outputs: ['LATENT'] },
  LTXVSeparateAVLatent: { inputs: { av_latent: ['LATENT'] }, outputs: ['LATENT', 'LATENT'] },
  LTXVAudioVAEDecode: { inputs: { samples: ['LATENT'], audio_vae: ['VAE'] }, outputs: ['AUDIO'] },
};
function nativeNumberRange(schemas, node, input, integer = false) {
  const spec = definitions(schemas[node])[input], bounds = spec?.[1];
  const types = integer ? ['INT'] : ['FLOAT', 'FLOAT,INT', 'INT'];
  if (!types.includes(spec?.[0]) || !plain(bounds)
    || !Number.isFinite(bounds.min) || !Number.isFinite(bounds.max) || bounds.min > bounds.max
    || integer && (!Number.isSafeInteger(bounds.min) || !Number.isSafeInteger(bounds.max))
    || bounds.step !== undefined && (!Number.isFinite(bounds.step) || bounds.step <= 0)) return null;
  return { min: bounds.min, max: bounds.max };
}

// The native widget's bounds are a technical input envelope. The model's
// temporal compression still determines which lengths AWIW can compile.
function frameRange(native, step, offset, policy = null) {
  if (!native) return null;
  const low = Math.max(1, native.min, policy?.min ?? 1), high = Math.min(native.max, policy?.max ?? native.max);
  const min = offset + Math.ceil((low - offset) / step) * step;
  const max = offset + Math.floor((high - offset) / step) * step;
  return Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max ? { min, max, step, offset } : null;
}

function videoDurationLimits(profile, schemas) {
  const node = profile.family === 'ltx23' ? 'EmptyLTXVLatentVideo' : profile.family === 'wan22' ? 'WanImageToVideo'
    : profile.conditioning === 'reference' ? 'MiniMaxH3ReferenceToVideo' : 'MiniMaxH3ImageToVideo';
  const nativeFrames = nativeNumberRange(schemas, node, 'length', true);
  const policyFrames = profile.limits?.frames ?? null;
  const frames = frameRange(nativeFrames, profile.frameStep, profile.frameOffset ?? 1, policyFrames);
  return { frames, missingNodes: frames ? [] : [schemas[node]?.input ? `${node}.length` : node],
    metadata: { scope: profile.durationPolicy ?? (policyFrames ? 'training-policy' : 'technical-node-range'), node, input: 'length', nativeFrames,
      ...(policyFrames ? { policyFrames: { ...policyFrames } } : {}) } };
}

function audioDurationLimits(profile, schemas, videoFrames, videoFps) {
  if (profile.family === 'h3') return { frames: videoFrames, fps: videoFps, missingNodes: [] };
  if (profile.family !== 'ltx23') return { frames: null, fps: null, missingNodes: [] };
  const node = 'LTXVEmptyLatentAudio', nativeFrames = nativeNumberRange(schemas, node, 'frames_number', true);
  const nativeFps = nativeNumberRange(schemas, node, 'frame_rate');
  const frames = videoFrames && frameRange(nativeFrames, videoFrames.step, videoFrames.offset, videoFrames);
  const low = nativeFps && Math.ceil(Math.max(1, videoFps.min, nativeFps.min));
  const high = nativeFps && Math.floor(Math.min(videoFps.max, nativeFps.max));
  const fps = nativeFps && low <= high ? { min: low, max: high } : null;
  return { frames, fps, nativeFrames, nativeFps,
    missingNodes: !schemas[node]?.input ? [] : [...(!frames ? [`${node}.frames_number`] : []), ...(!fps ? [`${node}.frame_rate`] : [])] };
}

function audioCapability(profile, schemas, vaes, duration) {
  if (!['ltx23', 'h3'].includes(profile.family)) return { available: false, reason: 'This video profile does not generate audio.', reasonCode: 'videoNoAudio', reasonValues: {}, missingNodes: [] };
  const expectedNodes = profile.family === 'h3'
    ? { VAEDecodeAudio: { inputs: { samples: ['LATENT'], vae: ['VAE'] }, outputs: ['AUDIO'] } }
    : AUDIO_NODES;
  const missingNodes = Object.entries(expectedNodes).filter(([name, expected]) => {
    const schema = schemas[name], inputs = definitions(schema);
    return !schema?.input || expected.outputs.some((type, index) => schema.output?.[index] !== type)
      || Object.entries(expected.inputs).some(([name, types]) => !types.includes(inputs[name]?.[0]))
      || Object.keys(schema.input.required || {}).some(name => !Object.hasOwn(expected.inputs, name));
  }).map(([name]) => name);
  missingNodes.push(...duration.missingNodes);
  if (definitions(schemas.CreateVideo).audio?.[0] !== 'AUDIO') missingNodes.push('CreateVideo.audio');
  if (schemas.VAELoader?.output?.[0] !== 'VAE') missingNodes.push('VAELoader');
  return { available: !missingNodes.length && vaes.length > 0, missingNodes,
    reasonCode: missingNodes.length ? 'videoAudioNodes' : vaes.length ? '' : 'videoAudioVae',
    reasonValues: missingNodes.length ? { nodes: [...missingNodes] } : { model: profile.family === 'h3' ? 'MiniMax H3' : 'LTX 2.3' },
    reason: missingNodes.length ? `Update ComfyUI for audio generation: ${missingNodes.join(', ')}.` : vaes.length ? '' : `Install a ${profile.family === 'h3' ? 'MiniMax H3' : 'LTX 2.3'} audio VAE to generate audio.` };
}

function h3MissingNodes(schemas, profile) {
  const expectedNodes = { ...H3_NODES };
  if (profile.conditioning === 'reference') { delete expectedNodes.MiniMaxH3ImageToVideo; expectedNodes.MiniMaxH3ReferenceToVideo = H3_REF_NODE; }
  const missing = Object.entries(expectedNodes).filter(([name, expected]) => {
    const schema = schemas[name], inputs = definitions(schema);
    return !schema?.input || expected.outputs.some((type, slot) => schema.output?.[slot] !== type)
      || Object.entries(expected.inputs).some(([input, types]) => !(types.includes(inputs[input]?.[0]) || types.includes('COMBO') && Array.isArray(choices(inputs[input]))))
      || Object.keys(schema.input.required || {}).some(input => !Object.hasOwn(expected.inputs, input));
  }).map(([name]) => name);
  if (!choices(definitions(schemas.CLIPLoader).type)?.includes('minimax')) missing.push('CLIPLoader.minimax');
  if (!choices(definitions(schemas.KSamplerSelect).sampler_name)?.includes(profile.samplingProfiles[0].sampler)) missing.push(`KSamplerSelect.${profile.samplingProfiles[0].sampler}`);
  if (!choices(definitions(schemas.BasicScheduler).scheduler)?.includes('simple')) missing.push('BasicScheduler.simple');
  if (profile.id === 'fasth3-omni') {
    if (!choices(definitions(schemas.ModelAttentionBackend).attention)?.includes('comfy kitchen attention')) missing.push('ModelAttentionBackend.comfy kitchen attention');
    if (!definitions(schemas.BlockSparseAttention).selection) missing.push('BlockSparseAttention.vsa');
  }
  if (profile.conditioning === 'reference') {
    const inputs = definitions(schemas.MiniMaxH3ReferenceToVideo);
    if (!choices(inputs.ref_image_size)?.includes('match') || !choices(inputs.ref_image_size)?.includes('max')) missing.push('MiniMaxH3ReferenceToVideo.ref_image_size');
    try { const expanded = expandAutogrowInputs('ref_images', inputs.ref_images, ['ref_images.ref_image_0', 'ref_images.ref_image_8']);
      if (expanded.some(([, spec]) => spec?.[0] !== 'IMAGE')) missing.push('MiniMaxH3ReferenceToVideo.ref_images'); }
    catch { missing.push('MiniMaxH3ReferenceToVideo.ref_images'); }
  }
  return missing;
}

function guideAudioCapability(profile, schemas) {
  if (profile.family !== 'h3') return { available: false, missingNodes: [], reason: 'A fixed soundtrack is available only with MiniMax H3 and FastH3 Omni.' };
  const inputs = definitions(schemas.MiniMaxH3AddGuide), missingNodes = [];
  if (inputs.audio?.[0] !== 'AUDIO' || inputs.audio_vae?.[0] !== 'VAE' || inputs.latent?.[0] !== 'LATENT') missingNodes.push('MiniMaxH3AddGuide.audio');
  if (!schemas.LoadAudio?.input) missingNodes.push('LoadAudio');
  return { available: !missingNodes.length, missingNodes, reason: missingNodes.length ? `Update ComfyUI to fix a soundtrack: ${missingNodes.join(', ')}.` : '' };
}

function guideImageCapability(profile, schemas) {
  if (profile.conditioning !== 'reference') return { available: false, missingNodes: [], reason: 'Timeline guide images are available only with FastH3 Omni.' };
  const schema = schemas.MiniMaxH3AddGuide, inputs = definitions(schema);
  const frame = inputs.frame_idx?.[1];
  const missingNodes = !schema?.input || H3_GUIDE_NODE.outputs.some((type, index) => schema.output?.[index] !== type)
    || Object.entries(H3_GUIDE_NODE.inputs).some(([name, types]) => !types.includes(inputs[name]?.[0]))
    || Object.keys(schema.input.required || {}).some(name => !Object.hasOwn(H3_GUIDE_NODE.inputs, name))
    || frame?.min > 0 || frame?.max < 0 ? ['MiniMaxH3AddGuide'] : [];
  return { available: !missingNodes.length, missingNodes,
    reason: missingNodes.length ? 'Update ComfyUI to use MiniMaxH3AddGuide for an anchored starting frame with FastH3 Omni.' : '' };
}

function loraCapability(schemas) {
  const usable = (name, clip) => {
    const schema = schemas[name], inputs = definitions(schema), required = ['model', 'lora_name', 'strength_model', ...(clip ? ['clip', 'strength_clip'] : [])];
    return schema?.output?.[0] === 'MODEL' && (!clip || schema.output[1] === 'CLIP')
      && inputs.model?.[0] === 'MODEL' && (!clip || inputs.clip?.[0] === 'CLIP')
      && inputs.strength_model?.[0] === 'FLOAT' && (!clip || inputs.strength_clip?.[0] === 'FLOAT')
      && Array.isArray(choices(inputs.lora_name)) && Object.keys(schema.input?.required || {}).every(key => required.includes(key));
  };
  const combined = usable('LoraLoader', true), modelOnly = usable('LoraLoaderModelOnly', false);
  return { combined, modelOnly, available: combined || modelOnly,
    names: combined ? files(schemas, 'LoraLoader', 'lora_name') : modelOnly ? files(schemas, 'LoraLoaderModelOnly', 'lora_name') : [] };
}

function samplingProfiles(profile, schemas, lora) {
  return (profile.samplingProfiles ?? []).map(sampling => {
    const missingNodes = [];
    if (!choices(definitions(schemas.KSamplerSelect).sampler_name)?.includes(sampling.sampler)) missingNodes.push(`KSamplerSelect.${sampling.sampler}`);
    if (sampling.videoShift !== null) {
      const node = schemas.MiniMaxH3SigmaShift, inputs = definitions(node);
      if (node?.output?.[0] !== 'MODEL' || inputs.model?.[0] !== 'MODEL' || inputs.shift_video?.[0] !== 'FLOAT' || inputs.shift_audio?.[0] !== 'FLOAT'
        || Object.keys(node.input?.required ?? {}).some(key => !['model', 'shift_video', 'shift_audio'].includes(key))) missingNodes.push('MiniMaxH3SigmaShift');
    }
    const matchingLoras = sampling.loraRequired ? lora.names.filter(name => new RegExp(sampling.loraPattern, 'i').test(basename(name))) : [];
    const matchingModels = sampling.supportedModelBasename
      ? files(schemas, 'UNETLoader', 'unet_name').filter(name => basename(name) === sampling.supportedModelBasename.toLowerCase()) : [];
    const missingModel = sampling.supportedModelBasename && !matchingModels.length;
    if (sampling.loraRequired && !lora.available) missingNodes.push('LoraLoaderModelOnly');
    const missingLora = sampling.loraRequired && !matchingLoras.length;
    return { ...sampling, available: !missingNodes.length && !missingLora && !missingModel, missingNodes, matchingLoras, matchingModels,
      reason: missingNodes.length ? `Update ComfyUI for ${sampling.name}: ${missingNodes.join(', ')}.` : missingLora ? `Install ${sampling.loraFileName} to use ${sampling.name}.` : missingModel ? `Install ${sampling.supportedModelBasename} to use ${sampling.name}.` : '' };
  });
}

function modelOptions(profile, schemas) {
  const diffusion = files(schemas, 'UNETLoader', 'unet_name').filter(name => /\.(safetensors|sft|pt|bin)$/i.test(name));
  const text = files(schemas, profile.family === 'ltx23' ? 'DualCLIPLoader' : 'CLIPLoader', profile.family === 'ltx23' ? 'clip_name1' : 'clip_name');
  const vaes = files(schemas, 'VAELoader', 'vae_name');
  if (profile.family === 'h3') {
    // Keep unrelated installed files out of H3 readiness. Exact official files
    // are defaults; other H3 filenames are candidates requiring an explicit choice.
    const h3Candidate = name => /(?:^|[\\/_-])(?:minimax[_-]?h3|h3)/i.test(name);
    const h3Folder = name => /(?:^|[\\/])(?:minimax[_-]?h3|h3)[\\/]/i.test(name);
    // Turbo can name a native H3 fine-tune/merge. It is a manual candidate,
    // not evidence to change samplers or select the separate FastH3 profile.
    const primary = profile.id === 'fasth3-omni' ? diffusion.filter(name => /^fasth3_omniref_8step_pruned_(?:int8_convrot|bf16)\.safetensors$/i.test(basename(name)))
      : profile.id === 'minimax-h3-ref2va' ? diffusion.filter(name => /^minimax_h3_ref2va_pruned_(?:int8_convrot|bf16)\.safetensors$/i.test(basename(name)))
      : diffusion.filter(name => h3Candidate(name) && !/fast/i.test(name) && !/ref[_-]?2v/i.test(name));
    const textEncoders = text.filter(name => h3Candidate(name) || /qwen3.*(?:minimax[_-]?h3|h3)/i.test(basename(name)));
    // Unknown files in an explicit H3 VAE folder remain manual candidates.
    // Named audio/video files stay in their own role; neither is auto-selected.
    // A decoder-only checkpoint cannot encode first/last frames, ordered
    // references or timeline guides. Keep partial VAEs out of those loaders.
    const partialVae = name => /(?:^|[_-])(?:encoder|decoder)(?:[_-]|\.)/i.test(basename(name));
    const videoVaes = vaes.filter(name => !partialVae(name) && (h3Candidate(name) && /video.*vae/i.test(basename(name)) || h3Folder(name) && !/audio/i.test(basename(name))));
    const audioVaes = vaes.filter(name => !partialVae(name) && (h3Candidate(name) && /audio.*vae/i.test(basename(name)) || h3Folder(name) && !/video/i.test(basename(name))));
    const videoDecoders = vaes.filter(name => basename(name) === H3_LIGHT_DECODER);
    return { options: { primary, secondary: [], textEncoders, projections: [], vaes: videoVaes, audioVaes, videoDecoders },
      defaults: { primary: exact(primary, [(profile.id === 'fasth3-omni' ? FAST_H3_FILES : profile.id === 'minimax-h3-ref2va' ? REF_H3_FILES : H3_FILES).primary.name]), secondary: '', textEncoder: exact(textEncoders, H3_MULTI_REFERENCE.has(profile.id) ? [H3_FILES.textEncoder.name, 'qwen3vl_32b_minimax_h3_int8_convrot.safetensors', 'qwen3vl_32b_minimax_h3_bf16.safetensors'] : [H3_FILES.textEncoder.name]), projection: '', vae: exact(videoVaes, [H3_FILES.vae.name]), audioVae: exact(audioVaes, [H3_FILES.audioVae.name]), videoDecoder: exact(videoDecoders, [H3_LIGHT_DECODER]) },
      suggested: primary };
  }
  // These are search suggestions, never proof of architecture or file identity.
  const suggested = profile.family === 'wan22' ? diffusion.filter(name => /wan/i.test(name)) : diffusion.filter(name => /ltx/i.test(name));
  const options = { primary: diffusion, secondary: profile.family === 'wan22' ? diffusion : [], textEncoders: text, projections: profile.family === 'ltx23' ? text : [], vaes, audioVaes: profile.family === 'ltx23' ? vaes : [] };
  const defaults = profile.family === 'wan22' ? {
    primary: exact(diffusion, ['wan2.2_i2v_high_noise_14b_fp8_scaled.safetensors']),
    secondary: exact(diffusion, ['wan2.2_i2v_low_noise_14b_fp8_scaled.safetensors']),
    textEncoder: exact(text, ['umt5_xxl_fp8_e4m3fn_scaled.safetensors', 'umt5_xxl_fp16.safetensors']), projection: '',
    vae: exact(vaes, ['wan_2.1_vae.safetensors']), audioVae: '',
  } : {
    primary: exact(diffusion, ['ltx-2.3-22b-dev-fp8.safetensors', 'ltx-2.3-22b-dev.safetensors']), secondary: '',
    textEncoder: exact(text, ['gemma_3_12b_it_fp8_scaled.safetensors', 'gemma_3_12b_it.safetensors']),
    projection: exact(text, ['ltx-2.3_text_projection_bf16.safetensors']),
    vae: exact(vaes, ['ltx23_video_vae_bf16.safetensors', 'ltx-2.3-video-vae.safetensors']),
    audioVae: exact(vaes, ['ltx23_audio_vae_bf16.safetensors', 'ltx-2.3-audio-vae.safetensors']),
  };
  return { options, defaults, suggested };
}

export function inspectVideoCatalog({ schemas = {}, connection = {} } = {}) {
  const lora = loraCapability(schemas);
  const recipes = PROFILES.map(profile => {
    const duration = videoDurationLimits(profile, schemas);
    const baseLimits = profile.limits ?? { width: { min: 256, max: 1280, step: profile.spatialStep }, height: { min: 256, max: 1280, step: profile.spatialStep }, fps: { min: 8, max: 60 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 10 } };
    const audioDuration = audioDurationLimits(profile, schemas, duration.frames, baseLimits.fps);
    const models = modelOptions(profile, schemas), missingNodes = [...new Set([...profile.nodes.filter(type => !schemas[type]?.input), ...duration.missingNodes, ...(profile.family === 'h3' ? h3MissingNodes(schemas, profile) : [])])];
    const required = profile.family === 'wan22' ? ['primary', 'secondary', 'textEncoders', 'vaes'] : profile.family === 'h3' ? ['primary', 'textEncoders', 'vaes'] : ['primary', 'textEncoders', 'projections', 'vaes'];
    const noFiles = required.filter(key => !models.options[key].length);
    const missingSelections = MODEL_KEYS.filter(key => models.options[{textEncoder:'textEncoders', projection:'projections', vae:'vaes', audioVae:'audioVaes'}[key] ?? key]?.length && !models.defaults[key]);
    const audioSupport = audioCapability(profile, schemas, models.options.audioVaes, audioDuration);
    const guideImageSupport = guideImageCapability(profile, schemas), guideAudioSupport = guideAudioCapability(profile, schemas);
    const contextWindowsSupport = inspectH3ContextWindows(schemas, profile.family);
    const available = missingNodes.length === 0 && noFiles.length === 0;
    const modes = profile.modes.filter(mode => mode !== 'image' || profile.family === 'wan22'
      || Boolean(schemas.LoadImage?.input && (profile.family === 'h3' || schemas.LTXVImgToVideoInplace?.input)));
    return { id: profile.id, name: profile.name, family: profile.family, modes,
      available, missingNodes, requirements: profile.requirements, documentation: profile.documentation,
      reasonCode: missingNodes.length ? 'updateNodes' : noFiles.length ? 'videoFiles' : '',
      reasonValues: missingNodes.length ? { nodes: [...missingNodes] } : { fields: noFiles.map(key => key === 'vaes' && profile.family === 'h3' ? 'videoVae' : key) },
      reason: missingNodes.length ? `Update ComfyUI: ${missingNodes.join(', ')}.` : noFiles.length ? `Install the required files: ${(profile.family === 'h3' ? noFiles.map(key => ({ primary: 'diffusion model', textEncoders: 'text encoder', vaes: 'video VAE' })[key]) : noFiles).join(', ')}.` : '',
      setupRequired: missingSelections.length > 0, missingSelections,
      supportsLastFrame: profile.family === 'h3' && profile.conditioning !== 'reference', supportsReferenceImages: profile.conditioning === 'reference', maxReferenceImages: profile.conditioning === 'reference' ? 9 : 0,
      supportsReferenceVideos: H3_MULTI_REFERENCE.has(profile.id) && Boolean(schemas.LoadVideo?.input && schemas.GetVideoComponents?.input),
      supportsReferenceAudio: H3_MULTI_REFERENCE.has(profile.id) && Boolean(schemas.LoadAudio?.input),
      ...(profile.conditioning === 'reference' ? { referenceLimits: { ...H3_REFERENCE_LIMITS }, referenceNote: 'Video soundtracks stay paired with their video and count as one file. Audio tags for video soundtracks precede standalone audio tags. Input videos are normalized to 24 fps; each video/audio group totals at most 15 seconds.' } : {}),
      supportsGuideImage: guideImageSupport.available, guideImageSupport, supportsGuideAudio: guideAudioSupport.available, guideAudioSupport,
      supportsContextWindows: contextWindowsSupport.available, contextWindowsSupport,
      supportsCfg: profile.family !== 'h3', supportsNegativePrompt: profile.family !== 'h3',
      durationLimits: { ...duration.metadata, ...(profile.family === 'ltx23' ? { audio: { node: 'LTXVEmptyLatentAudio', input: 'frames_number', nativeFrames: audioDuration.nativeFrames, nativeFps: audioDuration.nativeFps } } : {}) },
      durationNote: profile.id === 'fasth3-omni' ? 'Locally tested extension: one image, 576 × 1024, 719 frames (29.96 seconds). Beyond-trained duration and other reference/resolution combinations remain experimental, not an official quality guarantee.' : profile.family === 'h3'
        ? 'The AWIW preset retains ComfyUI’s documented trained range: 124–362 frames (5.17–15.08 seconds), intersected with the connected native node’s input bounds. This training policy is not a hardware-tested maximum.'
        : 'Frame bounds follow the connected native length node and the model’s frame lattice. Audio output also uses its native audio frame and frame-rate bounds. These are technical input limits, not a model-quality recommendation or a hardware-tested maximum.',
      ...(profile.family === 'h3' ? { samplingProfiles: samplingProfiles(profile, schemas, lora), retiredSamplingProfiles: structuredClone(profile.retiredSamplingProfiles ?? []), modelFiles: structuredClone(profile.id === 'fasth3-omni' ? FAST_H3_FILES : profile.id === 'minimax-h3-ref2va' ? REF_H3_FILES : H3_FILES),
        decodingProfiles: H3_DECODING_PROFILES.map(decoding => ({ ...decoding, available: !decoding.modelFileName || models.options.videoDecoders.length > 0,
          missingNodes: [], reason: decoding.modelFileName && !models.options.videoDecoders.length ? `Install ${decoding.modelFileName} to use ${decoding.name}.` : '' })),
        docsUrl: profile.documentation,
        license: { name: 'MiniMax H3 Community License', url: 'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE', requestUrl: 'https://platform.minimax.io/h3-license' },
        memoryNote: 'H3 always samples joint video and audio latents. Silent output skips audio decoding. Lower-memory mode moves text encoding to CPU. Optional LightVAE changes only video decoding. This does not guarantee that the model fits in RAM or VRAM.',
      } : {}),
      compatibilityNote: profile.id === 'fasth3-omni' ? 'Dedicated FastH3 Omni checkpoint: Euler/simple 8 steps, CFG 1, shifts 12/3, VSA 10% keep and comfy kitchen attention. Do not substitute base H3 or stack Turbo acceleration LoRAs. At least one image or video reference is required. Native reference video conditioning keeps a prefix on the 17k+5 frame grid, capped by the generated clip frame count; a nonmatching length can discard the reference end. For continuity prepare a valid-length interval retaining the intended endpoint. Identity images and video references do not anchor the output first frame. If supported, guideSourceId supplies a separate frame-0 keyframe condition alongside references, not a pixel-identical or seamless-output guarantee.' : profile.family === 'h3'
        ? 'This preset uses native text and first/last-frame conditioning. Reference inputs require the separate FastH3 Omni profile. A candidate filename does not verify compatibility; select matching MiniMax H3 components. Community fine-tunes, including Hybrid/Turbo checkpoints, may need their author\'s sampling settings. Selecting a model does not change this base preset\'s sampler or step count (res_multistep/simple, 20 steps by default), or enable reference inputs. Turbo LoRAs are not enabled automatically.'
        : 'Custom models are supported when their architecture matches this profile. A filename alone does not verify compatibility. Select both Wan experts from the same release. Distilled models need their own sampling settings.',
      models: models.options, suggestedModels: models.suggested,
      loraSupport: { available: lora.available, clip: lora.combined, phases: profile.family === 'wan22' ? ['both', 'high', 'low'] : ['both'],
        reasonCode: lora.available ? '' : 'videoLora', reasonValues: {},
        reason: lora.available ? '' : 'Update ComfyUI to use its native LoRA loader.' },
      defaults: { recipeId: profile.id, ...profile.defaults, ...(profile.family === 'h3' ? { samplingProfileId: profile.samplingProfiles[0].id, decodingProfileId: 'standard' } : {}),
        ...(profile.conditioning === 'reference' ? { referenceSourceIds: [], ...(H3_MULTI_REFERENCE.has(profile.id) ? { referenceVideoSourceIds: [], referenceAudioSourceIds: [] } : {}), refImageSize: 'match' } : {}),
        seed: 0, memoryMode: 'balanced', generateAudio: ['ltx23', 'h3'].includes(profile.family), models: models.defaults, loras: [], output: { folder: '', embedWorkflow: true, format: 'mp4' } },
      limits: { ...baseLimits, frames: duration.frames, framesWithAudio: audioSupport.available ? audioDuration.frames : null, fpsWithAudio: audioSupport.available ? audioDuration.fps : null },
      audio: audioSupport.available, audioSupport,
    };
  });
  const devices = connection?.system?.devices ?? connection?.devices ?? [];
  const gpu = devices[0];
  const positiveNumber = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const vramBytes = gpu?.type === 'cpu' ? null : positiveNumber(gpu?.vram_total);
  const system = connection?.system?.system ?? connection?.system ?? {};
  return { recipes, options: { loras: lora.names, outputFormats: OUTPUT_FORMATS, fps: [16, 24, 25, 30], memoryModes: [
    { id: 'balanced', label: 'Balanced', description: 'Preserves video continuity with standard decoding. ComfyUI manages memory and falls back to tiles when needed.' },
    { id: 'conservative', label: 'Lower memory', description: 'Smaller decoding tiles and CPU text encoding. Slower and may reduce video continuity; model memory is still required.' },
  ] }, recommendation: { memoryMode: vramBytes && vramBytes < 24 * 1024 ** 3 ? 'conservative' : 'balanced', vramBytes,
    vramFreeBytes: positiveNumber(gpu?.vram_free), ramBytes: positiveNumber(system.ram_total), ramFreeBytes: positiveNumber(system.ram_free), gpuName: gpu?.name ?? '',
    messageCode: 'videoRecommendation', messageValues: {},
    message: 'Begin with a short 640 × 384 clip. More frames and larger dimensions need more memory. Model loading may also use substantial system RAM; fitting in memory is not guaranteed.' } };
}

function number(value, fallback, name, min, max, step = 0, offset = 0) {
  const result = value ?? fallback;
  if (typeof result !== 'number' || !Number.isFinite(result) || result < min || result > max || (step && (!Number.isSafeInteger(result) || (result - offset) % step))) {
    throw fail('invalid_video_settings', `${name} must be ${min}–${max}${step ? ` in increments of ${step}${offset ? ` from ${offset}` : ''}` : ''}.`);
  }
  return result;
}

export function normalizeVideoSettings(settings, schemas) {
  if (!plain(settings) || Object.keys(settings).some(key => !SETTINGS.has(key))) throw fail('invalid_video_settings', 'Unsupported video settings.');
  assertCurrentVideoSettings(settings);
  const profile = PROFILES.find(item => item.id === settings.recipeId);
  if (!profile) throw fail('invalid_video_recipe', 'Select a supported video profile.');
  const catalog = inspectVideoCatalog({ schemas }).recipes.find(item => item.id === profile.id);
  if (!catalog.available) throw withComposerHint(fail('video_setup_required', catalog.reason), catalog);
  const contextWindows = normalizeH3ContextWindows(settings.contextWindows, schemas, profile.family);
  if (settings.samplingProfileId != null && typeof settings.samplingProfileId !== 'string') throw fail('invalid_video_sampling_profile', 'Choose a sampling profile supported by this video recipe.');
  // Upgrade only the settings supplied for a new execution. Historical jobs,
  // stored graphs and files are never rewritten by this pure normalizer.
  const retiredSampling = catalog.retiredSamplingProfiles?.find(item => item.id === settings.samplingProfileId);
  const samplingProfileId = retiredSampling?.replacementId || settings.samplingProfileId || profile.samplingProfiles?.[0]?.id || 'base';
  const sampling = catalog.samplingProfiles?.find(item => item.id === samplingProfileId);
  if (typeof samplingProfileId !== 'string' || profile.samplingProfiles && !sampling || !profile.samplingProfiles && settings.samplingProfileId) throw fail('invalid_video_sampling_profile', 'Choose a sampling profile supported by this video recipe.');
  if (sampling && !sampling.available) throw fail(sampling.missingNodes.length ? 'video_setup_required' : 'video_sampling_lora_missing', sampling.reason);
  const decodingProfileId = settings.decodingProfileId ?? 'standard';
  const decoding = catalog.decodingProfiles?.find(item => item.id === decodingProfileId);
  if (typeof decodingProfileId !== 'string' || profile.family === 'h3' && !decoding || profile.family !== 'h3' && decodingProfileId !== 'standard') {
    throw fail('invalid_video_decoding_profile', 'Choose a decoding option supported by this video recipe.');
  }
  const mode = settings.mode ?? profile.defaults.mode;
  if (settings.generateAudio !== undefined && typeof settings.generateAudio !== 'boolean') throw fail('invalid_video_settings', 'Choose whether to generate audio.');
  // Omitted flags belong to older silent recipes. Only newly selected catalog
  // defaults opt into audio, so replaying a saved take does not change its graph.
  const generateAudio = settings.generateAudio === true;
  if (generateAudio && !catalog.audioSupport.available) throw withComposerHint(fail('video_audio_unavailable', catalog.audioSupport.reason), catalog.audioSupport);
  if (!profile.modes.includes(mode)) throw fail('invalid_video_mode', 'This profile does not support the selected input mode.');
  const { referenceSourceIds, referenceVideoSourceIds, referenceAudioSourceIds } = normalizeVideoReferenceIds(settings, profile.conditioning === 'reference');
  if (referenceVideoSourceIds.length && !catalog.supportsReferenceVideos) throw fail('video_setup_required', 'Update native LoadVideo and GetVideoComponents to use video references.');
  if (referenceAudioSourceIds.length && !catalog.supportsReferenceAudio) throw fail('video_setup_required', 'Update native LoadAudio to use audio references.');
  const refImageSize = settings.refImageSize ?? 'match';
  if (!['match', 'max'].includes(refImageSize) || profile.conditioning !== 'reference' && settings.refImageSize != null) throw fail('invalid_video_references', 'Reference sizing is available only for FastH3 Omni. Choose match or max.');
  if (profile.conditioning === 'reference' && settings.sourceId) throw fail('invalid_video_source', 'Use image references for FastH3 Omni. A starting frame belongs to the standard H3 image-to-video recipe.');
  if (settings.guideSourceId !== undefined) {
    if (profile.conditioning !== 'reference' || typeof settings.guideSourceId !== 'string' || !settings.guideSourceId.trim() || settings.guideSourceId.length > 200)
      throw fail('invalid_video_guide', 'Choose a saved guide image for FastH3 Omni.');
    if (!catalog.guideImageSupport.available) throw fail('video_guide_unavailable', catalog.guideImageSupport.reason);
  }
  // A fixed soundtrack: the given audio is anchored from frame 0 of the joint
  // H3 audio+video latent, so the picture (mouths, motion) follows that sound
  // instead of the model inventing its own. Used for music video lip sync.
  if (settings.guideAudioSourceId !== undefined) {
    if (profile.family !== 'h3' || typeof settings.guideAudioSourceId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(settings.guideAudioSourceId))
      throw fail('invalid_video_guide', 'Choose a saved audio source to fix as the soundtrack of a MiniMax H3 or FastH3 video.');
    if (!catalog.guideAudioSupport?.available) throw fail('video_guide_unavailable', catalog.guideAudioSupport?.reason || 'Update ComfyUI to anchor audio with MiniMaxH3AddGuide.');
  }
  if (mode === 'image' && (!schemas.LoadImage?.input || profile.family === 'ltx23' && !schemas.LTXVImgToVideoInplace?.input)) throw fail('video_setup_required', 'Update ComfyUI to enable image-to-video conditioning.');
  if (typeof settings.prompt !== 'string' || !settings.prompt.trim() || settings.prompt.length > 16000 || settings.negativePrompt != null && (typeof settings.negativePrompt !== 'string' || settings.negativePrompt.length > 16000)) throw fail('invalid_video_prompt', 'Describe the motion or scene (up to 16,000 characters).');
  if (profile.family === 'h3' && settings.negativePrompt?.trim()) throw fail('invalid_video_prompt', 'MiniMax H3 base uses a single prompt; negative guidance is not supported.');
  const supplied = settings.models ?? {};
  if (!plain(supplied) || Object.keys(supplied).some(key => !MODEL_KEYS.includes(key) && key !== 'videoDecoder')
    || supplied.videoDecoder != null && (typeof supplied.videoDecoder !== 'string' || supplied.videoDecoder.length > 1000)
    || profile.family !== 'h3' && supplied.videoDecoder) throw fail('invalid_video_models', 'Unsupported video model selection.');
  const models = { ...catalog.defaults.models, ...supplied };
  for (const key of MODEL_KEYS) {
    const optionsKey = { textEncoder: 'textEncoders', projection: 'projections', vae: 'vaes', audioVae: 'audioVaes' }[key] ?? key;
    const used = !((key === 'secondary' && profile.family !== 'wan22') || (key === 'projection' && profile.family !== 'ltx23') || (key === 'audioVae' && !generateAudio && !referenceVideoSourceIds.length && !referenceAudioSourceIds.length && settings.guideAudioSourceId === undefined));
    // Saved silent settings carry an empty audio VAE; a fixed soundtrack needs
    // it again, so an empty slot falls back to the installed default.
    if (used && !models[key] && key === 'audioVae' && settings.guideAudioSourceId !== undefined) models[key] = catalog.defaults.models[key];
    if (used && (!models[key] || !catalog.models[optionsKey].includes(models[key]))) throw withComposerHint(fail('video_model_missing', `Select an installed ${key} file compatible with ${profile.name}.`), { reasonCode: 'videoChooseModel', reasonValues: { fields: [optionsKey], model: profile.name } });
    if (!used) models[key] = '';
  }
  if (profile.family === 'h3') {
    models.videoDecoder ??= '';
    // An unused saved decoder may be absent on another environment. The
    // standard option must remain usable without installing LightVAE.
    if (decoding.modelFileName && (!models.videoDecoder || !catalog.models.videoDecoders.includes(models.videoDecoder))) {
      throw withComposerHint(fail('video_model_missing', `Select the installed ${decoding.modelFileName} file for fast video decoding.`),
        { reasonCode: 'videoChooseModel', reasonValues: { fields: ['videoDecoders'], model: profile.name } });
    }
  } else delete models.videoDecoder;
  if (profile.family === 'wan22' && models.primary === models.secondary) throw fail('invalid_video_models', 'Choose different high-noise and low-noise Wan experts.');
  if (sampling?.supportedModelBasename && basename(models.primary) !== sampling.supportedModelBasename.toLowerCase()) {
    throw fail('video_sampling_model_incompatible', `${sampling.name} requires ${sampling.supportedModelBasename}. Choose its FL2VA base model; already accelerated checkpoints need their own sampling settings.`);
  }
  const lora = loraCapability(schemas), selectedLoras = settings.loras ?? [];
  if (!Array.isArray(selectedLoras) || selectedLoras.length > 16) throw fail('invalid_video_loras', 'Choose up to 16 LoRAs for a scene.');
  const loras = selectedLoras.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['name', 'strengthModel', 'strengthClip', 'phase'].includes(key))) throw fail('invalid_video_loras', 'Unsupported video LoRA settings.');
    // Remove only the retired profile's exact dedicated adapter. The active
    // profile below inserts its installed replacement with canonical weights.
    if (retiredSampling && typeof row.name === 'string' && new RegExp(retiredSampling.loraPattern, 'i').test(basename(row.name))) return null;
    if (!lora.available) throw withComposerHint(fail('video_setup_required', 'Update ComfyUI to use its native LoRA loader.'), catalog.loraSupport);
    if (typeof row.name !== 'string' || !lora.names.includes(row.name)) throw withComposerHint(fail('video_lora_missing', 'Choose an installed LoRA file.'), { reasonCode: 'videoChooseLora' });
    const phase = row.phase ?? 'both';
    if (!catalog.loraSupport.phases.includes(phase)) throw fail('invalid_video_loras', 'Choose a supported LoRA expert target for this profile.');
    const strengthModel = number(row.strengthModel, 1, 'LoRA model weight', -10, 10);
    const requiredSamplingLora = sampling?.loraRequired && new RegExp(sampling.loraPattern, 'i').test(basename(row.name));
    const strengthClip = number(row.strengthClip, requiredSamplingLora ? 0 : lora.combined ? strengthModel : 0, 'LoRA text weight', -10, 10);
    if (!lora.combined && strengthClip !== 0) throw fail('invalid_video_loras', 'This ComfyUI loader supports model weights only. Set the LoRA text weight to zero.');
    return { name: row.name, strengthModel, strengthClip, phase };
  }).filter(Boolean);
  if (profile.family === 'h3') {
    const acceleration = name => /(?:minimax[_-]?h3|h3).*(?:turbo|hyperflow|fasth3|taomate|vdn)/i.test(basename(name));
    for (const row of loras.filter(row => acceleration(row.name))) {
      if (!sampling?.loraRequired || !new RegExp(sampling.loraPattern, 'i').test(basename(row.name))) throw fail('video_lora_incompatible', 'Choose the matching H3 sampling profile and task-specific acceleration LoRA. FastH3 is already accelerated and does not accept stacked Turbo LoRAs.');
    }
  }
  if (sampling?.loraRequired) {
    const matched = loras.filter(row => new RegExp(sampling.loraPattern, 'i').test(basename(row.name)));
    if (matched.length > 1 || matched.some(row => row.strengthModel !== 1 || row.strengthClip !== 0 || row.phase !== 'both')) throw fail('invalid_video_sampling_lora', 'The selected H3 acceleration profile requires one dedicated LoRA at model weight 1 and text weight 0.');
    if (!matched.length) loras.unshift({ name: sampling.matchingLoras[0], strengthModel: 1, strengthClip: 0, phase: 'both' });
    if (loras.length > 16) throw fail('invalid_video_loras', 'Choose up to 15 scene LoRAs in addition to the required sampling LoRA.');
  }
  const memoryMode = settings.memoryMode ?? 'balanced';
  if (!['balanced', 'conservative'].includes(memoryMode)) throw fail('invalid_video_settings', 'Select a supported memory mode.');
  if (memoryMode === 'conservative' && profile.family !== 'h3' && !schemas.VAEDecodeTiled?.input) throw fail('video_setup_required', 'Update ComfyUI to enable lower-memory video decoding: VAEDecodeTiled.');
  const output = settings.output ?? {};
  if (!plain(output) || Object.keys(output).some(key => !['folder', 'embedWorkflow', 'format'].includes(key)) || output.embedWorkflow != null && typeof output.embedWorkflow !== 'boolean' || output.format != null && !OUTPUT_FORMATS.includes(output.format)) throw fail('invalid_video_output', 'Unsupported video output settings.');
  const folder = output.folder ?? '';
  if (typeof folder !== 'string' || folder.length > 180 || /[\\\0<>:"|?*%]/.test(folder) || folder.startsWith('/') || folder.split('/').some(part => part === '.' || part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw fail('invalid_video_output', 'Use a relative subfolder inside ComfyUI output.');
  if (settings.sourceId != null && (typeof settings.sourceId !== 'string' || settings.sourceId.length > 200)) throw fail('invalid_video_source', 'Invalid video source.');
  if (settings.lastSourceId != null && settings.lastSourceId !== '' && (typeof settings.lastSourceId !== 'string' || settings.lastSourceId.length > 200 || !catalog.supportsLastFrame || mode !== 'image')) throw fail('invalid_video_source', 'A last frame is available only for MiniMax H3 image-to-video.');
  const limits = catalog.limits;
  const bounded = (key, name, integer = false) => {
    const bounds = generateAudio && ['frames', 'fps'].includes(key) ? limits[`${key}WithAudio`] : limits[key];
    if (!bounds) throw fail('video_setup_required', `The connected ComfyUI does not expose valid ${name.toLowerCase()} limits for this video profile.`);
    return number(settings[key], profile.defaults[key], name, bounds.min, bounds.max, bounds.step ?? (integer ? 1 : 0), bounds.offset ?? 0);
  };
  const width = bounded('width', 'Width'), height = bounded('height', 'Height');
  if (limits.maxPixels && width * height > limits.maxPixels) throw fail('invalid_video_settings', `MiniMax H3 canvas must not exceed ${limits.maxPixels.toLocaleString('en-US')} pixels (1344 × 768).`);
  return { recipeId: profile.id, mode, generateAudio, prompt: settings.prompt, negativePrompt: settings.negativePrompt ?? '',
    width, height, frames: bounded('frames', 'Frames'), fps: bounded('fps', 'Frame rate', true),
    steps: sampling?.fixedSteps ? sampling.steps : bounded('steps', 'Steps', true), cfg: bounded('cfg', 'Guidance'),
    seed: number(settings.seed, 0, 'Seed', 0, Number.MAX_SAFE_INTEGER, 1), memoryMode, models, loras,
    ...(sampling ? { samplingProfileId: sampling.id } : {}),
    ...(profile.family === 'h3' ? { decodingProfileId } : {}),
    ...(contextWindows ? { contextWindows } : {}),
    ...(profile.conditioning === 'reference' ? { referenceSourceIds, ...(H3_MULTI_REFERENCE.has(profile.id) ? { referenceVideoSourceIds, referenceAudioSourceIds } : {}), refImageSize } : {}),
    ...(settings.guideSourceId !== undefined ? { guideSourceId: settings.guideSourceId } : {}),
    ...(settings.guideAudioSourceId !== undefined ? { guideAudioSourceId: settings.guideAudioSourceId } : {}),
    ...(settings.sourceId ? { sourceId: settings.sourceId } : {}), ...(settings.lastSourceId ? { lastSourceId: settings.lastSourceId } : {}), output: { folder, embedWorkflow: output.embedWorkflow !== false, format: output.format || 'mp4' } };
}

export function videoOutputPrefix(settings, now = new Date()) {
  if (settings.output?.folder) return `${settings.output.folder}/AWIW_Video`;
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw fail('invalid_video_output', 'The output date is unavailable.');
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  return `${GENERATION_OUTPUT_FOLDERS.video}/${settings.recipeId}/${date}/Video`;
}

// Expand native V3 dynamic-combo controls using the selected flat API values.
export function videoSchemaInputs(schema, inputs) {
  const result = [];
  const visit = (groups, prefix = '') => {
    for (const group of ['required', 'optional']) {
      const values = groups?.[group] ?? {};
      const order = prefix ? Object.keys(values) : [...new Set([...(schema.input_order?.[group] ?? []), ...Object.keys(values)])];
      for (const key of order) {
        const spec = values[key]; if (!spec) continue;
        const name = prefix + key;
        if (spec[0] === 'COMFY_AUTOGROW_V3') {
          try { result.push(...expandAutogrowInputs(name, spec, Object.keys(inputs))); }
          catch (error) { throw fail('incompatible_video_node', error.message); }
        } else if (spec[0] === 'COMFY_DYNAMICCOMBO_V3') {
          const options = spec[1]?.options ?? [], selected = inputs[name];
          if (selected === undefined && group === 'optional') continue;
          const option = options.find(item => item.key === selected);
          if (!option) throw fail('incompatible_video_node', `Unsupported ${name} selection.`);
          result.push([name, [options.map(item => item.key), spec[1]], group]);
          visit(option.inputs, name + '.');
        } else result.push([name, spec, group]);
      }
    }
  };
  visit(schema.input);
  return result;
}

function graphFor(prompt, schemas) {
  const nodes = [], links = [];
  for (const [id, entry] of Object.entries(prompt)) {
    const schema = schemas[entry.class_type];
    if (!schema?.input) throw fail('video_setup_required', `${entry.class_type} is not available.`);
    const inputs = [], widgets_values = [], widgets_values_named = {};
    const expanded = videoSchemaInputs(schema, entry.inputs), known = new Set(expanded.map(([name]) => name));
    for (const name of Object.keys(entry.inputs)) if (!known.has(name)) throw fail('incompatible_video_node', `${entry.class_type} no longer accepts ${name}.`);
    for (const [name, spec, group] of expanded) {
      const [type, options = {}] = spec, value = entry.inputs[name];
      const widget = !options.forceInput && (Array.isArray(type) || ['STRING', 'INT', 'FLOAT', 'FLOAT,INT', 'BOOLEAN', 'COMBO'].includes(type));
      if (value === undefined && group === 'required') throw fail('incompatible_video_node', `${entry.class_type} requires ${name}.`);
      if (widget) {
        const chosen = value ?? options.default ?? choices(spec)?.[0];
        if (chosen !== undefined) {
          if (Array.isArray(choices(spec)) && !choices(spec).includes(chosen) && !(['LoadImage:image', 'LoadVideo:file', 'LoadAudio:audio'].includes(entry.class_type + ':' + name))) throw fail('incompatible_video_node', `${entry.class_type}: ${name} is unavailable.`);
          if ((type === 'INT' && !Number.isSafeInteger(chosen)) || (['INT', 'FLOAT', 'FLOAT,INT'].includes(type) && (typeof chosen !== 'number' || !Number.isFinite(chosen) || Number.isFinite(options.min) && chosen < options.min || Number.isFinite(options.max) && chosen > options.max)) || type === 'BOOLEAN' && typeof chosen !== 'boolean' || type === 'STRING' && typeof chosen !== 'string') throw fail('incompatible_video_node', `${entry.class_type}: ${name} is outside the connected runtime limits.`);
          if (value === undefined) entry.inputs[name] = chosen;
          widgets_values.push(chosen); widgets_values_named[name] = chosen;
          if (options.control_after_generate === true) { widgets_values.push('fixed'); widgets_values_named.control_after_generate = 'fixed'; }
        }
      }
      if (!widget || !options.socketless) inputs.push({ name, type: Array.isArray(type) ? 'COMBO' : type, link: null, ...(widget ? { widget: { name } } : {}) });
    }
    const index = nodes.length;
    nodes.push({ id: Number(id), type: entry.class_type, title: entry._meta.title, pos: [Math.floor(index / 3) * 380, index % 3 * 340], size: [330, 260], flags: {}, order: index, mode: 0,
      properties: { 'Node name for S&R': entry.class_type }, inputs, widgets_values, widgets_values_named,
      outputs: (schema.output ?? []).map((type, slot) => ({ name: schema.output_name?.[slot] ?? type, type, links: [], slot_index: slot })) });
  }
  for (const [id, entry] of Object.entries(prompt)) for (const [name, value] of Object.entries(entry.inputs)) {
    if (!Array.isArray(value)) continue;
    const target = nodes.find(item => item.id === Number(id)), source = nodes.find(item => item.id === Number(value[0]));
    const inputSlot = target.inputs.findIndex(input => input.name === name), out = source?.outputs[value[1]];
    if (inputSlot < 0 || !out) throw fail('invalid_video_graph', 'A video workflow link is invalid.');
    const link = links.length + 1;
    target.inputs[inputSlot].link = link; out.links.push(link);
    links.push([link, source.id, value[1], target.id, inputSlot, out.type]);
  }
  return { version: 0.4, last_node_id: nodes.length, last_link_id: links.length, nodes, links, groups: [], config: {}, extra: { ds: { scale: .75, offset: [60, 60] } } };
}

export function compileVideoWorkflow({ settings, schemas = {}, sourceImage, lastSourceImage, referenceImages, referenceVideos = [], referenceAudios = [], guideImage, guideAudio, now = new Date() } = {}) {
  const s = normalizeVideoSettings(settings, schemas), profile = PROFILES.find(item => item.id === s.recipeId);
  const sampling = profile.samplingProfiles?.find(item => item.id === s.samplingProfileId);
  const uploadedImage = name => typeof name === 'string' && name && name.length <= 300 && !/[\\\0:]/.test(name) && !name.startsWith('/') && !name.split('/').some(part => part === '.' || part === '..');
  if (profile.conditioning === 'reference') {
    if (!Array.isArray(referenceImages) || referenceImages.length !== s.referenceSourceIds.length || referenceImages.some(name => !uploadedImage(name))) throw fail('video_references_required', 'Upload each selected FastH3 reference image in the same order as its source.');
  } else if (referenceImages != null && (!Array.isArray(referenceImages) || referenceImages.length)) throw fail('invalid_video_references', 'Reference images require the FastH3 Omni recipe.');
  validateVideoReferenceMedia(referenceVideos, referenceAudios);
  if (referenceVideos.length !== (s.referenceVideoSourceIds?.length ?? 0) || referenceAudios.length !== (s.referenceAudioSourceIds?.length ?? 0) || [...referenceVideos, ...referenceAudios].some(item => !uploadedImage(item.file))) throw fail('invalid_video_references', 'Upload each selected video/audio reference in source order.');
  if (s.guideSourceId && !uploadedImage(guideImage)) throw fail('video_guide_required', 'Upload the selected FastH3 timeline guide image inside ComfyUI input.');
  if (!s.guideSourceId && guideImage !== undefined) throw fail('invalid_video_guide', 'Choose a FastH3 guide source before providing an uploaded guide image.');
  if (s.guideAudioSourceId && !(typeof guideAudio === 'string' && guideAudio.startsWith('awiw_video_inputs/'))) throw fail('video_guide_required', 'Upload the selected fixed soundtrack inside ComfyUI input.');
  if (!s.guideAudioSourceId && guideAudio !== undefined) throw fail('invalid_video_guide', 'Choose a fixed soundtrack source before providing an uploaded soundtrack.');
  if (s.mode === 'image' && (typeof sourceImage !== 'string' || !sourceImage || sourceImage.length > 300 || /[\\\0:]/.test(sourceImage) || sourceImage.startsWith('/') || sourceImage.split('/').some(p => p === '..'))) throw fail('video_source_required', 'Choose a starting image.');
  const hasLastFrame = Boolean(s.lastSourceId) || lastSourceImage !== undefined;
  if (hasLastFrame && (profile.family !== 'h3' || s.mode !== 'image' || typeof lastSourceImage !== 'string' || !lastSourceImage || lastSourceImage.length > 300 || /[\\\0:]/.test(lastSourceImage) || lastSourceImage.startsWith('/') || lastSourceImage.split('/').some(p => p === '..'))) throw fail('video_source_required', 'Choose a valid last-frame image for MiniMax H3 image-to-video.');
  const prompt = {}, add = (class_type, inputs, title) => {
    const id = String(Object.keys(prompt).length + 1); prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0];
  };
  const conservative = s.memoryMode === 'conservative';
  const device = (type) => definitions(schemas[type]).device ? { device: conservative ? 'cpu' : 'default' } : {};
  let model = add('UNETLoader', { unet_name: s.models.primary, weight_dtype: 'default' }, profile.family === 'wan22' ? 'High-noise model' : profile.family === 'h3' ? 'MiniMax H3 base model' : 'LTX 2.3 model');
  let lowModel = profile.family === 'wan22' ? add('UNETLoader', { unet_name: s.models.secondary, weight_dtype: 'default' }, 'Low-noise model') : null;
  let clip = profile.family === 'ltx23'
    ? add('DualCLIPLoader', { clip_name1: s.models.textEncoder, clip_name2: s.models.projection, type: 'ltxv', ...device('DualCLIPLoader') }, 'Text encoder and projection')
    : add('CLIPLoader', { clip_name: s.models.textEncoder, type: profile.family === 'h3' ? 'minimax' : 'wan', ...device('CLIPLoader') }, 'Text encoder');
  const lora = loraCapability(schemas);
  for (const selected of s.loras) {
    const apply = (target, includeText) => {
      // Text conditioning is patched once, even when a Wan LoRA targets both experts.
      const modelOnly = !includeText && lora.modelOnly && files(schemas, 'LoraLoaderModelOnly', 'lora_name').includes(selected.name);
      if (modelOnly || !lora.combined) return add('LoraLoaderModelOnly', { model: target, lora_name: selected.name, strength_model: selected.strengthModel }, 'Scene LoRA');
      const patched = add('LoraLoader', { model: target, clip, lora_name: selected.name, strength_model: selected.strengthModel, strength_clip: includeText ? selected.strengthClip : 0 }, 'Scene LoRA');
      if (includeText) clip = [patched[0], 1];
      return patched;
    };
    if (selected.phase === 'low') lowModel = apply(lowModel, true);
    else {
      const samplingLora = sampling?.loraRequired && new RegExp(sampling.loraPattern, 'i').test(basename(selected.name));
      model = apply(model, !samplingLora);
      if (lowModel && selected.phase === 'both') lowModel = apply(lowModel, false);
    }
  }
  if (sampling?.videoShift != null) model = add('MiniMaxH3SigmaShift', { model, shift_video: sampling.videoShift, shift_audio: sampling.audioShift }, 'H3 Turbo video/audio shifts');
  if (profile.id === 'fasth3-omni') {
    model = add('ModelAttentionBackend', { model, attention: 'comfy kitchen attention' }, 'FastH3 dense attention fallback');
    model = add('BlockSparseAttention', { model, selection: 'vsa', 'selection.keep_percent': 10, start_percent: 0, end_percent: 1, dense_blocks: '', min_tokens: 12288, extra_tokens: 256, sink_conditioning: 'exact_kv_and_rows', verbose: false }, 'FastH3 required VSA attention');
  }
  if (s.contextWindows) model = add('MiniMaxH3ContextWindows', { model, context_length: s.contextWindows.contextLength,
    context_overlap: s.contextWindows.overlap, fuse_method: s.contextWindows.fuseMethod,
    freenoise: s.contextWindows.freeNoise, split_conds_to_windows: s.contextWindows.splitConditionsToWindows }, 'MiniMax H3 Context Windows');
  const vae = add('VAELoader', { vae_name: s.models.vae }, 'Video VAE');
  let positive = profile.family === 'h3' ? null : add('CLIPTextEncode', { text: s.prompt, clip }, 'Motion and scene');
  let negative = profile.family === 'h3' ? null : add('CLIPTextEncode', { text: s.negativePrompt, clip }, 'Negative prompt');
  const image = s.mode === 'image' ? add('LoadImage', { image: sourceImage }, 'Starting image') : null;
  let sampled, audio = null;
  if (profile.family === 'wan22') {
    const cond = add('WanImageToVideo', { positive, negative, vae, width: s.width, height: s.height, length: s.frames, batch_size: 1, start_image: image }, 'Image to video');
    positive = cond; negative = [cond[0], 1];
    const high = add('ModelSamplingSD3', { model, shift: 5 }, 'High-noise sampling');
    const low = add('ModelSamplingSD3', { model: lowModel, shift: 5 }, 'Low-noise sampling');
    const split = Math.max(1, Math.min(s.steps - 1, Math.floor(s.steps / 2)));
    const shared = { noise_seed: s.seed, steps: s.steps, cfg: s.cfg, sampler_name: 'euler', scheduler: 'simple', positive, negative };
    const first = add('KSamplerAdvanced', { model: high, ...shared, add_noise: 'enable', latent_image: [cond[0], 2], start_at_step: 0, end_at_step: split, return_with_leftover_noise: 'enable' }, 'Motion structure');
    sampled = add('KSamplerAdvanced', { model: low, ...shared, add_noise: 'disable', latent_image: first, start_at_step: split, end_at_step: s.steps, return_with_leftover_noise: 'disable' }, 'Motion details');
  } else if (profile.family === 'h3') {
    const lastImage = hasLastFrame ? add('LoadImage', { image: lastSourceImage }, 'Last frame') : null;
    const commonConditioning = { clip, vae, prompt: s.prompt, width: s.width, height: s.height, length: s.frames };
    const refInputs = profile.conditioning === 'reference' ? Object.fromEntries(referenceImages.map((filename, index) => [`ref_images.ref_image_${index}`, add('LoadImage', { image: filename }, `Reference <Picture ${index + 1}>`)])) : {};
    let conditioningAudioVae;
    if (referenceAudios.length || referenceVideos.some(item => item.hasAudio) || s.guideAudioSourceId) conditioningAudioVae = add('VAELoader', { vae_name: s.models.audioVae }, 'Reference audio VAE');
    for (const [index, item] of referenceVideos.entries()) {
      const video = add('LoadVideo', { file: item.file }, `Reference <Video ${index + 1}>`);
      const components = add('GetVideoComponents', { video }, 'Reference video frames and soundtrack');
      refInputs[`ref_videos.ref_video_${index}`] = components;
      if (item.hasAudio) refInputs[`ref_video_audios.ref_video_audio_${index}`] = [components[0], 1];
    }
    for (const [index, item] of referenceAudios.entries()) refInputs[`ref_audios.ref_audio_${index}`] = add('LoadAudio', { audio: item.file }, `Standalone audio reference ${index + 1}`);
    const cond = profile.conditioning === 'reference'
      ? add('MiniMaxH3ReferenceToVideo', { ...commonConditioning, ref_image_size: s.refImageSize, ...(conditioningAudioVae ? { audio_vae: conditioningAudioVae } : {}), ...refInputs }, 'MiniMax H3 ordered picture references')
      : add('MiniMaxH3ImageToVideo', { ...commonConditioning, ...(image ? { first_frame: image } : {}), ...(lastImage ? { last_frame: lastImage } : {}) }, 'MiniMax H3 scene and keyframes');
    const guidance = s.guideSourceId ? add('MiniMaxH3AddGuide', { positive: cond, latent: [cond[0], 1], vae,
      image: add('LoadImage', { image: guideImage }, 'FastH3 anchored starting frame'), frame_idx: 0 }, 'Anchor FastH3 guide at frame 0') : cond;
    const anchored = s.guideAudioSourceId ? add('MiniMaxH3AddGuide', { positive: guidance, latent: [cond[0], 1], audio_vae: conditioningAudioVae,
      audio: add('LoadAudio', { audio: guideAudio }, 'Fixed soundtrack'), frame_idx: 0 }, 'Fix the soundtrack from frame 0') : guidance;
    const noise = add('RandomNoise', { noise_seed: s.seed }, 'Seed');
    const guider = add('BasicGuider', { model, conditioning: anchored }, 'MiniMax H3 base guidance');
    const sampler = add('KSamplerSelect', { sampler_name: sampling.sampler }, 'MiniMax H3 sampler');
    const sigmas = add('BasicScheduler', { model, scheduler: sampling.scheduler, steps: s.steps, denoise: 1 }, 'MiniMax H3 noise schedule');
    sampled = add('SamplerCustomAdvanced', { noise, guider, sampler, sigmas, latent_image: [cond[0], 1] }, 'Generate video and audio');
    // Native decoders select video/audio from the packed NestedTensor directly.
    // Silent output still samples both streams, but needs no audio VAE or decode.
    if (s.generateAudio) {
      const audioVae = conditioningAudioVae ?? add('VAELoader', { vae_name: s.models.audioVae }, 'MiniMax H3 audio VAE');
      audio = add('VAEDecodeAudio', { samples: sampled, vae: audioVae }, 'Decode generated audio');
    }
  } else {
    const cond = add('LTXVConditioning', { positive, negative, frame_rate: s.fps }, 'Video conditioning');
    positive = cond; negative = [cond[0], 1];
    let latent = add('EmptyLTXVLatentVideo', { width: s.width, height: s.height, length: s.frames, batch_size: 1 }, 'Video dimensions and duration');
    if (image) latent = add('LTXVImgToVideoInplace', { vae, image, latent, strength: 1, bypass: false }, 'Starting frame');
    const videoLatent = latent;
    let audioVae;
    if (s.generateAudio) {
      audioVae = add('VAELoader', { vae_name: s.models.audioVae }, 'LTX audio VAE');
      const audioLatent = add('LTXVEmptyLatentAudio', { frames_number: s.frames, frame_rate: s.fps, batch_size: 1, audio_vae: audioVae }, 'Audio duration');
      latent = add('LTXVConcatAVLatent', { video_latent: latent, audio_latent: audioLatent }, 'Joint video and audio');
    }
    const noise = add('RandomNoise', { noise_seed: s.seed }, 'Seed');
    const guider = add('CFGGuider', { model, positive, negative, cfg: s.cfg }, 'Guidance');
    const sampler = add('KSamplerSelect', { sampler_name: 'euler' }, 'Video sampler');
    const sigmas = add('LTXVScheduler', { steps: s.steps, max_shift: 2.05, base_shift: .95, stretch: true, terminal: .1, latent: videoLatent }, 'LTX noise schedule');
    sampled = add('SamplerCustomAdvanced', { noise, guider, sampler, sigmas, latent_image: latent }, 'Generate video');
    if (s.generateAudio) {
      const separated = add('LTXVSeparateAVLatent', { av_latent: sampled }, 'Separate video and audio');
      sampled = separated;
      audio = add('LTXVAudioVAEDecode', { samples: [separated[0], 1], audio_vae: audioVae }, 'Decode generated audio');
    }
  }
  // Short temporal tiles reset the VAE's context at each boundary. Standard
  // decoding keeps the full sequence and lets ComfyUI handle memory fallback.
  const images = conservative && profile.family !== 'h3'
    ? add('VAEDecodeTiled', { samples: sampled, vae, tile_size: 256, overlap: 64, temporal_size: 16, temporal_overlap: 8 }, 'Decode video in smaller tiles')
    : add('VAEDecode', { samples: sampled, vae: s.decodingProfileId === 'lightvae-lite-int8'
      ? add('VAELoader', { vae_name: s.models.videoDecoder }, 'LightVAE video decoder') : vae }, 'Decode video');
  const video = add('CreateVideo', { images, fps: s.fps, ...(audio ? { audio } : {}) }, 'Assemble video');
  const filename_prefix = videoOutputPrefix(s, now);
  const dynamic = definitions(schemas.SaveVideo).format?.[0] === 'COMFY_DYNAMICCOMBO_V3';
  const saveInputs = { video, filename_prefix, format: 'mp4', ...(dynamic ? { 'format.codec': 'h264', 'format.codec.encoding': 'auto' } : { codec: 'h264' }) };
  add('SaveVideo', saveInputs, 'Save MP4');
  validatePrompt(prompt);
  const graph = graphFor(prompt, schemas);
  return { prompt, graph, settings: s, recipeId: s.recipeId, name: `AWIW · ${profile.name}`, durationSeconds: s.frames / s.fps };
}
import { GENERATION_OUTPUT_FOLDERS } from './generation-output-folders.mjs';
