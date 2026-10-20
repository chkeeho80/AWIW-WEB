const RECIPES = ['yue2', 'ace-step-1.5'];
const ENGINE_FIELDS = ['checkpoint', 'maxDuration', 'steps', 'planning', 'format', 'bpm', 'keyscale', 'timesignature', 'language', 'taskType', 'sourceAssetId', 'sourceRevision', 'repaintingStart', 'repaintingEnd'];
export const musicRecipeId = value => RECIPES.includes(value) ? value : 'yue2';
export const musicRecipeName = value => musicRecipeId(value) === 'ace-step-1.5' ? 'ACE-Step 1.5' : 'YuE 2';

export function restoreMusicDraft(value) {
  const recipeId = musicRecipeId(value?.recipeId);
  const draft = {recipeId, checkpoint:'', style:'', lyrics:'', maxDuration:120, seed:0, steps:recipeId === 'ace-step-1.5' ? 8 : 32, planning:'full', format:'flac', folder:'', bpm:120, keyscale:'C major', timesignature:'4', language:'en', taskType:'text2music', sourceAssetId:'', sourceRevision:'', repaintingStart:0, repaintingEnd:0};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return draft;
  for (const [key, max] of Object.entries({checkpoint:1400, style:10000, lyrics:50000, folder:180, keyscale:80, timesignature:8, language:16})) if (typeof value[key] === 'string') draft[key] = value[key].slice(0, max);
  for (const key of ['maxDuration','seed','steps','bpm']) if (Number.isFinite(value[key]) && (key === 'seed' ? Number.isSafeInteger(value[key]) && value[key] >= 0 : value[key] > 0)) draft[key] = value[key];
  if (['full','melody','off'].includes(value.planning)) draft.planning = value.planning;
  if (['flac','wav','mp3'].includes(value.format)) draft.format = value.format;
  if (value.taskType === 'repaint') draft.taskType = 'repaint';
  for (const key of ['sourceAssetId','sourceRevision']) if (typeof value[key] === 'string') draft[key] = value[key].slice(0,200);
  for (const key of ['repaintingStart','repaintingEnd']) if (Number.isFinite(value[key]) && value[key] >= 0) draft[key] = value[key];
  return draft;
}

// Old catalog snapshots expose only YuE2 at the root. Keep their drafts usable.
export function musicRecipeCatalogs(catalog) {
  if (!catalog) return [];
  return Array.isArray(catalog.recipes) && catalog.recipes.length ? catalog.recipes.filter(recipe => RECIPES.includes(recipe?.id)) : [{...catalog, id:'yue2', name:'YuE 2'}];
}

export function musicEngineSnapshot(draft, durationAuto) {
  return {...Object.fromEntries(ENGINE_FIELDS.map(key => [key,draft[key]])), durationAuto};
}

export function restoreMusicEngineDrafts(value, draft, durationAuto) {
  const restored = {};
  for (const recipeId of RECIPES) if (value?.[recipeId] && typeof value[recipeId] === 'object' && !Array.isArray(value[recipeId])) {
    const source = value[recipeId];
    restored[recipeId] = musicEngineSnapshot(restoreMusicDraft({...source,recipeId}), source.durationAuto === true);
  }
  restored[draft.recipeId] = musicEngineSnapshot(draft,durationAuto);
  return restored;
}

export function changeMusicEngine(draft, durationAuto, engineDrafts, recipeId, recipe, language = 'en') {
  engineDrafts[draft.recipeId] = musicEngineSnapshot(draft,durationAuto);
  const saved = engineDrafts[recipeId];
  const singingLanguage = language === 'mixed' ? 'unknown' : language;
  const initial = restoreMusicDraft({...recipe?.defaults, recipeId, ...(recipeId === 'ace-step-1.5' && ['ko','en','unknown'].includes(singingLanguage) ? {language:singingLanguage} : {})});
  const selected = saved || musicEngineSnapshot(initial,durationAuto);
  const {durationAuto:nextAuto,...settings} = selected;
  return {draft:{...draft,...settings,recipeId}, durationAuto:nextAuto};
}

export function musicGenerationSettings(draft) {
  const shared = ['recipeId','checkpoint','style','lyrics','maxDuration','seed','steps','format','folder'];
  const fields = draft.recipeId === 'ace-step-1.5' ? [...shared,'bpm','keyscale','timesignature','language',...(draft.taskType === 'repaint' ? ['taskType','sourceAssetId','sourceRevision','repaintingStart','repaintingEnd'] : [])] : [...shared,'planning'];
  return Object.fromEntries(fields.map(key => [key,draft[key]]));
}
