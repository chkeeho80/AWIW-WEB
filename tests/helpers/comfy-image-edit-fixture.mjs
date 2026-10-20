const files = {
  sam: 'SAM3/sam3.1_multiplex_fp16.safetensors', model: 'QWEN/qwen_image_2.1_bf16.safetensors',
  clip: 'encoders/qwen3vl_8b_bf16.safetensors', vae: 'qwen_image_2.1_vae_bf16.safetensors',
};
const flux3Files = { model: 'Flux3/flux3-image-klein-int8-convrot.safetensors', clip: 'Flux3/qwen3vl_4b_int8_convrot.safetensors', vae: 'Flux3/flux2-vae.safetensors' };
function fixture({ legacyCombos = false, nativeInpaint = false, flux3 = false, qwen = true, canny = true, depthGuide = false, poseGuide = false, poseModel = false,
  dwposeGuide = false, auxGuides = false,
  patchModels = ['Qwen/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors'] } = {}) {
  const combo = values => legacyCombos ? [values] : ['COMBO', { options: values }];
  const integer = (min, max, more = {}) => ['INT', { min, max, ...more }];
  const node = (required, output, optional = {}, extra = {}) => ({ input: { required, optional }, output,
    input_order: { required: Object.keys(required), optional: Object.keys(optional) }, ...extra });
  const schemas = {
    CheckpointLoaderSimple: node({ ckpt_name: combo(['unrelated.safetensors', files.sam]) }, ['MODEL', 'CLIP', 'VAE']),
    LoadImage: node({ image: combo(['old-input.png']) }, ['IMAGE', 'MASK']),
    LoadImageMask: node({ image: combo(['old-input.png']), channel: combo(['alpha', 'red', 'green', 'blue']) }, ['MASK']),
    PrimitiveString: node({ value: ['STRING'] }, ['STRING']),
    SAM3_Detect: node({ model: ['MODEL'], image: ['IMAGE'], threshold: ['FLOAT', { min: 0, max: 1 }],
      refine_iterations: integer(0, 5), individual_masks: ['BOOLEAN'] }, ['MASK', 'BOUNDING_BOX'], {
      conditioning: ['CONDITIONING'], bboxes: ['BOUNDING_BOX', { forceInput: true, socketless: true, default: { x: 0, y: 0, width: 512, height: 512 } }],
      positive_coords: ['STRING', { forceInput: true }], negative_coords: ['STRING', { forceInput: true }],
    }),
    MaskToImage: node({ mask: ['MASK'] }, ['IMAGE']),
    PreviewImage: node({ images: ['IMAGE'] }, ['IMAGE'], {}, { output_node: true }),
    UNETLoader: node({ unet_name: combo([files.model]), weight_dtype: combo(['default']) }, ['MODEL']),
    CLIPLoader: node({ clip_name: combo([files.clip]), type: combo(['stable_diffusion', 'qwen_image']) }, ['CLIP'], { device: combo(['default', 'cpu']) }),
    VAELoader: node({ vae_name: combo([files.vae]) }, ['VAE']),
    TextEncodeQwenImage21: node({ clip: ['CLIP'], prompt: ['STRING'], negative_prompt: ['STRING'], resolution: integer(0, 4096),
      images: ['COMFY_AUTOGROW_V3', { template: { input: { required: { image: ['IMAGE'] } }, names: ['image_1', 'image_2', 'image_3'], min: 0 } }],
    }, ['CONDITIONING', 'CONDITIONING', 'LATENT'], { vae: ['VAE'] }),
    KSampler: node({ model: ['MODEL'], seed: integer(0, Number.MAX_SAFE_INTEGER, { control_after_generate: true }), steps: integer(1, 10000),
      cfg: ['FLOAT', { min: 0, max: 100 }], sampler_name: combo(['euler', 'heun']), scheduler: combo(['simple', 'normal']),
      positive: ['CONDITIONING'], negative: ['CONDITIONING'], latent_image: ['LATENT'], denoise: ['FLOAT', { min: 0, max: 1 }],
    }, ['LATENT']),
    VAEDecode: node({ samples: ['LATENT'], vae: ['VAE'] }, ['IMAGE']),
    ImageScale: node({ image: ['IMAGE'], upscale_method: combo(['nearest-exact', 'bilinear', 'lanczos']), width: integer(0, 16384), height: integer(0, 16384), crop: combo(['disabled', 'center']) }, ['IMAGE']),
    ImageCompositeMasked: node({ destination: ['IMAGE'], source: ['IMAGE'], x: integer(0, 16384), y: integer(0, 16384), resize_source: ['BOOLEAN'] }, ['IMAGE'], { mask: ['MASK'] }),
    JoinImageWithAlpha: node({ image: ['IMAGE'], alpha: ['MASK'] }, ['IMAGE']),
    SaveImage: node({ images: ['IMAGE'], filename_prefix: ['STRING'] }, ['IMAGE'], {}, { output_node: true }),
  };
  if (canny) schemas.Canny = node({ image: ['IMAGE'], low_threshold: ['FLOAT', { min: 0.01, max: 0.99, step: 0.01, default: 0.4 }],
    high_threshold: ['FLOAT', { min: 0.01, max: 0.99, step: 0.01, default: 0.8 }] }, ['IMAGE']);
  if (nativeInpaint) {
    schemas.ManualSigmas = node({ sigmas: ['STRING'] }, ['SIGMAS']);
    schemas.KSamplerSelect = node({ sampler_name: combo(['euler', 'heun']) }, ['SAMPLER']);
    schemas.SamplerCustom = node({ model: ['MODEL'], add_noise: ['BOOLEAN'],
      noise_seed: integer(0, Number.MAX_SAFE_INTEGER, { control_after_generate: true }), cfg: ['FLOAT', { min: 0, max: 100 }],
      positive: ['CONDITIONING'], negative: ['CONDITIONING'], sampler: ['SAMPLER'], sigmas: ['SIGMAS'], latent_image: ['LATENT'],
    }, ['LATENT', 'LATENT']);
    schemas.ModelPatchLoader = node({ name: combo(patchModels) }, ['MODEL_PATCH']);
    schemas.ZImageFunControlnet = node({ model: ['MODEL'], model_patch: ['MODEL_PATCH'], vae: ['VAE'],
      strength: ['FLOAT', { min: -10, max: 10, default: 1 }] }, ['MODEL'], {
      image: ['IMAGE'], inpaint_image: ['IMAGE'], mask: ['MASK'],
      start_percent: ['FLOAT', { min: 0, max: 1, default: 0 }], end_percent: ['FLOAT', { min: 0, max: 1, default: 1 }],
    }, { description: 'Applies a Z-Image or Qwen Image 2.1 Fun ControlNet loaded with Load Model Patch.', search_aliases: ['qwen image 2.1 controlnet'] });
    schemas.LatentUpscale = node({ samples: ['LATENT'], upscale_method: combo(['nearest-exact', 'bilinear', 'area', 'bicubic', 'bislerp']),
      width: integer(0, 16384), height: integer(0, 16384), crop: combo(['disabled', 'center']) }, ['LATENT']);
  }
  if (depthGuide) {
    schemas.UNETLoader.input.required.unet_name = combo([files.model, 'Lotus/lotus-depth-d-v1-1.safetensors']);
    schemas.VAELoader.input.required.vae_name = combo([files.vae, 'vae-ft-mse-840000-ema-pruned.safetensors']);
    schemas.VAEEncode = node({ pixels: ['IMAGE'], vae: ['VAE'] }, ['LATENT']);
    schemas.LotusConditioning = node({}, ['CONDITIONING']);
    schemas.DisableNoise = node({}, ['NOISE']);
    schemas.BasicGuider = node({ model: ['MODEL'], conditioning: ['CONDITIONING'] }, ['GUIDER']);
    schemas.KSamplerSelect = node({ sampler_name: combo(['euler', 'heun']) }, ['SAMPLER']);
    schemas.BasicScheduler = node({ model: ['MODEL'], scheduler: combo(['normal', 'simple']), steps: integer(1, 10000),
      denoise: ['FLOAT', { min: 0, max: 1 }] }, ['SIGMAS']);
    schemas.SetFirstSigma = node({ sigmas: ['SIGMAS'], sigma: ['FLOAT', { min: 0, max: 20000 }] }, ['SIGMAS']);
    schemas.SamplerCustomAdvanced = node({ noise: ['NOISE'], guider: ['GUIDER'], sampler: ['SAMPLER'], sigmas: ['SIGMAS'], latent_image: ['LATENT'] }, ['LATENT', 'LATENT']);
    schemas.ImageInvert = node({ image: ['IMAGE'] }, ['IMAGE']);
  }
  if (poseGuide) {
    if (poseModel) schemas.CheckpointLoaderSimple.input.required.ckpt_name = combo([files.sam, 'SDPose/sdpose_wholebody_fp16.safetensors']);
    schemas.SDPoseKeypointExtractor = node({ model: ['MODEL'], vae: ['VAE'], image: ['IMAGE'], batch_size: integer(1, 4096) }, ['POSE_KEYPOINT'], { bboxes: ['BOUNDING_BOX'] });
    schemas.SDPoseDrawKeypoints = node({ keypoints: ['POSE_KEYPOINT'], draw_body: ['BOOLEAN'], draw_hands: ['BOOLEAN'], draw_face: ['BOOLEAN'], draw_feet: ['BOOLEAN'],
      stick_width: integer(1, 10), face_point_size: integer(1, 10), score_threshold: ['FLOAT', { min: 0, max: 1 }], draw_head: ['BOOLEAN'] }, ['IMAGE']);
  }
  // Mirror comfyui_controlnet_aux define_preprocessor_inputs: only image is
  // required; named widgets are optional. These declare callable adapters,
  // not installed weight files. SDPose alone deliberately does not add DWPose.
  const enabledAux = new Set(Array.isArray(auxGuides) ? auxGuides : auxGuides ? ['hed', 'lineart', 'mlsd', 'scribble'] : []);
  const resolution = integer(64, 16384, { default: 512, step: 64 });
  if (dwposeGuide || enabledAux.has('pose')) {
    schemas.DWPreprocessor = node({ image: ['IMAGE'] }, ['IMAGE', 'POSE_KEYPOINT'], {
      detect_hand: combo(['enable', 'disable']), detect_body: combo(['enable', 'disable']), detect_face: combo(['enable', 'disable']), resolution,
      bbox_detector: combo(['None', 'yolox_l.torchscript.pt', 'yolox_l.onnx', 'yolo_nas_l_fp16.onnx', 'yolo_nas_m_fp16.onnx', 'yolo_nas_s_fp16.onnx']),
      pose_estimator: combo(['dw-ll_ucoco_384_bs5.torchscript.pt', 'dw-ll_ucoco_384.onnx', 'dw-ll_ucoco.onnx']),
      scale_stick_for_xinsr_cn: combo(['disable', 'enable']),
    });
  }
  if (enabledAux.has('hed')) schemas.HEDPreprocessor = node({ image: ['IMAGE'] }, ['IMAGE'], { safe: combo(['enable', 'disable']), resolution });
  if (enabledAux.has('lineart')) schemas.LineArtPreprocessor = node({ image: ['IMAGE'] }, ['IMAGE'], { coarse: combo(['disable', 'enable']), resolution });
  if (enabledAux.has('mlsd')) schemas['M-LSDPreprocessor'] = node({ image: ['IMAGE'] }, ['IMAGE'], {
    score_threshold: ['FLOAT', { default: .1, min: .01, max: 2 }], dist_threshold: ['FLOAT', { default: .1, min: .01, max: 20 }], resolution,
  });
  if (enabledAux.has('scribble')) schemas.FakeScribblePreprocessor = node({ image: ['IMAGE'] }, ['IMAGE'], { safe: combo(['enable', 'disable']), resolution });
  const component = name => ({ status: 'ready', resolved: name, candidates: [name] });
  const snapshot = { profiles: [{ id: 'builtin:qwen-image-2.1', status: 'ready', runtime_supported: true,
    components: { model: component(files.model), encoders: [component(files.clip)], vae: component(files.vae) },
    suggested_settings: { source_kind: 'diffusion', diffusion_name: files.model, secondary_diffusion_name: '',
      clip_mode: 'single', clip_type: 'qwen_image', encoder_names: [files.clip], vae_mode: 'external', vae_name: files.vae },
  }] };
  if (!qwen) { snapshot.profiles = []; delete schemas.TextEncodeQwenImage21; }
  if (flux3) {
    for (const [type, name, file] of [['UNETLoader', 'unet_name', flux3Files.model], ['CLIPLoader', 'clip_name', flux3Files.clip], ['VAELoader', 'vae_name', flux3Files.vae]]) {
      const old = schemas[type].input.required[name];
      schemas[type].input.required[name] = combo([...(qwen ? Array.isArray(old[0]) ? old[0] : old[1].options : []), file]);
    }
    schemas.CLIPLoader.input.required.type = combo(['stable_diffusion', 'qwen_image', 'flux3']);
    schemas.CLIPTextEncode = node({ text: ['STRING'], clip: ['CLIP'] }, ['CONDITIONING']);
    schemas.ConditioningZeroOut = node({ conditioning: ['CONDITIONING'] }, ['CONDITIONING']);
    schemas.ReferenceMultiLatent = node({ positive: ['CONDITIONING'], resolution: ['COMFY_DYNAMICCOMBO_V3', { options: [
      { key: 'keep resolution', inputs: { required: {} } },
      { key: 'resize', inputs: { required: { megapixels: ['FLOAT', { default: 1, min: .01, max: 16, step: .01 }] } } },
    ] }] }, ['CONDITIONING', 'CONDITIONING', 'LATENT'], { negative: ['CONDITIONING'], vae: ['VAE'],
      images: ['COMFY_AUTOGROW_V3', { template: { input: { required: {}, optional: { image: ['IMAGE'] } }, prefix: 'image', min: 1, max: 100 } }],
    });
    snapshot.profiles.push({ id: 'builtin:flux3-image-klein', status: 'ready', runtime_supported: true,
      components: { model: component(flux3Files.model), encoders: [component(flux3Files.clip)], vae: component(flux3Files.vae) },
      suggested_settings: { source_kind: 'diffusion', diffusion_name: flux3Files.model, secondary_diffusion_name: '', clip_mode: 'single', clip_type: 'flux3',
        encoder_names: [flux3Files.clip], vae_mode: 'external', vae_name: flux3Files.vae },
    });
  }
  return { schemas, snapshot };
}

export { fixture as imageEditFixture, files as imageEditFiles, flux3Files as flux3ImageEditFiles };
