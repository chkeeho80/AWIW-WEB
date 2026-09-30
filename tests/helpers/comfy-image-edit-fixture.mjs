const files = {
  sam: 'SAM3/sam3.1_multiplex_fp16.safetensors', model: 'QWEN/qwen_image_2.1_bf16.safetensors',
  clip: 'encoders/qwen3vl_8b_bf16.safetensors', vae: 'qwen_image_2.1_vae_bf16.safetensors',
};
function fixture({ legacyCombos = false } = {}) {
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
    ImageScale: node({ image: ['IMAGE'], upscale_method: combo(['bilinear', 'lanczos']), width: integer(0, 16384), height: integer(0, 16384), crop: combo(['disabled', 'center']) }, ['IMAGE']),
    ImageCompositeMasked: node({ destination: ['IMAGE'], source: ['IMAGE'], x: integer(0, 16384), y: integer(0, 16384), resize_source: ['BOOLEAN'] }, ['IMAGE'], { mask: ['MASK'] }),
    JoinImageWithAlpha: node({ image: ['IMAGE'], alpha: ['MASK'] }, ['IMAGE']),
    SaveImage: node({ images: ['IMAGE'], filename_prefix: ['STRING'] }, ['IMAGE'], {}, { output_node: true }),
  };
  const component = name => ({ status: 'ready', resolved: name, candidates: [name] });
  const snapshot = { profiles: [{ id: 'builtin:qwen-image-2.1', status: 'ready', runtime_supported: true,
    components: { model: component(files.model), encoders: [component(files.clip)], vae: component(files.vae) },
    suggested_settings: { source_kind: 'diffusion', diffusion_name: files.model, secondary_diffusion_name: '',
      clip_mode: 'single', clip_type: 'qwen_image', encoder_names: [files.clip], vae_mode: 'external', vae_name: files.vae },
  }] };
  return { schemas, snapshot };
}

export { fixture as imageEditFixture, files as imageEditFiles };
