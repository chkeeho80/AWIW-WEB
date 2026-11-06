// Dashboard projections reuse the generation owners' readiness verdicts. A
// connection or a downloaded model alone is never presented as ready to run.
export function homeReadinessEnvironment(environments = []) {
  const eligible = environments.filter(row => typeof row?.id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(row.id));
  return eligible.find(row => row.connection === 'connected') || eligible.find(row => row.defaultForNewWork === true) || null;
}

export function homeCatalogReady(catalog) {
  return Array.isArray(catalog?.recipes) && catalog.recipes.some(recipe => recipe.available === true || recipe.ready === true);
}

export function homeVoiceReady(catalog, kind) {
  const entries = kind === 'tts'
    ? [...(Array.isArray(catalog?.ttsModels) ? catalog.ttsModels : Object.values(catalog?.ttsModels || {})), catalog?.tts, catalog?.tts06, catalog?.cosy]
    : [catalog?.stt, catalog?.asr, catalog?.whisper];
  return entries.some(entry => entry?.ready === true);
}

export function homeAppUpdateState(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return 'unknown';
  if (snapshot.available === true && snapshot.release) return 'available';
  if (snapshot.status === 'current') return 'current';
  if (snapshot.status === 'checking') return 'checking';
  if (['error', 'failed'].includes(snapshot.status)) return 'error';
  return 'unknown';
}
