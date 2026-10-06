import { validatePrompt } from './comfy-workflows.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const definitions = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const files = (schemas, type, input) => (choices(definitions(schemas[type])[input]) ?? []).filter(value => typeof value === 'string');
const basename = name => name.split(/[\\/]/).pop().toLowerCase();
const exact = (list, names) => names.map(name => list.find(file => basename(file) === name)).find(Boolean) ?? '';
const COMMON = ['UNETLoader', 'VAELoader', 'CLIPTextEncode', 'VAEDecode', 'CreateVideo', 'SaveVideo'];
const H3_FILES = {
  primary: { name: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', directory: 'diffusion_models' },
  textEncoder: { name: 'qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors', directory: 'text_encoders' },
  vae: { name: 'minimax_h3_video_vae_int8_convrot.safetensors', directory: 'vae' },
  audioVae: { name: 'minimax_h3_audio_vae_fp32.safetensors', directory: 'vae' },
};
for (const file of Object.values(H3_FILES)) file.url = `https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/${file.directory}/${file.name}`;
const H3_NODES = {
  MiniMaxH3ImageToVideo: { inputs: { clip: ['CLIP'], vae: ['VAE'], prompt: ['STRING'], width: ['INT'], height: ['INT'], length: ['INT'], first_frame: ['IMAGE'], last_frame: ['IMAGE'] }, outputs: ['CONDITIONING', 'LATENT'] },
  BasicGuider: { inputs: { model: ['MODEL'], conditioning: ['CONDITIONING'] }, outputs: ['GUIDER'] },
  BasicScheduler: { inputs: { model: ['MODEL'], scheduler: ['COMBO'], steps: ['INT'], denoise: ['FLOAT'] }, outputs: ['SIGMAS'] },
};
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
    nodes: ['UNETLoader', 'VAELoader', 'CLIPLoader', 'MiniMaxH3ImageToVideo', 'BasicGuider', 'BasicScheduler', 'RandomNoise', 'KSamplerSelect', 'SamplerCustomAdvanced', 'VAEDecode', 'CreateVideo', 'SaveVideo'],
    requirements: ['MiniMax H3 FL2VA base diffusion model (text and first/last frames)', 'MiniMax H3 Qwen3-VL 32B text encoder', 'MiniMax H3 video VAE', 'MiniMax H3 audio VAE when audio output is enabled'],
    defaults: { mode: 'text', width: 1344, height: 768, frames: 124, fps: 24, steps: 20, cfg: 1 },
    limits: { width: { min: 256, max: 1344, step: 32 }, height: { min: 256, max: 1344, step: 32 }, maxPixels: 1344 * 768, frames: { min: 124, max: 362, step: 17, offset: 5 }, fps: { min: 24, max: 24 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 1 } },
    documentation: 'https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native' },
];
const SETTINGS = new Set(['recipeId', 'mode', 'prompt', 'negativePrompt', 'width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg', 'memoryMode', 'models', 'loras', 'sourceId', 'lastSourceId', 'output', 'generateAudio']);
const MODEL_KEYS = ['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae'];
const OUTPUT_FORMATS = ['mp4', 'webm', 'avi', 'webp'];
const AUDIO_NODES = {
  LTXVEmptyLatentAudio: { inputs: { frames_number: ['INT'], frame_rate: ['FLOAT', 'FLOAT,INT', 'INT'], batch_size: ['INT'], audio_vae: ['VAE'] }, outputs: ['LATENT'] },
  LTXVConcatAVLatent: { inputs: { video_latent: ['LATENT'], audio_latent: ['LATENT'] }, outputs: ['LATENT'] },
  LTXVSeparateAVLatent: { inputs: { av_latent: ['LATENT'] }, outputs: ['LATENT', 'LATENT'] },
  LTXVAudioVAEDecode: { inputs: { samples: ['LATENT'], audio_vae: ['VAE'] }, outputs: ['AUDIO'] },
};
function audioCapability(profile, schemas, vaes) {
  if (!['ltx23', 'h3'].includes(profile.family)) return { available: false, reason: 'This video profile does not generate audio.', missingNodes: [] };
  const expectedNodes = profile.family === 'h3'
    ? { VAEDecodeAudio: { inputs: { samples: ['LATENT'], vae: ['VAE'] }, outputs: ['AUDIO'] } }
    : AUDIO_NODES;
  const missingNodes = Object.entries(expectedNodes).filter(([name, expected]) => {
    const schema = schemas[name], inputs = definitions(schema);
    return !schema?.input || expected.outputs.some((type, index) => schema.output?.[index] !== type)
      || Object.entries(expected.inputs).some(([name, types]) => !types.includes(inputs[name]?.[0]))
      || Object.keys(schema.input.required || {}).some(name => !Object.hasOwn(expected.inputs, name));
  }).map(([name]) => name);
  if (definitions(schemas.CreateVideo).audio?.[0] !== 'AUDIO') missingNodes.push('CreateVideo.audio');
  if (schemas.VAELoader?.output?.[0] !== 'VAE') missingNodes.push('VAELoader');
  return { available: !missingNodes.length, missingNodes,
    reason: missingNodes.length ? `Update ComfyUI for audio generation: ${missingNodes.join(', ')}.` : vaes.length ? '' : `Install a ${profile.family === 'h3' ? 'MiniMax H3' : 'LTX 2.3'} audio VAE to generate audio.` };
}

