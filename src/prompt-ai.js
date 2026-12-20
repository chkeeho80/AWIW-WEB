import { t } from '../shared/i18n.js';
import './locales/prompt-ai.js';
import { escapeHtml } from '../shared/html-escape.js';
import { appRequest } from '../shared/app-request.js';

const tr = (key, values) => t(`promptAi.${key}`, values);
const escape = escapeHtml;
const busyRun = run => ['queued', 'running'].includes(run?.status);
const size = bytes => Number(bytes) > 0 ? `${(Number(bytes) / (1024 ** (Number(bytes) >= 1024 ** 3 ? 3 : 2))).toFixed(1)} ${Number(bytes) >= 1024 ** 3 ? 'GiB' : 'MiB'}` : '—';
const button = (action, text, value = '', { disabled = false, primary = false } = {}) => `<button type="button" class="button small-button${primary ? ' primary' : ''}" data-p-ai-action="${action}" data-p-ai-value="${escape(value)}"${disabled ? ' disabled' : ''}>${escape(text)}</button>`;
function modelView(model) {
  let licenseUrl = '';
  try { const url = new URL(model.licenseUrl); if (url.protocol === 'https:' && !url.username && !url.password) licenseUrl = url.href; } catch {}
  return `<li>${escape(model.name || model.label || model.id)}${model.bytes || model.sizeBytes ? ` · ${escape(size(model.bytes || model.sizeBytes))}` : ''}${licenseUrl ? ` · <a href="${escape(licenseUrl)}" target="_blank" rel="noopener noreferrer">${escape(model.license || tr('license'))}</a>` : ''}</li>`;
}

async function request(route, body) {
  return appRequest(`/api/prompts/ai/${route}`, { body });
}

