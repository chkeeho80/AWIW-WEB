export const QWEN_UNION_FILE = 'Qwen-Image-2.1-Fun-Controlnet-Union.safetensors';
export const QWEN_UNION_RECIPE = 'qwen-image-2.1-union-inpaint';
export const QWEN_UNION_GUIDED_RECIPE = 'qwen-image-2.1-union-guided';
export const UNION_GUIDE_MODES = Object.freeze(['canny', 'pose', 'depth', 'grayscale', 'hed', 'lineart', 'mlsd', 'scribble']);
export const CANNY_STRUCTURE_DEFAULTS = Object.freeze({ lowThreshold: 0.1, highThreshold: 0.2 });

const definitions = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const result = (reasonCode, reason, model = '') => ({ available: !reasonCode, model, reasonCode, reason });

// ZImageFunControlnet already existed before it supported Qwen 2.1. Its
// native description/aliases identify the new implementation; socket names
// alone would incorrectly advertise the old Z-Image implementation as ready.
export function inspectUnionInpaint(schemas = {}, { guided = false } = {}) {
  const loader = schemas.ModelPatchLoader, apply = schemas.ZImageFunControlnet;
  const declaration = [apply?.description, ...(apply?.search_aliases ?? [])].join(' ');
  if (!/qwen\s*image\s*2\.1/i.test(declaration)) {
    return result('missing_node', 'Update ComfyUI to support Qwen Image 2.1 Fun Union inpainting.');
  }
  const contracts = [
    [loader, { name: 'COMBO' }, 'MODEL_PATCH'],
    [apply, { model: 'MODEL', model_patch: 'MODEL_PATCH', vae: 'VAE', strength: 'FLOAT', ...(guided ? { image: 'IMAGE' } : { inpaint_image: 'IMAGE', mask: 'MASK' }), start_percent: 'FLOAT', end_percent: 'FLOAT' }, 'MODEL'],
    [schemas.LatentUpscale, { samples: 'LATENT', upscale_method: 'COMBO', width: 'INT', height: 'INT', crop: 'COMBO' }, 'LATENT'],
    [schemas.ManualSigmas, { sigmas: 'STRING' }, 'SIGMAS'],
    [schemas.KSamplerSelect, { sampler_name: 'COMBO' }, 'SAMPLER'],
    [schemas.SamplerCustom, { model: 'MODEL', add_noise: 'BOOLEAN', noise_seed: 'INT', cfg: 'FLOAT',
      positive: 'CONDITIONING', negative: 'CONDITIONING', sampler: 'SAMPLER', sigmas: 'SIGMAS', latent_image: 'LATENT' }, 'LATENT'],
  ];
  for (const [schema, inputs, output] of contracts) {
    const specs = definitions(schema);
    if (schema?.output?.[0] !== output || Object.entries(inputs).some(([name, type]) =>
      (Array.isArray(specs[name]?.[0]) ? 'COMBO' : specs[name]?.[0]) !== type)) {
      return result('incompatible_node', 'The native Qwen Image 2.1 inpainting node contract is incompatible. Update ComfyUI.');
    }
    // Do not select a branch which now requires an unknown connected socket.
    if (Object.entries(schema.input.required ?? {}).some(([name, spec]) => !inputs[name]
      && !['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO'].includes(Array.isArray(spec[0]) ? 'COMBO' : spec[0]))) {
      return result('incompatible_node', 'The native inpainting node requires an unsupported input. Update AWIW for this ComfyUI version.');
    }
  }
  const resize = definitions(schemas.LatentUpscale);
  if (!(choices(resize.upscale_method) ?? []).includes('nearest-exact') || !(choices(resize.crop) ?? []).includes('disabled')) {
    return result('incompatible_node', 'The native Qwen Image 2.1 latent resize options are incompatible. Update ComfyUI.');
  }
  if (!(choices(definitions(schemas.KSamplerSelect).sampler_name) ?? []).includes('euler')) {
    return result('incompatible_node', 'The native Qwen Image 2.1 Euler sampler is unavailable. Update ComfyUI.');
  }
  const models = (choices(definitions(loader).name) ?? []).filter(name => typeof name === 'string'
    && name.replaceAll('\\', '/').split('/').at(-1).toLowerCase() === QWEN_UNION_FILE.toLowerCase());
  if (!models.length) return result('missing_model', 'Add Qwen Image 2.1 Fun Union in Model Hub and refresh to enable native inpainting.');
  const unique = [...new Set(models)];
  if (unique.length !== 1) return result('ambiguous_model', 'Multiple Qwen Image 2.1 Fun Union files are installed. Keep one registered copy and refresh.');
  return result('', '', unique[0]);
}

