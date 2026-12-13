// Video model presets in the video composer: a person's own H3 checkpoint saved under a name with its sampler, steps and
// LoRAs (backend/video-model-presets.mjs). They are listed with the models, used in one choice, and made in the
// "Model files · Advanced" sheet from what is set there. Director video cards choose the same presets.

const H3_WAYS = ['fasth3-omni', 'minimax-h3'];
const fileName = value => String(value || '').replaceAll('\\', '/').split('/').at(-1), basename = value => fileName(value).toLowerCase();

export async function fetchVideoPresets(fetcher) {
  const response = await fetcher('/api/video-model-presets', { headers: { 'X-AWIW-Request': '1' } });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message || 'Video model presets could not be read.');
  return (await response.json()).items || [];
}

export async function sendVideoPreset(fetcher, method, path, body) {
  const response = await fetcher('/api/video-model-presets' + path, { method, headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw new Error(value?.error?.message || 'The video model preset could not be saved.');
  return value;
}

// The preset the current settings are: same way, same file, same sampler.
export function matchingVideoPreset(presets, draft) {
  return (presets || []).find(row => row.recipes.includes(draft.recipeId) && basename(row.primary) === basename(draft.models?.primary) && (row.sampler || '') === (draft.sampler || '')) || null;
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

// What is saved from the current settings.
export function videoPresetFromDraft(draft, { name, recipes }) {
  // The steps are kept even where this way fixes them (FastH3: 8): the other way (MiniMax H3) then runs the checkpoint at them too.
  return { name, recipes, primary: draft.models?.primary || '', sampler: draft.sampler || '', steps: Number.isInteger(draft.steps) ? draft.steps : null,
    loras: (draft.loras || []).filter(row => row?.name).slice(0, 15).map(row => ({ name: row.name, strengthModel: row.strengthModel ?? 1, ...(row.strengthClip !== undefined ? { strengthClip: row.strengthClip } : {}), ...(row.phase && row.phase !== 'both' ? { phase: row.phase } : {}) })) };
}

export const videoPresetWays = presets => (presets || []).filter(row => row.recipes.some(id => H3_WAYS.includes(id)));

// The "My models" part at the top of the sheet: the saved models as plain lines, and one line to keep what is set now.
export function videoPresetPart({ presets = [], draft, recipe, deleting = '', saving = false, tr, esc, button }) {
  if (recipe?.family !== 'h3') return '';
  const current = matchingVideoPreset(presets, draft);
  const ways = id => id === 'fasth3-omni' ? tr('presetWayReference') : tr('presetWayStart');
  const rows = presets.map(row => `<li class="cv-preset-row" data-current="${current?.id === row.id}">
      <span class="cv-preset-name"><strong>${esc(row.name)}</strong><small>${esc(fileName(row.primary))}${row.sampler ? ' · ' + esc(row.sampler) : ''}${row.steps ? ' · ' + esc(tr('presetSteps', { steps: row.steps })) : ''}${row.loras?.length ? ' · LoRA ' + row.loras.length : ''} · ${esc(row.recipes.map(ways).join(' + '))}</small></span>
      <span class="cv-preset-actions">${current?.id === row.id ? `<span class="cv-preset-using">${esc(tr('presetInUse'))}</span>` : button('use-video-preset', tr('presetUse'), { value: row.id, text: true })}${button('delete-video-preset', deleting === row.id ? tr('presetDeleteConfirm') : tr('presetDelete'), { value: row.id, text: true, className: deleting === row.id ? 'cv-preset-delete-armed' : 'composer-control-bare' })}</span>
    </li>`).join('');
  const here = recipe.id;
  return `<section class="cv-settings-part cv-presets" data-cv-presets>
    <header class="cv-settings-part-heading"><h3>${esc(tr('presetTitle'))}</h3></header>
    <p class="cv-muted cv-small">${esc(tr('presetHelp'))}</p>
    ${rows ? `<ul class="cv-preset-list">${rows}</ul>` : ''}
    ${current ? '' : `<div class="cv-preset-save">
      <label class="field"><span>${esc(tr('presetName'))}</span><input data-cv-preset-name maxlength="60" placeholder="${esc(tr('presetNamePlaceholder'))}"></label>
      <div class="cv-preset-ways" role="group" aria-label="${esc(tr('presetWays'))}">
        ${H3_WAYS.map(id => `<label class="cv-check"><input type="checkbox" data-cv-preset-way="${id}"${id === here ? ' checked' : ''}><span>${esc(ways(id))}</span></label>`).join('')}
      </div>
      ${button('save-video-preset', saving ? tr('presetSaving') : tr('presetSave'), { text: true, primary: true })}
    </div>`}
  </section>`;
}

// A sampler other than the profile's own, for a checkpoint that wants it (H3 Eros Max: lcm).
export function videoSamplerControl({ draft, recipe, catalog, tr, esc }) {
  if (recipe?.family !== 'h3') return '';
  const profile = (recipe.samplingProfiles || []).find(row => row.id === (draft.samplingProfileId || 'base')) || recipe.samplingProfiles?.[0];
  const list = catalog?.options?.samplers || [], chosen = draft.sampler || '';
  return `<label class="field cv-sampler-field"><span>${esc(tr('samplerName'))}</span><select data-cv-field="sampler">
    <option value=""${chosen ? '' : ' selected'}>${esc(tr('samplerProfile', { sampler: profile?.sampler || 'euler' }))}</option>
    ${[...new Set([...(chosen && !list.includes(chosen) ? [chosen] : []), ...list])].map(name => `<option value="${esc(name)}"${name === chosen ? ' selected' : ''}>${esc(name)}</option>`).join('')}
  </select></label>`;
}
