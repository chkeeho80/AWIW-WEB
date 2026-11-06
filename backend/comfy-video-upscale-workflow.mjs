import { graphFor, choices, definitions, kind } from './comfy-composer-graph.mjs';
import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';

export const VIDEO_UPSCALE_LIMITS = Object.freeze({ maxSide: 2048, maxPixels: 2097152, maxFrames: 216000,
  maxDuration: 3600, maxWorkingBytes: 4 * 1024 ** 3, maxStagedBytes: 64 * 1024 ** 2,
  memoryEstimate: 'float32 RGB: source plus four output-size buffers', maxFps: 60, maxSeed: 0xffffffff });
export const VIDEO_UPSCALE_PROCESSING = Object.freeze({ mode: 'whole-clip', nativeTemporalChunkFrames: 0,
  vaeTileSize: 512, vaeTileOverlap: 128, colorCorrection: 'none' });
// This is an AWIW host working-set budget, not a model duration or VRAM limit.
// Keep the full decoded source, resized input, padded input, decoded output and
// final postprocessed RGB output bounded even when sampling is spatially tiled.
export const estimateVideoUpscaleWorkingBytes = ({ sourceWidth, sourceHeight, width, height, frames }) =>
  frames * 3 * Float32Array.BYTES_PER_ELEMENT * (sourceWidth * sourceHeight + 4 * width * height);
export const VIDEO_UPSCALE_RECIPE_ID = 'seedvr2';
export const VIDEO_UPSCALE_NODE_ID = 'Anythingwhatiwant_UpscaleStudio';
const documentation = 'https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_seedvr.py';
const fail = (code, message) => Object.assign(new Error(message), { statusCode: 400, code });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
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
const upscaleInputs = Object.freeze({ scale_mode: '2x', custom_scale: 2, max_edge: 0,
  steps: 1, cfg: 1, sampler_name: 'euler', scheduler: 'simple', color_correction: VIDEO_UPSCALE_PROCESSING.colorCorrection,
  tile_size: VIDEO_UPSCALE_PROCESSING.vaeTileSize, tile_overlap: VIDEO_UPSCALE_PROCESSING.vaeTileOverlap,
  video_chunk_frames: VIDEO_UPSCALE_PROCESSING.nativeTemporalChunkFrames });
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

function compatibleUpscale(schema) {
  const input = definitions(schema), expected = { image: 'IMAGE', video: 'VIDEO', core_model: 'COMBO', core_vae: 'COMBO',
    scale_mode: 'COMBO', custom_scale: 'FLOAT', max_edge: 'INT', steps: 'INT', cfg: 'FLOAT', sampler_name: 'COMBO',
    scheduler: 'COMBO', color_correction: 'COMBO', tile_size: 'INT', tile_overlap: 'INT', seed_value: 'INT', seed: 'INT', video_chunk_frames: 'INT' };
  return Boolean(schema?.input && schema.output?.[0] === 'IMAGE' && schema.output?.[1] === 'VIDEO'
    && !schema.output_is_list?.some(Boolean)
    && (!schema.python_module || /^custom_nodes\.Anythingwhatiwant(?:\.|$)/.test(schema.python_module))
    && !schema.input.required?.image && !schema.input.required?.seed
    && Object.keys(schema.input.required || {}).every(name => Object.hasOwn(expected, name))
    && Object.entries(expected).every(([name, type]) => kind(input[name]) === type)
    && Object.entries(upscaleInputs).every(([name, value]) => accepts(input[name], value))
    && accepts(input.seed_value, 0));
}

