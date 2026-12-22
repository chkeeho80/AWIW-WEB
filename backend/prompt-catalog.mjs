import { readFile } from 'node:fs/promises';
import { MATERIAL_CATALOG } from '../shared/prompts-materials.js';

// The style, colour and material lists the image composer and the AI read.
// Styles and colours are shipped files; the other materials live in code.
export function createPromptCatalogService() {
  let catalog;
  const load = () => catalog ||= Promise.all(['styles', 'colors'].map(kind => readFile(new URL(`../public/prompts/${kind}.json`, import.meta.url), 'utf8').then(JSON.parse)))
    .then(([styles, colors]) => ({ styles, colors, ...MATERIAL_CATALOG }))
    .catch(error => { catalog = undefined; throw error; });
  return {
    async handle({ method, path }) {
      if (path !== '/api/prompts/catalog' || method !== 'GET') return null;
      return { data: await load() };
    },
  };
}
