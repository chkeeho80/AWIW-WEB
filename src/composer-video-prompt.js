import { t } from './i18n.js';
import './locales/composer-video-prompt.js';

const STORAGE = 'awiw.composer.video.prompt-assist.v1';
const CACHE_LIMIT = 50;
const tr = (key, values) => t(`composerVideoPrompt.${key}`, values);
const bounded = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
const active = value => ['queued', 'running', 'finishing'].includes(value?.status);
const contextKey = value => value?.environmentId && value?.projectId && value?.sceneId ? JSON.stringify([value.environmentId, value.projectId, value.sceneId, value.mode, value.sourceId || '', value.continuation || false]) : '';
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const duration = value => Number.isFinite(value) && value > 0 && value <= 120 ? value : null;
const promptSnapshot = value => ({ prompt: bounded(value?.prompt, 16000), intent: bounded(value?.intent, 2000), model: bounded(value?.model, 1400), sourceName: bounded(value?.sourceName, 1024), usePrompt: value?.usePrompt !== false, durationSeconds: duration(value?.durationSeconds), includeAudio: value?.includeAudio === true });

// These records contain text and opaque image IDs only, separate from video settings.
export function restoreVideoPromptAssistance(value) {
  const records = {};
  if (value?.records && typeof value.records === 'object' && !Array.isArray(value.records)) {
    for (const [key, row] of Object.entries(value.records).slice(-CACHE_LIMIT)) {
      let identity;
      try { identity = JSON.parse(key); } catch { continue; }
      if (!Array.isArray(identity) || identity.length !== 6 || identity.slice(0, 3).some(item => typeof item !== 'string' || !item || item.length > 1024) || !['text', 'image'].includes(identity[3]) || typeof identity[4] !== 'string' || identity[4].length > 1024 || typeof identity[5] !== 'boolean' || !row || typeof row !== 'object') continue;
      const snapshot = row.snapshot && typeof row.snapshot === 'object' ? promptSnapshot(row.snapshot) : null;
      records[key] = { intent: bounded(row.intent, 2000), model: bounded(row.model, 1400), seed: number(row.seed), maxLength: number(row.maxLength) >= 64 && number(row.maxLength) <= 2048 ? number(row.maxLength) : null, suggestion: typeof row.suggestion === 'string' && row.suggestion.length <= 16000 ? row.suggestion : '', snapshot, usePrompt: typeof row.usePrompt === 'boolean' ? row.usePrompt : null, retainedPrompt: bounded(row.retainedPrompt, 16000), touchedAt: Number.isFinite(row.touchedAt) ? row.touchedAt : 0, undo: typeof row.undo?.before === 'string' && typeof row.undo?.after === 'string' ? { before: bounded(row.undo.before, 16000), after: bounded(row.undo.after, 16000) } : null };
    }
  }
  const run = value?.run;
  const restoredRun = run && typeof run.environmentId === 'string' && run.environmentId.length <= 1024 && typeof run.promptId === 'string' && run.promptId && run.promptId.length <= 1024 && active(run) && Object.hasOwn(records, run.contextKey) && run.snapshot && typeof run.snapshot === 'object' ? { environmentId: run.environmentId, promptId: run.promptId, status: run.status, contextKey: run.contextKey, snapshot: promptSnapshot(run.snapshot) } : null;
  return { records, run: restoredRun };
}

