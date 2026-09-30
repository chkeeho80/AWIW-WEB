import { readFileSync } from 'node:fs';

// Captured from native /object_info on 2026-09-28. Only schema fields are kept;
// checkpoint names are replaced with fixtures, with no model files required.
const schemas = JSON.parse(readFileSync(new URL('../fixtures/comfy-music-schemas.json', import.meta.url), 'utf8'));
export const musicFixtureSchemas = () => structuredClone(schemas);
export const musicFixtureSettings = () => ({
  checkpoint: 'YuE2\\yue2_3b_int8_convrot.safetensors',
  style: 'English acoustic pop, warm vocal, 90 BPM, piano and guitar',
  lyrics: '[Verse]\nMorning light upon the sea\nA little song for you and me\n\n[Chorus]\nCarry this melody home',
  maxDuration: 20, seed: 42, steps: 32, planning: 'full', format: 'flac', folder: '',
});
