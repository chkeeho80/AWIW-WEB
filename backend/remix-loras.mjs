import { presentationFromAsset } from '../shared/composer-lora-assets.js';
import { normalizeBase } from './metadata-sources.mjs';
import { civitaiStrength } from './model-civitai-strength.mjs';

// The LoRAs on this PC a remix may be drawn with. The AI chooses by what their makers say of them; how strong each is comes from
// the maker's example pictures, and several together are held back so that they do not tear the picture apart.
const PAGE = 120, ABOUT = 240, USUAL = .8, TOGETHER = 1.8, MOST = 5;
/** The family a LoRA's maker names, as the list of models calls it; of some only the same size or version fits. */
const familyOf = base => /\b4B\b/i.test(base) ? 'FLUX.2 4B' : /MOSS/i.test(base) ? 'MOSS Image' : /qwen.*2\.?1/i.test(base) ? 'Qwen Image 2.1' : /^SD 1/i.test(base) ? 'SD 1.x' : normalizeBase(base);
const KIN = { Illustrious: ['Illustrious', 'NoobAI'], NoobAI: ['NoobAI', 'Illustrious'] }, OWN = { 'qwen-image-2.1': 'Qwen Image 2.1' };
const plain = text => String(text || '').replace(/<[^>]+>/g, ' ').replace(/&#?\w+;/g, ' ').replace(/https?:\S+/g, ' ').replace(/\s+/g, ' ').trim();
/** Civitai's levels as bits: 1 PG, 2 PG-13, 4 R; what is above goes to no AI that turns it away. */
function mild({ nsfw, contentRating, nsfwLevel }) {
  const level = contentRating?.level ?? nsfwLevel;
  return !nsfw && (typeof level === 'number' ? level < 8 : ['PG', 'PG13', 'R'].includes(level));
}

export function createRemixLoras({ listModels, comfyRequest }) {
  /** Those that fit the model that draws and that Civitai tells something about. */
  async function shelf({ family, recipe }) {
    const own = OWN[recipe] || family, fits = KIN[own] || [own], items = [];
    for (let offset = 0; ;) {
      const page = await listModels({ group: 'loras', offset, limit: PAGE });
      items.push(...page.items); offset += page.items.length;
      if (!page.items.length || offset >= page.total) break;
    }
    return items.flatMap(item => {
      const version = item.civitai?.version;
      if (item.availability !== 'available' || !version?.modelName || !fits.includes(familyOf(version.baseModel || '')) || !mild(version)) return [];
      const { previewUrl, triggerWords } = presentationFromAsset(item);
      return [{ id: item.id, fileRevision: item.fileRevision, name: version.modelName, about: plain(version.description).slice(0, ABOUT), words: (triggerWords[0] || '').slice(0, 200), strength: civitaiStrength(item)?.value || USUAL,
        modelId: Number(version.modelId) || null, versionId: Number(version.id) || null, picture: previewUrl }];
    });
  }

  /** What ComfyUI needs to draw with the chosen ones. A file it cannot use now is left out. */
  async function ready(environmentId, chosen) {
    const found = (await Promise.all(chosen.slice(0, MOST).map(async lora => {
      try { return { ...lora, file: (await comfyRequest('POST', `/api/comfy/environments/${encodeURIComponent(environmentId)}/lora-transfer`, { modelId: lora.id, fileRevision: lora.fileRevision })).lora.name }; } catch { return null; }
    }))).filter(Boolean);
    const all = found.reduce((sum, lora) => sum + Math.abs(lora.strength), 0), held = Math.min(1, TOGETHER / (all || 1));
    return found.map(lora => ({ ...lora, strength: Number((lora.strength * held).toFixed(2)) }));
  }
  return { shelf, ready };
}
