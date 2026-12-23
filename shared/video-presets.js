import { appRequest } from './app-request.js';
// Video model presets in the video composer: a person's own H3 checkpoint saved under a name with its sampler, steps and
// LoRAs (backend/model-presets.mjs). They stand first in the model chooser, are used in one choice, and are made there or in the
// "Model files · Advanced" sheet from what is set there. Director video cards choose the same presets.

export const H3_WAYS = ['fasth3-omni', 'minimax-h3'];
export const fileName = value => String(value || '').replaceAll('\\', '/').split('/').at(-1), basename = value => fileName(value).toLowerCase();

// The checkpoint files the two H3 ways list, each once, in the catalog's order.
export function videoPresetFiles(catalog) {
  const seen = new Set(), files = [];
  for (const id of H3_WAYS) for (const name of catalog?.recipes?.find(row => row.id === id)?.models?.primary || []) if (!seen.has(name)) { seen.add(name); files.push(name); }
  return files;
}

export async function fetchVideoPresets(fetcher) {
  return (await appRequest('/api/model-presets?kind=video', { fetcher, fallback: 'Video model presets could not be read.' })).items || [];
}

export async function sendVideoPreset(fetcher, method, path, body) {
  return appRequest('/api/model-presets' + path, { method, body: body || undefined, fetcher, fallback: 'The video model preset could not be saved.' });
}

// The preset the current settings are: same way, same file, same sampler.
export function matchingVideoPreset(presets, draft) {
  // A model is "in use" only when its file, sampler, LoRAs (and steps, where this way lets them change) are all set now.
  const loras = list => (list || []).filter(row => row?.name).map(row => basename(row.name) + '@' + Number(row.strengthModel ?? 1)).sort().join('|');
  return (presets || []).find(row => row.recipes.includes(draft.recipeId) && basename(row.primary) === basename(draft.models?.primary) && (row.sampler || '') === (draft.sampler || '')
    && loras(row.loras) === loras(draft.loras) && (draft.recipeId === 'fasth3-omni' || !Number.isInteger(row.steps) || !Number.isInteger(draft.steps) || row.steps === draft.steps)) || null;
}

// Which way a preset is used in when chosen: the current one when it is made for it, otherwise its first.
export const videoPresetRecipe = (preset, recipeId) => preset.recipes.includes(recipeId) ? recipeId : preset.recipes[0];

// The draft with a preset put in: its file (the rest of the files stay), sampler, steps where the profile lets them change,
// and LoRAs. A starting-picture video goes back to the base sampling profile, whose steps follow the preset.
export function videoPresetDraft(draft, preset, recipe) {
  const next = JSON.parse(JSON.stringify(draft));
  next.models = { ...next.models, primary: preset.primary };
  if (preset.sampler) next.sampler = preset.sampler; else delete next.sampler;
  if (recipe?.id === 'minimax-h3') next.samplingProfileId = 'base';
  const profile = (recipe?.samplingProfiles || []).find(row => row.id === (next.samplingProfileId || 'base'));
  if (!profile?.fixedSteps && Number.isInteger(preset.steps)) next.steps = preset.steps;
  next.loras = (preset.loras || []).map(row => ({ name: row.name, strengthModel: row.strengthModel ?? 1, ...(row.strengthClip !== undefined ? { strengthClip: row.strengthClip } : {}), phase: row.phase || 'both' }));
  return next;
}