export function normalizeStructureGuide(value) {
  if (value === undefined || value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) || !UNION_GUIDE_MODES.includes(value.mode)) {
    throw Object.assign(new Error('Choose a supported Union structure guide or disable structure guidance.'),
      { code: 'invalid_structure_guide', statusCode: 400 });
  }
  if (value.mode !== 'canny') return { mode: value.mode };
  const { lowThreshold = CANNY_STRUCTURE_DEFAULTS.lowThreshold,
    highThreshold = CANNY_STRUCTURE_DEFAULTS.highThreshold } = value;
  if ([lowThreshold, highThreshold].some(number => typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > 1)
      || lowThreshold >= highThreshold) {
    throw Object.assign(new Error('Use Canny thresholds between 0 and 1, with the low threshold below the high threshold.'),
      { code: 'invalid_structure_guide', statusCode: 400 });
  }
  return { mode: 'canny', lowThreshold, highThreshold };
}

export function inspectStructureGuideModes(schemas = {}) {
  const canny = inspectStructureGuide(schemas), native = inspectUnionInpaint(schemas, { guided: true }), depth = inspectDepthGuide(schemas), pose = inspectPoseGuide(schemas);
  const modes = UNION_GUIDE_MODES.map(mode => {
    const inspected = mode === 'canny' ? canny : mode === 'depth' ? depth : mode === 'pose' ? pose : mode !== 'grayscale' ? inspectAuxGuide(schemas, mode) : null;
    return { mode, available: mode === 'grayscale' || Boolean(inspected?.available), importAvailable: native.available,
      extractor: mode === 'canny' ? 'native-canny' : mode === 'grayscale' ? 'cpu-grayscale' : inspected?.extractor || '',
      reasonCode: mode === 'grayscale' ? '' : inspected ? inspected.reasonCode : 'extractor_unavailable',
      reason: mode === 'grayscale' ? '' : inspected ? inspected.reason : 'A compatible automatic extractor is not configured. Import a prepared guide instead.',
      ...(mode === 'depth' ? { model: inspected.model, ...(inspected.vae ? { vae: inspected.vae } : {}), modelSource: 'https://huggingface.co/Comfy-Org/lotus' } : {}),
      ...(inspected?.nodeType ? { nodeType: inspected.nodeType, setupSource: inspected.setupSource, modelSource: inspected.modelSource,
        requiredModels: [...inspected.requiredModels], modelProvisioning: inspected.modelProvisioning } : {}),
      ...(mode === 'canny' ? { parameters: { thresholdDefaults: canny.thresholdDefaults, thresholdLimits: canny.thresholdLimits } } : {}) };
  });
  return { ...canny, modes };
}