// The local writing AI settings dialog: runtime status, download/prepare and
// the two-model selection. It owns only its own DOM; polling repaints parts in place.
export function createPromptAi({ toast = () => {}, api = request, pollMs = 1800, scheduleTask = setTimeout, cancelTask = clearTimeout } = {}) {
  const state = { runtime:null, activeRun:null, pending:false, error:'', connectionError:'', dialog:null, selectedModelIds:[], settingsModelIds:[], settingsDirty:false };
  let root = null, events = null, timer = null, epoch = 0, polling = false, lastPoll = 0, savingSettings = false;
  const painted = new WeakMap();

  function runtimeReady() { return !state.connectionError && (state.runtime?.ready === true || state.runtime?.status === 'ready'); }
  function runtimeBusy() { return ['preparing','downloading','verifying','extracting','installing'].includes(state.runtime?.status); }
  // A writing request started elsewhere (MCP prompt_ai tools) still locks the model choice.
  function busy() { return state.pending || busyRun(state.activeRun); }
  const errorMessage = () => state.connectionError || state.error;
  function setRuntime(runtime, preferences) {
    state.runtime=runtime;
    const pair=preferences?.modelIds || runtime?.selectedModelIds || runtime?.defaultModelIds;
    if(Array.isArray(pair)) { state.selectedModelIds=[...pair]; if(!state.settingsDirty)state.settingsModelIds=[...pair]; }
  }
  function validPair(pair=state.settingsModelIds) {
    if(pair.length!==2 || pair[0]===pair[1])return false;
    const models=state.runtime?.models || [], first=models.find(model=>model.id===pair[0]),second=models.find(model=>model.id===pair[1]);
    const family=model=>String(model?.family || model?.id || '').trim().toLowerCase();
    return Boolean(first && second && family(first)!==family(second));
  }
  function modelSettingsView() {
    const models=state.runtime?.models || [], locked=busy() || runtimeBusy();
    return `<h3>${escape(tr('modelPair'))}</h3><p class="p-ai-note">${escape(tr('modelPairHelp'))}</p><div class="p-ai-model-selectors">${['firstModel','secondModel'].map((key,index)=>`<label>${escape(tr(key))}<select data-p-ai-field="model-${index}"${locked?' disabled':''}><option value="">—</option>${models.map(model=>`<option value="${escape(model.id)}"${model.id===state.settingsModelIds[index]?' selected':''}>${escape(model.name || model.id)} · ${escape(tr(model.installed ? 'installed' : 'downloadNeeded'))}</option>`).join('')}</select></label>`).join('')}</div>${!validPair() && models.length ? `<p class="p-ai-notice">${escape(tr('distinctModels'))}</p>`:''}${locked ? `<p class="p-ai-note">${escape(tr('settingsBusy'))}</p>`:''}<div class="p-ai-actions">${button('save-settings',tr('saveSettings'),'',{disabled:locked || !state.settingsDirty || !validPair(),primary:true})}</div>${state.settingsDirty ? `<p class="p-ai-note">${escape(tr('unsavedSettings'))}</p>`:''}`;
  }
  function runtimeView() {
    const runtime = state.runtime;
    if (!runtime) return `<p class="muted">${escape(tr('loading'))}</p>`;
    const ready = runtimeReady(), preparing = runtimeBusy(), unsupported = runtime.supported === false, vision = runtime.vision || null, visionMissing = Boolean(vision && !vision.ready);
    const models = (runtime.models || []).filter(model => !state.selectedModelIds.length || state.selectedModelIds.includes(model.id)), progress = runtime.preparation || runtime.progress || {};
    const done = progress.downloadedBytes ?? progress.completedBytes ?? 0, total = progress.totalBytes || 0;
    const downloadTotal = runtime.downloadBytes || models.filter(model=>!model.installed).reduce((sum, model) => sum + Number(model.bytes || model.sizeBytes || 0), runtime.runtime?.installed ? 0 : Number(runtime.runtime?.bytes || 0)) + (visionMissing ? Number(vision.bytes || 0) : 0);
    const problem = typeof runtime.error === 'string' ? runtime.error : runtime.error?.message;
    const environment=[runtime.runtime?.platform,runtime.runtime?.backend].filter(Boolean).join(' · ');
    return `<h3>${escape(tr('setup'))}</h3><p>${escape(tr(ready && !visionMissing ? 'ready' : preparing ? 'preparing' : ready ? 'visionMissing' : 'notReady'))}</p>${environment?`<p class="p-ai-note">${escape(tr('local'))} · ${escape(environment)}</p>`:''}<p>${escape(tr('setupHelp'))}</p>${models.length ? `<ul class="p-ai-models">${models.map(modelView).join('')}</ul>` : ''}${(!ready || visionMissing) && downloadTotal ? `<p>${escape(tr('downloadSize',{size:size(downloadTotal)}))}</p>` : ''}${preparing ? `<p role="status">${escape(progress.label || progress.current || progress.file || '')}${total ? ` · ${escape(tr('downloadProgress',{done:size(done),total:size(total)}))}` : ''}</p><progress ${total ? `max="${total}" value="${Math.min(done,total)}"` : ''} aria-label="${escape(tr('preparing'))}"></progress>` : ''}${unsupported ? `<p>${escape(runtime.unsupportedReason || tr('unsupported'))}</p>` : ''}${problem ? `<p class="p-ai-error">${escape(problem)}</p>` : ''}<div class="prompt-v2-toolbar">${(!ready || visionMissing) && !preparing ? button('prepare',tr('prepare'),'',{disabled:unsupported || busy() || state.settingsDirty}) : ''}${preparing ? button('cancel-prepare',tr('cancelDownload')) : ''}${button('refresh',tr('retry'),'',{disabled:state.pending})}</div>`;
  }
  function renderSettings() {
    return `<dialog class="p-ai-dialog p-ai-settings-dialog" data-p-ai-dialog="settings" aria-labelledby="p-ai-settings-title"><header><h2 id="p-ai-settings-title">${escape(tr('settings'))}</h2>${button('close-dialog',tr('close'))}</header><div class="p-ai-dialog-body"><div data-p-ai-model-settings>${modelSettingsView()}</div><section class="p-ai-runtime" data-p-ai-runtime>${runtimeView()}</section><p class="p-ai-error" data-p-ai-modal-error role="alert"${state.error?'':' hidden'}>${escape(state.error)}</p></div></dialog>`;
  }
  function syncDialog() {
    const dialog=root?.querySelector('[data-p-ai-dialog="settings"]');
    if(!dialog)return;
    if(state.dialog!=='settings' && dialog.open)dialog.close?.();
    if(state.dialog==='settings' && !dialog.open)dialog.showModal?.();
  }
  function paint() {
    if (!root?.isConnected) return;
    const update = (selector, html) => { const node = root.querySelector(selector); if (!node || painted.get(node) === html) return; node.innerHTML = html; painted.set(node,html); };
    update('[data-p-ai-runtime]',runtimeView());
    // Keep an open native select and keyboard focus stable while status polls.
    const settings=root.querySelector('[data-p-ai-model-settings]');
    if(!settings?.contains?.(globalThis.document?.activeElement))update('[data-p-ai-model-settings]',modelSettingsView());
    const message=errorMessage();
    for(const error of root.querySelectorAll?.('[data-p-ai-modal-error]') || []) { error.textContent=message; error.hidden=!message; }
    const saveSettings=root.querySelector('[data-p-ai-action="save-settings"]'); if(saveSettings)saveSettings.disabled=busy() || runtimeBusy() || !state.settingsDirty || !validPair();
    for(const node of root.querySelectorAll?.('[data-p-ai-field="model-0"],[data-p-ai-field="model-1"]') || [])node.disabled=busy() || runtimeBusy();
    syncDialog();
  }
  function schedule() { cancelTask(timer); if(root?.isConnected) timer=scheduleTask(()=>void poll(), busyRun(state.activeRun)||runtimeBusy() ? pollMs : Math.max(pollMs,7000)); }
  async function poll() {
    if(polling) { schedule(); return; }
    const token=epoch; polling=true;
    try {
      const data=await api('status'); if(token!==epoch) return;
      setRuntime(data.runtime,data.preferences); state.activeRun=data.activeRun || null; lastPoll=Date.now();
      state.connectionError=''; paint();
    } catch(error) { if(token===epoch) { state.connectionError=tr('requestError',{message:error.message}); paint(); } }
    finally { polling=false; if(token===epoch) schedule(); }
  }
  async function action(name) {
    const token=epoch;
    state.error='';
    try {
      if(name==='settings') { state.dialog='settings'; state.settingsModelIds=[...state.selectedModelIds]; state.settingsDirty=false; }
      if(name==='save-settings') {
        if(busy() || runtimeBusy())return;
        if(!validPair())throw new Error(tr('distinctModels'));
        const modelIds=[...state.settingsModelIds];savingSettings=true;state.pending=true;paint();
        try { const data=await api('preferences',{modelIds});if(token!==epoch||!root)return;const unchanged=JSON.stringify(state.settingsModelIds)===JSON.stringify(modelIds);state.settingsDirty=!unchanged;setRuntime(data.runtime,data.preferences);if(unchanged)toast(tr('settingsSaved'),{kind:'success'}); }
        finally { if(token===epoch){savingSettings=false;state.pending=false;} }
      }
      if(name==='prepare' || name==='cancel-prepare') { if(name==='prepare' && (state.settingsDirty || busy()))return; state.pending=true; paint(); try { const data=await api(`runtime/${name==='prepare'?'prepare':'cancel'}`,{}); setRuntime(data.runtime || data,data.preferences); } finally { state.pending=false; } schedule(); }
      if(name==='refresh') await poll();
      if(name==='close-dialog') state.dialog=null;
    } catch(error) { if(name==='save-settings'&&(token!==epoch||error.name==='AbortError'))return;state.error=error.message;if(name==='save-settings')toast(error.message,{kind:'error'}); }
    paint();
  }
  function mount(element) {
    unmount(); root=element; if(!root) return;
    events=new AbortController(); const options={signal:events.signal};
    root.addEventListener('change',event=>{const field=event.target.dataset.pAiField;
      if(field==='model-0' || field==='model-1') { state.settingsModelIds[Number(field.at(-1))]=event.target.value; state.settingsDirty=JSON.stringify(state.settingsModelIds)!==JSON.stringify(state.selectedModelIds); state.error=validPair()?'':tr('distinctModels'); paint(); }
    },options);
    root.addEventListener('click',event=>{const control=event.target.closest('[data-p-ai-action]');if(control && root.contains(control) && !control.disabled)void action(control.dataset.pAiAction);},options);
    root.querySelector('[data-p-ai-dialog="settings"]')?.addEventListener('cancel',event=>{event.preventDefault();state.dialog=null;paint();},options);
    paint(); if(Date.now()-lastPoll>1500) void poll(); else schedule();
  }
  function unmount() { epoch++;if(savingSettings){savingSettings=false;state.pending=false;}cancelTask(timer); events?.abort(); for(const dialog of root?.querySelectorAll?.('[data-p-ai-dialog]') || [])if(dialog.open)dialog.close?.(); root=null; }
  return {renderSettings,mount,unmount,openSettings:()=>action('settings')};
}
