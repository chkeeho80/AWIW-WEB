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

export const videoPresetWays = presets => (presets || []).filter(row => row.recipes.some(id => H3_WAYS.includes(id)));

// The "My models" part at the top of the sheet: the saved models as plain lines with Use, Edit and Delete, and a
// "New model" button that opens the window where one is made (src/composer-video-preset-editor.js).
export function videoPresetPart({ presets = [], draft, recipe, deleting = '', tr, esc, button }) {
  if (recipe?.family !== 'h3') return '';
  const current = matchingVideoPreset(presets, draft);
  const ways = id => id === 'fasth3-omni' ? tr('presetWayReference') : tr('presetWayStart');
  const rows = presets.map(row => `<li class="cv-preset-row" data-current="${current?.id === row.id}">
      <span class="cv-preset-name"><strong>${esc(row.name)}</strong><small>${esc(fileName(row.primary))}${row.sampler ? ' · ' + esc(row.sampler) : ''}${row.steps ? ' · ' + esc(tr('presetSteps', { steps: row.steps })) : ''}${row.loras?.length ? ' · LoRA ' + row.loras.length : ''} · ${esc(row.recipes.map(ways).join(' + '))}</small></span>
      <span class="cv-preset-actions">${current?.id === row.id ? `<span class="cv-preset-using">${esc(tr('presetInUse'))}</span>` : button('use-video-preset', tr('presetUse'), { value: row.id, text: true })}${button('edit-video-preset', tr('presetEdit'), { value: row.id, text: true, className: 'composer-control-bare' })}${button('delete-video-preset', deleting === row.id ? tr('presetDeleteConfirm') : tr('presetDelete'), { value: row.id, text: true, className: deleting === row.id ? 'cv-preset-delete-armed' : 'composer-control-bare' })}</span>
    </li>`).join('');
  return `<section class="cv-settings-part cv-presets" data-cv-presets>
    <header class="cv-settings-part-heading"><h3>${esc(tr('presetTitle'))}</h3><div>${button('new-video-preset', '＋ ' + tr('presetNew'), { text: true, className: 'cv-preset-new', attributes: 'aria-haspopup="dialog"' })}</div></header>
    <p class="cv-muted cv-small">${esc(tr(rows ? 'presetHelp' : 'presetEmpty'))}</p>
    ${rows ? `<ul class="cv-preset-list">${rows}</ul>` : ''}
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