export function inspectVideoUpscaleCatalog({ schemas = {} } = {}) {
  const missingNodes = Object.keys(nativeModules).filter(type => !compatible(type, schemas[type]));
  if (!compatibleUpscale(schemas[VIDEO_UPSCALE_NODE_ID])) missingNodes.unshift(VIDEO_UPSCALE_NODE_ID);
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
    defaults: { engine: VIDEO_UPSCALE_RECIPE_ID, model, vae, scale: 2, seed: 0 }, limits: { ...VIDEO_UPSCALE_LIMITS, scales: [2] },
    reasonCode: missingNodes.includes(VIDEO_UPSCALE_NODE_ID) ? 'videoUpscaleAwiwNodes' : missingNodes.length ? 'videoUpscaleNodes' : !models.length ? 'videoUpscaleModel' : !vaes.length ? 'videoUpscaleVae' : '',
    reasonValues: missingNodes.length ? { nodes: [...missingNodes] } : {},
    reason: missingNodes.includes(VIDEO_UPSCALE_NODE_ID) ? 'Update the AWIW node pack for Upscale Studio video support.'
      : missingNodes.length ? `Update ComfyUI for compatible native video restoration nodes: ${missingNodes.join(', ')}.`
      : !models.length ? 'Choose an installed native SeedVR2 3B or 7B model.'
        : !vaes.length ? 'Install the explicitly named SeedVR2 VAE before restoring video.' : '',
    nodeType: VIDEO_UPSCALE_NODE_ID, nodeMode: 'video', vaeMode: 'tiled', temporalWindows: false,
    processing: { ...VIDEO_UPSCALE_PROCESSING }, audioHandledByFinalAssembly: true, documentation };
  return { ...engine, engines: [structuredClone(engine)] };
}

function normalize(settings, sourceVideo, catalog) {
  if (!plain(settings) || Object.keys(settings).some(name => !['engine', 'scale', 'model', 'vae', 'width', 'height', 'seed'].includes(name))) {
    throw fail('invalid_video_upscale_settings', 'Use supported video restoration settings.');
  }
  if (!catalog.ready) throw withComposerHint(fail('video_upscale_setup_required', catalog.reason), catalog);
  const engine = settings.engine ?? VIDEO_UPSCALE_RECIPE_ID, scale = settings.scale ?? 2;
  if (engine !== VIDEO_UPSCALE_RECIPE_ID || scale !== 2) throw fail('invalid_video_upscale_settings', 'Choose SeedVR2 with 2× upscaling.');
  const model = settings.model ?? catalog.defaults.model, vae = settings.vae ?? catalog.defaults.vae;
  if (!catalog.models.includes(model) || !catalog.vaes.includes(vae)) throw withComposerHint(fail('invalid_video_upscale_models', 'Choose the installed native SeedVR2 model and its VAE.'), { reasonCode: 'videoUpscaleSelectFiles' });
  if (!plain(sourceVideo) || typeof sourceVideo.filename !== 'string' || !/^awiw_video_upscale_inputs\/[A-Za-z0-9_-]+\.(?:mp4|mkv)$/.test(sourceVideo.filename)
    || ![sourceVideo.width, sourceVideo.height, sourceVideo.frameCount].every(Number.isSafeInteger)
    || sourceVideo.width < 2 || sourceVideo.height < 2 || sourceVideo.width > 4096 || sourceVideo.height > 4096
    || sourceVideo.width * sourceVideo.height > 8388608 || sourceVideo.frameCount < 1 || sourceVideo.frameCount > VIDEO_UPSCALE_LIMITS.maxFrames
    || !Number.isFinite(sourceVideo.fps) || sourceVideo.fps < 1 || sourceVideo.fps > VIDEO_UPSCALE_LIMITS.maxFps
    || sourceVideo.frameCount / sourceVideo.fps > VIDEO_UPSCALE_LIMITS.maxDuration) {
    throw fail('invalid_video_upscale_source', 'Use a registered video clip with a valid frame count and frame rate, within one hour.');
  }
  const width = settings.width ?? sourceVideo.width * scale, height = settings.height ?? sourceVideo.height * scale, seed = settings.seed ?? 0;
  if (![width, height].every(Number.isSafeInteger) || width < 2 || height < 2 || width % 2 || height % 2
    || width !== sourceVideo.width * scale || height !== sourceVideo.height * scale
    || Math.max(width, height) > VIDEO_UPSCALE_LIMITS.maxSide || width * height > VIDEO_UPSCALE_LIMITS.maxPixels
    || !Number.isSafeInteger(seed) || seed < 0 || seed > VIDEO_UPSCALE_LIMITS.maxSeed) {
    throw fail('invalid_video_upscale_settings', 'Keep output within 2048 pixels per side and 2 megapixels, with even dimensions and a valid 32-bit seed.');
  }
  const estimated = estimateVideoUpscaleWorkingBytes({ sourceWidth: sourceVideo.width, sourceHeight: sourceVideo.height, width, height, frames: sourceVideo.frameCount });
  if (!Number.isSafeInteger(estimated) || estimated > VIDEO_UPSCALE_LIMITS.maxWorkingBytes) {
    throw Object.assign(fail('video_upscale_memory_limit', 'This selection exceeds AWIW’s 4 GiB decoded-video working-set budget. Select a shorter range or a smaller video; it will not be split into independent frame windows.'), { statusCode: 413 });
  }
  return { engine, scale, model, vae, width, height, seed };
}

