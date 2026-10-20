const h3 = recipe => recipe?.family === 'h3' || ['minimax-h3', 'minimax-h3-ref2va'].includes(recipe?.id);

export function videoDecodingSelection(recipe, settings = {}) {
  const id = settings.decodingProfileId || 'standard';
  const profile = recipe?.decodingProfiles?.find(item => item.id === id);
  const supported = id === 'standard' || h3(recipe) && Boolean(profile);
  return { id, profile, fast: id === 'lightvae-lite-int8', supported,
    missing: id !== 'standard' && (!settings.models?.videoDecoder || !recipe?.models?.videoDecoders?.includes(settings.models.videoDecoder)) };
}

// A deliberate option change may select its installed default. Reopening saved
// work never invokes this function or replaces its exact decoder filename.
export function selectVideoDecodingProfile(recipe, settings, id) {
  if (!h3(recipe) || !recipe?.decodingProfiles?.some(item => item.id === id)) return null;
  const models = { ...settings.models };
  if (id !== 'standard' && !models.videoDecoder) models.videoDecoder = recipe.defaults?.models?.videoDecoder || '';
  return { ...settings, decodingProfileId: id, models };
}
