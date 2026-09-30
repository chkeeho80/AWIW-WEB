import { t } from './i18n.js';
import './locales/prompts.js';
import { createPromptAi } from './prompt-ai.js';
import { createPromptReferences } from './prompt-reference.js';
import { detachDraftReference, SUBJECT_REPLACEMENT_LIMIT } from './prompts-core.js';
import { MATERIAL_CATEGORIES, MATERIAL_CATALOG, RANDOM_HISTORY_LIMIT, materialIllustration, materialIdentity, normalizeRandomizer, randomMaterials } from './prompts-materials.js';
import { createDraft, draftOutput, composeDraftOutput, draftAiInput, draftNeedsRemix, draftSourceSignature, openReferenceDraft, addDraftMaterial, updateDraftMaterial, toggleDraftMaterial, removeDraftMaterial, finalizeDraft, finalIsStale, reconcileEnabledPrompt, renderPrompt, rebuildPrompt, insertMaterial, replaceDraftChannel, draftHasContent, openImportedDraft, activateRetainedDraft, switchFormat, weightText, uid } from './prompts-core.js';
const tr = (key, values) => t(`prompts.${key}`, values);
const recoveryKey = 'awiw.prompts.recovery.v1', archiveKey = 'awiw.prompts.conflict-copy.v1', migrationKey = 'awiw.prompts.migrated.v1';
const readStored = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const writeStored = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const exportDocument = state => ({ format: 'awiw-prompts', schema_version: 1, exported_at: new Date().toISOString(), state });

