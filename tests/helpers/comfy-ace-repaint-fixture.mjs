import { aceMusicFixtureSchemas, aceMusicFixtureSettings } from './comfy-ace-music-fixture.mjs';
import { ACE_REPAINT_RUNTIME_PROFILE } from '../../backend/comfy-ace-music-workflow.mjs';

export function aceRepaintFixtureSchemas() {
  const schemas = aceMusicFixtureSchemas(), node = (inputs, output, description = '') => ({ input: { required: inputs }, output, description });
  const f = [ 'FLOAT', { min: 0, max: 1000 } ], integer = [ 'INT', { min: 0, max: Number.MAX_SAFE_INTEGER } ];
  schemas.AWIWACEStep15RepaintTextEncode = node({ ...structuredClone(schemas['TextEncodeAceStepAudio1.5'].input.required) }, ['CONDITIONING'], ACE_REPAINT_RUNTIME_PROFILE);
  delete schemas.AWIWACEStep15RepaintTextEncode.input.required.generate_audio_codes;
  schemas.AWIWACEStep15EditBridge = node({ model: ['MODEL'], positive: ['CONDITIONING'], negative: ['CONDITIONING'], source_latents: ['LATENT'], cfg: f,
    extend_right_seconds: f, repaint_start_seconds: f, repaint_end_seconds: f }, ['GUIDER', 'LATENT'], ACE_REPAINT_RUNTIME_PROFILE);
  schemas.AWIWACEStep15SpliceAudio = node({ original_audio: ['AUDIO'], processed_audio: ['AUDIO'], repaint_start_seconds: f,
    repaint_end_seconds: f, crossfade_seconds: f, target_seconds: f }, ['AUDIO'], ACE_REPAINT_RUNTIME_PROFILE);
  schemas.LoadAudio = node({ audio: ['COMBO', { options: ['awiw_music_' + 'a'.repeat(64) + '.flac'] }] }, ['AUDIO']);
  schemas.VAEEncodeAudio = node({ audio: ['AUDIO'], vae: ['VAE'] }, ['LATENT']);
  schemas.RandomNoise = node({ noise_seed: integer }, ['NOISE']);
  schemas.KSamplerSelect = node({ sampler_name: [['euler']] }, ['SAMPLER']);
  schemas.BasicScheduler = node({ model: ['MODEL'], scheduler: [['simple']], steps: integer, denoise: f }, ['SIGMAS']);
  schemas.SamplerCustomAdvanced = node({ noise: ['NOISE'], guider: ['GUIDER'], sampler: ['SAMPLER'], sigmas: ['SIGMAS'], latent_image: ['LATENT'] }, ['LATENT', 'LATENT']);
  return schemas;
}
export const aceRepaintFixtureSettings = () => ({ ...aceMusicFixtureSettings(), maxDuration: 48, taskType: 'repaint',
  sourceAssetId: 'image_original', sourceRevision: 'r'.repeat(64), repaintingStart: 37, repaintingEnd: 48 });
export const aceRepaintFixtureSource = () => ({ id: '11111111-2222-4333-8444-555555555555', assetId: 'image_original', revision: 'r'.repeat(64),
  name: 'Original.flac', duration: 40, mimeType: 'audio/flac', size: 1234, file: 'awiw_music_' + 'a'.repeat(64) + '.flac' });
