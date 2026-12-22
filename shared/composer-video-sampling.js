const copy = value => JSON.parse(JSON.stringify(value));

export function samplingLoraMatches(profile, row) {
  if (!profile?.loraRequired || !profile.loraPattern) return false;
  const filename = String(row?.name || '').replaceAll('\\', '/').split('/').at(-1);
  try { return new RegExp(profile.loraPattern, 'i').test(filename); } catch { return false; }
}

// A profile owns only its dedicated accelerator. Style LoRAs retain their
// weights, order and phases; opening or polling a saved draft never calls this.
export function samplingProfileLoras(recipe, rows = [], profileId = '') {
  const profiles = recipe?.samplingProfiles || [];
  const profile = profiles.find(item => item.id === profileId);
  const installed = profile?.matchingLoras || [];
  // An unavailable profile cannot supply an installed file. Keep the draft
  // intact until setup is complete instead of inventing a path or losing rows.
  if (profile?.loraRequired && (profile.available === false || !installed.length)) return copy(rows);
  const existing = rows.find(row => samplingLoraMatches(profile, row)
    && installed.includes(row.name));
  const name = existing?.name || installed[0];
  const owned = [...profiles, ...(recipe?.retiredSamplingProfiles || []).map(item => ({ ...item, loraRequired: true }))];
  const loras = rows.filter(row => !owned.some(item => samplingLoraMatches(item, row))).map(copy);
  if (profile?.loraRequired && profile.available !== false && name) {
    loras.unshift({ name, strengthModel:1, strengthClip:0, phase:'both' });
  }
  if (loras.length > 16) throw Object.assign(new Error('Too many LoRAs for this sampling profile.'), {code:'sampling_lora_limit'});
  return loras;
}

// Upgrade the executable draft, never the immutable settings of an old result.
export function upgradeVideoSampling(recipe, draft) {
  const retired = recipe?.retiredSamplingProfiles?.find(item => item.id === draft?.samplingProfileId);
  if (!retired) return draft;
  const profile = recipe.samplingProfiles?.find(item => item.id === retired.replacementId);
  const next = { ...draft, samplingProfileId: retired.replacementId, ...(profile?.fixedSteps ? { steps: profile.steps } : {}) };
  if (profile && profile.available !== false && (!profile.loraRequired || profile.matchingLoras?.length)) {
    next.loras = samplingProfileLoras(recipe, draft.loras, profile.id);
  }
  return next;
}
