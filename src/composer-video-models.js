import { composerHint } from './composer-hints.js';
import { videoDecodingSelection } from './composer-video-decoding.js';

// Catalog defaults are named presets, not proof that a custom file has the
// expected architecture. Filename suggestions never participate in selection.
const MODEL_LISTS = Object.freeze({
  primary: 'primary', secondary: 'secondary', textEncoder: 'textEncoders',
  projection: 'projections', vae: 'vaes', audioVae: 'audioVaes', videoDecoder: 'videoDecoders',
});
const modelCopy = value => Object.fromEntries(Object.keys(MODEL_LISTS).filter(key => key !== 'videoDecoder' || Object.hasOwn(value || {}, key))
  .map(key => [key, typeof value?.[key] === 'string' ? value[key] : '']));
const files = (recipe, key) => Array.isArray(recipe?.models?.[MODEL_LISTS[key]])
  ? recipe.models[MODEL_LISTS[key]].filter(value => typeof value === 'string') : [];
const profileFamily = recipe => recipe?.family ?? ({ wan22: 'wan22', ltx23: 'ltx23', 'minimax-h3': 'h3', 'minimax-h3-ref2va': 'h3', 'fasth3-omni':'h3' }[recipe?.id] || '');

// Every recipe here renders one video. Reference conditioning changes the
// ingredients of that video, independently of Director sequencing.
export function videoComposerCatalog(catalog) {
  return { ...catalog, recipes: [...(catalog?.recipes ?? [])] };
}

export function videoComposerModelRecipes(catalog) {
  const recipes = catalog?.recipes ?? [];
  return recipes.filter(recipe => recipe.id !== 'minimax-h3-ref2va' || !recipes.some(item => item.id === 'minimax-h3'));
}

export function videoComposerInputModes(recipe, catalog) {
  const modes = [...(recipe?.modes ?? ['text'])];
  if (['minimax-h3', 'minimax-h3-ref2va'].includes(recipe?.id)) {
    return ['text', 'image', 'reference'].filter(mode => (catalog?.recipes ?? []).some(item =>
      item.id === (mode === 'reference' ? 'minimax-h3-ref2va' : 'minimax-h3') && item.modes?.includes(mode)));
  }
  return modes;
}

export function videoComposerRecipeForMode(recipe, mode, catalog) {
  const id = ['minimax-h3', 'minimax-h3-ref2va'].includes(recipe?.id)
    ? mode === 'reference' ? 'minimax-h3-ref2va' : 'minimax-h3' : recipe?.id;
  return catalog?.recipes?.find(item => item.id === id && item.modes?.includes(mode));
}

export function videoModelFields(recipe, { generateAudio = false, decodingProfileId = 'standard', referenceVideoSourceIds = [], referenceAudioSourceIds = [] } = {}) {
  const family = profileFamily(recipe);
  const fields = family === 'wan22' ? ['primary', 'secondary', 'textEncoder', 'vae']
    : family === 'ltx23' ? ['primary', 'textEncoder', 'projection', 'vae']
    : family === 'h3' ? ['primary', 'textEncoder', 'vae'] : [];
  if (family === 'h3' && decodingProfileId !== 'standard') fields.push('videoDecoder');
  const referenceAudio = recipe?.id === 'fasth3-omni' && ([referenceVideoSourceIds,referenceAudioSourceIds].some(ids=>Array.isArray(ids)&&ids.length>0));
  return (generateAudio || referenceAudio) && ['ltx23', 'h3'].includes(family) ? [...fields, 'audioVae'] : fields;
}

function inspectSelection(recipe, models, settings) {
  const family = profileFamily(recipe);
  const fields = videoModelFields(recipe, settings);
  const missingFields = fields.filter(key => !models[key] || !files(recipe, key).includes(models[key]));
  const conflictingFields = family === 'wan22' && models.primary && models.primary === models.secondary
    ? ['primary', 'secondary'] : [];
  const audioUnavailable = settings.generateAudio === true &&
    (!['ltx23', 'h3'].includes(family) || recipe?.audioSupport?.available !== true);
  const unavailable = !fields.length || recipe?.available !== true || audioUnavailable || !videoDecodingSelection(recipe, settings).supported;
  return {
    ready: !unavailable && !missingFields.length && !conflictingFields.length,
    status: unavailable ? 'unavailable' : missingFields.length || conflictingFields.length ? 'missing' : 'ready',
    missingFields, conflictingFields,
    reason: audioUnavailable ? composerHint(recipe?.audioSupport) || composerHint({ reasonCode: 'audioUnavailable' })
      : unavailable ? composerHint(recipe) || composerHint({ reasonCode: 'videoUnavailable' }) : '',
  };
}

/** Build a catalog preset and a separate, never overwritten current selection. */
export function videoModelChoices(recipe, settings = {}) {
  const currentModels = modelCopy(settings.models), presetModels = modelCopy(recipe?.defaults?.models);
  const fields = videoModelFields(recipe, settings);
  const matchesPreset = fields.length > 0 && fields.every(key => currentModels[key] === presetModels[key]);
  const preset = { id: 'catalog-default', kind: 'catalog', models: presetModels,
    ...inspectSelection(recipe, presetModels, settings) };
  const current = { id: 'current', kind: 'current', models: currentModels,
    ...inspectSelection(recipe, currentModels, settings) };
  return {
    choices: [preset, current],
    selectedId: matchesPreset ? preset.id : current.id,
    current, matchesPreset,
  };
}

/** Return only model values for an explicit choice; other draft settings stay owned by the composer. */
export function selectVideoModelChoice(recipe, settings, id) {
  const choice = videoModelChoices(recipe, settings).choices.find(item => item.id === id);
  return choice?.ready ? { ...choice.models } : null;
}
