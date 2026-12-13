// The window that makes or changes one of the person's own video models (Create › Video › Model files › My models):
// a name, which H3 ways it is used for, the checkpoint file, the sampler, the steps and its LoRAs, all chosen here.
// It stands on its own above the settings sheet and does not read or change what the sheet is set to.

const WAYS = ['fasth3-omni', 'minimax-h3'];
const fileName = value => String(value || '').replaceAll('\\', '/').split('/').at(-1);

// The checkpoint files the two H3 ways list, each once, in the catalog's order.
export function videoPresetFiles(catalog) {
  const seen = new Set(), files = [];
  for (const id of WAYS) for (const name of catalog?.recipes?.find(row => row.id === id)?.models?.primary || []) if (!seen.has(name)) { seen.add(name); files.push(name); }
  return files;
}

/**
 * @param {{preset?:object|null, draft?:object, catalog:object, tr:(key:string,values?:object)=>string, esc:(value:unknown)=>string,
 *   save:(body:object, id:string)=>Promise<unknown>, toast?:(text:string,options?:object)=>void}} options
 */
export function openVideoPresetEditor({ preset = null, draft = {}, catalog, tr, esc, save, toast = () => {} }) {
  document.querySelector('.cv-preset-editor')?.remove();
  const files = videoPresetFiles(catalog), samplers = catalog?.options?.samplers || [], loraFiles = catalog?.options?.loras || [];
  // A new model starts from the way and file in use now when that is H3, otherwise from the first file listed.
  const start = preset ? structuredClone(preset) : {
    name: '', recipes: WAYS.includes(draft.recipeId) ? [draft.recipeId] : [...WAYS],
    primary: files.includes(draft.models?.primary) ? draft.models.primary : files[0] || '', sampler: '', steps: 8, loras: [],
  };
  const loras = (start.loras || []).map(row => ({ name: row.name, strengthModel: row.strengthModel ?? 1 }));
  const option = (value, label, chosen) => `<option value="${esc(value)}"${value === chosen ? ' selected' : ''}>${esc(label)}</option>`;
  const dialog = document.createElement('dialog');
  dialog.className = 'cv-preset-editor';
  dialog.setAttribute('aria-labelledby', 'cv-preset-editor-title');
  const loraRows = () => loras.map((row, index) => `<li class="cv-pe-lora">
      <select data-pe-lora-name="${index}" aria-label="${esc(tr('presetLoraFile'))}">${[...new Set([row.name, ...loraFiles])].filter(Boolean).map(name => option(name, fileName(name), row.name)).join('')}</select>
      <label class="cv-pe-weight"><span>${esc(tr('presetLoraWeight'))}</span><input type="number" data-pe-lora-weight="${index}" min="-10" max="10" step="0.05" value="${esc(row.strengthModel)}"></label>
      <button type="button" class="cv-pe-remove" data-pe-lora-remove="${index}" aria-label="${esc(tr('presetLoraRemove'))}" title="${esc(tr('presetLoraRemove'))}">×</button>
    </li>`).join('');
  dialog.innerHTML = `<form method="dialog" class="cv-pe-form" novalidate>
      <header class="cv-pe-head"><h2 id="cv-preset-editor-title">${esc(tr(preset ? 'presetEditorEdit' : 'presetEditorNew'))}</h2><p>${esc(tr('presetEditorHelp'))}</p></header>
      <label class="cv-pe-field"><span>${esc(tr('presetNameLabel'))}</span><input data-pe-name maxlength="60" placeholder="${esc(tr('presetNamePlaceholder'))}" value="${esc(start.name)}"></label>
      <div class="cv-pe-field"><span>${esc(tr('presetWays'))}</span><div class="cv-pe-ways">${WAYS.map(id => `<label class="cv-pe-way"><input type="checkbox" data-pe-way="${id}"${start.recipes.includes(id) ? ' checked' : ''}><span><strong>${esc(tr(id === 'fasth3-omni' ? 'presetWayReference' : 'presetWayStart'))}</strong><small>${esc(tr(id === 'fasth3-omni' ? 'presetWayReferenceHelp' : 'presetWayStartHelp'))}</small></span></label>`).join('')}</div></div>
      <label class="cv-pe-field"><span>${esc(tr('presetFile'))}</span><select data-pe-file>${[...new Set([start.primary, ...files])].filter(Boolean).map(name => option(name, name, start.primary)).join('')}</select></label>
      <div class="cv-pe-pair">
        <label class="cv-pe-field"><span>${esc(tr('samplerName'))}</span><select data-pe-sampler>${option('', tr('presetSamplerDefault'), start.sampler || '')}${[...new Set([start.sampler, ...samplers])].filter(Boolean).map(name => option(name, name, start.sampler || '')).join('')}</select></label>
        <label class="cv-pe-field"><span>${esc(tr('presetStepsLabel'))}</span><input type="number" data-pe-steps min="2" max="60" step="1" placeholder="${esc(tr('presetStepsDefault'))}" value="${Number.isInteger(start.steps) ? start.steps : ''}"></label>
      </div>
      <p class="cv-pe-note">${esc(tr('presetStepsHint'))}</p>
      <div class="cv-pe-field"><span>LoRA</span><ul class="cv-pe-loras" data-pe-loras>${loraRows()}</ul>
        <button type="button" class="cv-pe-add" data-pe-lora-add${loraFiles.length ? '' : ' disabled'}>＋ ${esc(tr('presetLoraAdd'))}</button>
        <p class="cv-pe-note">${esc(tr(loraFiles.length ? 'presetLoraHint' : 'presetLoraNone'))}</p></div>
      <footer class="cv-pe-foot"><button type="button" class="cv-pe-cancel" data-pe-cancel>${esc(tr('presetCancel'))}</button><button type="submit" class="cv-pe-save" data-pe-save>${esc(tr(preset ? 'presetSaveChanges' : 'presetCreate'))}</button></footer>
    </form>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector);
  const paintLoras = () => { $('[data-pe-loras]').innerHTML = loraRows(); };
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.addEventListener('input', event => {
    const target = event.target;
    if (target.dataset.peLoraName !== undefined) loras[Number(target.dataset.peLoraName)].name = target.value;
    if (target.dataset.peLoraWeight !== undefined && Number.isFinite(target.valueAsNumber)) loras[Number(target.dataset.peLoraWeight)].strengthModel = target.valueAsNumber;
  });
  dialog.addEventListener('change', event => { if (event.target.dataset.peLoraName !== undefined) loras[Number(event.target.dataset.peLoraName)].name = event.target.value; });
  dialog.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.matches('[data-pe-cancel]')) close();
    else if (target.matches('[data-pe-lora-add]') && loras.length < 15 && loraFiles.length) { loras.push({ name: loraFiles[0], strengthModel: 1 }); paintLoras(); }
    else if (target.dataset.peLoraRemove !== undefined) { loras.splice(Number(target.dataset.peLoraRemove), 1); paintLoras(); }
  });
  // A click on the dimmed area around it closes it, as Cancel does (only a press that also began there).
  let pressedOutside = false;
  const outside = event => { if (event.target !== dialog) return false; const box = dialog.getBoundingClientRect(); return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom; };
  dialog.addEventListener('pointerdown', event => { pressedOutside = outside(event); });
  dialog.addEventListener('click', event => { if (pressedOutside && outside(event)) close(); pressedOutside = false; });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  $('form').addEventListener('submit', async event => {
    event.preventDefault();
    const name = $('[data-pe-name]').value.trim(), recipes = WAYS.filter(id => $(`[data-pe-way="${id}"]`).checked), steps = $('[data-pe-steps]').valueAsNumber;
    if (!name) { toast(tr('presetNameNeeded'), { kind: 'error' }); $('[data-pe-name]').focus(); return; }
    if (!recipes.length) { toast(tr('presetWayNeeded'), { kind: 'error' }); return; }
    if (!$('[data-pe-file]').value) { toast(tr('presetFileNeeded'), { kind: 'error' }); return; }
    const body = { name, recipes, primary: $('[data-pe-file]').value, sampler: $('[data-pe-sampler]').value, steps: Number.isInteger(steps) ? steps : null,
      loras: loras.filter(row => row.name).map(row => ({ name: row.name, strengthModel: row.strengthModel })) };
    const button = $('[data-pe-save]'); button.disabled = true; button.textContent = tr('presetSaving');
    try { await save(body, preset?.id || ''); close(); }
    catch (error) { toast(error.message, { kind: 'error' }); button.disabled = false; button.textContent = tr(preset ? 'presetSaveChanges' : 'presetCreate'); }
  });
  dialog.showModal();
  $('[data-pe-name]').focus();
  return dialog;
}