export function createPrompts({ icon, escapeHtml, toast, navigate, openSource, openComfyPrompt, openImagePrompt }) {
  const e = value => escapeHtml(String(value ?? ''));
  const ui = { leaf: 'prompt', material: 'styles', query: '', group: 'all', format: 'all', favorites: false, limit: 48, target: 'positive', position: 'end', strength: 'blend', board: '', selected: new Set(), undo: [], redo: [], editor: null, confirm: null, preview: null, randomHistory: false, randomFavorites: false, unitChannel: 'positive', unitLimit: 80, editView: 'text', composeView: 'edit', materialsOpen: null };
  let collection = { draft: createDraft(), retainedDrafts: [], library: [], saved: [], boards: [], favorites: [], randomizer:normalizeRandomizer() }, catalog = { styles: [], colors: [], ...MATERIAL_CATALOG };
  let root, listeners, loading = true, initialized = false, bootPromise, revision = 0, dirty = false, savePromise, timer, saveError = '', conflicted = false, recovery = null, pendingAssets = [], sendingToComfy = false;
  const references = createPromptReferences({ getReference:()=>collection.draft.reference, applyReference:value=>{
    if(value===null){mutateDraft(()=>detachDraftReference(collection.draft));return true;}
    try {
      const next=openReferenceDraft(collection,value);
      if(next!==collection){collection=next;ui.undo=[];ui.redo=[];ui.selected.clear();changed();}
      ui.composeView='edit';ui.editView='text';ui.leaf='prompt';refresh();return true;
    } catch(error){toast(error.code==='draft_limit'?tr('draftLimit'):error.message);return false;}
  }, toast });
  const promptAi = createPromptAi({ getDraft: () => ({ ...draftAiInput(collection.draft), subjectReplacement: collection.draft.subjectReplacement || '', negative: '' }), setSubjectReplacement, openCandidate: value => { ui.composeView = 'edit'; ui.editView = 'text'; return openHandoff(value); }, applyRefinement: (value,context) => {
    if(context?.input?.sourceSignature&&context.input.sourceSignature!==draftSourceSignature(collection.draft))throw new Error(tr('remixSourceChanged'));
    mutateDraft(()=>{finalizeDraft(collection.draft,{text:value.positive,authoring_format:value.authoring_format||collection.draft.authoring_format});ui.composeView='output';});return true;
  }, toast });
  async function api(route, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(`/api/prompts/${route}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error?.message || data.message || response.statusText), { status: response.status });
    return data;
  }
  function backup() { writeStored(recoveryKey, { revision, dirty, state: collection, updated_at: new Date().toISOString() }); }
  function status() { return conflicted ? tr('conflict') : saveError ? tr('failed', { error: saveError }) : dirty || savePromise ? tr('saving') : tr('local'); }
  function updateStatus() { root?.querySelectorAll('[data-p-status]').forEach(node => { node.textContent = status(); }); }
  function changed() { dirty = true; backup(); clearTimeout(timer); timer = setTimeout(() => void flush(), 550); updateStatus(); }
  async function flush() {
    clearTimeout(timer);
    if (!initialized || conflicted) return false;
    if (savePromise) return savePromise;
    if (!dirty) return true;
    savePromise = (async () => {
      try {
        while (dirty) {
          const state = structuredClone(collection), sendingRevision = revision; dirty = false;
          try { const result = await api('state', { revision: sendingRevision, state }, 'PUT'); revision = result.revision; saveError = ''; }
          catch (error) { dirty = true; saveError = error.message; conflicted = error.status === 409; backup(); refresh(); return false; }
          backup();
        }
        return true;
      } finally { savePromise = null; updateStatus(); }
    })();
    return savePromise;
  }
  async function boot() {
    if (bootPromise) return bootPromise;
    bootPromise = (async () => {
      loading = true; saveError = '';
      try {
        const [stored, resources] = await Promise.all([api('state'), api('catalog')]);
        catalog = {...MATERIAL_CATALOG,...resources}; collection = stored.state; revision = stored.revision;
        recovery = readStored(archiveKey);
        const kept = readStored(recoveryKey);
        if (kept?.dirty && kept.state) {
          if (kept.revision === revision) { collection = kept.state; dirty = true; }
          else { recovery = kept; writeStored(archiveKey, kept); }
        }
        if (!readStored(migrationKey)) {
          const prefix = 'awiw.prototype.v2.prompt.', draft = readStored(prefix + 'draft') || readStored('awiw.prototype.prompt');
          const old = { draft: draft || {}, boards: readStored(prefix + 'boards') || [], library: readStored(prefix + 'library') || [], saved: readStored(prefix + 'saved') || [] };
          if (draft || old.boards.length || old.library.length || old.saved.length) {
            if (dirty) { initialized = true; if (!(await flush())) throw new Error(saveError); }
            const imported = await api('import', { document: { format: 'awiw-browser-prompts-v2', state: old }, token: 'browser-v2-' + await digest(JSON.stringify(old)) });
            collection = imported.state; revision = imported.revision;
          }
          writeStored(migrationKey, true); // Old prototype keys remain untouched.
        }
        collection.retainedDrafts ||= [];
        collection.randomizer ||= normalizeRandomizer();
        initialized = true; loading = false; backup();
        for (const value of pendingAssets.splice(0)) openHandoff(value);
        refresh(); if (dirty) void flush();
      } catch (error) { loading = false; saveError = error.message; refresh(); }
      finally { bootPromise = null; }
    })();
    return bootPromise;
  }
  async function digest(value) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, '0')).join(''); }
  function current() { return collection.draft.variants[collection.draft.authoring_format]; }
  function history() { ui.undo.push(structuredClone(collection.draft)); if (ui.undo.length > 60) ui.undo.shift(); ui.redo = []; }
  function syncHistoryButtons() { for(const key of ['undo','redo']){const control=root?.querySelector(`[data-p-action="${key}"]`);if(control)control.disabled=!ui[key].length;} }
  function setSubjectReplacement(value) {
    const next=String(value ?? '').slice(0,SUBJECT_REPLACEMENT_LIMIT);
    if(next===(collection.draft.subjectReplacement || ''))return;
    history();collection.draft.subjectReplacement=next;changed();syncHistoryButtons();
    const field=root?.querySelector('[data-p-subject-replacement]');
    if(field && field.value!==next)field.value=next;
    const clear=root?.querySelector('[data-p-action="clear-subject-replacement"]');if(clear)clear.disabled=!next;
    for(const control of root?.querySelectorAll('[data-p-action="finalize"]') || [])control.textContent=tr(draftNeedsRemix(collection.draft)?(ui.composeView==='output' && collection.draft.final?'remixAgain':'remixWithAi'):(ui.composeView==='output' && collection.draft.final?'updateFinal':'useAsFinal'));
    promptAi.syncDraft({subjectChanged:true});
  }
  function syncSendButtons() {
    root?.querySelectorAll('[data-p-action="send-final"], [data-p-action="saved-send"]').forEach(control => {
      const item = control.dataset.pAction === 'saved-send' ? find('saved', control.dataset.pValue) : collection.draft;
      control.disabled = sendingToComfy || !item?.final?.text?.trim();
    });
  }
  async function sendFinalToComfy(item, destination = openComfyPrompt) {
    if (sendingToComfy || typeof destination !== 'function' || typeof item?.final?.text !== 'string' || !item.final.text.trim()) return;
    const payload = { text: item.final.text, negativePrompt: draftOutput(item).negative, name: item.title || tr('untitled') }, sourceRoot = root, sourceLeaf = ui.leaf;
    sendingToComfy = true; syncSendButtons();
    try {
      backup();
      if (!(await flush()) || root !== sourceRoot || ui.leaf !== sourceLeaf) return;
      await destination(payload);
    } finally { sendingToComfy = false; syncSendButtons(); }
  }
  function mutateDraft(fn) { history(); fn(); ui.selected.clear(); changed(); refresh(); }
  function refresh() {
    if (!root?.isConnected) return;
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active?.dataset.focus, selection = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
    const scrolls = [...root.querySelectorAll('[data-p-scroll]')].map(node => [node.dataset.pScroll, node.scrollTop, node.scrollLeft]);
    root.innerHTML = render(ui.leaf); mount(root, ui.leaf);
    for (const node of root.querySelectorAll('[data-p-scroll]')) { const saved = scrolls.find(([key]) => key === node.dataset.pScroll); if (saved) { node.scrollTop = saved[1]; node.scrollLeft = saved[2]; } }
    if (focusKey) { const field = [...root.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === focusKey); field?.focus({ preventScroll: true }); if (selection) try { field?.setSelectionRange(...selection); } catch {} }
  }
  const button = (action, label, value = '', extra = '', disabled = false) => `<button type="button" class="button ${extra}" data-p-action="${e(action)}" data-p-value="${e(value)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  const empty = message => `<div class="empty-state"><p>${e(message)}</p></div>`;
  const formatLabel = format => tr(format === 'tags' ? 'tags' : 'natural');
  function go(leaf) { ui.query = ''; ui.limit = 48; ui.leaf = leaf === 'saved' ? 'saved' : 'prompt'; refresh(); }
  function favoriteButton(item, kind) { const active = MATERIAL_CATEGORIES.includes(kind) ? collection.favorites.includes(item.id) : item.favorite; return button('favorite', active ? '★' : '☆', `${kind}:${item.id}`, 'small-button').replace('<button ', `<button aria-pressed="${active}" aria-label="${e(tr(active ? 'unfavorite' : 'favorite'))}" `); }
  function matches(item) {
    const output = item.variants ? { ...composeDraftOutput(item), positive: savedText(item) } : item;
    const search = [item.name, item.title, item.group, item.description, item.text, item.content, output.positive, output.negative, ...(typeof item.tags?.[0] === 'string' && item.authoring_format ? item.tags : [])].join(' ').toLocaleLowerCase();
    const format=item.variants&&savedShowsFinal(item)?item.final.authoring_format:item.authoring_format;
    return search.includes(ui.query.toLocaleLowerCase()) && (!ui.favorites || collection.favorites.includes(item.id) || item.favorite) && (!format || ui.format === 'all' || format === ui.format);
  }
  function searchTools({ groups = false, formats = false } = {}) {
    return `<div class="library-tools"><label class="search-field">${icon('search')}<input type="search" data-p-field="query" data-focus="query" value="${e(ui.query)}" placeholder="${e(tr('search'))}" aria-label="${e(tr('search'))}"></label>${groups ? `<select data-p-field="group" aria-label="${e(tr('allGroups'))}"><option value="all">${tr('allGroups')}</option>${[...new Set(catalog.styles.map(s => s.group))].map(group => `<option ${group === ui.group ? 'selected' : ''}>${e(group)}</option>`).join('')}</select>` : ''}${formats ? `<select data-p-field="format" aria-label="${e(tr('format'))}">${[['all', tr('allFormats')], ['natural', tr('natural')], ['tags', tr('tags')]].map(([key, label]) => `<option value="${key}" ${ui.format === key ? 'selected' : ''}>${label}</option>`).join('')}</select>` : ''}<label class="p-check"><input type="checkbox" data-p-field="favorites" ${ui.favorites ? 'checked' : ''}>${tr('favorites')}</label></div>`;
  }
  function targetControls() { return `<div class="prompt-v2-toolbar"><label class="sort-control">${tr('target')} <select data-p-field="target">${['positive','negative'].map(channel => `<option value="${channel}" ${ui.target === channel ? 'selected' : ''}>${tr(channel)}</option>`).join('')}</select></label><label class="sort-control">${tr('position')} <select data-p-field="position">${['start','end'].map(position => `<option value="${position}" ${ui.position === position ? 'selected' : ''}>${tr(position)}</option>`).join('')}</select></label></div>`; }
  function styleText(style) { return style[collection.draft.authoring_format].join(collection.draft.authoring_format === 'tags' ? ', ' : '\n'); }
  function colorText(color) { return color.strengths[ui.strength][collection.draft.authoring_format].join(collection.draft.authoring_format === 'tags' ? ', ' : '\n'); }
  function strengthControl() { return `<label class="sort-control">${tr('influence')} <select data-p-field="strength">${['hint','blend','theme'].map(strength => `<option value="${strength}" ${ui.strength === strength ? 'selected' : ''}>${tr(strength)}</option>`).join('')}</select></label>`; }
  function materialName(item) {return document.documentElement?.lang==='ko'&&item.nameKo?item.nameKo:item.name;}
  function materialPanel() {
    const selected=collection.draft.materials||[],kind=MATERIAL_CATEGORIES.includes(ui.material)?ui.material:'styles',randomizer=collection.randomizer;
    const items=(catalog[kind]||[]).filter(matches).filter(item=>kind!=='styles'||ui.group==='all'||item.group===ui.group);
    return `<div class="p-materials-slot" ${!materialsShown()?'inert':''}><aside id="p-materials" class="materials-panel" aria-label="${e(tr('materials'))}">
      <header class="p-material-heading"><h2>${tr('materials')}</h2><div class="prompt-v2-toolbar">${button('randomize','⚄ '+tr('randomize'),'','small-button')}${button('random-history',tr('randomHistory')+' · '+randomizer.history.length,'','small-button')}</div></header>
      <p class="p-material-rule" title="${e(tr('materialRule'))}">${tr('materialRule')}</p>
      <div class="p-selected-materials" data-p-scroll="selected"><p class="p-section-label">${tr('selectedMaterials')}</p><div class="p-selected-material-chips">${selected.length?selected.map(item=>`<div class="p-selected-material ${item.enabled?'':'is-disabled'}"><label class="p-check"><input type="checkbox" data-p-material-enabled="${e(item.id)}" ${item.enabled?'checked':''}><span><small>${tr(item.sourceType)}</small>${e(item.name)}</span></label>${item.sourceType==='colors'?`<select data-p-material-strength="${e(item.id)}" aria-label="${e(item.name+' · '+tr('influence'))}">${['hint','blend','theme'].map(v=>`<option value="${v}" ${item.strength===v?'selected':''}>${tr(v)}</option>`).join('')}</select>`:''}${button('material-lock',randomizer.locks.includes(item.sourceType)?'◆':'◇',item.sourceType,'small-button').replace('<button ',`<button title="${e(tr('lockRandom'))}" aria-label="${e(tr('lockRandom')+' · '+tr(item.sourceType))}" aria-pressed="${randomizer.locks.includes(item.sourceType)}" `)}${button('material-remove','×',item.id,'small-button').replace('<button ',`<button aria-label="${e(tr('remove')+' · '+item.name)}" `)}</div>`).join(''):`<p class="muted small">${tr('selectMaterialHint')}</p>`}</div></div>
      <div class="p-material-browser-head"><div class="p-material-kinds">${MATERIAL_CATEGORIES.map(key=>button('material',tr(key),key,`small-button ${kind===key?'primary':''}`).replace('<button ',`<button aria-pressed="${kind===key}" `)).join('')}</div><div class="p-material-category-tools"><span>${tr(kind==='styles'?'oneStyle':'oneMaterial')}</span><label class="p-check"><input type="checkbox" data-p-random-lock="${kind}" ${randomizer.locks.includes(kind)?'checked':''}>${tr('lockRandom')}</label></div>${searchTools({groups:kind==='styles'})}</div>
      <div class="p-material-catalog" data-p-scroll="materials"><div class="p-material-grid">${items.slice(0,ui.limit).map(item=>{const chosen=selected.find(s=>s.sourceType===kind&&s.sourceId===item.id),illustration=materialIllustration(item);return `<article class="p-material-card ${chosen?'is-selected':''}"><button type="button" class="p-material-select" data-p-action="material-toggle" data-p-value="${kind}:${e(item.id)}" aria-pressed="${!!chosen}" aria-label="${e(tr(chosen?'remove':'add')+' · '+materialName(item))}">${item.preview?`<img src="${e(item.preview)}" alt="" loading="lazy">`:illustration||((item.colors||[]).length?`<span class="p-material-swatches">${item.colors.map(hex=>`<span style="background:${e(hex)}"></span>`).join('')}</span>`:`<span class="p-material-text-example">${e(item.text)}</span>`)}<span class="p-material-card-name">${e(materialName(item))}</span><span class="p-material-selection-mark" aria-hidden="true">${chosen?'✓':'+'}</span></button><div class="p-material-card-tools">${button('preview',tr('preview'),`${kind}:${item.id}`,'small-button')}${favoriteButton(item,kind)}</div></article>`;}).join('')||empty(tr('noMatches'))}</div>${items.length>ui.limit?button('more',tr('more'),'','small-button'):''}</div>
    </aside></div>`;
  }
  function randomHistoryDialog() {
    const state=collection.randomizer,history=state.history.filter(item=>!ui.randomFavorites||item.favorite);
    return `<dialog class="about-dialog p-dialog p-random-dialog" data-p-dialog><div class="panel-title"><h2>${tr('randomHistory')}</h2>${button('cancel',tr('close'),'','small-button')}</div><p class="muted small">${tr('randomHelp')}</p><div class="p-random-controls"><label class="p-check"><input type="checkbox" data-p-random-exclude ${state.excludePrevious?'checked':''}>${tr('excludePrevious')}</label><label class="p-check"><input type="checkbox" data-p-field="randomFavorites" ${ui.randomFavorites?'checked':''}>${tr('favorites')}</label></div><div class="p-random-entries">${[...history].reverse().map(item=>`<article><div><strong>${e(item.materials.find(m=>m.sourceType==='styles')?.name||tr('noStyle'))}</strong><p>${e(item.materials.filter(m=>m.enabled&&m.sourceType!=='styles').map(m=>m.name).join(' · '))}</p><small class="muted">${e(new Date(item.createdAt).toLocaleString())}</small></div><div class="prompt-v2-toolbar">${button('random-favorite',item.favorite?'★':'☆',item.id,'small-button').replace('<button ',`<button aria-pressed="${item.favorite}" aria-label="${e(tr(item.favorite?'unfavorite':'favorite'))}" `)}${button('random-restore',tr('restoreCombination'),item.id,'small-button')}</div></article>`).join('')||empty(tr('emptyRandomHistory'))}</div><div class="p-random-footer"><p class="muted small">${tr('randomCount',{count:state.history.length,limit:RANDOM_HISTORY_LIMIT})}</p><div class="prompt-v2-toolbar">${button('export',tr('export'),'','small-button')}${button('random-clear',tr('clearRandomHistory'),'','small-button',!state.history.length)}</div></div></dialog>`;
  }
  function unitBoard() {
    const channel = 'positive', parsed = current()[channel], selected = parsed.units.filter(unit => ui.selected.has(unit.id));
    return `<section class="output-panel p-unit-panel"><div class="panel-title"><h2>${tr('units')}</h2></div><div class="prompt-v2-toolbar">${button('unit-new', tr('newUnit'), channel, 'small-button')}${button('unit-select-all', selected.length === parsed.units.length && selected.length ? tr('clearSelection') : tr('selectAll'), '', 'small-button')}${button('clean', tr('clean'), channel, 'small-button', !parsed.units.length)}${collection.draft.authoring_format === 'tags' && parsed.units.some(u => u.kind === 'raw') ? button('split', tr('split'), channel, 'small-button') : ''}</div>${selected.length ? `<div class="prompt-v2-toolbar">${button('unit-copy', tr('copySelected'), channel, 'small-button')}${button('unit-enable', tr('enableSelected'), channel, 'small-button')}${button('unit-disable', tr('disableSelected'), channel, 'small-button')}${button('unit-delete-selected', tr('deleteSelected'), channel, 'small-button')}</div>` : ''}<div class="p-units">${parsed.units.slice(0, ui.unitLimit).map((unit, index) => `<article class="p-unit ${!unit.enabled ? 'is-disabled' : ''} ${ui.selected.has(unit.id) ? 'is-selected' : ''}" draggable="true" data-p-unit="${e(unit.id)}"><div class="p-unit-top"><input type="checkbox" data-p-select="${e(unit.id)}" ${ui.selected.has(unit.id) ? 'checked' : ''} aria-label="${e(tr('select'))} ${index + 1}"><span class="muted small">${unit.kind === 'raw' ? tr('raw') : index + 1}</span>${unit.provenance ? `<span class="p-provenance" title="${e(unit.provenance.name)}">${e(unit.provenance.name || unit.provenance.sourceType)}${unit.text !== unit.provenance.insertedText ? ` · ${tr('modified')}` : ''}</span>` : ''}<label class="p-check p-unit-enable"><input type="checkbox" data-p-enabled="${e(unit.id)}" ${unit.enabled ? 'checked' : ''}>${tr('enabled')}</label></div><p>${e(unit.text)}</p><div class="prompt-v2-toolbar">${button('unit-edit', tr('edit'), unit.id, 'small-button')}${button('unit-up', '↑', unit.id, 'small-button', index === 0).replace('<button ', `<button aria-label="${e(tr('up'))}" `)}${button('unit-down', '↓', unit.id, 'small-button', index === parsed.units.length - 1).replace('<button ', `<button aria-label="${e(tr('down'))}" `)}${unit.kind === 'tag' ? button('weight-down', '−', unit.id, 'small-button').replace('<button ', `<button aria-label="${e(tr('weightDown'))}" `) + button('weight-up', '+', unit.id, 'small-button').replace('<button ', `<button aria-label="${e(tr('weightUp'))}" `) : ''}${button('unit-delete', tr('remove'), unit.id, 'small-button')}</div></article>`).join('')}</div>${parsed.units.length > ui.unitLimit ? button('more-units', tr('more')) : ''}<p class="muted small">${tr('unitCount', { count: parsed.units.length })}</p>${parsed.diagnostics.map(key => `<p class="p-notice">${tr(key)}</p>`).join('')}</section>`;
  }
  function draftDeck() {
    const drafts = collection.retainedDrafts || [];
    if (!drafts.length) return '';
    return `<section class="p-draft-deck" aria-label="${e(tr('openDrafts'))}"><div class="panel-title"><h2>${tr('openDrafts')}</h2><span class="muted small">${tr('draftsKept')}</span></div><div class="p-draft-tabs" data-p-scroll="drafts"><span class="p-draft-current">${e(collection.draft.title || tr('untitled'))} · ${tr('activeDraft')}</span>${drafts.map(item => `<div class="p-retained-entry">${button('activate-draft', e(item.draft.title || tr('untitled')), item.id, 'small-button')}${button('close-draft', '×', item.id, 'small-button').replace('<button ', `<button aria-label="${e(tr('closeWorkingDraft', { title: item.draft.title || tr('untitled') }))}" `)}</div>`).join('')}</div></section>`;
  }
  function sourcePanel() {
    const snapshot = collection.draft.sourceSnapshot;
    if (!snapshot) return '';
    return `<details class="p-source-snapshot"><summary>${tr('sourceSnapshot')}</summary><p class="muted small">${tr('sourceSnapshotHelp')}</p>${['positive','negative'].filter(channel => snapshot[channel]).map(channel => `<h3>${tr(channel)}</h3><pre>${e(snapshot[channel])}</pre>`).join('')}${snapshot.reference && openSource ? button('open-source', tr('returnSource'), '', 'small-button') : ''}</details>`;
  }
  function subjectReplacementPanel() {
    const value=collection.draft.subjectReplacement || '';
    return `<section class="p-subject-replacement" aria-labelledby="p-subject-replacement-label"><div><label id="p-subject-replacement-label" for="p-subject-replacement">${tr('subjectReplacement')}</label>${button('clear-subject-replacement',tr('clearSubjectReplacement'),'','small-button',!value)}</div><textarea id="p-subject-replacement" data-p-subject-replacement data-focus="subject-replacement" rows="2" maxlength="${SUBJECT_REPLACEMENT_LIMIT}" placeholder="${e(tr('subjectReplacementPlaceholder'))}" aria-describedby="p-subject-replacement-help">${e(value)}</textarea><p id="p-subject-replacement-help">${tr('subjectReplacementHelp')}</p></section>`;
  }
  function outputPanel() {
    const draft=collection.draft, final=draft.final;
    return `<section class="p-final-body" data-p-scroll="output">${final ? `${finalIsStale(draft)?`<p class="p-notice" role="status">${tr('finalStale')}</p>`:''}<label class="prompt-field"><span>${tr('finalPrompt')} · ${formatLabel(final.authoring_format)}</span><textarea data-p-final data-focus="final" rows="12" maxlength="262144" spellcheck="false">${e(final.text)}</textarea></label>` : `<div class="p-final-empty"><h3>${tr('finalEmptyTitle')}</h3><p>${tr('finalEmptyHelp')}</p>${button('finalize',tr(draftNeedsRemix(draft)?'remixWithAi':'useAsFinal'),'','primary',!composeDraftOutput(draft).positive.trim())}</div>`}</section>`;
  }
  const materialsShown = () => ui.materialsOpen ?? (globalThis.window?.matchMedia?.('(min-width: 1000px)')?.matches ?? true);
  function compose() {
    const draft=collection.draft, isFinal=ui.composeView==='output', output=composeDraftOutput(draft);
    const pressed=(action,label,value,active,extra='')=>button(action,label,value,`small-button ${active?'primary':''} ${extra}`).replace('<button ',`<button data-focus="${action}-${value}" aria-pressed="${active}" `);
    return `<section class="p-compose" data-p-compose>
      <div class="p-compose-toolbar" aria-label="${e(tr('composeActions'))}"><div class="prompt-v2-toolbar">${button('new',tr('newDraft'),'','small-button')}${pressed('toggle-materials',tr(materialsShown()?'hideMaterials':'showMaterials')+' · '+(draft.materials||[]).length,'',materialsShown(),'p-material-toggle').replace('<button ', '<button aria-controls="p-materials" ')}${button('undo',tr('undo'),'','small-button',!ui.undo.length)}${button('redo',tr('redo'),'','small-button',!ui.redo.length)}</div><div class="prompt-v2-toolbar">${button('go',tr('promptAssets'),'saved','small-button')}${button('analyze-reference',tr('analyzeReference'),'','small-button')}${promptAi.renderToolbar()}</div></div>
      <div class="p-compose-body" data-p-scroll="compose">
      ${draftDeck()}${promptAi.render({collapsed:!!output.positive.trim()})}

      <div class="p-compose-grid" data-compose-view="${ui.composeView}" data-materials="${materialsShown()?'open':'closed'}">
        ${materialPanel()}
        <section class="editor-panel p-compose-editor" aria-label="${e(tr('draftEditor'))}">
          <div class="p-editor-header"><input class="prompt-v2-title" data-p-draft="title" data-focus="title" value="${e(draft.title)}" maxlength="160" placeholder="${e(tr('promptTitle'))}" aria-label="${e(tr('title'))}">
            <div class="p-editor-controls"><div class="p-compose-tabs" role="tablist" aria-label="${e(tr('draftAndFinal'))}">${[['edit','draftTab'],['output','finalTab']].map(([key,label])=>button('compose-view',tr(label),key,`small-button ${ui.composeView===key?'primary':''}`).replace('<button ',`<button role="tab" id="p-tab-${key}" aria-controls="p-compose-pane" aria-selected="${ui.composeView===key}" tabindex="${ui.composeView===key?'0':'-1'}" data-focus="compose-view-${key}" `)).join('')}</div>${isFinal?'':promptAi.renderDraftTools()}</div>
          </div>
          <div id="p-compose-pane" role="tabpanel" aria-labelledby="p-tab-${ui.composeView}" class="p-active-pane">
            ${isFinal?outputPanel():`<div class="p-draft-body" data-p-scroll="editor"><div class="p-draft-format"><label class="p-draft-format-label">${tr('draftFormat')} <select data-p-draft-format aria-label="${e(tr('draftFormat'))}" title="${e(tr('formatSwitchHint'))}">${['natural','tags'].map(format=>`<option value="${format}" ${format===draft.authoring_format?'selected':''}>${formatLabel(format)}</option>`).join('')}</select></label><div class="prompt-v2-toolbar">${pressed('edit-view',tr('textView'),'text',ui.editView==='text')}${pressed('edit-view',tr('units'),'blocks',ui.editView==='blocks')}</div></div>${sourcePanel()}${subjectReplacementPanel()}${ui.editView==='blocks'?unitBoard():`<label class="prompt-field p-main-draft"><span>${tr('draftText')}</span><textarea id="p-positive" data-p-source="positive" data-focus="positive" rows="10" maxlength="262144" spellcheck="false" placeholder="${e(tr('draftPlaceholder'))}">${e(renderPrompt(current().positive))}</textarea></label>`}${(draft.materials||[]).some(m=>m.enabled)?`<details class="p-combination-preview"><summary>${tr('combinedPreview')}</summary><pre>${e(output.positive)}</pre></details>`:''}</div>`}
          </div>
          <footer class="p-editor-actions"><span class="muted small">${isFinal?tr('finalEditHint'):tr('materialSeparateHint')}</span><div class="prompt-v2-toolbar">${button('copy-current',tr(isFinal?'copyFinal':'copyDraft'),'','small-button',isFinal?!draft.final:!draftOutput(draft).positive.trim())}${button('save-current',tr(isFinal?'saveFinal':'saveDraft'),'','small-button',isFinal?!draft.final:!output.positive.trim())}${isFinal && typeof openImagePrompt === 'function' ? button('image-final',tr('createImage'),'','small-button',sendingToComfy || !draft.final?.text?.trim()) : ''}${isFinal && typeof openComfyPrompt === 'function' ? button('send-final',tr('sendToComfy'),'','small-button',sendingToComfy || !draft.final?.text?.trim()) : ''}${!isFinal?button('finalize',tr(draftNeedsRemix(draft)?'remixWithAi':'useAsFinal'),'','primary small-button',!output.positive.trim()):draft.final?button('finalize',tr(draftNeedsRemix(draft)?'remixAgain':'updateFinal'),'','small-button',!output.positive.trim()):''}</div></footer>
        </section>
      </div>
      </div>
    </section>`;
  }
  const savedShowsFinal = item => (item.savedView || (item.final ? 'final' : 'draft')) === 'final' && !!item.final;
  const savedText = item => savedShowsFinal(item) ? item.final.text : draftOutput(item).positive;
  function browse() {
    const items=collection.saved.filter(matches);
    return `<section class="p-saved-workspace"><div class="panel-title"><div><h2>${tr('promptAssets')}</h2><p class="muted small">${tr('savedWorkspaceHelp')}</p></div>${button('go',tr('openComposer'),'prompt','small-button')}</div>${searchTools({formats:true})}<p class="results-meta">${tr('results',{count:items.length})}</p><div class="prompt-v2-grid">${items.slice(0,ui.limit).map(item=>`<article class="prompt-v2-card" data-p-saved="${e(item.id)}"><div class="p-card-heading"><div><small class="muted">${tr(savedShowsFinal(item)?'finalTab':'draftTab')} · ${formatLabel(savedShowsFinal(item)?item.final.authoring_format:item.authoring_format)}</small><h3>${e(item.title||tr('untitled'))}</h3></div>${favoriteButton(item,'saved')}</div><p class="prompt-v2-preview p-clamp">${e(savedText(item))}</p><p class="muted small">${tr('selectedCount',{count:(item.materials||[]).length})}</p><div class="prompt-v2-toolbar">${button('saved-open',tr('open'),item.id,'small-button')}${button('saved-copy',tr('copy'),item.id,'small-button',!savedText(item).trim())}${button('saved-details',tr('assetDetails'),item.id,'small-button')}${savedShowsFinal(item) && typeof openImagePrompt === 'function' ? button('saved-image',tr('createImage'),item.id,'small-button',sendingToComfy || !item.final.text?.trim()) : ''}${savedShowsFinal(item) && typeof openComfyPrompt === 'function' ? button('saved-send',tr('sendToComfy'),item.id,'small-button',sendingToComfy || !item.final.text?.trim()) : ''}${button('delete',tr('remove'),'saved:'+item.id,'small-button danger')}</div></article>`).join('')||empty(tr(collection.saved.length?'noMatches':'emptySaved'))}</div>${items.length>ui.limit?button('more',tr('more')):''}</section>`;
  }
  function find(kind, id) { return kind === 'scratch' ? collection.boards.flatMap(b => b.cards).find(c => c.id === id) : (catalog[kind] || collection[kind] || []).find(item => item.id === id); }
  function findValue(value) { const colon = value.indexOf(':'); const kind = value.slice(0, colon), id = value.slice(colon + 1); return { kind, item: find(kind, id) }; }
  function dialog() {
    const confirm = ui.confirm, ed = ui.editor, preview = ui.preview;
    if(ui.randomHistory)return randomHistoryDialog();
    if (confirm) return `<dialog class="about-dialog p-dialog" data-p-dialog><h2>${e(confirm.title)}</h2><p>${e(confirm.message)}</p><div class="dialog-actions">${button('cancel', tr('cancel'))}${button('confirm', tr('confirm'), '', 'primary')}</div></dialog>`;
    if (ed?.kind === 'saved-details') return `<dialog class="about-dialog p-dialog" data-p-dialog><h2>${tr('assetDetails')}</h2><p class="muted small">${tr('assetDetailsHelp')}</p><label class="prompt-field">${tr('title')}<input data-p-edit="title" value="${e(ed.title)}" maxlength="160" autofocus></label><label class="prompt-field">${tr('keywords')}<input data-p-edit="tags" value="${e(ed.tags || '')}" maxlength="2000"></label><div class="dialog-actions">${button('cancel',tr('cancel'))}${button('editor-save',tr('save'),'','primary')}</div></dialog>`;
    if (ed) return `<dialog class="about-dialog p-dialog" data-p-dialog><h2>${tr(ed.kind === 'board' ? 'board' : ed.kind === 'scratch' ? 'card' : ed.kind === 'unit' ? 'edit' : ed.kind === 'saved' ? 'saved' : 'library')}</h2>${ed.kind !== 'unit' ? `<label class="prompt-field">${tr('title')}<input data-p-edit="title" value="${e(ed.title)}" maxlength="160" autofocus></label>` : ''}${ed.kind !== 'board' ? `<label class="prompt-field">${tr('content')}<textarea data-p-edit="content" rows="8" maxlength="262144">${e(ed.content)}</textarea></label>` : ''}${['library','scratch'].includes(ed.kind) ? `<label class="sort-control">${tr('format')} <select data-p-edit="authoring_format">${['natural','tags'].map(format => `<option value="${format}" ${ed.authoring_format === format ? 'selected' : ''}>${tr(format)}</option>`).join('')}</select></label>` : ''}${['library','scratch','saved'].includes(ed.kind) ? `<label class="prompt-field">${tr('keywords')}<input data-p-edit="tags" value="${e(ed.tags || '')}" maxlength="2000"></label>` : ''}${ed.kind === 'saved' ? `<label class="prompt-field">${tr('negative')}<textarea data-p-edit="negative" rows="4">${e(ed.negative)}</textarea></label>` : ''}${ed.kind === 'scratch' ? `<div class="prompt-v2-toolbar"><label>${tr('moveBoard')} <select data-p-edit="board">${collection.boards.map(b => `<option value="${e(b.id)}" ${b.id === ed.board ? 'selected' : ''}>${e(b.name)}</option>`).join('')}</select></label><label>${tr('cardColor')} <select data-p-edit="color">${['sand','rose','sage','sky','violet','slate'].map(color => `<option ${ed.color === color ? 'selected' : ''}>${color}</option>`).join('')}</select></label></div>` : ''}<div class="dialog-actions">${button('cancel', tr('cancel'))}${button('editor-save', tr('save'), '', 'primary')}</div></dialog>`;
    if (preview) {
      const { kind, item } = preview, text = kind === 'styles' ? styleText(item) : kind === 'colors' ? colorText(item) : item.text || item.content;
      const incompatible = ['library','scratch'].includes(kind) && item.authoring_format !== collection.draft.authoring_format;
      return `<dialog class="about-dialog p-dialog p-preview-dialog" data-p-dialog><div class="panel-title"><h2>${e(item.name || item.title)}</h2>${favoriteButton(item, kind)}</div>${item.preview ? `<img class="p-preview-image" src="${e(item.preview)}" alt="${e(item.name)}">` : ''}${kind === 'colors' ? strengthControl() : ''}<p class="prompt-v2-preview">${e(text)}</p>${incompatible ? `<p class="p-notice">${tr('formatMismatch')}</p>` : ''}<div class="dialog-actions">${button('cancel', tr('close'))}${['library','scratch'].includes(kind) ? button('replace-item', tr('replaceSelectedChannel'), `${kind}:${item.id}`, '', incompatible) : ''}${button('material-toggle', tr((collection.draft.materials||[]).some(m=>m.sourceType===kind&&m.sourceId===item.id)?'remove':'add'), `${kind}:${item.id}`, 'primary', incompatible)}</div></dialog>`;
    }
    return '';
  }
  function render(nextLeaf = ui.leaf) {
    if (nextLeaf) ui.leaf = nextLeaf === 'saved' ? 'saved' : 'prompt';
    if (loading || !initialized) return `<div class="prompt-v2">${empty(loading ? tr('loading') : saveError)}${!loading ? button('retry', tr('retry')) : ''}</div>`;
    return `<div class="prompt-v2 p-workspace"><div class="p-topbar"><p class="p-save-status ${saveError ? 'is-error' : ''}" data-p-status role="status">${e(status())}</p><div class="prompt-v2-toolbar">${button('import', tr('import'), '', 'small-button')}${button('export', tr('export'), '', 'small-button')}<input type="file" data-p-import accept="application/json,.json" hidden></div></div>${saveError ? `<div class="prompt-v2-toolbar">${button(conflicted ? 'merge-current' : 'retry', tr(conflicted ? 'recover' : 'retry'))}${button('export', tr('exportRecovery'))}</div>` : ''}${recovery ? `<aside class="p-notice"><p>${tr('recovery')}</p><div class="prompt-v2-toolbar">${button('recover', tr('recover'))}${button('export-recovery', tr('exportRecovery'))}${button('dismiss-recovery', tr('dismissRecovery'))}</div></aside>` : ''}${ui.leaf === 'prompt' ? compose() : browse()}${dialog()}</div>`;
  }
  function ask(title, message, apply, values = {}) { ui.preview = null; ui.editor = null; ui.confirm = { title: tr(title, values), message: tr(message, values), apply }; refresh(); }
  function replaceDraft(draft) {
    const apply = () => { mutateDraft(() => { collection.draft = structuredClone(draft); }); go('prompt'); };
    if (draftHasContent(collection.draft)) ask('replaceTitle', 'replaceHelp', apply); else apply();
  }
  function openHandoff(value) {
    try {
      const next = openImportedDraft(collection, value);
      if (next !== collection) { collection = next; ui.undo = []; ui.redo = []; ui.selected.clear(); changed(); }
      ui.leaf = 'prompt'; refresh(); return true;
    } catch (error) { toast(error.code === 'draft_limit' ? tr('draftLimit') : error.message); return false; }
  }
  function replaceItem(kind, item) {
    if (!item) return;
    if (item.authoring_format !== collection.draft.authoring_format) { toast(tr('formatMismatch')); return; }
    const channel = ui.target, text = item.text ?? item.content, active = current()[channel];
    const apply = () => { mutateDraft(() => { collection.draft = replaceDraftChannel(collection.draft, text, { channel, authoringFormat: item.authoring_format, sourceType: kind, sourceId: item.id, name: item.title }); }); go('prompt'); };
    if (active.units.length || active.boundaries.some(Boolean)) ask('replaceChannelTitle', 'replaceChannelHelp', apply, { channel: tr(channel) }); else { ui.preview = null; apply(); }
  }
  function addItem(kind, item) {
    if (!item) return;
    if (MATERIAL_CATEGORIES.includes(kind)) {
      const text=kind==='styles'?styleText(item):kind==='colors'?colorText(item):(item[collection.draft.authoring_format]||[item.text]).join(collection.draft.authoring_format==='tags'?', ':'\n');
      ui.preview=null;
      mutateDraft(()=>{collection.draft=addDraftMaterial(collection.draft,{sourceType:kind,sourceId:item.id,name:item.name,text,authoring_format:collection.draft.authoring_format,enabled:true,...(kind==='colors'?{strength:ui.strength}:{})});});
      return;
    }
    if (['library','scratch','saved'].includes(kind) && item.authoring_format !== collection.draft.authoring_format) { toast(tr('formatMismatch')); return; }
    const value = kind === 'styles' ? styleText(item) : kind === 'colors' ? colorText(item) : kind === 'saved' ? draftOutput(item)[ui.target] : item.text || item.content;
    if (!value) return; ui.preview = null;
    mutateDraft(() => { current()[ui.target] = insertMaterial(current()[ui.target], value, { position: ui.position, sourceType: kind, sourceId: item.id, name: item.name || item.title }); });
  }
  async function copy(value) { try { await navigator.clipboard.writeText(value); toast(tr('copied')); } catch { toast(tr('copyFailed')); } }
  const combined = output => [output.positive, output.negative ? `Negative prompt: ${output.negative}` : ''].filter(Boolean).join('\n\n');
  function download(document, name = 'awiw-prompts.json') {
    const link = window.document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }));
    link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function openEditor(kind, item = {}) {
    const output = kind === 'saved' && item.variants ? draftOutput(item) : item;
    ui.editor = { kind, id: item.id, title: item.title || '', content: item.text ?? item.content ?? output.positive ?? '', negative: output.negative || '', authoring_format: item.authoring_format || collection.draft.authoring_format, color: item.color || 'sand', board: collection.boards.find(b => b.cards.some(c => c.id === item.id))?.id || ui.board, tags: (item.tags || []).join(', ') }; refresh();
  }
  async function saveEditor() {
    const ed = ui.editor;
    if (!ed || (ed.kind !== 'unit' && !ed.title.trim()) || (!['board','saved-details'].includes(ed.kind) && !ed.content.trim() && !(ed.kind === 'saved' && ed.negative.trim()))) { toast(tr('required')); return; }
    const keywords = [...new Set((ed.tags || '').split(',').map(v => v.trim()).filter(Boolean))];
    if (keywords.length > 64 || keywords.some(tag => tag.length > 80)) { toast(tr('required')); return; }
    if (ed.kind === 'board') { const existing = collection.boards.find(b => b.id === ed.id); if (existing) existing.name = ed.title.trim(); else { const board = { id: uid(), name: ed.title.trim(), cards: [] }; collection.boards.push(board); ui.board = board.id; } }
    if (ed.kind === 'unit') { history(); const unit = current()[ui.unitChannel].units.find(unit => unit.id === ed.id); if (unit) unit.text = ed.content; }
    if (ed.kind === 'library' || ed.kind === 'scratch') {
      const existing = find(ed.kind, ed.id), value = { id: ed.id || uid(), title: ed.title.trim(), authoring_format: ed.authoring_format, tags: keywords, favorite: existing?.favorite || false, updated_at: new Date().toISOString() };
      if (ed.kind === 'library') { value.text = ed.content; if (existing) Object.assign(existing, value); else collection.library.unshift(value); }
      else { const board = collection.boards.find(b => b.id === ed.board); if (!board) return; for (const b of collection.boards) b.cards = b.cards.filter(c => c.id !== ed.id); board.cards.unshift({ ...value, content: ed.content, color: ed.color }); ui.board = board.id; }
    }
    if (ed.kind === 'saved-details') {
      const existing = find('saved', ed.id); if (!existing) return;
      existing.title = ed.title.trim(); existing.tags = keywords; existing.updated_at = new Date().toISOString();
    }
    if (ed.kind === 'saved') {
      const existing = find('saved', ed.id); if (!existing) return;
      existing.title = ed.title.trim(); existing.tags = keywords; existing.updated_at = new Date().toISOString(); const variant = existing.variants[existing.authoring_format];
      if (renderPrompt(variant.positive) !== ed.content) variant.positive = reconcileEnabledPrompt(variant.positive, ed.content);
      if (renderPrompt(variant.negative) !== ed.negative) variant.negative = reconcileEnabledPrompt(variant.negative, ed.negative);
    }
    ui.editor = null; changed(); refresh(); if (await flush()) toast(tr('savedNotice'));
  }
  async function importDocument(document, token) {
    const result = await api('import', { document, ...(token ? { token } : {}) });
    collection = result.state; revision = result.revision; dirty = false; conflicted = false; saveError = ''; recovery = null; writeStored(archiveKey, null); ui.undo = []; ui.redo = []; backup(); refresh();
    toast(tr(result.alreadyImported ? 'alreadyImported' : 'imported', { count: result.imported }));
  }
  function syncMaterials() {
    const shown=materialsShown(), grid=root?.querySelector('.p-compose-grid'), slot=root?.querySelector('.p-materials-slot'), control=root?.querySelector('[data-p-action="toggle-materials"]');
    if (!grid) { refresh(); return; }
    grid.dataset.materials=shown?'open':'closed';
    if(slot)slot.inert=!shown;
    if(control){control.setAttribute('aria-pressed',String(shown));control.setAttribute('aria-expanded',String(shown));control.textContent=tr(shown?'hideMaterials':'showMaterials')+' · '+(collection.draft.materials||[]).length;}
  }
  async function saveCurrent() {
    const draft=collection.draft, text=ui.composeView==='output'?draft.final?.text:composeDraftOutput(draft).positive;
    if (!text?.trim()) {toast(tr('writeFirst'));return;}
    const existing=collection.saved.find(item=>item.id===draft.savedId), id=existing?.id||uid();
    draft.savedId=id;draft.savedView=ui.composeView==='output'?'final':'draft';
    const record={...structuredClone(draft),id,title:draft.title.trim()||tr('untitled'),tags:existing?.tags||[],favorite:existing?.favorite||false,updated_at:new Date().toISOString()};
    if(existing)Object.assign(existing,record);else collection.saved.unshift(record);
    changed();refresh();if(await flush())toast(tr('savedNotice'));
  }
  async function action(action, value) {
    if(action==='clear-subject-replacement'){setSubjectReplacement('');root?.querySelector('[data-p-subject-replacement]')?.focus({preventScroll:true});return;}
    if(action==='analyze-reference'){references.open();return;}
    if(action==='random-history'){ui.randomHistory=true;refresh();return;}
    if(action==='random-clear'){ui.randomHistory=false;ask('clearHistoryTitle','clearHistoryHelp',()=>{collection.randomizer.history=[];changed();refresh();});return;}
    if(action==='material-lock'){
      if(!MATERIAL_CATEGORIES.includes(value))return;
      const state=collection.randomizer;state.locks=state.locks.includes(value)?state.locks.filter(key=>key!==value):[...state.locks,value];changed();refresh();return;
    }
    if(action==='randomize'){
      const state=collection.randomizer;
      if(state.history.length>=RANDOM_HISTORY_LIMIT){toast(tr('randomHistoryFull'));return;}
      let materials;
      try{materials=randomMaterials({catalog,current:collection.draft.materials,locks:state.locks,history:state.history,excludePrevious:state.excludePrevious,format:collection.draft.authoring_format,strength:ui.strength});}
      catch(error){toast(error.code==='random_exhausted'?tr('randomExhausted'):error.message);return;}
      mutateDraft(()=>{collection.draft.materials=materials;state.history.push({id:uid(),createdAt:new Date().toISOString(),materials:structuredClone(materials),key:materialIdentity(materials),favorite:false});});return;
    }
    if(action==='random-restore'){
      const record=collection.randomizer.history.find(item=>item.id===value);if(!record)return;
      ui.randomHistory=false;mutateDraft(()=>{collection.draft.materials=structuredClone(record.materials);});return;
    }
    if(action==='random-favorite'){
      const record=collection.randomizer.history.find(item=>item.id===value);if(record){record.favorite=!record.favorite;changed();refresh();}return;
    }
    if (action === 'edit-view' && ['text','blocks'].includes(value)) { ui.editView = value; refresh(); return; }
    if (action === 'compose-view' && ['edit','output'].includes(value)) { ui.composeView = value; refresh(); return; }
    if (action === 'toggle-materials') { ui.materialsOpen = !materialsShown(); syncMaterials(); return; }
    if (action === 'go') { go(value); if(ui.leaf==='saved')navigate?.('assets','prompts');else navigate?.('composer','prompt'); return; }
    if (action === 'retry') { if (initialized) { saveError = ''; await flush(); refresh(); } else await boot(); return; }
    if (action === 'material') { ui.material = value; ui.query='';ui.group='all';ui.limit=48;refresh(); }
    if (action === 'material-toggle') {const {kind,item}=findValue(value);if(!item)return;const existing=(collection.draft.materials||[]).find(m=>m.sourceType===kind&&m.sourceId===item.id);ui.preview=null;if(existing)mutateDraft(()=>{collection.draft=removeDraftMaterial(collection.draft,existing.id);});else addItem(kind,item);return;}
    if (action === 'material-remove') {mutateDraft(()=>{collection.draft=removeDraftMaterial(collection.draft,value);});return;}
    if (action === 'material-up') {mutateDraft(()=>{const list=collection.draft.materials||[],index=list.findIndex(m=>m.id===value);if(index>0)[list[index-1],list[index]]=[list[index],list[index-1]];});return;}
    if (action === 'finalize') {if(draftNeedsRemix(collection.draft)){await promptAi.openRemix();return;}mutateDraft(()=>{collection.draft=finalizeDraft(collection.draft);ui.composeView='output';});return;}
    if (action === 'copy-current') {const text=ui.composeView==='output'?collection.draft.final?.text||'':draftOutput(collection.draft).positive;if(text.trim())await copy(text);return;}
    if (action === 'save-current' || action === 'save-prompt') {await saveCurrent();return;}
    if (action === 'saved-details') { const item=find('saved',value);if(item)openEditor('saved-details',item);return; }
    if (action === 'saved-copy') {const item=find('saved',value),text=item?savedText(item):'';if(text.trim())await copy(text);return;}
    if (action === 'image-final') {if(ui.leaf==='prompt' && ui.composeView==='output')await sendFinalToComfy(collection.draft, openImagePrompt);return;}
    if (action === 'saved-image') {const item=find('saved',value);if(ui.leaf==='saved' && item && savedShowsFinal(item))await sendFinalToComfy(item, openImagePrompt);return;}
    if (action === 'send-final') {if(ui.leaf==='prompt' && ui.composeView==='output')await sendFinalToComfy(collection.draft);return;}
    if (action === 'saved-send') {const item=find('saved',value);if(ui.leaf==='saved' && item && savedShowsFinal(item))await sendFinalToComfy(item);return;}
    if (action === 'more') { ui.limit += 48; refresh(); }
    if (action === 'more-units') { ui.unitLimit += 80; refresh(); }
    if (action === 'preview') { ui.preview = findValue(value); refresh(); }
    if (action === 'add') { const { kind, item } = findValue(value); addItem(kind, item); }
    if (action === 'replace-item') { const { kind, item } = findValue(value); replaceItem(kind, item); }
    if (action === 'activate-draft') { collection = activateRetainedDraft(collection, value); ui.undo = []; ui.redo = []; ui.selected.clear(); changed(); go('prompt'); }
    if (action === 'close-draft') ask('closeDraftTitle', 'closeDraftHelp', () => { collection.retainedDrafts = collection.retainedDrafts.filter(item => item.id !== value); changed(); refresh(); });
    if (action === 'open-source' && collection.draft.sourceSnapshot?.reference) openSource?.(collection.draft.sourceSnapshot.reference);
    if (action === 'authoring-format') mutateDraft(() => {
      switchFormat(collection.draft,value);
      for(const material of collection.draft.materials||[]){const item=find(material.sourceType,material.sourceId);if(item){const values=material.sourceType==='colors'?item.strengths[material.strength||'blend'][value]:item[value];if(values)updateDraftMaterial(collection.draft,material.id,{text:values.join(value==='tags'?', ':'\n'),authoring_format:value});}}
    });
    if (action === 'new') replaceDraft(createDraft());
    if (action === 'undo' || action === 'redo') { const from = ui[action], to = ui[action === 'undo' ? 'redo' : 'undo']; if (from.length) { to.push(structuredClone(collection.draft)); collection.draft = from.pop(); ui.selected.clear(); changed(); refresh(); } }
    if (action === 'copy-output') { const output = draftOutput(collection.draft); await copy(value === 'both' ? combined(output) : output[value]); }

    if (action === 'save-output') { const text = draftOutput(collection.draft)[value]; if (!text.trim()) { toast(tr('writeFirst')); return; } openEditor('library', { title: collection.draft.title, text, authoring_format: collection.draft.authoring_format }); }
    if (action === 'saved-open') { const item=find('saved',value);if(item){if(collection.draft.savedId!==item.id){if(draftHasContent(collection.draft)){if(collection.retainedDrafts.length>=7){toast(tr('draftLimit'));return;}collection.retainedDrafts.push({id:uid(),draft:structuredClone(collection.draft)});}collection.draft={...structuredClone(item),savedId:item.id};ui.undo=[];ui.redo=[];ui.composeView=savedShowsFinal(item)?'output':'edit';changed();}go('prompt');navigate?.('composer','prompt');} }
    if (action === 'new-phrase') openEditor('library');
    if (action === 'new-card') openEditor('scratch');
    if (action === 'new-board') openEditor('board');
    if (action === 'board') { ui.board = value; ui.query = ''; refresh(); }
    if (action === 'rename-board') { const board = collection.boards.find(b => b.id === ui.board); if (board) openEditor('board', { id: board.id, title: board.name }); }
    if (action === 'delete-board') ask('deleteTitle', 'deleteBoardHelp', () => { collection.boards = collection.boards.filter(b => b.id !== ui.board); changed(); refresh(); });
    if (action === 'edit') { const { kind, item } = findValue(value); if (item) openEditor(kind, item); }
    if (action === 'delete') ask('deleteTitle', 'deleteHelp', () => { const { kind, item } = findValue(value); if (kind === 'scratch') collection.boards.forEach(b => { b.cards = b.cards.filter(c => c.id !== item.id); }); else collection[kind] = collection[kind].filter(c => c.id !== item.id); changed(); refresh(); });
    if (action === 'favorite') { const { kind, item } = findValue(value); if (MATERIAL_CATEGORIES.includes(kind)) collection.favorites = collection.favorites.includes(item.id) ? collection.favorites.filter(id => id !== item.id) : [...collection.favorites, item.id]; else item.favorite = !item.favorite; changed(); refresh(); }
    if (action === 'clean') ask('cleanTitle', 'cleanHelp', () => mutateDraft(() => { current()[value] = rebuildPrompt(current()[value], current()[value].units, { clean: true }); }));
    if (action === 'split') mutateDraft(() => { current()[value] = reconcileEnabledPrompt(current()[value], renderPrompt(current()[value]), { reparse: true }); });
    if (action === 'unit-new') { ui.unitChannel = value; openEditor('unit', { id: '', content: '' }); }
    if (action === 'unit-edit') { const unit = current()[ui.unitChannel].units.find(u => u.id === value); if (unit) openEditor('unit', { id: unit.id, content: unit.text }); }
    if (action === 'unit-select-all') { const units = current()[ui.unitChannel].units; ui.selected = ui.selected.size === units.length ? new Set() : new Set(units.map(u => u.id)); refresh(); }
    if (action === 'unit-copy' || action === 'unit-save') { const text = renderPrompt(current()[value], { selected: [...ui.selected] }); if (action === 'unit-copy') await copy(text); else openEditor('library', { text, authoring_format: collection.draft.authoring_format }); }
    if (['unit-up','unit-down','unit-delete','weight-up','weight-down','unit-enable','unit-disable','unit-delete-selected'].includes(action)) mutateDraft(() => {
      const parsed = current()[ui.unitChannel], units = [...parsed.units], index = units.findIndex(u => u.id === value);
      if (action === 'unit-up' && index > 0) [units[index - 1], units[index]] = [units[index], units[index - 1]];
      if (action === 'unit-down' && index >= 0 && index < units.length - 1) [units[index + 1], units[index]] = [units[index], units[index + 1]];
      if (action === 'unit-delete' && index >= 0) units.splice(index, 1);
      if (action.startsWith('weight') && index >= 0) units[index].text = weightText(units[index].text, action === 'weight-up' ? 0.1 : -0.1);
      if (action === 'unit-enable' || action === 'unit-disable') units.filter(u => ui.selected.has(u.id)).forEach(u => { u.enabled = action === 'unit-enable'; });
      current()[ui.unitChannel] = rebuildPrompt(parsed, action === 'unit-delete-selected' ? units.filter(u => !ui.selected.has(u.id)) : units);
    });
    if (action === 'editor-save') { if (ui.editor?.kind === 'unit' && !ui.editor.id) { const text = ui.editor.content; if (!text.trim()) return; ui.editor = null; mutateDraft(() => { current()[ui.unitChannel] = insertMaterial(current()[ui.unitChannel], text, { sourceType: 'text' }); }); } else await saveEditor(); }
    if (action === 'cancel') { ui.editor = null; ui.preview = null; ui.confirm = null; ui.randomHistory=false; refresh(); }
    if (action === 'confirm') { const apply = ui.confirm?.apply; ui.confirm = null; apply?.(); }
    if (action === 'export') { await flush(); download(exportDocument(collection)); }
    if (action === 'import') root.querySelector('[data-p-import]')?.click();
    if (action === 'merge-current' || action === 'recover') {
      if (action === 'recover' && dirty && !(await flush())) throw new Error(tr('conflict'));
      const value = action === 'recover' ? recovery?.state : collection;
      if (value) { await savePromise; await importDocument(exportDocument(value)); }
    }
    if (action === 'export-recovery' && recovery) download(exportDocument(recovery.state), 'awiw-prompt-recovery.json');
    if (action === 'dismiss-recovery') { recovery = null; writeStored(archiveKey, null); backup(); refresh(); }
  }
  function mount(element, nextLeaf = ui.leaf) {
    root = element; if (nextLeaf) ui.leaf = nextLeaf === 'saved' ? 'saved' : 'prompt';
    listeners?.abort(); listeners = new AbortController(); const options = { signal: listeners.signal };
    if (!initialized && !bootPromise) void boot();
    root.addEventListener('input', event => {
      const target = event.target;
      try {
        if (target.dataset.pEdit && ui.editor) { ui.editor[target.dataset.pEdit] = target.value; return; }
        if ('pSubjectReplacement' in target.dataset) { setSubjectReplacement(target.value); return; }
        if (target.dataset.pDraft) { history(); collection.draft[target.dataset.pDraft] = target.value; changed(); refresh(); }
        if (target.dataset.pSource) { const parsed = reconcileEnabledPrompt(current()[target.dataset.pSource], target.value); history(); current()[target.dataset.pSource] = parsed; changed(); refresh(); }
        if ('pFinal' in target.dataset && collection.draft.final) {history();collection.draft.final.text=target.value;changed();syncHistoryButtons();syncSendButtons();}
        if (target.dataset.pField === 'query') { ui.query = target.value; ui.limit = 48; refresh(); }
      } catch (error) { toast(error.message); }
    }, options);
    root.addEventListener('change', async event => {
      const target = event.target;
      try {
        if('pRandomExclude' in target.dataset){collection.randomizer.excludePrevious=target.checked;changed();return;}
        if(target.dataset.pRandomLock){await action('material-lock',target.dataset.pRandomLock);return;}
        if (target.dataset.pField && target.dataset.pField !== 'query') { ui[target.dataset.pField] = target.type === 'checkbox' ? target.checked : target.value; ui.limit = 48; if (target.dataset.pField === 'unitChannel') ui.selected.clear(); refresh(); }
        if (target.dataset.pEdit && ui.editor) ui.editor[target.dataset.pEdit] = target.value;
        if (target.dataset.pSelect) { target.checked ? ui.selected.add(target.dataset.pSelect) : ui.selected.delete(target.dataset.pSelect); refresh(); }
        if (target.dataset.pEnabled) mutateDraft(() => { const unit = current()[ui.unitChannel].units.find(u => u.id === target.dataset.pEnabled); if (unit) unit.enabled = target.checked; });
        if (target.dataset.pMaterialEnabled) mutateDraft(()=>{collection.draft=toggleDraftMaterial(collection.draft,target.dataset.pMaterialEnabled,target.checked);});
        if (target.dataset.pMaterialStrength) {const selected=(collection.draft.materials||[]).find(m=>m.id===target.dataset.pMaterialStrength),item=selected&&find('colors',selected.sourceId);if(item)mutateDraft(()=>{collection.draft=updateDraftMaterial(collection.draft,selected.id,{strength:target.value,text:item.strengths[target.value][collection.draft.authoring_format].join(collection.draft.authoring_format==='tags'?', ':'\n')});});}
        if ('pDraftFormat' in target.dataset) await action('authoring-format',target.value);
        if (target.matches('[data-p-import]') && target.files[0]) { const file = target.files[0]; if (file.size > 12 * 1024 * 1024) throw new Error('Import files must be smaller than 12 MiB.'); if (!(await flush())) throw new Error(tr('conflict')); await importDocument(JSON.parse(await file.text())); }
      } catch (error) { toast(error.message); }
    }, options);
    root.addEventListener('click', event => { const control = event.target.closest('[data-p-action]'); if (control && root.contains(control)) void action(control.dataset.pAction, control.dataset.pValue).catch(error => toast(error.message)); }, options);
    root.addEventListener('keydown', event => {
      if(event.target.closest?.('[role="tablist"]')&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?'edit':event.key==='End'?'output':ui.composeView==='edit'?'output':'edit';ui.composeView=next;refresh();root?.querySelector(`[data-focus="compose-view-${next}"]`)?.focus();return;}
      if (ui.leaf !== 'prompt' || !(event.ctrlKey || event.metaKey) || ui.editor || ui.confirm || ui.preview || event.target.closest?.('[data-p-ai-dialog]')) return;
      if (event.key.toLowerCase() === 's') { event.preventDefault(); void action('save-prompt').catch(error => toast(error.message)); }
      if (event.key.toLowerCase() === 'z' && (event.shiftKey || !event.target.matches('input,textarea'))) { event.preventDefault(); void action(event.shiftKey ? 'redo' : 'undo').catch(error => toast(error.message)); }
    }, options);
    let dragged = '';
    root.addEventListener('dragstart', event => { const unit = event.target.closest('[data-p-unit]'); if (unit) { dragged = unit.dataset.pUnit; event.dataTransfer.setData('text/plain', dragged); event.dataTransfer.effectAllowed = 'move'; } }, options);
    root.addEventListener('dragover', event => { if (dragged && event.target.closest('[data-p-unit]')) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }, options);
    root.addEventListener('drop', event => {
      const target = event.target.closest('[data-p-unit]'); if (!target || !dragged) return; event.preventDefault(); const from = dragged; dragged = '';
      if (from === target.dataset.pUnit) return;
      mutateDraft(() => { const parsed = current()[ui.unitChannel], selected = ui.selected.has(from) ? ui.selected : new Set([from]); const moving = parsed.units.filter(u => selected.has(u.id)), rest = parsed.units.filter(u => !selected.has(u.id)), index = rest.findIndex(u => u.id === target.dataset.pUnit); if (index >= 0) { rest.splice(index, 0, ...moving); current()[ui.unitChannel] = rebuildPrompt(parsed, rest); } });
    }, options);
    const media = globalThis.window?.matchMedia?.('(min-width: 1000px)');
    media?.addEventListener?.('change', () => { if(ui.materialsOpen===null)syncMaterials(); }, options);
    const modal = root.querySelector('[data-p-dialog]');
    if (ui.leaf === 'prompt') promptAi.mount(root); else {promptAi.unmount();references.close();}
    if (modal && root.isConnected) { modal.showModal(); modal.addEventListener('cancel', () => { ui.confirm = null; ui.editor = null; ui.preview = null; ui.randomHistory=false; }, options); }
    window.addEventListener('beforeunload', event => { if (dirty) { backup(); event.preventDefault(); event.returnValue = ''; } }, options);
  }
  function unmount() { listeners?.abort(); promptAi.unmount(); references.close(); root = null; if (dirty) void flush(); }
  function openFromAsset({ positive = '', negative = '', source = '', title = '', authoring_format = 'natural', sourceReference = null }) {
    if (!positive.trim() && !negative.trim()) { toast(tr('sourceEmpty')); return false; }
    const value = { positive, negative, source: String(source).slice(0, 1000), title: String(title || source).slice(0, 160), authoring_format, sourceReference };
    if (!initialized) { pendingAssets.push(value); void boot(); } else openHandoff(value);
    navigate('composer', 'prompt'); ui.leaf = 'prompt';
  }
  return { render, mount, unmount, openFromAsset };
}
