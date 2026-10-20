import { videoModelChoices } from './composer-video-models.js';
import { samplingLoraMatches, samplingProfileLoras } from './composer-video-sampling.js';

const basename = value => String(value || '').replaceAll('\\', '/').split('/').at(-1).toLowerCase();

// These are explicit new-work choices, not mutations of saved/current drafts.
// The live catalog supplies compatibility and installation evidence. Hardware
// limits and useful duration remain the existing length guidance's concern.
export function videoStartConfigurations(catalog, { existingWork = false } = {}) {
  if (existingWork) return [];
  const configurations = [];
  for (const recipe of catalog?.recipes || []) {
    for (const profile of recipe.samplingProfiles || []) {
      if (!profile.loraRequired || profile.available !== true || !Number.isSafeInteger(profile.steps) || profile.steps < 1) continue;
      const installed = profile.matchingLoras?.filter(name => samplingLoraMatches(profile, { name })) || [];
      if (!installed.length) continue;
      const models = { ...recipe.defaults?.models };
      if (profile.supportedModelBasename) {
        const supported = recipe.models?.primary?.find(name => basename(name) === basename(profile.supportedModelBasename));
        if (!supported) continue;
        models.primary = supported;
      }
      const settings = { ...structuredClone(recipe.defaults || {}), recipeId: recipe.id, models,
        mode: recipe.modes?.includes('text') ? 'text' : recipe.modes?.[0], samplingProfileId: profile.id, steps: profile.steps,
        prompt: '', negativePrompt: '', sourceId: '', lastSourceId: '' };
      if (!settings.mode || !videoModelChoices(recipe, settings).current.ready) continue;
      settings.loras = samplingProfileLoras({ ...recipe, samplingProfiles: recipe.samplingProfiles.map(item => item === profile ? { ...item, matchingLoras: installed } : item) }, [], profile.id);
      if (settings.loras.length !== 1) continue;
      configurations.push({ id: recipe.id + '/' + profile.id, recipeId: recipe.id, name: profile.name || profile.id, settings });
    }
  }
  return configurations;
}