export function createVideoPromptAssistant({ fetcher = (...args) => fetch(...args), storage, escapeHtml, getContext = () => ({}), applyPrompt = () => false, onBusyChange = () => {}, openModels = () => {}, pollMs = 2000, embedded = false } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])));
  let saved;
  try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  const restored = restoreVideoPromptAssistance(saved), records = restored.records, catalogs = new Map();
  let run = restored.run, host, controller, timer, polling = false, submitting = false, canceling = false, currentKey = '', previousPrompt = '', opened = false, advancedOpened = false, error = '', connectionWarning = '', storageError = false, confirmation = false, fingerprint = '', viewKey = '', catalogRead = 0, lifecycle = 0;
  const context = () => getContext() || {};
  const busy = () => submitting || active(run);
  const entry = () => records[currentKey];
  const catalog = () => catalogs.get(context().environmentId);
  const visible = () => !embedded || opened;
  const route = (environmentId, suffix) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/prompt-assist${suffix}`;
  const request = async (environmentId, suffix, body, signal) => {
    const response = await fetcher(route(environmentId, suffix), { ...(signal ? { signal } : {}), method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || data.error || tr('connectionError'));
    return data;
  };
  function persist() {
    const keys = Object.keys(records).sort((a, b) => records[a].touchedAt - records[b].touchedAt);
    while (keys.length > CACHE_LIMIT) { const index = keys.findIndex(key => key !== currentKey && key !== run?.contextKey); if (index < 0) break; delete records[keys.splice(index, 1)[0]]; }
    try { if (!storage?.setItem) throw new Error('Storage unavailable'); storage.setItem(STORAGE, JSON.stringify({ records, run: active(run) ? run : null })); storageError = false; } catch { storageError = true; }
  }
  function dirtyResult() { const row = entry(), value = context(), prompt = bounded(value.prompt, 16000); return Boolean(row?.snapshot && ((row.snapshot.prompt !== prompt && row.undo?.after !== prompt) || row.snapshot.intent !== row.intent || row.snapshot.usePrompt !== useScenePrompt() || duration(row.snapshot.durationSeconds) !== duration(value.durationSeconds) || Boolean(row.snapshot.includeAudio) !== (value.includeAudio === true))); }
  function previousImagePrompt(value = context()) {
    if (value.mode !== 'image' || !value.sourceId || !value.prompt) return false;
    return Object.entries(records).some(([key, row]) => {
      const sameText = row.undo?.after === value.prompt || row.snapshot?.prompt === value.prompt;
      if (key === currentKey || !sameText) return false;
      const identity = JSON.parse(key);
      return identity[0] === value.environmentId && identity[1] === value.projectId && identity[2] === value.sceneId && identity[3] === 'image' && identity[4] !== value.sourceId;
    });
  }
  function retainedImagePrompt(value = context()) { return Boolean(value.prompt && (entry()?.retainedPrompt === value.prompt || previousImagePrompt(value))); }
  function useScenePrompt() { return entry()?.usePrompt === true; }
  function unsupportedReason() {
    const value = context();
    return value.continuation ? tr('continuationHelp') : value.mode !== 'image' ? tr('imageModeHelp') : !value.sourceId || !value.sourceReady ? tr('chooseImageHelp') : '';
  }
  function canGenerate() { const value = context(), row = entry(), info = catalog(), validNumbers = [...(host?.querySelectorAll('[data-cvp-field="seed"],[data-cvp-field="maxLength"]') || [])].every(field => field.value !== '' && field.validity.valid); return Boolean(visible() && row && !value.disabled && !busy() && !unsupportedReason() && validNumbers && info?.ready && info.models.includes(row.model)); }
  function markup() {
    const panel = embedded ? 'div' : 'details';
    return `<${panel} class="cv-prompt-assist" data-cvp-panel${embedded ? opened ? '' : ' hidden' : opened ? ' open' : ''}>${embedded ? '' : `<summary>${esc(tr('title'))}</summary>`}<div class="cv-prompt-assist-body">${embedded ? '' : `<p class="cv-muted cv-small">${esc(tr('help'))}</p>`}<p class="cv-muted cv-small" data-cvp-source hidden></p><p class="cv-small cv-prompt-assist-source-warning" data-cvp-source-changed role="status" hidden></p><label class="field"><span>${esc(tr('intent'))}</span><textarea data-cvp-field="intent" maxlength="2000" rows="2" placeholder="${esc(tr('intentPlaceholder'))}"></textarea></label><label class="cv-check"><input type="checkbox" data-cvp-use-prompt>${esc(tr('usePrompt'))}</label><div data-cvp-model></div><details class="cv-prompt-assist-advanced"><summary>${esc(tr('advanced'))}</summary><div class="cv-two"><label class="field"><span>${esc(tr('seed'))}</span><input data-cvp-field="seed" type="number" min="0" max="${Number.MAX_SAFE_INTEGER}" step="1"></label><label class="field"><span>${esc(tr('maxLength'))}</span><input data-cvp-field="maxLength" type="number" min="64" max="2048" step="1"></label></div><p class="cv-muted cv-small">${esc(tr('maxLengthHelp'))}</p></details><p class="cv-muted cv-small" data-cvp-readiness role="status"></p><div class="cv-actions"><button type="button" class="button" data-cvp-action="generate">${esc(tr('generate'))}</button><button type="button" class="button" data-cvp-action="refresh">${esc(tr('refresh'))}</button><button type="button" class="button" data-cvp-action="models" hidden>${esc(tr('models'))}</button><button type="button" class="button" data-cvp-action="cancel" hidden>${esc(tr('cancel'))}</button></div><p class="cv-muted cv-small" data-cvp-progress role="status" hidden></p><p class="cv-error cv-small" data-cvp-error role="alert" hidden></p><p class="cv-muted cv-small" data-cvp-storage role="status" hidden>${esc(tr('storageError'))}</p><div class="cv-prompt-assist-result" data-cvp-result hidden><p class="cv-muted cv-small" data-cvp-result-source hidden></p><label class="field"><span>${esc(tr('suggestion'))}</span><textarea data-cvp-suggestion readonly rows="5" aria-label="${esc(tr('suggestion'))}"></textarea></label><p class="cv-muted cv-small" data-cvp-changed hidden>${esc(tr('changed'))}</p><label class="cv-check" data-cvp-confirm-label hidden><input type="checkbox" data-cvp-confirm>${esc(tr('confirm'))}</label><div class="cv-actions"><button type="button" class="button" data-cvp-action="apply">${esc(tr('apply'))}</button></div><p class="cv-muted cv-small" data-cvp-applied role="status" hidden>${esc(tr('applied'))}</p></div><div class="cv-actions"><button type="button" class="button" data-cvp-action="undo" hidden>${esc(tr('undo'))}</button></div></div></${panel}>`;
  }
  function paint() {
    const slot = host?.matches?.('[data-cv-prompt-assist]') ? host : host?.querySelector('[data-cv-prompt-assist]'); if (!slot) return;
    const value = context(), row = entry(), info = catalog();
    if (!slot.querySelector('[data-cvp-panel]') || viewKey !== currentKey) { slot.innerHTML = markup(); slot.querySelector('.cv-prompt-assist-advanced').open=advancedOpened; viewKey = currentKey; }
    const panel = slot.querySelector('[data-cvp-panel]'); if (embedded) panel.hidden = !opened; else if (panel.open !== opened) panel.open = opened;
    const field = key => slot.querySelector(`[data-cvp-field="${key}"]`);
    const sourceLabel = slot.querySelector('[data-cvp-source]'); sourceLabel.hidden = embedded || !value.sourceName; sourceLabel.textContent = value.sourceName ? tr('source', { name: value.sourceName }) : '';
    const usePrompt = slot.querySelector('[data-cvp-use-prompt]'); usePrompt.checked = useScenePrompt(value); usePrompt.disabled = !row || Boolean(value.disabled) || busy();
    const sourceWarning = slot.querySelector('[data-cvp-source-changed]'); sourceWarning.hidden = !retainedImagePrompt(value); sourceWarning.textContent = tr(usePrompt.checked ? 'sourceChanged' : 'previousPromptExcluded');
    for (const [key, next] of [['intent', row?.intent || ''], ['seed', row?.seed ?? info?.defaults?.seed ?? 0], ['maxLength', row?.maxLength ?? info?.defaults?.maxLength ?? 512]]) { const element = field(key); if (element.value !== String(next) && document.activeElement !== element) element.value = next; element.disabled = !row || Boolean(value.disabled); }
    for (const key of ['seed', 'maxLength']) { const element = field(key), limit = info?.limits?.[key]; element.setAttribute('form','awiw-video-prompt-options'); if (limit) { element.min = limit.min; element.max = limit.max; } }
    const modelSlot = slot.querySelector('[data-cvp-model]'), models = info?.models || [];
    const modelMarkup = models.length > 1 ? `<label class="field"><span>${esc(tr('model'))}</span><select data-cvp-field="model">${row?.model && !models.includes(row.model) ? `<option value="${esc(row.model)}" selected disabled>${esc(row.model)} · ${esc(tr('missing'))}</option>` : ''}${models.map(model => `<option value="${esc(model)}"${model === row?.model ? ' selected' : ''}>${esc(model)}</option>`).join('')}</select></label>` : `<p class="cv-muted cv-small">${esc(tr('model'))}${row?.model || models[0] ? ` · <strong>${esc(row?.model || models[0])}</strong>` : ''}</p>`;
    if (modelSlot.dataset.markup !== modelMarkup) { modelSlot.innerHTML = modelMarkup; modelSlot.dataset.markup = modelMarkup; }
    if (field('model')) field('model').disabled = Boolean(value.disabled) || busy();
    const action = name => slot.querySelector(`[data-cvp-action="${name}"]`);
    action('generate').disabled = !canGenerate(); action('generate').textContent = tr(submitting ? 'submitting' : 'generate');
    action('refresh').disabled = Boolean(info?.checking) || !value.environmentId;
    action('models').hidden = !info || info.ready;
    action('cancel').hidden = !active(run); action('cancel').disabled = canceling; action('cancel').textContent = tr(canceling ? 'canceling' : 'cancel');
    const unsupported = unsupportedReason();
    slot.querySelector('[data-cvp-readiness]').textContent = unsupported || (!value.environmentId ? tr('environmentHelp') : info?.checking ? tr('checking') : info?.ready ? tr('ready') : info?.reason || tr('unavailable'));
    const progress = slot.querySelector('[data-cvp-progress]'); progress.hidden = !busy(); progress.textContent = busy() ? tr(run && run.contextKey !== currentKey ? 'otherSceneRunning' : submitting ? 'submitting' : run?.status === 'queued' ? 'queued' : run?.status === 'finishing' ? 'finishing' : 'running') + (connectionWarning ? ` ${tr('connectionRetry')} ${connectionWarning}` : '') : '';
    const errorNode = slot.querySelector('[data-cvp-error]'); errorNode.hidden = !error; errorNode.textContent = error;
    slot.querySelector('[data-cvp-storage]').hidden = !storageError;
    slot.querySelector('[data-cvp-result]').hidden = !row?.suggestion;
    const resultSource = slot.querySelector('[data-cvp-result-source]'); resultSource.hidden = !row?.snapshot?.sourceName; resultSource.textContent = row?.snapshot?.sourceName ? tr('resultSource', { name: row.snapshot.sourceName }) : '';
    const suggestion = slot.querySelector('[data-cvp-suggestion]'); if (suggestion.value !== (row?.suggestion || '')) suggestion.value = row?.suggestion || '';
    const applied = Boolean(row?.suggestion && row.suggestion === value.prompt);
    const dirty = !applied && dirtyResult(); slot.querySelector('[data-cvp-changed]').hidden = !dirty; slot.querySelector('[data-cvp-confirm-label]').hidden = !dirty; slot.querySelector('[data-cvp-confirm]').checked = confirmation;
    slot.querySelector('[data-cvp-applied]').hidden = !applied;
    action('apply').disabled = !visible() || !row?.suggestion || applied || Boolean(value.disabled) || busy() || dirty && !confirmation;
    action('undo').hidden = !row?.undo || row.undo.after !== value.prompt; action('undo').disabled = !visible() || Boolean(value.disabled) || busy();
  }
  function sync() {
    const value = context(), next = contextKey(value), changed = next !== currentKey;
    if (changed) {
      const previous = currentKey ? JSON.parse(currentKey) : null, identity = next ? JSON.parse(next) : null;
      const imageChanged = previous && identity && previous.slice(0, 4).every((item, index) => item === identity[index]) && identity[3] === 'image' && previous[4] !== identity[4];
      const retainedPrompt = imageChanged && value.prompt && previousPrompt === value.prompt ? bounded(value.prompt, 16000) : '';
      currentKey = next; previousPrompt = bounded(value.prompt, 16000); confirmation = false; error = '';
      if (next && !records[next]) records[next] = { intent: '', model: '', seed: null, maxLength: null, suggestion: '', snapshot: null, usePrompt: null, retainedPrompt: '', undo: null, touchedAt: Date.now() };
      if (entry()) { if (retainedPrompt) entry().retainedPrompt = retainedPrompt; entry().touchedAt = Date.now(); persist(); }
    }
    const nextFingerprint = JSON.stringify([bounded(value.prompt, 16000), entry()?.intent || '', useScenePrompt(), duration(value.durationSeconds), value.includeAudio === true]); if (nextFingerprint !== fingerprint) { fingerprint = nextFingerprint; confirmation = false; }
    if (previousPrompt !== value.prompt) { previousPrompt = bounded(value.prompt, 16000); confirmation = false; }
    if (entry()?.retainedPrompt && entry().retainedPrompt !== value.prompt) { entry().retainedPrompt = ''; persist(); }
    if (entry()?.undo && entry().undo.after !== value.prompt) { entry().undo = null; persist(); }
    const info = catalog(); if (entry() && info?.models?.length && (!entry().model || info.models.length === 1 && !info.models.includes(entry().model))) { entry().model = info.models.includes(info.defaults?.model) ? info.defaults.model : info.models[0]; persist(); }
    paint();
    if (opened && value.environmentId && !catalog()) void refresh();
    if (host && active(run) && !timer && !polling) schedule();
  }
  async function refresh() {
    const environmentId = context().environmentId; if (!environmentId || catalog()?.checking) return;
    const read = ++catalogRead, old = catalogs.get(environmentId); catalogs.set(environmentId, { ...old, checking: true }); paint();
    try { const value = await request(environmentId, '/catalog', undefined, controller?.signal); if (read !== catalogRead) return; catalogs.set(environmentId, { ...value, ready: value.ready === true, models: (value.models || []).filter(model => typeof model === 'string'), checking: false }); sync(); }
    catch (caught) { if (read !== catalogRead || caught.name === 'AbortError') return; catalogs.set(environmentId, { ready: false, models: [], checking: false, reason: caught.message }); paint(); }
  }
  function schedule() { clearTimeout(timer); timer = undefined; if (!host || !active(run)) return; timer = setTimeout(() => { timer = undefined; void poll(); }, pollMs); timer.unref?.(); }
  async function poll() {
    if (!active(run) || polling || !host) return;
    polling = true; const target = run, own = lifecycle;
    try {
      const value = await request(target.environmentId, '/jobs/' + encodeURIComponent(target.promptId), undefined, controller?.signal), job = value.job || value;
      if (run !== target || own !== lifecycle) return;
      error = '';
      const warning = job.connectionError || value.connectionError;
      connectionWarning = typeof warning === 'string' ? bounded(warning, 2000) : bounded(warning?.message, 2000);
      // ComfyUI's completion event can precede history publication. Keep the
      // request until the server has finalized its actual text output.
      const wrongSource = typeof job.settings?.sourceId === 'string' && job.settings.sourceId !== JSON.parse(target.contextKey)[4];
      run.status = wrongSource ? 'failed' : job.status === 'complete' && job.suggestionPending === true ? 'finishing' : job.status;
      if (!active(run)) {
        const row = records[target.contextKey];
        if (wrongSource) { if (row) { row.suggestion = ''; row.snapshot = null; } if (target.contextKey === currentKey) error = tr('sourceMismatch'); }
        else if (job.status === 'complete' && row) { const oversized = typeof job.suggestion === 'string' && job.suggestion.length > 16000, suggestion = oversized ? '' : bounded(job.suggestion, 16000).trim(); if (suggestion) { row.suggestion = suggestion; row.snapshot = target.snapshot; row.undo = null; row.touchedAt = Date.now(); } else if (target.contextKey === currentKey) error = oversized ? tr('oversizedResult') : typeof job.error === 'string' ? bounded(job.error, 2000) : bounded(job.error?.message, 2000) || tr('emptyResult'); }
        if (!wrongSource && target.contextKey === currentKey && job.status !== 'complete') error = typeof job.error === 'string' ? bounded(job.error, 2000) : bounded(job.error?.message, 2000) || tr(job.status === 'canceled' ? 'canceled' : 'failed');
        run = null; connectionWarning = ''; onBusyChange();
      }
      persist(); paint();
    } catch (caught) { if (own === lifecycle && caught.name !== 'AbortError') { error = caught.message; paint(); } }
    finally { if (own === lifecycle) { polling = false; schedule(); } }
  }
  async function generate() {
    if (!visible()) return;
    if (contextKey(context()) !== currentKey) { sync(); return; }
    if (!canGenerate()) return;
    const value = context(), row = entry(), info = catalog(), targetKey = currentKey;
    row.usePrompt = useScenePrompt(value);
    const settings = { model: row.model, intent: row.intent, prompt: row.usePrompt ? bounded(value.prompt, 16000) : '', sourceId: value.sourceId, seed: row.seed ?? info.defaults?.seed ?? 0, maxLength: row.maxLength ?? info.defaults?.maxLength ?? 512,
      ...(duration(value.durationSeconds) !== null ? { durationSeconds: duration(value.durationSeconds) } : {}), ...(typeof value.includeAudio === 'boolean' ? { includeAudio: value.includeAudio } : {}) };
    const snapshot = { prompt: bounded(value.prompt, 16000), intent: settings.intent, model: settings.model, sourceName: bounded(value.sourceName, 1024), usePrompt: row.usePrompt, durationSeconds: duration(value.durationSeconds), includeAudio: value.includeAudio === true };
    submitting = true; confirmation = false; error = ''; connectionWarning = ''; paint(); onBusyChange();
    try {
      // A context change never cancels native ComfyUI work. Keep its ID so the user can cancel it explicitly.
      const result = await request(value.environmentId, '/generate', { settings }), job = result.job || result, promptId = job.promptId || result.prompt_id;
      if (!promptId) throw new Error(tr('missingJob'));
      run = { environmentId: value.environmentId, promptId, status: active(job) ? job.status : 'queued', contextKey: targetKey, snapshot }; persist();
    } catch (caught) { if (targetKey === currentKey) error = caught.message; }
    finally { submitting = false; paint(); onBusyChange(); if (host && active(run)) void poll(); }
  }
  async function cancel() {
    if (!active(run) || canceling) return;
    canceling = true; const target = run; paint();
    try { const value = await request(target.environmentId, '/jobs/' + encodeURIComponent(target.promptId) + '/cancel', {}), job = value.job; if (run === target && job && !active(job)) { run = null; persist(); error = tr('canceled'); onBusyChange(); } else if (run === target) await poll(); }
    catch (caught) { error = caught.message; }
    finally { canceling = false; paint(); }
  }
  function apply(undo = false) {
    if (!visible()) return;
    if (contextKey(context()) !== currentKey) { sync(); return; }
    const row = entry(), value = context(); if (!row || value.disabled || busy()) return;
    if (undo) { if (!row.undo || row.undo.after !== value.prompt) return; const before = row.undo.before; if (applyPrompt(before, currentKey) === false) return; row.undo = null; }
    else { if (!row.suggestion || row.suggestion === value.prompt || dirtyResult() && !confirmation) return; const before = bounded(value.prompt, 16000); if (applyPrompt(row.suggestion, currentKey) === false) return; row.undo = { before, after: row.suggestion }; }
    confirmation = false; previousPrompt = bounded(context().prompt, 16000); persist(); sync();
  }
  function mount(element) {
    unmount(); host = element; controller = new AbortController(); const signal = controller.signal;
    host.addEventListener('toggle', event => { if(event.target.matches?.('.cv-prompt-assist-advanced')){advancedOpened=event.target.open;return;}if (embedded || !event.target.matches?.('[data-cvp-panel]')) return; opened = event.target.open; if (opened) { sync(); if (!catalog()) void refresh(); } }, { signal, capture: true });
    host.addEventListener('input', event => {
      const field = event.target, row = entry(); if (!visible() || !row || context().disabled || !field.matches?.('[data-cvp-field]')) return;
      const key = field.dataset.cvpField;
      if (key === 'intent') { row.intent = bounded(field.value, 2000); confirmation = false; }
      else if (['seed', 'maxLength'].includes(key)) { const value = field.valueAsNumber, limits = catalog()?.limits?.[key] || { min: key === 'seed' ? 0 : 64, max: key === 'seed' ? Number.MAX_SAFE_INTEGER : 2048 }; if (!Number.isSafeInteger(value) || value < limits.min || value > limits.max) { field.setCustomValidity(tr('invalidNumber')); host.querySelector('[data-cvp-action="generate"]').disabled = true; return; } field.setCustomValidity(''); row[key] = value; }
      row.touchedAt = Date.now(); persist(); paint();
    }, { signal });
    host.addEventListener('change', event => { if (!visible()) return; const field = event.target; if (field.matches?.('[data-cvp-confirm]')) { confirmation = field.checked; paint(); } else if (field.matches?.('[data-cvp-use-prompt]') && entry() && !context().disabled && !busy()) { entry().usePrompt = field.checked; confirmation = false; persist(); paint(); } else if (field.matches?.('[data-cvp-field="model"]') && entry() && !context().disabled && !busy()) { entry().model = bounded(field.value, 1400); persist(); paint(); } }, { signal });
    host.addEventListener('click', event => { const control = event.target.closest?.('[data-cvp-action]'); if (!control || !host.contains(control) || control.disabled) return; const name = control.dataset.cvpAction; if (!visible() && name !== 'cancel') return; if (name === 'generate') void generate(); if (name === 'refresh') void refresh(); if (name === 'cancel') void cancel(); if (name === 'models') openModels(); if (name === 'apply') apply(); if (name === 'undo') apply(true); }, { signal });
    sync(); if (active(run)) void poll();
  }
  function unmount() { clearTimeout(timer); timer = undefined; controller?.abort(); catalogRead++; lifecycle++; for (const [key, info] of catalogs) if (info.checking) catalogs.delete(key); host = null; viewKey = ''; polling = false; }
  function setVisible(value) { opened = Boolean(value); sync(); }
  return { mount, unmount, sync, busy, refresh, setVisible };
}
