import fs from 'node:fs';
import { videoFixtureSchemas } from './comfy-video-fixture.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/comfy-video-h3-schemas.json', import.meta.url), 'utf8'));
export const h3FixtureModels = {
  primary: 'H3/minimax_h3_fl2va_pruned_int8_convrot.safetensors',
  textEncoder: 'H3/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors',
  vae: 'minimax_h3_video_vae_int8_convrot.safetensors',
  audioVae: 'minimax_h3_audio_vae_fp32.safetensors',
};

export function h3FixtureChoices(schemas, node, input, values) {
  const spec = schemas[node].input.required[input];
  if (Array.isArray(spec[0])) spec[0] = values;
  else spec[1].options = values;
}

export function h3FixtureSchemas({ installed = true } = {}) {
  const schemas = { ...videoFixtureSchemas(), ...structuredClone(fixture.schemas) };
  h3FixtureChoices(schemas, 'UNETLoader', 'unet_name', [
    'wan2.2_i2v_high_noise_14b_fp8_scaled.safetensors', 'wan2.2_i2v_low_noise_14b_fp8_scaled.safetensors',
    'ltx-2.3-22b-dev-fp8.safetensors',
    ...(installed ? [h3FixtureModels.primary, 'H3/minimax_h3_ref2va_pruned_int8_convrot.safetensors', 'H3/minimax_h3_fl2va_fasth3.safetensors'] : []),
  ]);
  h3FixtureChoices(schemas, 'CLIPLoader', 'clip_name', ['umt5_xxl_fp8_e4m3fn_scaled.safetensors', ...(installed ? [h3FixtureModels.textEncoder] : [])]);
  h3FixtureChoices(schemas, 'VAELoader', 'vae_name', [
    'wan_2.1_vae.safetensors', 'LTX23_video_vae_bf16.safetensors', 'LTX23_audio_vae_bf16.safetensors',
    ...(installed ? [h3FixtureModels.vae, h3FixtureModels.audioVae] : []),
  ]);
  h3FixtureChoices(schemas, 'LoadImage', 'image', ['awiw_video_inputs/first.png', 'awiw_video_inputs/last.png']);
  for (const node of ['LoraLoader', 'LoraLoaderModelOnly']) h3FixtureChoices(schemas, node, 'lora_name', ['H3/scene-motion.safetensors']);
  return schemas;
}

export const h3FixtureSettings = (overrides = {}) => ({ recipeId: 'minimax-h3', prompt: 'A paper boat drifts down a quiet stream. Gentle water sounds.', ...overrides });