function contractsReady(schemas, contracts) {
  return contracts.every(([type, required, output]) => {
    const schema = schemas[type], inputs = definitions(schema);
    return schema?.output?.[0] === output && Object.entries(required).every(([name, expected]) => (Array.isArray(inputs[name]?.[0]) ? 'COMBO' : inputs[name]?.[0]) === expected)
      && !Object.entries(schema.input.required || {}).some(([name, spec]) => !required[name] && !['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO'].includes(Array.isArray(spec[0]) ? 'COMBO' : spec[0]));
  });
}
function selectedFile(schemas, type, field, filenames) {
  const files = choices(definitions(schemas[type])[field]) || [];
  for (const filename of filenames) {
    const found = files.filter(name => typeof name === 'string' && name.replaceAll('\\', '/').split('/').at(-1).toLowerCase() === filename);
    if (found.length === 1) return found[0];
  }
  return '';
}
export function inspectDepthGuide(schemas = {}) {
  const model = selectedFile(schemas, 'UNETLoader', 'unet_name', ['lotus-depth-d-v1-1.safetensors', 'lotus-depth-d-v-1-1-fp16.safetensors']);
  const vae = selectedFile(schemas, 'VAELoader', 'vae_name', ['vae-ft-mse-840000-ema-pruned.safetensors']);
  const ready = contractsReady(schemas, [
    ['LoadImage', { image: 'COMBO' }, 'IMAGE'], ['UNETLoader', { unet_name: 'COMBO', weight_dtype: 'COMBO' }, 'MODEL'],
    ['VAELoader', { vae_name: 'COMBO' }, 'VAE'], ['VAEEncode', { pixels: 'IMAGE', vae: 'VAE' }, 'LATENT'],
    ['LotusConditioning', {}, 'CONDITIONING'], ['DisableNoise', {}, 'NOISE'], ['BasicGuider', { model: 'MODEL', conditioning: 'CONDITIONING' }, 'GUIDER'],
    ['BasicScheduler', { model: 'MODEL', scheduler: 'COMBO', steps: 'INT', denoise: 'FLOAT' }, 'SIGMAS'],
    ['SetFirstSigma', { sigmas: 'SIGMAS', sigma: 'FLOAT' }, 'SIGMAS'], ['KSamplerSelect', { sampler_name: 'COMBO' }, 'SAMPLER'],
    ['SamplerCustomAdvanced', { noise: 'NOISE', guider: 'GUIDER', sampler: 'SAMPLER', sigmas: 'SIGMAS', latent_image: 'LATENT' }, 'LATENT'],
    ['VAEDecode', { samples: 'LATENT', vae: 'VAE' }, 'IMAGE'], ['ImageInvert', { image: 'IMAGE' }, 'IMAGE'],
    ['ImageScale', { image: 'IMAGE', upscale_method: 'COMBO', width: 'INT', height: 'INT', crop: 'COMBO' }, 'IMAGE'], ['PreviewImage', { images: 'IMAGE' }, 'IMAGE'],
  ]) && (choices(definitions(schemas.BasicScheduler).scheduler) || []).includes('normal') && (choices(definitions(schemas.KSamplerSelect).sampler_name) || []).includes('euler');
  return { mode: 'depth', model, vae, extractor: 'native-lotus-depth', available: Boolean(ready && model && vae), reasonCode: !ready ? 'missing_node' : !model || !vae ? 'missing_model' : '',
    reason: !ready ? 'Compatible native Lotus depth nodes are required. Import a prepared depth guide instead.' : !model || !vae ? 'Install the Lotus Depth D model and its SD1.5 VAE to extract depth, or import a prepared guide.' : '' };
}
export function inspectPoseGuide(schemas = {}) {
  return inspectAuxGuide(schemas, 'pose');
}

