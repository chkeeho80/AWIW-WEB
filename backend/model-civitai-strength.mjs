// The LoRA strength Civitai suggests for one local model: read from the model's own Civitai version.
// Civitai keeps no strength field in what the app stores, so the evidence is the creator's example
// pictures: the weight each one used for this exact version (civitaiResources by version ID, or
// resources/prompt tags naming this file or matching its hash). The middle value is the suggestion.
const STEP = 0.05;
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= -10 && value <= 10;
// LoRA strength matching: LoRA files are never GGUF, so this list is narrower than metadata.mjs on purpose.
const stem = value => String(value || '').replace(/^.*[\\/]/, '').replace(/\.(safetensors|ckpt|pt|pth|bin)$/i, '').trim().toLowerCase();
const weightOf = value => { const number = typeof value === 'string' ? Number(value) : value; return finite(number) ? number : null; };

function usedWeight(meta, { versionId, names, autoV2 }) {
  if (!meta || typeof meta !== 'object') return null;
  for (const resource of Array.isArray(meta.civitaiResources) ? meta.civitaiResources : []) {
    if (resource && Number(resource.modelVersionId) === versionId && String(resource.type || '').toLowerCase() === 'lora') { const weight = weightOf(resource.weight ?? resource.strength); if (weight !== null) return weight; }
  }
  for (const resource of Array.isArray(meta.resources) ? meta.resources : []) {
    if (!resource || String(resource.type || '').toLowerCase() !== 'lora') continue;
    const sameHash = autoV2 && typeof resource.hash === 'string' && resource.hash.toUpperCase() === autoV2;
    if (sameHash || names.has(stem(resource.name))) { const weight = weightOf(resource.weight); if (weight !== null) return weight; }
  }
  const prompt = typeof meta.prompt === 'string' ? meta.prompt : '';
  for (const match of prompt.matchAll(/<lora:([^:>]+):(-?\d+(?:\.\d+)?)(?::[^>]*)?>/gi)) {
    if (names.has(stem(match[1]))) { const weight = weightOf(match[2]); if (weight !== null) return weight; }
  }
  return null;
}

/** { value, samples, source } for a LoRA with Civitai example pictures that show its weight, else null. */
export function civitaiStrength(item) {
  const version = item?.civitai?.version;
  if (!version || !Array.isArray(version.images) || !['matched', 'unavailable'].includes(item.civitai.status)) return null;
  if (item.browseGroup !== 'loras' && item.group !== 'loras' && !/^(lora|locon|dora|lycoris)$/i.test(String(version.type || ''))) return null;
  const digest = item.civitai.algorithm === 'sha256' && typeof item.civitai.digest === 'string' ? item.civitai.digest : '';
  const look = { versionId: Number(version.id), names: new Set([stem(item.file), stem(item.name)].filter(Boolean)), autoV2: digest ? digest.slice(0, 10).toUpperCase() : '' };
  const weights = version.images.map(image => usedWeight(image?.meta, look)).filter(weight => weight !== null).sort((a, b) => a - b);
  if (!weights.length) return null;
  const middle = weights.length % 2 ? weights[(weights.length - 1) / 2] : (weights[weights.length / 2 - 1] + weights[weights.length / 2]) / 2;
  const value = Number((Math.round(middle / STEP) * STEP).toFixed(2));
  return { value: value || 0, samples: weights.length, source: 'civitai-examples' };
}