function h3MissingNodes(schemas) {
  const missing = Object.entries(H3_NODES).filter(([name, expected]) => {
    const schema = schemas[name], inputs = definitions(schema);
    return !schema?.input || expected.outputs.some((type, slot) => schema.output?.[slot] !== type)
      || Object.entries(expected.inputs).some(([input, types]) => !types.includes(inputs[input]?.[0]))
      || Object.keys(schema.input.required || {}).some(input => !Object.hasOwn(expected.inputs, input));
  }).map(([name]) => name);
  if (!choices(definitions(schemas.CLIPLoader).type)?.includes('minimax')) missing.push('CLIPLoader.minimax');
  if (!choices(definitions(schemas.KSamplerSelect).sampler_name)?.includes('res_multistep')) missing.push('KSamplerSelect.res_multistep');
  if (!choices(definitions(schemas.BasicScheduler).scheduler)?.includes('simple')) missing.push('BasicScheduler.simple');
  return missing;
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
    const primary = diffusion.filter(name => h3Candidate(name) && !/ref[_-]?2v|fast/i.test(name));
    const textEncoders = text.filter(name => h3Candidate(name) || /qwen3.*(?:minimax[_-]?h3|h3)/i.test(basename(name)));
    // Unknown files in an explicit H3 VAE folder remain manual candidates.
    // Named audio/video files stay in their own role; neither is auto-selected.
    const videoVaes = vaes.filter(name => h3Candidate(name) && /video.*vae/i.test(basename(name)) || h3Folder(name) && !/audio/i.test(basename(name)));
    const audioVaes = vaes.filter(name => h3Candidate(name) && /audio.*vae/i.test(basename(name)) || h3Folder(name) && !/video/i.test(basename(name)));
    return { options: { primary, secondary: [], textEncoders, projections: [], vaes: videoVaes, audioVaes },
      defaults: { primary: exact(primary, [H3_FILES.primary.name]), secondary: '', textEncoder: exact(textEncoders, [H3_FILES.textEncoder.name]), projection: '', vae: exact(videoVaes, [H3_FILES.vae.name]), audioVae: exact(audioVaes, [H3_FILES.audioVae.name]) },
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
    const models = modelOptions(profile, schemas), missingNodes = [...new Set([...profile.nodes.filter(type => !schemas[type]?.input), ...(profile.family === 'h3' ? h3MissingNodes(schemas) : [])])];
    const required = profile.family === 'wan22' ? ['primary', 'secondary', 'textEncoders', 'vaes'] : profile.family === 'h3' ? ['primary', 'textEncoders', 'vaes'] : ['primary', 'textEncoders', 'projections', 'vaes'];
    const noFiles = required.filter(key => !models.options[key].length);
    const missingSelections = MODEL_KEYS.filter(key => models.options[{textEncoder:'textEncoders', projection:'projections', vae:'vaes', audioVae:'audioVaes'}[key] ?? key]?.length && !models.defaults[key]);
    const audioSupport = audioCapability(profile, schemas, models.options.audioVaes);
    const available = missingNodes.length === 0 && noFiles.length === 0;
    const modes = profile.modes.filter(mode => mode !== 'image' || profile.family === 'wan22'
      || Boolean(schemas.LoadImage?.input && (profile.family === 'h3' || schemas.LTXVImgToVideoInplace?.input)));
    return { id: profile.id, name: profile.name, family: profile.family, modes,
      available, missingNodes, requirements: profile.requirements, documentation: profile.documentation,
      reason: missingNodes.length ? `Update ComfyUI: ${missingNodes.join(', ')}.` : noFiles.length ? `Install the required files: ${(profile.family === 'h3' ? noFiles.map(key => ({ primary: 'diffusion model', textEncoders: 'text encoder', vaes: 'video VAE' })[key]) : noFiles).join(', ')}.` : '',
      setupRequired: missingSelections.length > 0, missingSelections,
      supportsLastFrame: profile.family === 'h3', supportsCfg: profile.family !== 'h3', supportsNegativePrompt: profile.family !== 'h3',
      ...(profile.family === 'h3' ? { modelFiles: structuredClone(H3_FILES),
        docsUrl: profile.documentation,
        durationNote: 'The AWIW base preset uses ComfyUI’s documented trained range: 124–362 frames (5.17–15.08 seconds). The native node can accept other lengths, which this initial preset does not expose.',
        license: { name: 'MiniMax H3 Community License', url: 'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE', requestUrl: 'https://platform.minimax.io/h3-license' },
        memoryNote: 'H3 always samples joint video and audio latents. Silent output skips audio decoding. Lower-memory mode moves text encoding to CPU and keeps standard video decoding; it does not guarantee that the model fits in RAM or VRAM.',
      } : {}),
      compatibilityNote: profile.family === 'h3'
        ? 'This preset uses native text and first/last-frame conditioning. Pure Ref2VA and FastH3 require separate profiles. A candidate filename does not verify compatibility; select matching MiniMax H3 components. Community fine-tunes, including Hybrid/Turbo checkpoints, may need their author\'s sampling settings. Selecting a model does not change this base preset\'s sampler or step count (res_multistep/simple, 20 steps by default), or enable reference inputs. Turbo LoRAs are not enabled automatically.'
        : 'Custom models are supported when their architecture matches this profile. A filename alone does not verify compatibility. Select both Wan experts from the same release. Distilled models need their own sampling settings.',
      models: models.options, suggestedModels: models.suggested,
      loraSupport: { available: lora.available, clip: lora.combined, phases: profile.family === 'wan22' ? ['both', 'high', 'low'] : ['both'],
        reason: lora.available ? '' : 'Update ComfyUI to use its native LoRA loader.' },
      defaults: { recipeId: profile.id, ...profile.defaults, seed: 0, memoryMode: 'balanced', generateAudio: ['ltx23', 'h3'].includes(profile.family), models: models.defaults, loras: [], output: { folder: '', embedWorkflow: true, format: 'mp4' } },
      limits: profile.limits ?? { width: { min: 256, max: 1280, step: profile.spatialStep }, height: { min: 256, max: 1280, step: profile.spatialStep }, frames: { min: 9, max: 241, step: profile.frameStep, offset: 1 }, fps: { min: 8, max: 60 }, steps: { min: 2, max: 60 }, cfg: { min: 1, max: 10 } },
      audio: audioSupport.available, audioSupport,
    };
  });
  const devices = connection?.system?.devices ?? connection?.devices ?? [];
  const gpu = [...devices].sort((a, b) => (Number(b.vram_total) || 0) - (Number(a.vram_total) || 0))[0];
  const positiveNumber = value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const vramBytes = positiveNumber(gpu?.vram_total);
  const system = connection?.system?.system ?? connection?.system ?? {};
  return { recipes, options: { loras: lora.names, outputFormats: OUTPUT_FORMATS, fps: [16, 24, 25, 30], memoryModes: [
    { id: 'balanced', label: 'Balanced', description: 'Preserves video continuity with standard decoding. ComfyUI manages memory and falls back to tiles when needed.' },
    { id: 'conservative', label: 'Lower memory', description: 'Smaller decoding tiles and CPU text encoding. Slower and may reduce video continuity; model memory is still required.' },
  ] }, recommendation: { memoryMode: vramBytes && vramBytes < 24 * 1024 ** 3 ? 'conservative' : 'balanced', vramBytes,
    vramFreeBytes: positiveNumber(gpu?.vram_free), ramBytes: positiveNumber(system.ram_total), ramFreeBytes: positiveNumber(system.ram_free), gpuName: gpu?.name ?? '',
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
  const profile = PROFILES.find(item => item.id === settings.recipeId);
  if (!profile) throw fail('invalid_video_recipe', 'Select a supported video profile.');
  const catalog = inspectVideoCatalog({ schemas }).recipes.find(item => item.id === profile.id);
  if (!catalog.available) throw fail('video_setup_required', catalog.reason);
  const mode = settings.mode ?? profile.defaults.mode;
  if (settings.generateAudio !== undefined && typeof settings.generateAudio !== 'boolean') throw fail('invalid_video_settings', 'Choose whether to generate audio.');
  // Omitted flags belong to older silent recipes. Only newly selected catalog
  // defaults opt into audio, so replaying a saved take does not change its graph.
  const generateAudio = settings.generateAudio === true;
  if (generateAudio && !catalog.audioSupport.available) throw fail('video_audio_unavailable', catalog.audioSupport.reason);
  if (!profile.modes.includes(mode)) throw fail('invalid_video_mode', 'This profile does not support the selected input mode.');
  if (mode === 'image' && (!schemas.LoadImage?.input || profile.family === 'ltx23' && !schemas.LTXVImgToVideoInplace?.input)) throw fail('video_setup_required', 'Update ComfyUI to enable image-to-video conditioning.');
  if (typeof settings.prompt !== 'string' || !settings.prompt.trim() || settings.prompt.length > 16000 || settings.negativePrompt != null && (typeof settings.negativePrompt !== 'string' || settings.negativePrompt.length > 16000)) throw fail('invalid_video_prompt', 'Describe the motion or scene (up to 16,000 characters).');
  if (profile.family === 'h3' && settings.negativePrompt?.trim()) throw fail('invalid_video_prompt', 'MiniMax H3 base uses a single prompt; negative guidance is not supported.');
  const supplied = settings.models ?? {};
  if (!plain(supplied) || Object.keys(supplied).some(key => !MODEL_KEYS.includes(key))) throw fail('invalid_video_models', 'Unsupported video model selection.');
  const models = { ...catalog.defaults.models, ...supplied };
  for (const key of MODEL_KEYS) {
    const optionsKey = { textEncoder: 'textEncoders', projection: 'projections', vae: 'vaes', audioVae: 'audioVaes' }[key] ?? key;
    const used = !((key === 'secondary' && profile.family !== 'wan22') || (key === 'projection' && profile.family !== 'ltx23') || (key === 'audioVae' && !generateAudio));
    if (used && (!models[key] || !catalog.models[optionsKey].includes(models[key]))) throw fail('video_model_missing', `Select an installed ${key} file compatible with ${profile.name}.`);
    if (!used) models[key] = '';
  }
  if (profile.family === 'wan22' && models.primary === models.secondary) throw fail('invalid_video_models', 'Choose different high-noise and low-noise Wan experts.');
  const lora = loraCapability(schemas), selectedLoras = settings.loras ?? [];
  if (!Array.isArray(selectedLoras) || selectedLoras.length > 16) throw fail('invalid_video_loras', 'Choose up to 16 LoRAs for a scene.');
  const loras = selectedLoras.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['name', 'strengthModel', 'strengthClip', 'phase'].includes(key))) throw fail('invalid_video_loras', 'Unsupported video LoRA settings.');
    if (!lora.available) throw fail('video_setup_required', 'Update ComfyUI to use its native LoRA loader.');
    if (typeof row.name !== 'string' || !lora.names.includes(row.name)) throw fail('video_lora_missing', 'Choose an installed LoRA file.');
    const phase = row.phase ?? 'both';
    if (!catalog.loraSupport.phases.includes(phase)) throw fail('invalid_video_loras', 'Choose a supported LoRA expert target for this profile.');
    const strengthModel = number(row.strengthModel, 1, 'LoRA model weight', -10, 10);
    const strengthClip = number(row.strengthClip, lora.combined ? strengthModel : 0, 'LoRA text weight', -10, 10);
    if (!lora.combined && strengthClip !== 0) throw fail('invalid_video_loras', 'This ComfyUI loader supports model weights only. Set the LoRA text weight to zero.');
    return { name: row.name, strengthModel, strengthClip, phase };
  });
  const memoryMode = settings.memoryMode ?? 'balanced';
  if (!['balanced', 'conservative'].includes(memoryMode)) throw fail('invalid_video_settings', 'Select a supported memory mode.');
  if (memoryMode === 'conservative' && profile.family !== 'h3' && !schemas.VAEDecodeTiled?.input) throw fail('video_setup_required', 'Update ComfyUI to enable lower-memory video decoding: VAEDecodeTiled.');
  const output = settings.output ?? {};
  if (!plain(output) || Object.keys(output).some(key => !['folder', 'embedWorkflow', 'format'].includes(key)) || output.embedWorkflow != null && typeof output.embedWorkflow !== 'boolean' || output.format != null && !OUTPUT_FORMATS.includes(output.format)) throw fail('invalid_video_output', 'Unsupported video output settings.');
  const folder = output.folder ?? '';
  if (typeof folder !== 'string' || folder.length > 180 || /[\\\0<>:"|?*%]/.test(folder) || folder.startsWith('/') || folder.split('/').some(part => part === '.' || part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw fail('invalid_video_output', 'Use a relative subfolder inside ComfyUI output.');
  if (settings.sourceId != null && (typeof settings.sourceId !== 'string' || settings.sourceId.length > 200)) throw fail('invalid_video_source', 'Invalid video source.');
  if (settings.lastSourceId != null && settings.lastSourceId !== '' && (typeof settings.lastSourceId !== 'string' || settings.lastSourceId.length > 200 || profile.family !== 'h3' || mode !== 'image')) throw fail('invalid_video_source', 'A last frame is available only for MiniMax H3 image-to-video.');
  const limits = catalog.limits;
  const bounded = (key, name, integer = false) => number(settings[key], profile.defaults[key], name, limits[key].min, limits[key].max, limits[key].step ?? (integer ? 1 : 0), limits[key].offset ?? 0);
  const width = bounded('width', 'Width'), height = bounded('height', 'Height');
  if (limits.maxPixels && width * height > limits.maxPixels) throw fail('invalid_video_settings', `MiniMax H3 canvas must not exceed ${limits.maxPixels.toLocaleString('en-US')} pixels (1344 × 768).`);
  return { recipeId: profile.id, mode, generateAudio, prompt: settings.prompt, negativePrompt: settings.negativePrompt ?? '',
    width, height, frames: bounded('frames', 'Frames'), fps: bounded('fps', 'Frame rate', true),
    steps: bounded('steps', 'Steps', true), cfg: bounded('cfg', 'Guidance'),
    seed: number(settings.seed, 0, 'Seed', 0, Number.MAX_SAFE_INTEGER, 1), memoryMode, models, loras,
    ...(settings.sourceId ? { sourceId: settings.sourceId } : {}), ...(settings.lastSourceId ? { lastSourceId: settings.lastSourceId } : {}), output: { folder, embedWorkflow: output.embedWorkflow !== false, format: output.format || 'mp4' } };
}

export function videoOutputPrefix(settings, now = new Date()) {
  if (settings.output?.folder) return `${settings.output.folder}/AWIW_Video`;
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw fail('invalid_video_output', 'The output date is unavailable.');
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  return `AWIW/Video/${settings.recipeId}/${date}/Video`;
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
        if (spec[0] === 'COMFY_DYNAMICCOMBO_V3') {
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
          if (Array.isArray(choices(spec)) && !choices(spec).includes(chosen) && !(entry.class_type === 'LoadImage' && name === 'image')) throw fail('incompatible_video_node', `${entry.class_type}: ${name} is unavailable.`);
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

export function compileVideoWorkflow({ settings, schemas = {}, sourceImage, lastSourceImage, now = new Date() } = {}) {
  const s = normalizeVideoSettings(settings, schemas), profile = PROFILES.find(item => item.id === s.recipeId);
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
      model = apply(model, true);
      if (lowModel && selected.phase === 'both') lowModel = apply(lowModel, false);
    }
  }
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
    const cond = add('MiniMaxH3ImageToVideo', { clip, vae, prompt: s.prompt, width: s.width, height: s.height, length: s.frames, ...(image ? { first_frame: image } : {}), ...(lastImage ? { last_frame: lastImage } : {}) }, 'MiniMax H3 scene and keyframes');
    const noise = add('RandomNoise', { noise_seed: s.seed }, 'Seed');
    const guider = add('BasicGuider', { model, conditioning: cond }, 'MiniMax H3 base guidance');
    const sampler = add('KSamplerSelect', { sampler_name: 'res_multistep' }, 'MiniMax H3 sampler');
    const sigmas = add('BasicScheduler', { model, scheduler: 'simple', steps: s.steps, denoise: 1 }, 'MiniMax H3 noise schedule');
    sampled = add('SamplerCustomAdvanced', { noise, guider, sampler, sigmas, latent_image: [cond[0], 1] }, 'Generate video and audio');
    // Native decoders select video/audio from the packed NestedTensor directly.
    // Silent output still samples both streams, but needs no audio VAE or decode.
    if (s.generateAudio) {
      const audioVae = add('VAELoader', { vae_name: s.models.audioVae }, 'MiniMax H3 audio VAE');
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
    : add('VAEDecode', { samples: sampled, vae }, 'Decode video');
  const video = add('CreateVideo', { images, fps: s.fps, ...(audio ? { audio } : {}) }, 'Assemble video');
  const filename_prefix = videoOutputPrefix(s, now);
  const dynamic = definitions(schemas.SaveVideo).format?.[0] === 'COMFY_DYNAMICCOMBO_V3';
  const saveInputs = { video, filename_prefix, format: 'mp4', ...(dynamic ? { 'format.codec': 'h264', 'format.codec.encoding': 'auto' } : { codec: 'h264' }) };
  add('SaveVideo', saveInputs, 'Save MP4');
  validatePrompt(prompt);
  const graph = graphFor(prompt, schemas);
  return { prompt, graph, settings: s, recipeId: s.recipeId, name: `AWIW · ${profile.name}`, durationSeconds: s.frames / s.fps };
}
