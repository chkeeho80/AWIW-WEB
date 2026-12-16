import { t, getLocale } from './i18n.js';
import './locales/video-ideas.js';
import { composerExecutionRequest } from './composer-execution-environment.js';

const STORAGE = 'awiw.composer.video.ideas.v1', LIMIT = 50;
const tr = (key, values) => t(`videoIdeas.${key}`, values);
const text = (value, limit = 2000) => typeof value === 'string' ? value.slice(0, limit) : '';
const legacyDuplicateError = 'The local AI repeated a motion or camera concept. Three materially different video concepts are required.';
const failureMessage = (value, code) => code === 'video-ideas-revision-output-exhausted' ? tr('invalidRevision') : code === 'video-ideas-output-exhausted' ? tr('invalid') : code === 'video-ideas-diversity-exhausted' || text(value).trim() === legacyDuplicateError ? tr('differentPlansFailed') : text(value);
const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\\/:\u0000-\u001f]/.test(value);
const active = run => ['queued', 'running'].includes(run?.status);
const terminal = status => ['complete', 'failed', 'canceled', 'interrupted'].includes(status);
const modelId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(value) ? value : '';
const modelCredit = value => modelId(value?.id) ? { id: value.id, name: text(value.name, 240) || value.id } : null;
const hasImages = value => ['image', 'reference'].includes(value?.mode);
const referenceIds = value => Array.isArray(value?.referenceSourceIds) ? value.referenceSourceIds : [];
// The retired ID remains readable only so saved idea history survives. Its
// composer context is disabled; new reference work uses FastH3.
const validReferences = value => ['fasth3-omni','minimax-h3-ref2va'].includes(value?.recipeId) && referenceIds(value).length > 0 && referenceIds(value).length <= 9
  && referenceIds(value).every(opaque) && new Set(referenceIds(value)).size === referenceIds(value).length && !value.sourceId && !value.lastSourceId;
const identity = value => value && [value.environmentId, value.projectId, value.sceneId, value.recipeId].every(opaque) && ['text', 'image', 'reference'].includes(value.mode)
  && (!value.sourceId || opaque(value.sourceId)) && (!value.lastSourceId || value.mode==='image'&&opaque(value.lastSourceId)) && (value.mode !== 'reference' || validReferences(value))
  ? JSON.stringify([value.environmentId, value.projectId, value.sceneId, value.recipeId, value.mode, value.sourceId || '', Boolean(value.continuation),
    ...(value.mode === 'reference' ? [[...value.referenceSourceIds]] : value.lastSourceId ? [value.lastSourceId] : [])]) : '';
const executionEnvironment = value => value?.executionEnvironmentId || value?.environmentId || '';
const catalogKey = value => JSON.stringify([identity(value), executionEnvironment(value),value?.executionRuntimeState,value?.executionBinding?.identity,value?.executionBinding?.profileRevision]);
const snapshot = value => ({ prompt: text(value?.prompt, 16000), idea: text(value?.idea), usePrompt: value?.usePrompt === true, duration: Number.isFinite(value?.duration) ? value.duration : 0, includeAudio: value?.includeAudio === true });
const kind = run => run?.kind === 'prompt' || run?.input?.operation === 'prompt' ? 'prompt' : run?.kind === 'revision' || run?.input?.operation === 'revision' ? 'revision' : 'ideas';
function singlePrompt(value) {
  return opaque(value?.runId) && typeof value.prompt === 'string' && value.prompt.trim() && value.prompt.length <= 16000 && value.snapshot
    ? { prompt: value.prompt, runId: value.runId, snapshot: snapshot(value.snapshot), model: modelCredit(value.model) } : null;
}
function candidates(value, count = 3) {
  if (!Array.isArray(value) || value.length !== count || new Set(value.map(item => item?.approachId)).size !== count || new Set(value.map(item => item?.id)).size !== count) return [];
  return value.every(item => opaque(item?.id) && ['action', 'camera', 'atmosphere'].includes(item.approachId) && ['title', 'summary', 'motion', 'camera', 'prompt'].every(key => typeof item[key] === 'string' && item[key].trim() && item[key].length <= (key === 'prompt' ? 16000 : 2000)) && Array.isArray(item.beats) && item.beats.length === 3 && item.beats.every((beat, index) => beat?.phase === ['start', 'middle', 'end'][index] && typeof beat.description === 'string' && beat.description.trim() && beat.description.length <= 2000)) ? value.map(item => ({ id: item.id, approachId: item.approachId, title: item.title, summary: item.summary, motion: item.motion, camera: item.camera, beats: item.beats.map(beat => ({ phase: beat.phase, description: beat.description })), prompt: item.prompt })) : [];
}
function revision(value) {
  const candidate = candidates(value?.candidate ? [value.candidate] : [], 1)[0];
  return candidate && opaque(value.runId) && value.snapshot ? { candidate, runId: value.runId, snapshot: snapshot(value.snapshot), model: modelCredit(value.model) } : null;
}
export function restoreVideoIdeas(value) {
  const records = Object.create(null);
  for (const [key, row] of Object.entries(value?.records || {}).slice(-LIMIT)) {
    let parts; try { parts = JSON.parse(key); } catch { continue; }
    if (!Array.isArray(parts) || ![7,8].includes(parts.length) || key !== identity({ environmentId: parts[0], projectId: parts[1], sceneId: parts[2], recipeId: parts[3], mode: parts[4], sourceId: parts[5], continuation: parts[6],
      ...(parts[4] === 'reference' ? {referenceSourceIds:parts[7]} : {lastSourceId:parts[7]}) }) || typeof parts[6] !== 'boolean' || !row || typeof row !== 'object') continue;
    const drafts = Object.fromEntries(Object.entries(row.revisionDrafts || {}).slice(-12).filter(([name, value]) => name.length <= 2100 && typeof value === 'string').map(([name, value]) => [name, text(value)]));
    records[key] = { single: singlePrompt(row.single), idea: text(row.idea), usePrompt: row.usePrompt === true, candidates: candidates(row.candidates), snapshot: row.snapshot ? snapshot(row.snapshot) : null, runId: opaque(row.runId) ? row.runId : '', lastRunId: opaque(row.lastRunId) ? row.lastRunId : '', model: modelCredit(row.model), selection: revision(row.selection), revision: revision(row.revision), revisionDrafts: drafts, status: terminal(row.status) ? row.status : '', error: text(row.error), errorCode: text(row.errorCode, 80), undo: typeof row.undo?.before === 'string' && typeof row.undo?.after === 'string' ? { before: text(row.undo.before, 16000), after: text(row.undo.after, 16000) } : null, touchedAt: Number.isFinite(row.touchedAt) ? row.touchedAt : 0 };
  }
  const run = value?.run;
  return { records, modelChoices: { text: modelId(value?.modelChoices?.text), image: modelId(value?.modelChoices?.image), ...(modelId(value?.modelChoices?.reference)?{reference:modelId(value.modelChoices.reference)}:{}) }, run: active(run) && opaque(run.id) && records[run.key] && run.snapshot ? { id: run.id, key: run.key, kind: kind(run), baseRunId: opaque(run.baseRunId) ? run.baseRunId : '', candidateId: opaque(run.candidateId) ? run.candidateId : '', status: run.status, phase: text(run.phase, 80), snapshot: snapshot(run.snapshot), model: modelCredit(run.model), completedStages: 0 } : null };
}

