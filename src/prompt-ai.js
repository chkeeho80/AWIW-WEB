import { getLocale, t } from './i18n.js';
import './locales/prompt-ai.js';
import { SUBJECT_REPLACEMENT_LIMIT } from './prompts-core.js';

const tr = (key, values) => t(`promptAi.${key}`, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const busyRun = run => ['queued', 'running'].includes(run?.status);
const editOperations = ['remix', 'convert', 'enhance', 'cleanup'];
const editOperation = value => editOperations.includes(value) ? value : 'cleanup';
const hasRemixMaterials = draft => Boolean(draft?.composition?.style || draft?.composition?.overrides?.length);
const subjectReplacement = draft => draft?.subjectReplacement ?? draft?.composition?.subjectReplacement ?? '';
const hasRemixChanges = draft => Boolean(subjectReplacement(draft).trim() || hasRemixMaterials(draft));
const issueText = issue => typeof issue === 'string' ? issue : issue?.message || issue?.reason || (issue?.description ? `${issue.description}${issue.suggestion ? ` — ${issue.suggestion}` : ''}` : issue?.suggestion || issue?.code || '');
const candidateTitle = (candidate, index=0) => candidate.label === 'Refined prompt' ? tr('refined') : /^Candidate \d+$/.test(candidate.label || '') || !candidate.label ? tr('candidate',{number:index+1}) : candidate.label;
const size = bytes => Number(bytes) > 0 ? `${(Number(bytes) / (1024 ** (Number(bytes) >= 1024 ** 3 ? 3 : 2))).toFixed(1)} ${Number(bytes) >= 1024 ** 3 ? 'GiB' : 'MiB'}` : '—';
const button = (action, text, value = '', { disabled = false, primary = false } = {}) => `<button type="button" class="button small-button${primary ? ' primary' : ''}" data-p-ai-action="${action}" data-p-ai-value="${escape(value)}"${disabled ? ' disabled' : ''}>${escape(text)}</button>`;
function runDate(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false }).format(date) : '';
}
function modelView(model) {
  let licenseUrl = '';
  try { const url = new URL(model.licenseUrl); if (url.protocol === 'https:' && !url.username && !url.password) licenseUrl = url.href; } catch {}
  return `<li>${escape(model.name || model.label || model.id)}${model.bytes || model.sizeBytes ? ` · ${escape(size(model.bytes || model.sizeBytes))}` : ''}${licenseUrl ? ` · <a href="${escape(licenseUrl)}" target="_blank" rel="noopener noreferrer">${escape(model.license || tr('license'))}</a>` : ''}</li>`;
}

export function promptAiCandidateHandoff(run, candidate) {
  const title = candidate.label || run.input?.topic || tr('title');
  const date = String(run.createdAt || '').slice(0,19).replace('T',' ');
  return { title: title.slice(0,160), positive: candidate.positive || '', negative: run.input?.promptOnly ? '' : candidate.negative || '', authoring_format: run.input?.outputFormat === 'tags' ? 'tags' : 'natural', source: `${tr('source', { title })}${date ? ` · ${date} UTC` : ''}`.slice(0,1000) };
}