// Union consumes prepared maps. These named adapters produce the documented
// map types; installing an unrelated pose/edge node does not enable extraction.
// Weights are managed by the upstream preprocessor, not checkpoint loaders.
const AUX_GUIDES = Object.freeze({
  pose: { nodeType: 'DWPreprocessor', extractor: 'aux-dwpose', requiredModels: ['yolox_l.onnx', 'dw-ll_ucoco_384.onnx'],
    inputs: { detect_hand: 'COMBO', detect_body: 'COMBO', detect_face: 'COMBO', bbox_detector: 'COMBO', pose_estimator: 'COMBO', scale_stick_for_xinsr_cn: 'COMBO' },
    values: { detect_hand: 'enable', detect_body: 'enable', detect_face: 'enable', bbox_detector: 'yolox_l.onnx', pose_estimator: 'dw-ll_ucoco_384.onnx', scale_stick_for_xinsr_cn: 'disable' } },
  hed: { nodeType: 'HEDPreprocessor', extractor: 'aux-hed', requiredModels: ['ControlNetHED.pth'], inputs: { safe: 'COMBO' }, values: { safe: 'enable' } },
  lineart: { nodeType: 'LineArtPreprocessor', extractor: 'aux-lineart', requiredModels: ['sk_model.pth', 'sk_model2.pth'], inputs: { coarse: 'COMBO' }, values: { coarse: 'disable' } },
  mlsd: { nodeType: 'M-LSDPreprocessor', extractor: 'aux-mlsd', requiredModels: ['mlsd_large_512_fp32.pth'], inputs: { score_threshold: 'FLOAT', dist_threshold: 'FLOAT' }, values: { score_threshold: 0.1, dist_threshold: 0.1 } },
  scribble: { nodeType: 'FakeScribblePreprocessor', extractor: 'aux-scribble-hed', requiredModels: ['ControlNetHED.pth'], inputs: { safe: 'COMBO' }, values: { safe: 'enable' } },
});
export function inspectAuxGuide(schemas = {}, mode) {
  const adapter = AUX_GUIDES[mode];
  if (!adapter) return null;
  const { nodeType, extractor, requiredModels, inputs, values } = adapter;
  const specs = definitions(schemas[nodeType]);
  const connected = contractsReady(schemas, [
    [nodeType, { image: 'IMAGE', resolution: 'INT', ...inputs }, 'IMAGE'],
    ['LoadImage', { image: 'COMBO' }, 'IMAGE'],
    ['ImageScale', { image: 'IMAGE', upscale_method: 'COMBO', width: 'INT', height: 'INT', crop: 'COMBO' }, 'IMAGE'],
  ]) && definitions(schemas.PreviewImage).images?.[0] === 'IMAGE' && Array.isArray(schemas.PreviewImage?.output);
  const accepts = Object.entries({ resolution: 512, ...values }).every(([name, value]) => {
    const spec = specs[name], menu = choices(spec), limits = spec?.[1] || {};
    return Array.isArray(menu) ? menu.includes(value) : typeof value === 'number' && Number.isFinite(value)
      && (!Number.isFinite(limits.min) || value >= limits.min) && (!Number.isFinite(limits.max) || value <= limits.max);
  });
  const resize = definitions(schemas.ImageScale), method = ['pose', 'scribble'].includes(mode) ? 'nearest-exact' : 'lanczos';
  const ready = connected && accepts && (choices(resize.upscale_method) || []).includes(method) && (choices(resize.crop) || []).includes('disabled');
  const reasonCode = ready ? '' : !schemas[nodeType] ? 'missing_node' : 'incompatible_node';
  return { mode, nodeType, extractor, requiredModels: [...requiredModels], parameters: { resolution: 512, ...values },
    modelProvisioning: 'extractor-managed', setupSource: 'https://github.com/Fannovel16/comfyui_controlnet_aux',
    modelSource: mode === 'pose' ? 'https://huggingface.co/yzd-v/DWPose' : 'https://huggingface.co/lllyasviel/Annotators',
    available: ready, reasonCode, reason: ready ? '' : reasonCode === 'missing_node'
      ? `Install the ControlNet Auxiliary Preprocessors ${nodeType} node and restart ComfyUI, or import a prepared ${mode} guide.`
      : `The ${nodeType} extraction contract is incompatible. Update the preprocessor or import a prepared ${mode} guide.` };
}

