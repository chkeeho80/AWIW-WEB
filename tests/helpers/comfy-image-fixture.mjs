import fs from 'node:fs';

const contract = JSON.parse(fs.readFileSync(new URL('../../resources/awiw-comfy-nodes/contracts/awiw_contracts.json', import.meta.url)));
const dynamic = {
  preset_id: ['manual', 'builtin:krea2', 'builtin:qwen-image-2.1', 'builtin:flux1-dev', 'builtin:flux3-image-klein', 'builtin:qwen-image', 'builtin:anima-base-v1', 'builtin:z-image-base', 'builtin:z-image-turbo'],
  checkpoint_name: ['sd15.safetensors', 'sdxl.safetensors'], diffusion_name: ['krea', 'qwen21', 'flux1', 'flux3', 'qwen', 'anima', 'zbase', 'zturbo'].map(name => `${name}.safetensors`),
  clip_name1: ['krea', 'qwen21', 'flux1', 'flux3', 'qwen', 'anima', 'zbase', 'zturbo'].map(name => `clip-${name}.safetensors`), clip_name2: ['clip-krea.safetensors', 'clip-qwen21.safetensors', 'clip-flux1-second.safetensors'],
  vae_name: [...['krea', 'qwen21', 'flux1', 'flux3', 'qwen', 'anima', 'zbase', 'zturbo'].map(name => `vae-${name}.safetensors`), 'alternate-vae.safetensors'],
  weight_dtype: ['default'], clip_type: ['stable_diffusion', 'krea2', 'qwen_image', 'flux', 'flux3', 'lumina2'], clip_device: ['default'],
  secondary_diffusion_name: ['', 'krea.safetensors'], lora_name: ['__awiw_no_lora_selected__', 'watercolor.safetensors'],
  preset: ['builtin:comfy-default', 'builtin:comfyui-official-sd15', 'builtin:comfyui-official-krea2-turbo', 'builtin:comfyui-official-qwen-image-2.1', 'builtin:comfyui-official-flux1-dev', 'builtin:comfyui-official-flux3-image-klein'],
  sampler_name: ['euler', 'heun', 'er_sde', 'res_multistep'], scheduler: ['normal', 'simple'],
  core_model: ['seedvr2.safetensors'], core_vae: ['seedvr2-vae.safetensors'],
};

// The node-only pack contract is maintained independently of the JS recipe.
// Dynamic filenames/defaults represent an isolated live ComfyUI inventory.
export function imageFixtureSchemas({ legacyCombos = false } = {}) {
  const schemas = Object.fromEntries(contract.features.flatMap(feature => feature.nodes ?? []).filter(node => [
    'ModelStudio', 'LoRAStudio', 'PromptEncoder', 'EmptyLatentStudio', 'SamplerStudio', 'VAEDecodeStudio',
    'ImagePreview', 'GenerationArchive', 'SeedMemory', 'ImageRefiner', 'UpscaleStudio',
  ].some(name => node.id === `Anythingwhatiwant_${name}`)).map(node => {
    const input = {};
    for (const group of ['required', 'optional']) input[group] = Object.fromEntries(Object.entries(node.inputs[group] ?? {}).map(([name, kind]) => {
      const widget = node.inputs.socketless?.includes(name);
      const options = { ...(widget ? { socketless: true } : {}), ...(node.inputs.force_input?.includes(name) ? { forceInput: true } : {}),
        ...(node.inputs.control_after_generate?.includes(name) ? { control_after_generate: true } : {}) };
      if (typeof kind === 'object') {
        const choices = [...(Array.isArray(kind.combo) ? kind.combo : dynamic[name] ?? kind.required_choices ?? ['__unused__'])];
        options.default = choices[0];
        return [name, legacyCombos ? [choices, options] : ['COMBO', { ...options, options: choices }]];
      }
      if (widget) options.default = kind === 'STRING' ? '' : kind === 'BOOLEAN' ? false : 0;
      if (node.id.endsWith('_ImageRefiner') && name === 'targets_json') options.default = '["FACE"]';
      if (node.id.endsWith('_UpscaleStudio') && name === 'tile_size') options.default = 1024;
      return [name, [kind, options]];
    }));
    return [node.id, { input, input_order: { required: Object.keys(input.required), optional: Object.keys(input.optional) },
      output: [...node.outputs.types], output_name: [...node.outputs.names], display_name: node.display_name, output_node: node.output_node }];
  }));
  for (const type of ['Anythingwhatiwant_ImageRefinerFinalize', 'UNETLoader', 'VAELoader', 'ImageScaleBy', 'ImageFromBatch',
    'ImageBatch', 'SeedVR2Preprocess', 'VAEEncodeTiled', 'SeedVR2Conditioning', 'KSampler', 'VAEDecodeTiled', 'SeedVR2PostProcessing']) {
    schemas[type] = { input: { required: {} }, output: [] };
  }
  schemas.ModelSamplingAuraFlow = { input: { required: { model: ['MODEL'], shift: ['FLOAT', { default: 1, min: 0, max: 100 }] } },
    output: ['MODEL'], output_name: ['MODEL'], display_name: 'ModelSamplingAuraFlow' };
  return schemas;
}

export function imageFixtureSnapshot() {
  return {
    profiles: [['krea2', 'krea', 'krea2'], ['qwen-image-2.1', 'qwen21', 'qwen_image'], ['flux1-dev', 'flux1', 'flux'], ['flux3-image-klein', 'flux3', 'flux3'],
      ['qwen-image', 'qwen', 'qwen_image'], ['anima-base-v1', 'anima', 'stable_diffusion'],
      ['z-image-base', 'zbase', 'lumina2'], ['z-image-turbo', 'zturbo', 'lumina2']].map(([id, name, clipType]) => ({
      id: `builtin:${id}`, status: 'ready',
      components: { model: { status: 'ready', resolved: `${name}.safetensors`, candidates: [`${name}.safetensors`] },
        encoders: [{ status: 'ready', resolved: `clip-${name}.safetensors`, candidates: [`clip-${name}.safetensors`] },
          ...(id === 'flux1-dev' ? [{ status: 'ready', resolved: 'clip-flux1-second.safetensors', candidates: ['clip-flux1-second.safetensors'] }] : [])],
        vae: { status: 'ready', resolved: `vae-${name}.safetensors`, candidates: [`vae-${name}.safetensors`] } },
      suggested_settings: { source_kind: 'diffusion', diffusion_name: `${name}.safetensors`, secondary_diffusion_name: '',
        clip_mode: id === 'flux1-dev' ? 'dual' : 'single', clip_type: clipType, encoder_names: [`clip-${name}.safetensors`, ...(id === 'flux1-dev' ? ['clip-flux1-second.safetensors'] : [])], vae_mode: 'external', vae_name: `vae-${name}.safetensors` },
    })),
    assets: { checkpoints: [...dynamic.checkpoint_name], diffusion_models: [...dynamic.diffusion_name],
      text_encoders: [...new Set([...dynamic.clip_name1, ...dynamic.clip_name2])], vae: [...dynamic.vae_name] },
  };
}