async function request(route, body) {
  const response = await fetch(`/api/prompts/ai/${route}`, { method: body === undefined ? 'GET' : 'POST', ...(body === undefined ? {} : { headers: { 'Content-Type':'application/json', 'X-AWIW-Request':'1' }, body:JSON.stringify(body) }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || data.message || response.statusText);
  return data;
}

// The panel owns only its own DOM. Polling never remounts Compose or its fields.
export function createPromptAi({ getDraft, setSubjectReplacement, openCandidate, applyRefinement, focusCompose, onExecutionChange = () => {}, toast = () => {}, api = request, pollMs = 1800, scheduleTask = setTimeout, cancelTask = clearTimeout } = {}) {
  const state = { topic:'', feedback:'', requiredPhrases:'', runtime:null, activeRun:null, runs:[], run:null, hidden:true, pending:false, error:'', connectionError:'', applied:new Set(), optionsOpen:false, ideaOpen:null, dialog:null, selectedModelIds:[], settingsModelIds:[], settingsDirty:false, refineSetup:false, operation:'cleanup', refineOutputFormat:'natural' };
  let root = null, events = null, timer = null, epoch = 0, polling = false, lastPoll = 0, savingSettings = false;
  const painted = new WeakMap();

  function runtimeReady() { return !state.connectionError && (state.runtime?.ready === true || state.runtime?.status === 'ready'); }
  function runtimeBusy() { return ['preparing','downloading','verifying','extracting','installing'].includes(state.runtime?.status); }
  function busy() { return state.pending || busyRun(state.activeRun); }
  const errorMessage = () => state.connectionError || state.error;
  function execution() {
    const current=busyRun(state.activeRun) ? state.activeRun : null, preparing=runtimeBusy()&&!current, active=busy()||preparing, disconnected=!!state.connectionError;
    // A pending new request has no observed stages or start time yet. History is
    // only an elapsed-time source when no current request is being submitted.
    const run=current || (!active ? state.run : null);
    const status=disconnected ? 'disconnected' : active ? current?.status === 'queued' ? 'queued' : 'running' : state.error ? 'failed' : run?.status === 'canceled' ? 'canceled' : run?.status === 'failed' ? 'failed' : 'ready';
    const start=Date.parse(run?.startedAt), end=active ? Date.now() : Date.parse(run?.finishedAt);
    const title=disconnected ? tr('retry') : tr(preparing?'preparing':current?.phase || 'preparingRun');
    const preparation=state.runtime?.preparation || state.runtime?.progress;
    const value=preparing?preparation?.downloadedBytes ?? preparation?.completedBytes:current?.completedStages, max=preparing?preparation?.totalBytes:current?.totalStages;
    return {state:status,active,runId:current?.id || '',cancelAction:preparing?'cancel-prepare':'cancel',canCancel:!disconnected&&(preparing||Boolean(current?.id)),title:active ? title.startsWith('promptAi.')?tr('activeRequest'):title : '',detail:errorMessage(),value:active&&!disconnected?value ?? null:null,max:active&&!disconnected?max ?? null:null,elapsedMs:!disconnected&&!preparing&&Number.isFinite(start)&&Number.isFinite(end)&&end>=start?end-start:null};
  }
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
  function readinessView() {
    if(runtimeReady())return '';
    const label=!state.runtime ? 'loading' : state.runtime.supported===false ? 'unsupported' : runtimeBusy() ? 'preparing' : 'notReady';
    return `<p class="p-ai-readiness-note" role="status"><span>${escape(tr(label))}</span>${state.runtime ? button('settings',tr(runtimeBusy()?'settings':'setup')):''}</p>`;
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
  function historyView() {
    if (!state.runs.length) return '';
    return `<label>${escape(tr('history'))}<select data-p-ai-field="history" aria-label="${escape(tr('history'))}"><option value="">${escape(tr('chooseRun'))}</option>${state.runs.map(run => `<option value="${escape(run.id)}"${run.id === state.run?.id && !state.hidden ? ' selected' : ''}>${escape([run.kind === 'refine' ? tr('refineRun') : tr('draftRun'), runDate(run.createdAt), run.input?.topic || run.topic || run.title || run.id].filter(Boolean).join(' · ').slice(0,150))}</option>`).join('')}</select></label><span class="p-ai-note">${escape(tr('savedHistory'))}</span>`;
  }
  function activeView() {
    const active=state.activeRun;
    return busyRun(active) && (state.hidden || active.id!==state.run?.id) ? `<div class="p-ai-progress"><strong role="status">${escape(tr('activeRequest'))}</strong><span>${escape(tr(active.phase || 'queued'))}</span>${button('show-active',tr('showActive'))}${button('cancel',tr('cancel'),active.id)}</div>` : '';
  }
  function candidateView(candidate, index, run) {
    const usable = ['ready','needs_attention','draft'].includes(candidate.status) && !!candidate.positive;
    const finished = !busyRun(run), canApply = usable && (finished || candidate.status === 'ready' || candidate.status === 'needs_attention');
    const applied = state.applied.has(`${run.id}/${candidate.id}`);
    const reviewIssues = candidate.review?.issues || [], validationIssues = candidate.validation?.issues || [];
    const issues = [...reviewIssues, ...validationIssues].map(issueText).filter(Boolean);
    const conflicts = (candidate.review?.sourceConflicts || []).map(item=>`<div class="p-ai-conflict"><p><strong>${escape(tr('originalPassage'))}</strong></p><pre>${escape(item.sourceEvidence)}</pre><p><strong>${escape(tr('resultPassage'))}</strong></p><pre>${escape(item.candidateEvidence)}</pre></div>`).join('');
    const findings = `${reviewIssues.length ? `<p class="p-ai-note">${escape(tr('reviewHelp'))}</p><ul class="p-ai-review-findings">${reviewIssues.map(issue=>`<li><small>${escape(tr(issue?.actionable === false ? 'unverifiedSuggestion' : 'reviewNote'))}</small>${escape(issueText(issue))}</li>`).join('')}</ul>` : ''}${conflicts}${validationIssues.length ? `<h4>${escape(tr('formatCheck'))}</h4><ul>${validationIssues.map(issue=>`<li>${escape(issueText(issue))}</li>`).join('')}</ul>` : ''}`;
    const error = typeof candidate.error === 'string' ? candidate.error : candidate.error?.message;
    const reviewError = ['failed','stale'].includes(candidate.review?.status) ? candidate.review.error || tr('failed') : '';
    const modelName = id => (state.runtime?.models || []).find(model=>model.id===id)?.name || id || '';
    const modelCredits = `${candidate.modelId ? `<p>${escape(tr('writtenBy'))}: ${escape(modelName(candidate.modelId))}</p>` : ''}${candidate.review?.modelId ? `<p>${escape(tr('reviewedBy'))}: ${escape(modelName(candidate.review.modelId))}</p>` : ''}`;
    const applyLabel = run.kind === 'refine' ? (applied ? 'appliedToDraft' : 'applyToDraft') : (applied ? 'applied' : 'apply');
    return `<article class="p-ai-card${applied ? ' is-applied' : ''}"><h3>${escape(candidateTitle(candidate,index))}</h3>${candidate.summary ? `<p>${escape(candidate.summary)}</p>` : ''}${candidate.positive ? `<div><h4>${escape(tr('prompt'))}</h4><pre tabindex="0">${escape(candidate.positive)}</pre></div>` : `<p class="muted">${escape(tr(candidate.status === 'failed' ? 'failed' : 'candidatePending'))}</p>`}${reviewIssues.length ? `<span class="p-ai-review-note">${escape(tr('reviewNote'))}</span>` : ''}${candidate.status === 'needs_attention' ? `<span class="p-ai-notice">${escape(tr('attention'))}</span>` : ''}${error ? `<p class="p-ai-error">${escape(error)}</p>` : ''}${candidate.modelId || candidate.review || issues.length ? `<details data-p-ai-detail="review-${escape(candidate.id)}"><summary>${escape(tr('review'))}</summary>${modelCredits}${candidate.review?.scope==='selected-materials'?`<p class="muted">${getLocale()==='ko'?'선택한 재료와 형식에 한정한 검토입니다.':'This review checks selected materials and output format.'}</p>`:''}<p>${escape(reviewError || candidate.review?.summary || (!candidate.review ? tr('awaitingReview') : issues.length ? '' : tr('reviewClean')))}</p>${findings}${candidate.repairAttempted && candidate.original ? `<h4>${escape(tr('before'))}</h4><pre>${escape(candidate.original.positive)}</pre>` : ''}</details>` : ''}<div class="p-ai-actions">${button('apply',tr(applyLabel),candidate.id,{disabled:!canApply,primary:true})}${run.kind === 'draft' ? button('direction',tr('useDirection'),candidate.id,{disabled:!canApply || busy() || !runtimeReady()}) : ''}</div></article>`;
  }
  function resultsView() {
    if(state.pending && !state.refineSetup)return `<p class="p-ai-note" role="status">${escape(tr('preparingRun'))}</p>`;
    if(state.refineSetup) {
      const draft=getDraft?.() || {};
      return `<div class="p-ai-edit-setup"><div><p class="p-ai-edit-label" id="p-ai-edit-purpose">${escape(tr('editPurpose'))}</p><div class="p-ai-edit-operations" role="group" aria-labelledby="p-ai-edit-purpose">${editOperations.filter(operation=>operation!=='remix'||hasRemixChanges(draft)).map(operation=>`<button type="button" class="button small-button" data-p-ai-action="edit-operation" data-p-ai-value="${operation}" aria-pressed="${state.operation===operation}">${escape(tr(operation))}</button>`).join('')}</div><p class="p-ai-note">${escape(tr(`${state.operation}Help`))}</p></div><label>${escape(tr('targetFormat'))}<select data-p-ai-field="refineOutputFormat">${['natural','tags'].map(format=>`<option value="${format}"${format===state.refineOutputFormat?' selected':''}>${escape(tr(format))}</option>`).join('')}</select></label></div><p class="p-ai-note">${escape(tr('refineHelp'))}</p><article class="p-ai-card"><h3>${escape(tr('currentCombination'))}</h3><pre>${escape(draft.positive || '')}</pre></article>${hasRemixMaterials(draft)?`<article class="p-ai-card"><h3>${escape(tr('remixMaterials'))}</h3>${[draft.composition.style,...(draft.composition.overrides || [])].filter(Boolean).map(item=>`<p><strong>${escape(item.name||item.category)}</strong></p><pre>${escape(item.text)}</pre>`).join('')}</article>`:''}`;
    }
    const run = state.run;
    if (!run || state.dialog !== 'candidates') return '';
    const running = busyRun(run), phase = running ? run.phase || 'queued' : run.status;
    const error = typeof run.error === 'string' ? run.error : run.error?.message;
    return `${run.kind === 'refine' ? `<p class="p-ai-edit-summary">${escape(tr(editOperation(run.input?.operation)))} · ${escape(tr(run.input?.outputFormat==='tags'?'tags':'natural'))}</p>` : ''}<div class="p-ai-progress"><strong role="status">${escape(tr(phase))}</strong>${run.totalStages ? `<span class="muted">${escape(tr('stages',{done:run.completedStages || 0,total:run.totalStages}))}</span>` : ''}${running ? button('cancel',tr('cancel'),run.id) : ''}</div>${error ? `<p class="p-ai-error">${escape(error)}</p>` : ''}<div class="p-ai-candidates${run.kind === 'refine' ? ' is-refine' : ''}">${(run.candidates || []).map((candidate,index)=>candidateView(candidate,index,run)).join('')}</div>${(run.candidates || []).some(candidate=>candidate.positive) ? `<p class="p-ai-note">${escape(tr(run.kind==='refine'?'refinementApplyHelp':'applyHelp'))}</p>` : ''}${!running && run.kind === 'draft' ? `<div class="p-ai-actions">${button('regenerate',tr('regenerate'),'',{disabled:busy() || !runtimeReady()})}</div>` : ''}`;
  }
  function render({collapsed=false}={}) {
    return `<details class="p-ai-idea" data-p-ai-idea${(state.ideaOpen??!collapsed)?' open':''}><summary>${escape(tr('title'))}<span>${escape(tr('generate'))}</span></summary><section class="p-ai p-ai-compact" data-p-ai aria-label="${escape(tr('title'))}"><div class="p-ai-topic-row"><label>${escape(tr('topic'))}<textarea rows="2" data-p-ai-field="topic" maxlength="4000" placeholder="${escape(tr('topicPlaceholder'))}">${escape(state.topic)}</textarea></label>${button('generate',tr('generate'),'',{primary:true,disabled:busy() || !runtimeReady()})}</div><div data-p-ai-readiness>${readinessView()}</div><details class="p-ai-options" data-p-ai-options${state.optionsOpen?' open':''}><summary>${escape(tr('options'))}</summary><div><label>${escape(tr('feedback'))}<textarea data-p-ai-field="feedback" maxlength="4000" placeholder="${escape(tr('feedbackPlaceholder'))}">${escape(state.feedback)}</textarea></label><label>${escape(tr('requirements'))}<textarea data-p-ai-field="requiredPhrases" maxlength="6000">${escape(state.requiredPhrases)}</textarea><small>${escape(tr('requirementsHelp'))}</small></label></div></details><p class="p-ai-error" data-p-ai-error role="alert"${state.error?'':' hidden'}>${escape(state.error)}</p><div data-p-ai-active>${activeView()}</div></section></details>${renderDialogs()}`;
  }
  function renderToolbar() {
    return `<div class="p-ai-toolbar" data-p-ai-toolbar>${button('settings',tr('settings'))}${button('show-results',tr('candidates'))}</div>`;
  }
  function renderDraftTools() {
    return `<div class="p-ai-draft-tools">${button('refine-setup',tr('aiEdit'),'',{disabled:busy() || !runtimeReady()})}</div>`;
  }
  function renderSettings() {
    return `<dialog class="p-ai-dialog p-ai-settings-dialog" data-p-ai-dialog="settings" aria-labelledby="p-ai-settings-title"><header><h2 id="p-ai-settings-title">${escape(tr('settings'))}</h2>${button('close-dialog',tr('close'))}</header><div class="p-ai-dialog-body"><div data-p-ai-model-settings>${modelSettingsView()}</div><section class="p-ai-runtime" data-p-ai-runtime>${runtimeView()}</section><p class="p-ai-error" data-p-ai-modal-error role="alert"${state.error?'':' hidden'}>${escape(state.error)}</p></div></dialog>`;
  }
  function renderDialogs() {
    return `${renderSettings()}<dialog class="p-ai-dialog p-ai-candidates-dialog" data-p-ai-dialog="candidates" aria-labelledby="p-ai-candidates-title"><header><div><h2 id="p-ai-candidates-title">${escape(tr(state.refineSetup || state.run?.kind === 'refine' ? 'aiEdit' : 'chooseCandidate'))}</h2><p data-p-ai-apply-help>${escape(tr(state.refineSetup || state.run?.kind === 'refine' ? 'refinementApplyHelp' : 'applyHelp'))}</p></div>${button('dismiss',tr('close'))}</header><div class="p-ai-dialog-body"><div class="p-ai-history" data-p-ai-history>${historyView()}</div>${subjectReplacementView()}<div class="p-ai-results" data-p-ai-results>${resultsView() || `<p class="p-ai-note">${escape(tr('emptyCandidates'))}</p>`}</div><label class="p-ai-feedback">${escape(tr('feedback'))}<textarea rows="2" data-p-ai-field="feedback" maxlength="4000" placeholder="${escape(tr('feedbackPlaceholder'))}">${escape(state.feedback)}</textarea></label><div class="p-ai-actions" data-p-ai-refine-confirm${state.refineSetup?'':' hidden'}>${button('refine',tr('runEdit'),'',{primary:true,disabled:busy() || !runtimeReady()})}</div><p class="p-ai-error" data-p-ai-modal-error role="alert"${state.error?'':' hidden'}>${escape(state.error)}</p></div></dialog>`;
  }
  function subjectReplacementView() {
    const value=subjectReplacement(getDraft?.());
    return `<section class="p-ai-subject-replacement" data-p-ai-subject-replacement${state.refineSetup && typeof setSubjectReplacement==='function'?'':' hidden'} aria-labelledby="p-ai-subject-replacement-label"><div><label id="p-ai-subject-replacement-label" for="p-ai-subject-replacement">${escape(tr('subjectReplacement'))}</label>${button('clear-subject-replacement',tr('clearSubjectReplacement'),'',{disabled:!value})}</div><textarea id="p-ai-subject-replacement" data-p-ai-field="subjectReplacement" rows="2" maxlength="${SUBJECT_REPLACEMENT_LIMIT}" placeholder="${escape(tr('subjectReplacementPlaceholder'))}" aria-describedby="p-ai-subject-replacement-help">${escape(value)}</textarea><p class="p-ai-note" id="p-ai-subject-replacement-help">${escape(tr('subjectReplacementHelp'))}</p></section>`;
  }
  function syncDraft({subjectChanged=false}={}) {
    const draft=getDraft?.() || {};
    if(state.refineSetup && subjectChanged){
      if(hasRemixChanges(draft))state.operation='remix';
      else if(state.operation==='remix')state.operation='cleanup';
    }
    paint();
  }
  function syncDialogs() {
    for(const name of ['settings','candidates']) {
      const dialog=root?.querySelector(`[data-p-ai-dialog="${name}"]`);
      if(dialog && state.dialog!==name && dialog.open)dialog.close?.();
    }
    const current=state.dialog && root?.querySelector(`[data-p-ai-dialog="${state.dialog}"]`);
    if(current && !current.open)current.showModal?.();
  }
  function paint() {
    if (!root?.isConnected) return;
    onExecutionChange(execution());
    const subjectPanel=root.querySelector('[data-p-ai-subject-replacement]');
    if(subjectPanel){
      subjectPanel.hidden=!state.refineSetup || typeof setSubjectReplacement!=='function';
      const value=subjectReplacement(getDraft?.()),field=subjectPanel.querySelector('[data-p-ai-field="subjectReplacement"]');
      if(field && field.value!==value)field.value=value;
      const clear=subjectPanel.querySelector('[data-p-ai-action="clear-subject-replacement"]');if(clear)clear.disabled=!value;
    }
    const update = (selector, html) => { const node = root.querySelector(selector); if (!node || painted.get(node) === html) return; const expanded = [...(node.querySelectorAll?.('details[open][data-p-ai-detail]') || [])].map(item=>item.dataset.pAiDetail); node.innerHTML = html; painted.set(node,html); for (const item of node.querySelectorAll?.('[data-p-ai-detail]') || []) if (expanded.includes(item.dataset.pAiDetail)) item.open=true; };
    update('[data-p-ai-runtime]',runtimeView());
    update('[data-p-ai-readiness]',readinessView());
    const settings=root.querySelector('[data-p-ai-model-settings]');
    if(!settings?.contains?.(globalThis.document?.activeElement))update('[data-p-ai-model-settings]',modelSettingsView());
    update('[data-p-ai-results]',resultsView() || `<p class="p-ai-note">${escape(tr('emptyCandidates'))}</p>`);
    update('[data-p-ai-active]',activeView());
    // Keep an open native select and keyboard focus stable while results stream.
    const history = root.querySelector('[data-p-ai-history]');
    if (history && !history.contains?.(globalThis.document?.activeElement)) { update('[data-p-ai-history]',historyView()); history.hidden = !state.runs.length; }
    const message=errorMessage(),error = root.querySelector('[data-p-ai-error]'); if (error) { error.textContent=message; error.hidden=!message; }
    for(const error of root.querySelectorAll?.('[data-p-ai-modal-error]') || []) { error.textContent=message; error.hidden=!message; }
    for (const action of ['generate','refine']) { const node=root.querySelector(`[data-p-ai-action="${action}"]`); if (node) node.disabled=busy() || !runtimeReady(); }
    const saveSettings=root.querySelector('[data-p-ai-action="save-settings"]'); if(saveSettings)saveSettings.disabled=busy() || runtimeBusy() || !state.settingsDirty || !validPair();
    const refineSetup=root.querySelector('[data-p-ai-action="refine-setup"]'); if(refineSetup)refineSetup.disabled=busy() || !runtimeReady();
    const refineConfirm=root.querySelector('[data-p-ai-refine-confirm]'); if(refineConfirm)refineConfirm.hidden=!state.refineSetup;
    const refining=state.refineSetup || state.run?.kind==='refine';
    const dialogTitle=root.querySelector('#p-ai-candidates-title'); if(dialogTitle)dialogTitle.textContent=tr(refining?'aiEdit':'chooseCandidate');
    const applyHelp=root.querySelector('[data-p-ai-apply-help]'); if(applyHelp)applyHelp.textContent=tr(refining?'refinementApplyHelp':'applyHelp');
    for(const node of root.querySelectorAll?.('[data-p-ai-field="model-0"],[data-p-ai-field="model-1"]') || [])node.disabled=busy() || runtimeBusy();
    syncDialogs();
  }
  function keepRun(run) {
    if (!run?.id) return;
    const index=state.runs.findIndex(item=>item.id===run.id);
    if(index>=0) state.runs[index]=run; else state.runs.unshift(run);
    if(busyRun(run)) state.activeRun=run; else if(state.activeRun?.id===run.id) state.activeRun=null;
  }
  function schedule() { cancelTask(timer); if(root?.isConnected) timer=scheduleTask(()=>void poll(), busyRun(state.activeRun)||runtimeBusy() ? pollMs : Math.max(pollMs,7000)); }
  async function poll() {
    if(polling) { schedule(); return; }
    const token=epoch; polling=true;
    try {
      const data=await api('status'); if(token!==epoch) return;
      setRuntime(data.runtime,data.preferences); state.activeRun=data.activeRun || null; state.runs=data.runs || state.runs; lastPoll=Date.now();
      if(!state.run && state.activeRun)state.run=state.activeRun;
      if(state.run?.id && (busyRun(state.run) || state.activeRun?.id===state.run.id)) {
        const requestedId=state.run.id, next=await api(`runs/${encodeURIComponent(requestedId)}`); if(token!==epoch) return;
        const nextRun=next.run || next; if(state.run?.id===requestedId)state.run=nextRun; keepRun(nextRun);
      }
      state.connectionError=''; paint();
    } catch(error) { if(token===epoch) { state.connectionError=tr('requestError',{message:error.message}); paint(); } }
    finally { polling=false; if(token===epoch) schedule(); }
  }
  async function start(kind, { previousRun, candidateId }={}) {
    if(busy() || state.connectionError) return;
    const draft=getDraft?.() || {}, previous=previousRun?.input;
    const topic=kind==='refine' ? draft.title || '' : previous?.topic || state.topic.trim();
    if(kind==='draft' && !topic) throw new Error(tr('needsTopic'));
    if(kind==='refine' && !draft.positive?.trim()) throw new Error(tr('needsDraft'));
    const outputFormat=kind==='refine' ? (state.refineSetup ? state.refineOutputFormat : draft.authoring_format || 'natural') : previous?.outputFormat || draft.authoring_format || 'natural';
    state.pending=true; state.error=''; state.dialog='candidates'; state.hidden=false; state.refineSetup=false; paint();
    try {
      const input={kind,topic,feedback:state.feedback,outputFormat,promptOnly:true,negative:'',language:getLocale(),requiredPhrases:[...new Set([...(previous?.requiredPhrases || []),...state.requiredPhrases.split('\n').map(value=>value.trim()).filter(Boolean)])]};
      if(state.selectedModelIds.length===2)input.modelIds=[...state.selectedModelIds];
      if(kind==='refine' && draft.composition)input.composition=draft.composition;
      if(kind==='refine' && draft.sourceSignature)input.sourceSignature=draft.sourceSignature;
      if(kind==='refine') { input.positive=draft.positive || ''; input.operation=editOperation(state.operation); }
      if(previousRun) { input.previousRunId=previousRun.id; if(candidateId) input.selectedCandidateId=candidateId; }
      const result=await api('runs',input); state.run=result.run || result; keepRun(state.run);
    } finally { state.pending=false; paint(); schedule(); }
  }
  async function action(name,value) {
    const token=epoch;
    state.error='';
    try {
      if(name==='generate') await start('draft');
      if(name==='refine') await start('refine');
      if(name==='clear-subject-replacement' && typeof setSubjectReplacement==='function'){setSubjectReplacement('');syncDraft({subjectChanged:true});root?.querySelector('[data-p-ai-field="subjectReplacement"]')?.focus?.({preventScroll:true});return;}
      if(name==='refine-setup') { if(busy())return; const draft=getDraft?.() || {}; if(!draft.positive?.trim())throw new Error(tr('needsDraft')); state.refineSetup=true;state.operation=hasRemixChanges(draft)?'remix':'cleanup';state.refineOutputFormat=draft.authoring_format==='tags'?'tags':'natural';state.dialog=runtimeReady()?'candidates':'settings';state.hidden=!runtimeReady(); }
      if(name==='edit-operation' && state.refineSetup) { state.operation=editOperation(value);paint();root?.querySelector(`[data-p-ai-action="edit-operation"][data-p-ai-value="${state.operation}"]`)?.focus?.({preventScroll:true});return; }
      if(name==='settings') { state.dialog='settings'; state.hidden=true; state.settingsModelIds=[...state.selectedModelIds]; state.settingsDirty=false; }
      if(name==='save-settings') {
        if(busy() || runtimeBusy())return;
        if(!validPair())throw new Error(tr('distinctModels'));
        const modelIds=[...state.settingsModelIds];savingSettings=true;state.pending=true;paint();
        try { const data=await api('preferences',{modelIds});if(token!==epoch||!root)return;const unchanged=JSON.stringify(state.settingsModelIds)===JSON.stringify(modelIds);state.settingsDirty=!unchanged;setRuntime(data.runtime,data.preferences);if(unchanged)toast(tr('settingsSaved'),{kind:'success'}); }
        finally { if(token===epoch){savingSettings=false;state.pending=false;} }
      }
      if(name==='regenerate' || name==='direction') await start('draft',{previousRun:state.run,candidateId:name==='direction'?value:undefined});
      if(name==='prepare' || name==='cancel-prepare') { if(name==='prepare' && (state.settingsDirty || busy()))return; state.pending=true; paint(); try { const data=await api(`runtime/${name==='prepare'?'prepare':'cancel'}`,{}); setRuntime(data.runtime || data,data.preferences); } finally { state.pending=false; } schedule(); }
      if(name==='refresh') await poll();
      if(name==='show-results' || name==='show-active') {
        const id=name==='show-active'?state.activeRun?.id:state.run?.id || state.activeRun?.id || state.runs[0]?.id;
        state.dialog='candidates'; state.hidden=false; state.refineSetup=false;
        if(id) { const data=await api(`runs/${encodeURIComponent(id)}`); state.run=data.run||data; }
      }
      if(name==='cancel') { const result=await api(`runs/${encodeURIComponent(value)}/cancel`,{}); state.run=result.run || result; keepRun(state.run); }
      if(name==='dismiss' || name==='close-dialog') { state.hidden=true; state.dialog=null; }
      if(name==='apply') {
        const candidate=state.run?.candidates?.find(item=>item.id===value);
        if(!candidate || !['ready','needs_attention','draft'].includes(candidate.status) || !candidate.positive) return;
        const applyingRun=state.run;
        const apply=applyingRun.kind==='refine' ? applyRefinement : openCandidate;
        if(typeof apply!=='function')throw new Error(tr('applyUnavailable'));
        state.dialog=null; state.hidden=true; syncDialogs();
        try {
          const applied=await apply(promptAiCandidateHandoff(applyingRun,candidate),{run:applyingRun,candidate,input:applyingRun.input});
          if(applied !== false) {
            state.applied.add(`${applyingRun.id}/${candidate.id}`); toast(tr(applyingRun.kind==='refine'?'applyNotice':'openNotice'));
            if(focusCompose)focusCompose();else root?.querySelector('[data-p-source="positive"]')?.focus?.({preventScroll:true});
          } else { state.dialog='candidates'; state.hidden=false; }
        } catch(error) { state.dialog='candidates';state.hidden=false;throw error; }
      }
    } catch(error) { if(name==='save-settings'&&(token!==epoch||error.name==='AbortError'))return;state.error=error.message;if(name==='save-settings')toast(error.message,{kind:'error'}); }
    paint();
  }
  function mount(element) {
    unmount(); root=element; if(!root) return;
    events=new AbortController(); const options={signal:events.signal};
    root.addEventListener('input',event=>{const field=event.target.dataset.pAiField;if(field==='subjectReplacement' && typeof setSubjectReplacement==='function'){setSubjectReplacement(event.target.value.slice(0,SUBJECT_REPLACEMENT_LIMIT));syncDraft({subjectChanged:true});return;}if(['topic','feedback','requiredPhrases'].includes(field)){state[field]=event.target.value;if(field==='feedback')for(const node of root.querySelectorAll?.('[data-p-ai-field="feedback"]')||[])if(node!==event.target)node.value=state.feedback;}},options);
    root.addEventListener('change',event=>{const field=event.target.dataset.pAiField;
      if(field==='model-0' || field==='model-1') { state.settingsModelIds[Number(field.at(-1))]=event.target.value; state.settingsDirty=JSON.stringify(state.settingsModelIds)!==JSON.stringify(state.selectedModelIds); state.error=validPair()?'':tr('distinctModels'); paint(); }
      if(field==='refineOutputFormat' && ['natural','tags'].includes(event.target.value)) { state.refineOutputFormat=event.target.value; paint();root?.querySelector('[data-p-ai-field="refineOutputFormat"]')?.focus?.({preventScroll:true}); }
      if(field==='history' && event.target.value) { const id=event.target.value; void api(`runs/${encodeURIComponent(id)}`).then(data=>{state.run=data.run||data;state.hidden=false;state.dialog='candidates';state.refineSetup=false;paint();}).catch(error=>{state.error=error.message;paint();}); }
    },options);
    root.addEventListener('click',event=>{const control=event.target.closest('[data-p-ai-action]');if(control && root.contains(control) && !control.disabled)void action(control.dataset.pAiAction,control.dataset.pAiValue);},options);
    root.addEventListener('toggle',event=>{if(event.target.matches?.('[data-p-ai-options]'))state.optionsOpen=event.target.open;if(event.target.matches?.('[data-p-ai-idea]'))state.ideaOpen=event.target.open;},{...options,capture:true});
    for(const name of ['settings','candidates']) {
      const dialog=root.querySelector(`[data-p-ai-dialog="${name}"]`);
      dialog?.addEventListener('cancel',event=>{event.preventDefault();state.dialog=null;state.hidden=true;paint();},options);
    }
    paint(); if(Date.now()-lastPoll>1500) void poll(); else schedule();
  }
  function unmount() { epoch++;if(savingSettings){savingSettings=false;state.pending=false;}cancelTask(timer); events?.abort(); for(const dialog of root?.querySelectorAll?.('[data-p-ai-dialog]') || [])if(dialog.open)dialog.close?.(); root=null; }
  return {render,renderToolbar,renderDraftTools,renderSettings,mount,unmount,syncDraft,execution,openRemix:()=>action('refine-setup'),openSettings:()=>action('settings')};
}