export function createVideoIdeasAssistant({ fetcher = (...args) => fetch(...args), storage, escapeHtml, getContext = () => ({}), applyPrompt = () => false, onBusyChange = () => {}, openSetup = () => {}, pollMs = 2000, embedded = false } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])));
  let saved; try { saved = JSON.parse(storage?.getItem(STORAGE) || 'null'); } catch {}
  const restored = restoreVideoIdeas(saved), records = restored.records, modelChoices = restored.modelChoices, checked = new Set();
  let run = restored.run, remoteRun, host, controller, timer, currentKey = '', viewKey = '', locale = '', opened = false, info, checking = false, submitting = false, submittingKind = '', canceling = false, polling = false, confirmation = false, error = '', errorCode = '', storageError = false, warning = '', fingerprint = '', lifecycle = 0, statusRead = 0;
  const context = () => getContext() || {}, entry = () => records[currentKey], busy = () => submitting || active(run) || active(remoteRun);
  const request = async (suffix, body, signal) => {
    const response = await fetcher(`/api/video/ideas${suffix}`, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-AWIW-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), ...(signal ? { signal } : {}) });
    const data = await response.json(); if (!response.ok) throw Object.assign(new Error(text(data.error?.message || data.error) || tr('connection')), { code: text(data.errorCode || data.error?.code, 80) }); return data;
  };
  function persist() {
    const keys = Object.keys(records).sort((a, b) => records[a].touchedAt - records[b].touchedAt);
    while (keys.length > LIMIT) { const index = keys.findIndex(key => key !== currentKey && key !== run?.key); if (index < 0) break; delete records[keys.splice(index, 1)[0]]; }
    try { if (!storage?.setItem) throw new Error('Storage unavailable'); storage.setItem(STORAGE, JSON.stringify({ records, modelChoices, run: active(run) ? run : null })); storageError = false; } catch { storageError = true; }
  }
  function reason(allowEmpty = false) {
    const value = context();
    if (value.mode === 'reference' && referenceIds(value).length === 0) return tr('referenceNeeded');
    return !currentKey ? tr('context') : value.mode === 'reference' && value.referenceReady !== true ? tr('referenceImages') : value.mode === 'image' && (!value.sourceId || !value.sourceReady) ? tr(value.continuation ? 'continuation' : 'image') : value.lastSourceId&&value.lastSourceReady!==true ? tr('endingImage') : !allowEmpty && value.mode === 'text' && !(entry()?.idea.trim() || value.prompt?.trim()) ? tr('ideaNeeded') : '';
  }
  const isComfy = model => model?.provider === 'comfy';
  const unverified = model => isComfy(model) && model.compatibility === 'unverified';
  const models = () => (Array.isArray(info?.runtime?.models) ? info.runtime.models : []).filter(model => modelId(model?.id) && (!isComfy(model) || model.environmentId === executionEnvironment(context())));
  const modelIssue = model => !model ? 'modelUnavailable' : model.installed !== true ? 'modelNotPrepared' : hasImages(context()) && !unverified(model) && !model.vision ? 'textModelOnly' : hasImages(context()) && !unverified(model) && model.vision.installed !== true ? 'modelNeedsVision' : context().mode === 'reference' && !isComfy(model) && referenceIds(context()).length > 6 ? 'modelReferenceLimit' : context().mode === 'reference' && isComfy(model) && referenceIds(context()).length > 1 && model.supportsEndingFrame !== true ? 'modelReferencesUnsupported' : isComfy(model) && context().lastSourceId && model.supportsEndingFrame !== true ? 'modelEndingUnsupported' : isComfy(model) && model.available !== true ? 'comfyOffline' : '';
  const compatible = model => !modelIssue(model);
  const selectedModelId = () => modelChoices[context().mode] || modelId(hasImages(context()) ? info?.imageModelId : info?.textModelId);
  const selectedModel = () => models().find(model => model.id === selectedModelId());
  const selectedIsComfy = () => isComfy(selectedModel()) || selectedModelId().startsWith('comfy-te-');
  const executionFields = value => composerExecutionRequest({executionBinding:selectedIsComfy()?value.executionBinding:null},opaque(value.executionEnvironmentId)?{executionEnvironmentId:value.executionEnvironmentId}:{});
  const ready = () => compatible(selectedModel()) && (isComfy(selectedModel()) || info?.runtime?.preparation?.status !== 'running' && Boolean(info?.runtime?.ready || info?.runtime?.runtime?.installed || info?.runtime?.runtime?.fallbackInstalled));
  const creditFor = input => modelCredit({ id: input?.modelId, name: text(input?.modelName, 240) || models().find(model => model.id === input?.modelId)?.name });
  const visible = () => !embedded || opened;
  const dirtySnapshot = captured => Boolean(captured && (captured.idea !== entry()?.idea || captured.usePrompt !== (hasImages(context()) && entry()?.usePrompt === true) || captured.duration !== Number(context().duration) || captured.includeAudio !== (context().includeAudio === true) || captured.prompt !== context().prompt && entry()?.undo?.after !== context().prompt));
  const dirty = () => dirtySnapshot(entry()?.snapshot) || dirtySnapshot(entry()?.revision?.snapshot) || dirtySnapshot(entry()?.single?.snapshot);
  const selectionKey = () => entry()?.selection ? JSON.stringify([entry().selection.runId, entry().selection.candidate.id]) : '';
  const canRevise = () => Boolean(canGenerate() && entry()?.selection && text(entry().revisionDrafts[selectionKey()]).trim());
  const canGenerate = () => Boolean(visible() && entry() && !context().disabled && !busy() && !checking && !reason() && ready());
  const canWrite = () => Boolean(visible() && entry() && !context().disabled && !busy() && !checking && !reason(true) && ready());
  function markup() {
    const panel = embedded ? 'div' : 'details';
    return `<${panel} class="cv-ideas" data-cvi-panel${embedded ? opened ? '' : ' hidden' : opened ? ' open' : ''}>${embedded ? '' : `<summary>${esc(tr('title'))}</summary>`}<div class="cv-ideas-body">${embedded ? '' : `<p class="cv-muted">${esc(tr('help'))}</p>`}<details class="cv-ideas-settings" data-cvi-settings><summary><img class="icon cv-ideas-settings-chevron" src="/public/icons/chevron-right.svg" alt="" aria-hidden="true"><span>${esc(tr('model'))}</span><span data-cvi-settings-model></span></summary><div class="cv-ideas-model"><label class="cv-ideas-model-field"><span>${esc(tr('model'))}</span><select data-cvi-model aria-label="${esc(tr('model'))}"></select></label><p class="cv-muted" data-cvi-model-note hidden></p><p class="cv-muted" data-cvi-reference-note hidden></p><p class="cv-muted" data-cvi-active-model role="status" hidden></p></div></details><label class="field"><span>${esc(tr('idea'))}</span><textarea data-cvi-idea maxlength="2000" rows="2" placeholder="${esc(tr('placeholder'))}"></textarea></label><label class="cv-ideas-confirm" data-cvi-guidance-label><input type="checkbox" data-cvi-guidance>${esc(tr('guidance'))}</label><p class="cv-muted" data-cvi-readiness role="status"></p><div class="cv-actions cv-ai-write-actions"><button type="button" class="button" data-cvi-action="write">${esc(tr('writePrompt'))}</button><button type="button" class="button" data-cvi-action="generate">${esc(tr('suggest'))}</button><button type="button" class="button" data-cvi-action="refresh">${esc(tr('refresh'))}</button><button type="button" class="button" data-cvi-action="setup" hidden>${esc(tr('setup'))}</button><button type="button" class="button" data-cvi-action="cancel" hidden>${esc(tr('cancel'))}</button></div><p class="cv-muted" data-cvi-progress role="status" hidden></p><p class="cv-error" data-cvi-error role="alert" hidden></p><p class="cv-muted" data-cvi-storage hidden>${esc(tr('storage'))}</p><p class="cv-muted" data-cvi-changed hidden>${esc(tr('changed'))}</p><label class="cv-ideas-confirm" data-cvi-confirm-label hidden><input type="checkbox" data-cvi-confirm>${esc(tr('confirm'))}</label><section class="cv-ideas-card" data-cvi-single hidden><div class="cv-ideas-card-heading"><strong>${esc(tr('singlePrompt'))}</strong><button type="button" class="button" data-cvi-action="apply-prompt">${esc(tr('applyPrompt'))}</button></div><p class="cv-ideas-model-credit" data-cvi-single-model></p><div class="cv-ideas-prompt"><pre data-cvi-single-prompt lang="en"></pre></div></section><div data-cvi-results hidden><p class="cv-ideas-model-credit" data-cvi-result-model></p><p class="cv-muted" data-cvi-duration></p>${embedded ? '' : `<p class="cv-muted">${esc(tr('timing'))}</p>`}<div class="cv-ideas-candidates" data-cvi-candidates></div></div><section class="cv-ideas-revision" data-cvi-revision hidden><div class="cv-ideas-revision-heading"><strong>${esc(tr('revise'))}</strong><span data-cvi-selected-title></span></div>${embedded ? '' : `<p class="cv-muted">${esc(tr('revisionHelp'))}</p>`}<label class="field"><span>${esc(tr('revisionInstruction'))}</span><textarea data-cvi-revision-instruction maxlength="2000" rows="2" placeholder="${esc(tr('revisionPlaceholder'))}"></textarea></label><div class="cv-actions"><button type="button" class="button" data-cvi-action="revise">${esc(tr('requestRevision'))}</button></div><p class="cv-ideas-model-credit" data-cvi-revision-model hidden></p><div data-cvi-revised-result hidden></div></section><p class="cv-muted" data-cvi-applied hidden>${esc(tr('applied'))}</p><div class="cv-actions cv-ai-undo-actions"><button type="button" class="button" data-cvi-action="undo" hidden>${esc(tr('undo'))}</button></div></div></${panel}>`;
  }
  function card(item, revised = false, number) {
    return `<article class="cv-ideas-card${revised ? ' cv-ideas-card-revised' : ''}" data-cvi-card="${esc(item.id)}"><div class="cv-ideas-card-heading"><div><p class="cv-ideas-approach">${esc(tr(revised ? 'revisedPlan' : 'planNumber', { number }))}</p><h4>${esc(item.title)}</h4></div><div class="cv-ideas-card-actions"><button type="button" class="button" data-cvi-action="apply${revised ? '-revision' : ''}" data-cvi-id="${esc(item.id)}">${esc(tr(revised ? 'applyRevision' : 'apply'))}</button>${revised ? '' : `<button type="button" class="button" data-cvi-action="select" data-cvi-id="${esc(item.id)}">${esc(tr('revise'))}</button>`}</div></div><p data-cvi-plan-summary>${esc(item.summary)}</p><details class="cv-ideas-details" data-cvi-plan-details><summary>${esc(tr('details'))}</summary><div class="cv-ideas-details-body"><dl><dt>${esc(tr('motion'))}</dt><dd>${esc(item.motion)}</dd><dt>${esc(tr('cameraLabel'))}</dt><dd>${esc(item.camera)}</dd></dl><ol class="cv-ideas-beats">${item.beats.map(beat => `<li><strong>${esc(tr(beat.phase))}</strong>${esc(beat.description)}</li>`).join('')}</ol><div class="cv-ideas-prompt"><p>${esc(tr('prompt'))}</p><pre lang="en">${esc(item.prompt)}</pre></div></div></details></article>`;
  }
  function paint() {
    const slot = host?.matches?.('[data-cv-video-ideas]') ? host : host?.querySelector('[data-cv-video-ideas]'); if (!slot) return;
    const value = context(), row = entry();
    if (!slot.querySelector('[data-cvi-panel]') || viewKey !== currentKey || locale !== getLocale()) { slot.innerHTML = markup(); viewKey = currentKey; locale = getLocale(); }
    const panel = slot.querySelector('[data-cvi-panel]'); if (embedded) panel.hidden = !opened; else if (panel.open !== opened) panel.open = opened;
    const chooser = slot.querySelector('[data-cvi-model]'), catalog = models(), selectedId = selectedModelId();
    const modelOptions = JSON.stringify([value.mode, value.lastSourceId || '', referenceIds(value).length, selectedId, catalog, Boolean(checking)]);
    if (chooser.dataset.content !== modelOptions) {
      chooser.dataset.content = modelOptions;
      const options = list => list.map(model => {
        const unavailable = modelIssue(model);
        return `<option value="${esc(model.id)}"${unavailable ? ' disabled' : ''}>${esc(text(model.name, 240) || model.id)}${unavailable ? ` · ${esc(tr(unavailable))}` : ''}</option>`;
      }).join('');
      chooser.innerHTML = `${selectedId ? '' : `<option value="" disabled>${esc(tr(checking ? 'checking' : 'chooseModel'))}</option>`}${[false, true].map(comfy => {
        const list = catalog.filter(model => isComfy(model) === comfy);
        return list.length ? `<optgroup label="${esc(tr(comfy ? 'comfyModels' : 'appModels'))}">${options(list)}</optgroup>` : '';
      }).join('')}${selectedId && !catalog.some(model => model.id === selectedId) ? `<option value="${esc(selectedId)}" disabled>${esc(selectedId)} · ${esc(tr('modelUnavailable'))}</option>` : ''}`;
    }
    chooser.value = selectedId;
    const settingsModel = slot.querySelector('[data-cvi-settings-model]'); settingsModel.textContent = text(selectedModel()?.name, 240) || selectedId || tr('chooseModel'); settingsModel.title = settingsModel.textContent;
    chooser.disabled = !row || Boolean(value.disabled) || busy() || checking || !catalog.some(compatible);
    const modelNote = slot.querySelector('[data-cvi-model-note]'); modelNote.hidden = !selectedIsComfy(); modelNote.textContent = tr('comfyCompatibility');
    const referenceNote = slot.querySelector('[data-cvi-reference-note]'); referenceNote.hidden = value.mode !== 'reference';
    referenceNote.textContent = value.mode === 'reference' ? tr(selectedIsComfy() ? 'referenceNativeHelp' : 'referenceAppHelp') : '';
    const activeModel = slot.querySelector('[data-cvi-active-model]'); activeModel.hidden = !active(run) || run.key !== currentKey || !run.model;
    activeModel.textContent = run?.model ? tr('usingModel', { model: run.model.name }) : '';
    const idea = slot.querySelector('[data-cvi-idea]'); if (idea.value !== (row?.idea || '') && idea.ownerDocument.activeElement !== idea) idea.value = row?.idea || ''; idea.disabled = !row || Boolean(value.disabled);
    const guidance = slot.querySelector('[data-cvi-guidance]'); guidance.checked = row?.usePrompt === true; guidance.disabled = !row || Boolean(value.disabled) || busy(); slot.querySelector('[data-cvi-guidance-label]').hidden = !hasImages(value);
    const button = name => slot.querySelector(`[data-cvi-action="${name}"]`);
    button('write').disabled = !canWrite(); button('write').textContent = tr(submittingKind === 'prompt' && submitting ? 'writingPrompt' : value.prompt?.trim() ? 'refinePrompt' : 'writePrompt');
    button('generate').disabled = !canGenerate(); button('generate').textContent = tr(submitting ? 'submitting' : 'suggest'); button('refresh').disabled = checking;
    button('setup').hidden = !info || selectedIsComfy(); button('setup').disabled=busy(); button('cancel').hidden = !active(run) && !active(remoteRun); button('cancel').disabled = canceling; button('cancel').textContent = tr(canceling ? 'canceling' : 'cancel');
    const unavailableModel = modelIssue(selectedModel());
    slot.querySelector('[data-cvi-readiness]').textContent = reason(true) || (checking ? tr('checking') : ready() ? tr(selectedIsComfy() ? 'comfyReady' : 'ready') : unavailableModel === 'modelReferenceLimit' ? tr(unavailableModel) : selectedIsComfy() ? tr(['comfyOffline', 'modelUnavailable'].includes(unavailableModel) ? 'comfyUnavailable' : unavailableModel || 'comfyUnavailable') : info?.textReady && hasImages(value) ? tr('imageAI') : tr('unavailable'));
    const progress = slot.querySelector('[data-cvi-progress]'); progress.hidden = !busy(); progress.textContent = remoteRun || run?.key !== currentKey && active(run) ? tr('other') : submitting ? tr(submittingKind === 'prompt' ? 'writingPrompt' : 'submitting') : run?.kind === 'prompt' ? tr('writingPrompt') : run?.kind === 'revision' ? tr('revising') : run?.status === 'queued' ? tr('queued') : run?.phase === 'repairing' ? tr('repairing') : tr('running', { done: Number(run?.completedStages) || 0 }); if (warning) progress.textContent += ` ${tr('retry')} ${warning}`;
    const failure = error ? failureMessage(error, errorCode) : !submitting && !(active(run) && run.key === currentKey) && terminal(row?.status) && row.status !== 'complete' ? failureMessage(row.error, row.errorCode) || tr(row.status) : '';
    slot.querySelector('[data-cvi-error]').hidden = !failure; slot.querySelector('[data-cvi-error]').textContent = failure; slot.querySelector('[data-cvi-storage]').hidden = !storageError;
    slot.querySelector('[data-cvi-results]').hidden = !row?.candidates.length; slot.querySelector('[data-cvi-duration]').hidden = embedded; slot.querySelector('[data-cvi-duration]').textContent = tr('duration', { duration: new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 }).format(Number(value.duration) || 0) });
    slot.querySelector('[data-cvi-result-model]').textContent = row?.model ? tr('usedModel', { model: row.model.name }) : tr('modelNotRecorded');
    slot.querySelector('[data-cvi-changed]').hidden = !dirty(); slot.querySelector('[data-cvi-confirm-label]').hidden = !dirty(); slot.querySelector('[data-cvi-confirm]').checked = confirmation;
    const list = slot.querySelector('[data-cvi-candidates]'), next = JSON.stringify(row?.candidates || []);
    if (list.dataset.content !== next) { list.dataset.content = next; list.innerHTML = (row?.candidates || []).map((item, index) => card(item, false, index + 1)).join(''); }
    for (const element of list.querySelectorAll('button')) element.disabled = !visible() || Boolean(value.disabled) || busy() || element.dataset.cviAction === 'apply' && dirtySnapshot(row?.snapshot) && !confirmation;
    for (const element of list.querySelectorAll('[data-cvi-card]')) element.dataset.selected = String(element.dataset.cviCard === row?.selection?.candidate.id);
    const single = row?.single, singlePanel = slot.querySelector('[data-cvi-single]'); singlePanel.hidden = !single;
    slot.querySelector('[data-cvi-single-prompt]').textContent = single?.prompt || '';
    slot.querySelector('[data-cvi-single-model]').textContent = single?.model ? tr('usedModel', { model: single.model.name }) : '';
    button('apply-prompt').disabled = !single || !visible() || Boolean(value.disabled) || busy() || dirtySnapshot(single?.snapshot) && !confirmation;
    const revisionPanel = slot.querySelector('[data-cvi-revision]'), selected = row?.selection;
    revisionPanel.hidden = !selected; slot.querySelector('[data-cvi-selected-title]').textContent = selected?.candidate.title || '';
    const instruction = slot.querySelector('[data-cvi-revision-instruction]'), draft = text(row?.revisionDrafts[selectionKey()]);
    if (instruction.value !== draft && instruction.ownerDocument.activeElement !== instruction) instruction.value = draft;
    instruction.disabled = !selected || Boolean(value.disabled) || busy(); button('revise').disabled = !canRevise();
    const revised = slot.querySelector('[data-cvi-revised-result]'), result = row?.revision;
    revised.hidden = !result || result.runId !== selected?.runId || result.candidate.id !== selected?.candidate.id;
    const revisionModel = slot.querySelector('[data-cvi-revision-model]'); revisionModel.hidden = revised.hidden;
    revisionModel.textContent = result?.model ? tr('usedModel', { model: result.model.name }) : tr('modelNotRecorded');
    const resultContent = JSON.stringify(result?.candidate || null);
    if (revised.dataset.content !== resultContent) { revised.dataset.content = resultContent; revised.innerHTML = result ? card(result.candidate, true) : ''; }
    const revisedApply = revised.querySelector('[data-cvi-action=apply-revision]'); if (revisedApply) revisedApply.disabled = !visible() || Boolean(value.disabled) || busy() || dirtySnapshot(result?.snapshot) && !confirmation;
    button('undo').hidden = !row?.undo || row.undo.after !== value.prompt; button('undo').disabled = !visible() || Boolean(value.disabled) || busy(); slot.querySelector('[data-cvi-applied]').hidden = button('undo').hidden;
  }
  function sync() {
    const value = context(), next = identity(value), changed = next !== currentKey;
    if (changed) { const prior = currentKey; currentKey = next; confirmation = false; error = ''; errorCode = ''; if (next && !records[next]) records[next] = { single: null, idea: '', usePrompt: false, candidates: [], snapshot: null, runId: '', lastRunId: '', selection: null, revision: null, revisionDrafts: {}, status: '', error: '', errorCode: '', undo: null, touchedAt: Date.now() }; if (entry()) { if (prior && hasImages(value)) entry().usePrompt = false; entry().touchedAt = Date.now(); persist(); } }
    const nextFingerprint = JSON.stringify(snapshot({ ...value, idea: entry()?.idea, usePrompt: hasImages(value) && entry()?.usePrompt === true })); if (nextFingerprint !== fingerprint) { fingerprint = nextFingerprint; confirmation = false; }
    if (entry()?.undo && entry().undo.after !== value.prompt) { entry().undo = null; persist(); }
    paint(); if (opened && next && !checked.has(catalogKey(value)) && !checking) void refresh(); if (host && (active(run) || active(remoteRun)) && !timer && !polling) schedule();
  }
  function schedule() { clearTimeout(timer); timer = undefined; if (host && (active(run) || active(remoteRun))) { timer = setTimeout(() => { timer = undefined; void poll(); }, pollMs); timer.unref?.(); } }
  function accept(job, target) {
    if (!job || job.id !== target.id || !active(job) && !terminal(job.status)) throw Object.assign(new Error(tr('missingRun')), { code: 'video-ideas-invalid-run' });
    if (identity(job.input) !== target.key || kind(job) !== (target.kind || 'ideas') || target.kind === 'revision' && (job.input.baseRunId !== target.baseRunId || job.input.candidateId !== target.candidateId)) throw Object.assign(new Error(tr('wrongContext')), { code: 'video-ideas-context-mismatch' });
    if (target.model && job.input.modelId !== target.model.id) throw Object.assign(new Error(tr('wrongModel')), { code: 'video-ideas-invalid-run' });
    const row = records[target.key];
    const usedModel = creditFor(job.input) || target.model;
    if (active(job)) { run = { ...target, model: usedModel, status: job.status, phase: text(job.phase, 80), completedStages: Number(job.completedStages) || 0 }; return; }
    if (row) { row.lastRunId = job.id; row.status = job.status; row.error = text(job.error?.message || job.error); row.errorCode = text(job.errorCode || job.error?.code, 80); row.touchedAt = Date.now(); if (job.status === 'complete' && target.kind === 'prompt') { const result = singlePrompt({ prompt: job.prompt, runId: job.id, snapshot: target.snapshot, model: usedModel }); if (result) row.single = result; else { row.status = 'failed'; row.error = tr('invalidPrompt'); row.errorCode = ''; } } else if (job.status === 'complete') { const plans = candidates(job.candidates, target.kind === 'revision' ? 1 : 3); if (plans.length) { if (target.kind === 'revision') { const result = { candidate: plans[0], runId: job.id, snapshot: target.snapshot, model: usedModel }; row.revision = result; row.selection = result; row.revisionDrafts[JSON.stringify([job.id, plans[0].id])] = text(job.input.instruction); } else { row.runId = job.id; row.model = usedModel; row.candidates = plans; row.snapshot = target.snapshot; row.selection = null; row.revision = null; } } else { row.status = 'failed'; row.error = tr(target.kind === 'revision' ? 'invalidRevision' : 'invalid'); row.errorCode = ''; } } }
    run = null; warning = ''; onBusyChange();
  }
  async function refresh() {
    if (checking || !host) return; const key = currentKey, environmentId = executionEnvironment(context()), catalogIdentity = catalogKey(context()), own = lifecycle, read = ++statusRead; checking = true; error = ''; errorCode = ''; paint();
    try {
      const status = await request(`/status${opaque(environmentId) ? `?environmentId=${encodeURIComponent(environmentId)}` : ''}`, undefined, controller?.signal); if (own !== lifecycle || read !== statusRead || catalogIdentity !== catalogKey(context())) return; info = status; checked.add(catalogIdentity);
      // A foreign active request affects runtime availability, but its result is private to its context.
      if (!active(run) && !submitting) remoteRun = active(status.activeRun) && opaque(status.activeRun.id) ? { id: status.activeRun.id, key: identity(status.activeRun.input), status: status.activeRun.status } : null;
      onBusyChange();
      // Status is metadata. Only read a server result that belongs to this exact scene/source/recipe.
      if (key === currentKey && !active(run) && !submitting && !context().continuation) {
        const matches = [status.activeRun, ...(Array.isArray(status.runs) ? status.runs : [])].filter(item => item && opaque(item.id) && identity(item.input) === key);
        // Upgrade older cached plans only from their exact server run; a new choice is never a result credit.
        const row = entry(), lookup = id => creditFor(matches.find(item => item.id === id)?.input);
        let hydrated = false;
        for (const result of [row, row?.selection, row?.revision, row?.single]) {
          const model = result?.runId && !result.model ? lookup(result.runId) : null;
          if (model) { result.model = model; hydrated = true; }
        }
        if (hydrated) persist();
        const match = matches[0];
        if (match && (active(match) || (entry()?.lastRunId || entry()?.runId) !== match.id)) {
          const knownSnapshot = match.id === entry()?.single?.runId ? entry().single.snapshot : match.id === entry()?.runId ? entry().snapshot : match.id === entry()?.revision?.runId ? entry().revision.snapshot : null;
          // Server history cannot know the local manual prompt excluded from an image request.
          // Retain its request baseline so an existing manual draft requires explicit review.
          const target = { id: match.id, key, kind: kind(match), baseRunId: match.input.baseRunId || '', candidateId: match.input.candidateId || '', status: 'running', model: creditFor(match.input), snapshot: knownSnapshot || snapshot({ ...match.input, usePrompt: hasImages(match.input) && Boolean(match.input.prompt?.trim()) }), completedStages: 0 };
          if (active(match)) { run = target; remoteRun = null; persist(); onBusyChange(); }
          const response = await request('/runs/' + encodeURIComponent(match.id), undefined, controller?.signal);
          if (own === lifecycle && (run?.id === target.id || !run)) { accept(response.run, target); persist(); }
        }
      }
    } catch (caught) { if (own === lifecycle && catalogIdentity === catalogKey(context()) && caught.name !== 'AbortError') { error = caught.message; errorCode = text(caught.code, 80); checked.add(catalogIdentity); if (['video-ideas-context-mismatch', 'video-ideas-invalid-run'].includes(caught.code) && run?.key === key) { run = null; persist(); onBusyChange(); } } }
    finally { if (own === lifecycle) { checking = false; sync(); } }
  }
  async function poll() {
    if (!host || polling) return;
    if (!active(run) && active(remoteRun)) { const own = lifecycle; polling = true; try { await refresh(); } finally { if (own === lifecycle) { polling = false; schedule(); } } return; }
    if (!active(run)) return; const target = run, own = lifecycle; polling = true;
    try { const response = await request('/runs/' + encodeURIComponent(target.id), undefined, controller?.signal); if (own !== lifecycle || run?.id !== target.id) return; accept(response.run, target); warning = ''; persist(); paint(); }
    catch (caught) { if (own === lifecycle && caught.name !== 'AbortError') { if (['video-ideas-context-mismatch', 'video-ideas-invalid-run'].includes(caught.code)) { const row = records[target.key]; if (row) { row.status = 'failed'; row.error = caught.message; row.errorCode = caught.code; } run = null; warning = ''; persist(); onBusyChange(); } else warning = caught.message; paint(); } }
    finally { if (own === lifecycle) { polling = false; schedule(); } }
  }
  async function generate(single = false) {
    if (!visible()) return; if (identity(context()) !== currentKey) { sync(); return; }
    if (!(single ? canWrite() : canGenerate())) return; const value = context(), row = entry(), key = currentKey;
    const input = { modelId: selectedModelId(), environmentId: value.environmentId, ...executionFields(value), projectId: value.projectId, sceneId: value.sceneId, recipeId: value.recipeId, mode: value.mode, sourceId: value.sourceId || '', ...(value.lastSourceId?{lastSourceId:value.lastSourceId}:{}), ...(value.mode==='reference'?{referenceSourceIds:[...value.referenceSourceIds]}:{}), ...(value.continuation ? { continuation: true } : {}), idea: row.idea, prompt: single || value.mode === 'text' || row.usePrompt ? text(value.prompt, 16000) : '', duration: Number(value.duration), includeAudio: value.includeAudio === true, language: value.language === 'Korean' ? 'Korean' : 'English' };
    const ownModel = modelCredit(selectedModel()), ownSnapshot = snapshot({ ...input, prompt: value.prompt, usePrompt: hasImages(value) && row.usePrompt }); submitting = true; submittingKind = single ? 'prompt' : 'ideas'; confirmation = false; error = ''; errorCode = ''; row.error = ''; row.errorCode = ''; warning = ''; paint(); onBusyChange();
    try { const response = await request(single ? '/prompts' : '/runs', input), job = response.run; if (!opaque(job?.id)) throw new Error(tr('missingRun')); const target = { id: job.id, key, kind: single ? 'prompt' : 'ideas', model: modelCredit({ id: input.modelId, name: job.input?.modelName || ownModel?.name }), status: 'running', snapshot: ownSnapshot, completedStages: 0 }; accept(job, target); persist(); }
    catch (caught) { if (records[key]) { records[key].status = 'failed'; records[key].error = caught.message; records[key].errorCode = text(caught.code, 80); } if (key === currentKey) { error = caught.message; errorCode = text(caught.code, 80); } persist(); }
    finally { submitting = false; submittingKind = ''; paint(); onBusyChange(); if (host && active(run)) void poll(); }
  }
  async function revise() {
    if (!visible()) return; if (identity(context()) !== currentKey) { sync(); return; }
    if (!canRevise()) return;
    const value = context(), row = entry(), key = currentKey, selected = row.selection;
    const input = { modelId: selectedModelId(), baseRunId: selected.runId, candidateId: selected.candidate.id, instruction: text(row.revisionDrafts[selectionKey()]), environmentId: value.environmentId, ...executionFields(value), projectId: value.projectId, sceneId: value.sceneId, recipeId: value.recipeId, mode: value.mode, sourceId: value.sourceId || '', ...(value.lastSourceId?{lastSourceId:value.lastSourceId}:{}), ...(value.mode==='reference'?{referenceSourceIds:[...value.referenceSourceIds]}:{}), ...(value.continuation ? { continuation: true } : {}), duration: Number(value.duration), includeAudio: value.includeAudio === true, language: value.language === 'Korean' ? 'Korean' : 'English' };
    const ownModel = modelCredit(selectedModel()), ownSnapshot = snapshot({ ...value, idea: row.idea, usePrompt: hasImages(value) && row.usePrompt });
    submitting = true; confirmation = false; error = ''; errorCode = ''; row.error = ''; row.errorCode = ''; warning = ''; paint(); onBusyChange();
    try { const response = await request('/revisions', input), job = response.run; if (!opaque(job?.id)) throw new Error(tr('missingRun')); const target = { id: job.id, key, kind: 'revision', baseRunId: selected.runId, candidateId: selected.candidate.id, model: modelCredit({ id: input.modelId, name: job.input?.modelName || ownModel?.name }), status: 'running', snapshot: ownSnapshot, completedStages: 0 }; accept(job, target); persist(); }
    catch (caught) { if (records[key]) { records[key].status = 'failed'; records[key].error = caught.message; records[key].errorCode = text(caught.code, 80); } if (key === currentKey) { error = caught.message; errorCode = text(caught.code, 80); } persist(); }
    finally { submitting = false; submittingKind = ''; paint(); onBusyChange(); if (host && active(run)) void poll(); }
  }
  async function cancel() {
    if (!active(run) && !active(remoteRun) || canceling) return; const target = run || remoteRun; canceling = true; paint();
    try { const response = await request('/runs/' + encodeURIComponent(target.id) + '/cancel', {}); if (run?.id === target.id) { accept(response.run, target); persist(); } else if (remoteRun?.id === target.id && response.run?.id === target.id) { remoteRun = active(response.run) ? { ...target, status: response.run.status } : null; statusRead++; onBusyChange(); } }
    catch (caught) { error = caught.message; errorCode = text(caught.code, 80); }
    finally { canceling = false; paint(); schedule(); }
  }
  function select(id) {
    if (!visible()) return; sync(); const row = entry(); if (!row || context().disabled || busy() || !opaque(row.runId)) return;
    const candidate = row.candidates.find(item => item.id === id); if (!candidate) return;
    row.selection = { candidate, runId: row.runId, snapshot: row.snapshot, model: row.model }; persist(); paint();
  }
  function apply(id, undo = false, revised = false, single = false) {
    if (!visible()) return; sync(); const row = entry(), value = context(); if (!row || value.disabled || busy()) return;
    const result = single ? row.single : revised ? row.revision?.candidate.id === id ? row.revision : null : { candidate: row.candidates.find(item => item.id === id), runId: row.runId, snapshot: row.snapshot, model: row.model };
    const prompt = undo ? row.undo?.after === value.prompt ? row.undo.before : null : single ? result?.prompt : result?.candidate?.prompt;
    if (prompt == null || !undo && dirtySnapshot(result?.snapshot) && !confirmation) return;
    const before = text(value.prompt, 16000);
    const action=undo?'undoIdea':revised?'revision':single?'rewrite':'idea';
    const approach=undo?'':result?.candidate?.approachId||'';
    if (applyPrompt(prompt,currentKey,prompt!==before?{action,approach}:null)===false) return;
    row.undo = undo ? null : { before, after: prompt }; if (!undo && !single && opaque(result.runId)) row.selection = result; confirmation = false; fingerprint = JSON.stringify(snapshot({ ...context(), idea: row.idea, usePrompt: hasImages(context()) && row.usePrompt })); persist(); sync();
  }
  function mount(element) {
    unmount(); host = element; controller = new AbortController(); const signal = controller.signal;
    host.addEventListener('toggle', event => { if (embedded || !event.target.matches?.('[data-cvi-panel]')) return; opened = event.target.open; if (opened) sync(); }, { signal, capture: true });
    host.addEventListener('input', event => { if (!visible() || context().disabled || !entry()) return; if (event.target.matches?.('[data-cvi-idea]')) { entry().idea = text(event.target.value); confirmation = false; entry().touchedAt = Date.now(); persist(); sync(); } else if (event.target.matches?.('[data-cvi-revision-instruction]') && selectionKey() && !busy()) { entry().revisionDrafts[selectionKey()] = text(event.target.value); const keys = Object.keys(entry().revisionDrafts); while (keys.length > 12) delete entry().revisionDrafts[keys.shift()]; entry().touchedAt = Date.now(); persist(); paint(); } }, { signal });
    host.addEventListener('change', event => { if (!visible()) return; if (event.target.matches?.('[data-cvi-model]')) { if (!entry() || context().disabled || busy() || checking) { paint(); return; } const selected = models().find(model => model.id === event.target.value); if (!compatible(selected)) { paint(); return; } modelChoices[context().mode] = selected.id; persist(); paint(); } else if (event.target.matches?.('[data-cvi-confirm]')) { confirmation = event.target.checked; paint(); } else if (event.target.matches?.('[data-cvi-guidance]') && entry() && hasImages(context()) && !context().disabled && !busy()) { entry().usePrompt = event.target.checked; confirmation = false; persist(); sync(); } }, { signal });
    host.addEventListener('click', event => { const button = event.target.closest?.('[data-cvi-action]'); if (!button || !host.contains(button) || button.disabled) return; const action = button.dataset.cviAction; if (!visible() && action !== 'cancel') return; if (action === 'write') void generate(true); if (action === 'generate') void generate(); if (action === 'revise') void revise(); if (action === 'select') select(button.dataset.cviId); if (action === 'refresh') void refresh(); if (action === 'cancel') void cancel(); if (action === 'setup') openSetup(); if (action === 'apply-prompt') apply('', false, false, true); if (action === 'apply') apply(button.dataset.cviId); if (action === 'apply-revision') apply(button.dataset.cviId, false, true); if (action === 'undo') apply('', true); }, { signal });
    sync(); onBusyChange(); return api;
  }
  function unmount() { lifecycle++; statusRead++; controller?.abort(); controller = undefined; clearTimeout(timer); timer = undefined; host = undefined; viewKey = ''; polling = false; checking = false; }
  function setVisible(value) { opened = Boolean(value); sync(); }
  const api = { mount, unmount, sync, busy, setVisible, refresh }; return api;
}