// This is an additional control image, not a Qwen vision reference. The native
// Union's image socket owns its control-latent channels independently of the
// masked source. Canny itself uses no inference weights or model loader.
export function inspectStructureGuide(schemas = {}) {
  const specs = definitions(schemas.Canny);
  const info = { mode: 'canny', thresholdDefaults: { ...CANNY_STRUCTURE_DEFAULTS },
    thresholdLimits: Object.fromEntries(['lowThreshold', 'highThreshold'].map(key => {
      const nativeKey = key === 'lowThreshold' ? 'low_threshold' : 'high_threshold', options = specs[nativeKey]?.[1] ?? {};
      return [key, { min: Number.isFinite(options.min) ? Math.max(0, options.min) : 0,
        max: Number.isFinite(options.max) ? Math.min(1, options.max) : 1,
        step: Number.isFinite(options.step) && options.step > 0 ? options.step : 0.01 }];
    })) };
  const unavailable = (reasonCode, reason) => ({ ...info, available: false, reasonCode, reason });
  if (!schemas.Canny?.input || !Array.isArray(schemas.Canny.output)) {
    return unavailable('missing_node', 'Update ComfyUI to provide the native Canny edge detector.');
  }
  if (schemas.Canny.output[0] !== 'IMAGE' || specs.image?.[0] !== 'IMAGE'
      || ['low_threshold', 'high_threshold'].some(key => specs[key]?.[0] !== 'FLOAT')
      || Object.entries(schemas.Canny.input.required ?? {}).some(([key, spec]) => !['image', 'low_threshold', 'high_threshold'].includes(key)
        && !['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO'].includes(Array.isArray(spec[0]) ? 'COMBO' : spec[0]))
      || Object.values(info.thresholdLimits).some(limit => limit.min >= limit.max)
      || !schemas.LoadImage?.input || schemas.LoadImage.output?.[0] !== 'IMAGE'
      || definitions(schemas.PreviewImage).images?.[0] !== 'IMAGE' || !Array.isArray(schemas.PreviewImage?.output)) {
    return unavailable('incompatible_node', 'The native Canny structure-guide node contract is incompatible. Update ComfyUI.');
  }
  return { ...info, available: true, reasonCode: '', reason: '' };
}

// Match Qwen's 1024-pixel-area reference sizing without conditioning on the
// reference. Bounds keep very narrow selections from producing huge latents;
// multiples of 32 also fit Qwen's 16-pixel VAE and its packed sampling grid.
export function unionSamplingSize(crop) {
  const ratio = crop.width / crop.height;
  const width = Math.sqrt(1024 * 1024 * ratio), height = Math.sqrt(1024 * 1024 / ratio);
  const scale = Math.min(1, 4096 / Math.max(width, height));
  return { width: Math.max(128, Math.round(width * scale / 32) * 32),
    height: Math.max(128, Math.round(height * scale / 32) * 32) };
}

// Published Qwen 2.1 FlowMatch schedule: mu is linear in the number of
// 16-pixel latent tokens, followed by exponential time shift and terminal
// stretch. ManualSigmas consumes the already shifted values; do not shift
// them again through a model scheduler.
export function unionSamplingSchedule({ width, height, steps } = {}) {
  if ([width, height].some(value => !Number.isInteger(value) || value < 128 || value > 4096 || value % 32)) {
    throw Object.assign(new Error('Use a Qwen sampling size between 128 and 4096 pixels, in multiples of 32.'),
      { code: 'invalid_sampling_size', statusCode: 400 });
  }
  if (!Number.isInteger(steps) || steps < 1 || steps > 100) {
    throw Object.assign(new Error('Use between 1 and 100 editing steps.'), { code: 'invalid_generation', statusCode: 400 });
  }
  const tokens = width / 16 * (height / 16);
  const mu = 0.5 + (tokens - 256) * (0.9 - 0.5) / (8192 - 256), terminal = 0.02;
  // A single step has no nonzero interval to stretch: keep full noise to zero.
  if (steps === 1) return { sigmas: [1, 0], mu, terminal };
  const shift = Math.exp(mu);
  const shifted = Array.from({ length: steps }, (_, index) => {
    const t = 1 - index / steps;
    return shift / (shift + 1 / t - 1);
  });
  const scale = (1 - shifted.at(-1)) / (1 - terminal);
  const sigmas = shifted.map(sigma => 1 - (1 - sigma) / scale);
  sigmas[0] = 1;
  sigmas[steps - 1] = terminal;
  sigmas.push(0);
  return { sigmas, mu, terminal };
}
