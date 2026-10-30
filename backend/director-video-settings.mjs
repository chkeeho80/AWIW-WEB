const copy = value => structuredClone(value);
const fail = (statusCode, message, code = 'director_execution_invalid') => Object.assign(new Error(message), { statusCode, code });

// Shared deterministic profile defaults and frame admission. This never reads
// models, sources, prior shots or local reasoning services.
export function directorVideoSettings(project, recipe) {
  if (project.videoSettings.recipeId && project.videoSettings.recipeId !== project.recipeId)
    throw fail(400, 'The selected profile and saved video settings disagree.');
  const base = { ...copy(recipe.defaults), ...copy(project.videoSettings), recipeId: project.recipeId,
    models: { ...copy(recipe.defaults?.models || {}), ...copy(project.videoSettings.models || {}) },
    output: { ...copy(recipe.defaults?.output || {}), ...copy(project.videoSettings.output || {}) } };
  const random = base.random === true;
  delete base.random; delete base.autoRelease;
  for (const field of ['width', 'height', 'steps', 'cfg', 'seed'])
    if (!Number.isFinite(base[field]) || base[field] < (field === 'seed' ? 0 : 1))
      throw fail(400, `Choose a valid video ${field} before generating the production.`, 'director_settings_incomplete');
  if (!base.models?.primary) throw fail(400, 'Choose the video model files before generating the production.', 'director_settings_incomplete');
  let samplingDefinition = null;
  if (recipe.samplingProfiles?.length) {
    base.samplingProfileId ||= 'base';
    const sampling = recipe.samplingProfiles.find(profile => profile.id === base.samplingProfileId);
    if (!sampling) throw fail(400, 'Choose a sampling profile supported by this video model.', 'director_sampling_profile_invalid');
    if (sampling.available === false) throw fail(409, sampling.reason || 'Install the files and nodes required by the chosen sampling profile.', 'director_sampling_profile_unavailable');
    if (sampling.fixedSteps) base.steps = sampling.steps;
    const matched = sampling.loraRequired ? (base.loras || []).find(lora => new RegExp(sampling.loraPattern, 'i').test(lora.name)) : null;
    samplingDefinition = Object.fromEntries(['id', 'sampler', 'scheduler', 'videoShift', 'audioShift'].filter(key => sampling[key] !== undefined).map(key => [key, copy(sampling[key])]));
    if (sampling.loraRequired) samplingDefinition.requiredLora = matched?.name || sampling.matchingLoras?.[0] || null;
  } else delete base.samplingProfileId;
  const fps = base.fps, grid = recipe.limits?.frames;
  if (!Number.isFinite(fps) || fps <= 0) throw fail(400, 'Choose a positive frame rate.');
  if (!grid || !Number.isFinite(grid.min) || !Number.isFinite(grid.max) || !Number.isSafeInteger(grid.step) || grid.step < 1)
    throw fail(503, 'The video profile does not provide a supported frame grid.');
  const offset = grid.offset || 0;
  const lowest = offset + Math.ceil((grid.min - offset) / grid.step) * grid.step;
  const highest = offset + Math.floor((grid.max - offset) / grid.step) * grid.step;
  if (lowest > highest) throw fail(503, 'The video profile has no supported frame lengths.');
  return { base, random, samplingDefinition, fps, grid, offset, lowest, highest };
}

export function compileDirectorReferencePrompt(prompt, references, selected, enabled, replacements = null, { nativePictureCount = 0 } = {}) {
  if (!Number.isInteger(nativePictureCount) || nativePictureCount < 0 || nativePictureCount > 2)
    throw fail(400, 'Use the exact owned first/last image count.', 'director_reference_not_selected');
  return prompt.replace(/<Reference\s+([^<>]+)>|<Picture\s+(\d+)>/gi, (span, id, ordinal) => {
    if (id) {
      const reference = references.find(reference => reference.id === id);
      if (!reference) throw fail(400, 'The prompt names a reference that is no longer in this project.');
      const resolvedId = replacements?.get(id) || id;
      if (!enabled) return references.find(item => item.id === resolvedId)?.label || reference.label;
      const index = selected.indexOf(resolvedId);
      if (index < 0) throw fail(400, `Select ${reference.label} for this shot before using its reference token.`, 'director_reference_not_selected');
      return `<Picture ${index + 1}>`;
    }
    const count = enabled ? selected.length : nativePictureCount;
    if (Number(ordinal) < 1 || Number(ordinal) > count)
      throw fail(400, 'Each <Picture n> prompt token must correspond to a selected reference image.', 'director_reference_not_selected');
    return `<Picture ${Number(ordinal)}>`;
  });
}