export function compileVideoUpscaleWorkflow({ schemas = {}, settings = {}, sourceVideo } = {}) {
  const catalog = inspectVideoUpscaleCatalog({ schemas }), value = normalize(settings, sourceVideo, catalog);
  const prompt = {}, add = (class_type, inputs, title) => {
    const id = String(Object.keys(prompt).length + 1); prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0];
  };
  const video = add('LoadVideo', { file: sourceVideo.filename }, 'Bounded full video restoration clip');
  // The public node owns SeedVR2 frame processing for both the canvas and the
  // app. Keep this route on its explicit VIDEO input so IMAGE batches retain
  // their independent-image behavior. Original clip audio is assembled later.
  const restored = add(VIDEO_UPSCALE_NODE_ID, { video, core_model: value.model, core_vae: value.vae,
    ...upscaleInputs, seed_value: value.seed }, 'AWIW Upscale Studio · video');
  // A no-op native trim renders this newly created VIDEO to ComfyUI's temp
  // folder. The job owner must copy the exact outputNodeId's temporary MP4
  // immediately, before a restart cleans temp; chunk files are not user assets.
  const saved = add('VideoTrim', { video: [restored[0], 1], trim: {}, strict_duration: false }, 'Temporary restored video clip');
  validatePrompt(prompt);
  // LoadVideo lists only input-root files. Extend this compilation's menu with
  // the server-staged private subpath; shared environment schemas stay intact.
  const graphSchemas = structuredClone(Object.fromEntries(['LoadVideo', VIDEO_UPSCALE_NODE_ID, 'VideoTrim'].map(type => [type, schemas[type]])));
  const fileSpec = definitions(graphSchemas.LoadVideo).file;
  if (Array.isArray(fileSpec[0])) fileSpec[0] = [...new Set([...fileSpec[0], sourceVideo.filename])];
  else fileSpec[1].options = [...new Set([...choices(fileSpec), sourceVideo.filename])];
  const graph = graphFor(prompt, graphSchemas);
  graph.extra.awiw_composer = { version: 1, kind: 'video-upscale', recipeId: VIDEO_UPSCALE_RECIPE_ID,
    settings: structuredClone(value), processing: { ...VIDEO_UPSCALE_PROCESSING },
    sourceClip: { width: sourceVideo.width, height: sourceVideo.height, fps: sourceVideo.fps, frameCount: sourceVideo.frameCount } };
  return { prompt, graph, name: 'AWIW · SeedVR2 video restoration', recipeId: VIDEO_UPSCALE_RECIPE_ID,
    settings: value, outputNodeId: saved[0] };
}
