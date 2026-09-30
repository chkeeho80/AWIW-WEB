import fs from 'node:fs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/comfy-video-schemas.json', import.meta.url), 'utf8'));
export const videoFixtureSchemas = () => structuredClone(fixture);
export const videoFixtureSettings = (recipeId = 'ltx23') => ({ recipeId, prompt: 'A paper boat drifts down a quiet stream.', ...(recipeId === 'wan22-i2v' ? { mode: 'image', sourceId: 'source-1' } : {}) });
