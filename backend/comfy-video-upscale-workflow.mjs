import { graphFor, choices, definitions, kind } from './comfy-composer-graph.mjs';
import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';

export const VIDEO_UPSCALE_LIMITS = Object.freeze({ maxSide: 2048, maxPixels: 2097152, maxFrames: 9, windowFrames: 9, maxFps: 60, maxSeed: 0xffffffff });
export const VIDEO_UPSCALE_RECIPE_ID = 'seedvr2';
const documentation = 'https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_seedvr.py';
const fail = (code, message) => Object.assign(new Error(message), { statusCode: 400, code });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const leaf = value => value.split(/[\\/]/).at(-1).toLowerCase();
const safeModelPath = value => typeof value === 'string' && value.length <= 500 && !/[<>:"|?*\x00-\x1f]/.test(value)
  && !value.split(/[\\/]/).some(part => !part || part === '.' || part === '..');
const seedModel = value => safeModelPath(value) && /^seedvr2_(?:3b|7b)_(?:ema_)?(?:fp8_e4m3fn|fp16|bf16)\.safetensors$/.test(leaf(value));
// An unrelated VAE can expose identical generic sockets. Require the explicit
// SeedVR2 filename; the ambiguous ema_vae_fp16 alias is not selected silently.
const seedVae = value => safeModelPath(value) && /^seedvr2_ema_vae_(?:fp16|bf16)\.safetensors$/.test(leaf(value));
const nativeModules = {
  LoadVideo: 'comfy_extras.nodes_video', GetVideoComponents: 'comfy_extras.nodes_video',
  UNETLoader: 'nodes', VAELoader: 'nodes', ImageScale: 'nodes',
  SeedVR2Preprocess: 'comfy_extras.nodes_seedvr', VAEEncodeTiled: 'nodes',
  SeedVR2Conditioning: 'comfy_extras.nodes_seedvr', KSampler: 'nodes', VAEDecodeTiled: 'nodes',
  SeedVR2PostProcessing: 'comfy_extras.nodes_seedvr', CreateVideo: 'comfy_extras.nodes_video', VideoTrim: 'comfy_extras.nodes_video',
};
const contracts = {
  LoadVideo: { file: 'COMBO' }, GetVideoComponents: { video: 'VIDEO' },
  UNETLoader: { unet_name: 'COMBO', weight_dtype: 'COMBO' }, VAELoader: { vae_name: 'COMBO' },
  ImageScale: { image: 'IMAGE', upscale_method: 'COMBO', width: 'INT', height: 'INT', crop: 'COMBO' },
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
  ImageScale: ['IMAGE'], SeedVR2Preprocess: ['IMAGE'], VAEEncodeTiled: ['LATENT'], SeedVR2Conditioning: ['CONDITIONING', 'CONDITIONING'],
  KSampler: ['LATENT'], VAEDecodeTiled: ['IMAGE'], SeedVR2PostProcessing: ['IMAGE'], CreateVideo: ['VIDEO'], VideoTrim: ['VIDEO'],
};
const tileInputs = Object.freeze({ tile_size: 1024, overlap: 128, temporal_size: 4096, temporal_overlap: 8 });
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
    ImageScale: { upscale_method: 'lanczos', crop: 'disabled' },
    VAEEncodeTiled: tileInputs, VAEDecodeTiled: tileInputs,
    KSampler: { steps: 1, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 },
    SeedVR2PostProcessing: { color_correction_method: 'lab' },
  }[type] || {};
  if (!Object.entries(fixed).every(([name, value]) => accepts(input[name], value))) return false;
  if (type === 'CreateVideo') return !input.codec || accepts(input.codec, 'none');
  return true;
}

export function inspectVideoUpscaleCatalog({ schemas = {} } = {}) {
  const missingNodes = Object.keys(nativeModules).filter(type => !compatible(type, schemas[type]));
  const dtype = choices(definitions(schemas.UNETLoader).weight_dtype) || [];
  const models = (choices(definitions(schemas.UNETLoader).unet_name) || []).filter(seedModel)
    .filter(model => dtype.includes(leaf(model).includes('fp8_') ? 'fp8_e4m3fn' : 'default'));
  const vaes = (choices(definitions(schemas.VAELoader).vae_name) || []).filter(seedVae);
  const model = models.find(value => leaf(value) === 'seedvr2_7b_fp8_e4m3fn.safetensors') || models[0] || '';
  const vae = vaes.find(value => leaf(value) === 'seedvr2_ema_vae_fp16.safetensors') || vaes[0] || '';
  const engine = { id: VIDEO_UPSCALE_RECIPE_ID, name: 'SeedVR2', engine: VIDEO_UPSCALE_RECIPE_ID, recipeId: VIDEO_UPSCALE_RECIPE_ID,
    ready: !missingNodes.length && Boolean(models.length && vaes.length), missingNodes, models, vaes,
    defaults: { engine: VIDEO_UPSCALE_RECIPE_ID, model, vae, scale: 2, seed: 0 }, limits: { ...VIDEO_UPSCALE_LIMITS, scales: [2] },
    reasonCode: missingNodes.length ? 'videoUpscaleNodes' : !models.length ? 'videoUpscaleModel' : !vaes.length ? 'videoUpscaleVae' : '',
    reasonValues: missingNodes.length ? { nodes: [...missingNodes] } : {},
    reason: missingNodes.length ? `Update ComfyUI for compatible native video restoration nodes: ${missingNodes.join(', ')}.`
      : !models.length ? 'Choose an installed native SeedVR2 3B or 7B model.'
        : !vaes.length ? 'Install the explicitly named SeedVR2 VAE before restoring video.' : '',
    vaeMode: 'tiled', temporalWindows: true, audioHandledByFinalAssembly: true, documentation };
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
    || !Number.isFinite(sourceVideo.fps) || sourceVideo.fps < 1 || sourceVideo.fps > VIDEO_UPSCALE_LIMITS.maxFps) {
    throw fail('invalid_video_upscale_source', 'Use a registered video window with at most nine frames and a valid frame rate.');
  }
  const width = settings.width ?? sourceVideo.width * scale, height = settings.height ?? sourceVideo.height * scale, seed = settings.seed ?? 0;
  if (![width, height].every(Number.isSafeInteger) || width < 2 || height < 2 || width % 2 || height % 2
    || Math.max(width, height) > VIDEO_UPSCALE_LIMITS.maxSide || width * height > VIDEO_UPSCALE_LIMITS.maxPixels
    || !Number.isSafeInteger(seed) || seed < 0 || seed > VIDEO_UPSCALE_LIMITS.maxSeed) {
    throw fail('invalid_video_upscale_settings', 'Keep output within 2048 pixels per side and 2 megapixels, with even dimensions and a valid 32-bit seed.');
  }
  return { engine, scale, model, vae, width, height, seed };
}

