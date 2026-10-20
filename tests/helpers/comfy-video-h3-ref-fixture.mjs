import { h3FixtureSchemas, h3FixtureChoices } from './comfy-video-h3-fixture.mjs';

export const refTurboFile = 'H3/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors';
export const refModelFile = 'H3/minimax_h3_ref2va_pruned_int8_convrot.safetensors';
const autogrow = (prefix, type, max) => ['COMFY_AUTOGROW_V3', { template: { input: { required: { reference: [type, {}] } }, prefix, min: 0, max } }];

// Mirrors the native define_schema in comfy_extras/nodes_minimax_h3.py.
// No running model or Comfy process is needed for these compiler tests.
export function h3RefFixtureSchemas({ turboInstalled = true, guideInstalled = true } = {}) {
  const schemas = h3FixtureSchemas();
  schemas.MiniMaxH3ReferenceToVideo = {
    input: { required: { clip: ['CLIP'], prompt: ['STRING', { default: '' }], width: ['INT', { min: 32, max: 16384, default: 1344 }],
      height: ['INT', { min: 32, max: 16384, default: 768 }], length: ['INT', { min: 5, max: 3600, default: 124 }], ref_image_size: [['match', 'max'], { default: 'match' }] },
      optional: { vae: ['VAE'], audio_vae: ['VAE'], ref_images: autogrow('ref_image_', 'IMAGE', 9), ref_videos: autogrow('ref_video_', 'IMAGE', 3),
        ref_video_audios: autogrow('ref_video_audio_', 'AUDIO', 3), ref_audios: autogrow('ref_audio_', 'AUDIO', 3) } },
    output: ['CONDITIONING', 'LATENT'], output_name: ['positive', 'latent'],
  };
  schemas.MiniMaxH3SigmaShift = { input: { required: { model: ['MODEL'], shift_video: ['FLOAT', { min: .01, max: 100 }], shift_audio: ['FLOAT', { min: .01, max: 100 }] } }, output: ['MODEL'] };
  if (guideInstalled) schemas.MiniMaxH3AddGuide = {
    input: { required: { positive: ['CONDITIONING'], latent: ['LATENT'], frame_idx: ['INT', { min: -9999, max: 9999, default: 0 }] },
      optional: { vae: ['VAE'], audio_vae: ['VAE'], image: ['IMAGE'], audio: ['AUDIO'] } },
    output: ['CONDITIONING'], output_name: ['positive'],
  };
  for (const node of ['LoraLoader', 'LoraLoaderModelOnly']) h3FixtureChoices(schemas, node, 'lora_name', ['H3/scene-motion.safetensors',
    'H3/minimax_h3_fl2v_turbo_4step_v0.1_comfyui_bf16.safetensors', ...(turboInstalled ? [refTurboFile] : [])]);
  return schemas;
}

export const h3RefFixtureSettings = overrides => ({ recipeId: 'minimax-h3-ref2va', prompt: '<Picture 1> walks toward the room shown in <Picture 2>. Quiet footsteps.',
  referenceSourceIds: ['character', 'room'], ...overrides });
