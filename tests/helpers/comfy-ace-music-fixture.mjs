import { readFileSync } from 'node:fs';
import { musicFixtureSchemas } from './comfy-music-fixture.mjs';

// Captured native 0.38 object_info contracts on 2026-10-02. Model names are fixtures.
const aceSchemas = JSON.parse(readFileSync(new URL('../fixtures/comfy-ace-music-schemas.json', import.meta.url), 'utf8'));
export function aceMusicFixtureSchemas() {
  const schemas = { ...musicFixtureSchemas(), ...structuredClone(aceSchemas) };
  schemas.CheckpointLoaderSimple.input.required.ckpt_name[0].push('ACE\\ace_step_1.5_turbo_aio.safetensors',
    'acestep_v1.5_turbo.safetensors', 'ace_step_1.0.safetensors', 'ace_step_1.5_xl_turbo.safetensors');
  return schemas;
}
export const aceMusicFixtureSettings = () => ({
  recipeId: 'ace-step-1.5', checkpoint: 'ACE\\ace_step_1.5_turbo_aio.safetensors',
  style: 'English acoustic pop, warm vocal, 90 BPM, piano and guitar',
  lyrics: '[Verse]\nMorning light upon the sea\nA little song for you and me\n\n[Chorus]\nCarry this melody home',
  maxDuration: 20, seed: 42, steps: 8, bpm: 120, keyscale: 'C major', timesignature: '4', language: 'en', format: 'flac', folder: '',
});