export function compileVideoUpscaleWorkflow({ schemas = {}, settings = {}, sourceVideo } = {}) {
  const catalog = inspectVideoUpscaleCatalog({ schemas }), value = normalize(settings, sourceVideo, catalog);
  const prompt = {}, add = (class_type, inputs, title) => {
    const id = String(Object.keys(prompt).length + 1); prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0];
  };
  const video = add('LoadVideo', { file: sourceVideo.filename }, 'Bounded video restoration window');
  const components = add('GetVideoComponents', { video }, 'Read the current window frames');
  const model = add('UNETLoader', { unet_name: value.model, weight_dtype: leaf(value.model).includes('fp8_') ? 'fp8_e4m3fn' : 'default' }, 'Load native SeedVR2');
  const vae = add('VAELoader', { vae_name: value.vae }, 'Load SeedVR2 VAE');
  const resized = add('ImageScale', { image: components, upscale_method: 'lanczos', width: value.width, height: value.height, crop: 'disabled' }, 'Requested output dimensions');
  const prepared = add('SeedVR2Preprocess', { resized_images: resized }, 'Keep the window temporal context');
  // Native SeedVR2 owns causal temporal VAE slicing. The generic temporal
  // arguments remain its required socket contract, not a second window limit.
  const encoded = add('VAEEncodeTiled', { pixels: prepared, vae, ...tileInputs }, 'Encode with native spatial VAE tiles');
  const conditioned = add('SeedVR2Conditioning', { model, vae_conditioning: encoded }, 'Condition on the current video window');
  const sampled = add('KSampler', { model, positive: conditioned, negative: [conditioned[0], 1], latent_image: encoded,
    seed: value.seed, steps: 1, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 }, 'Restore the video window');
  const decoded = add('VAEDecodeTiled', { samples: sampled, vae, ...tileInputs }, 'Decode with native spatial VAE tiles');
  const restored = add('SeedVR2PostProcessing', { images: decoded, original_resized_images: resized, color_correction_method: 'lab' }, 'Restore frame count, geometry and color');
  const created = add('CreateVideo', { images: restored, fps: [components[0], 2], ...(definitions(schemas.CreateVideo).codec ? { codec: 'none' } : {}) }, 'Encode a silent restored window');
  // A no-op native trim renders this newly created VIDEO to ComfyUI's temp
  // folder. The job owner must copy the exact outputNodeId's temporary MP4
  // immediately, before a restart cleans temp; chunk files are not user assets.
  const saved = add('VideoTrim', { video: created, trim: {}, strict_duration: false }, 'Temporary restored video window');
  validatePrompt(prompt);
  // LoadVideo lists only input-root files. Extend this compilation's menu with
  // the server-staged private subpath; shared environment schemas stay intact.
  const graphSchemas = structuredClone(Object.fromEntries(Object.keys(nativeModules).map(type => [type, schemas[type]])));
  const fileSpec = definitions(graphSchemas.LoadVideo).file;
  if (Array.isArray(fileSpec[0])) fileSpec[0] = [...new Set([...fileSpec[0], sourceVideo.filename])];
  else fileSpec[1].options = [...new Set([...choices(fileSpec), sourceVideo.filename])];
  const graph = graphFor(prompt, graphSchemas);
  graph.extra.awiw_composer = { version: 1, kind: 'video-upscale', recipeId: VIDEO_UPSCALE_RECIPE_ID,
    settings: structuredClone(value), sourceWindow: { width: sourceVideo.width, height: sourceVideo.height, fps: sourceVideo.fps, frameCount: sourceVideo.frameCount } };
  return { prompt, graph, name: 'AWIW · SeedVR2 video restoration', recipeId: VIDEO_UPSCALE_RECIPE_ID,
    settings: value, outputNodeId: saved[0] };
}
