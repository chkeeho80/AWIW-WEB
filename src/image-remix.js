import { t, getLocale } from './i18n.js';
import './locales/image-remix.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { bindImageRemixPanelLayout } from './image-remix-layout.js';

const categories = ['subject', 'composition', 'background', 'lighting', 'color', 'style', 'mood'];
const defaults = { subject: 'keep', composition: 'keep', background: 'change', lighting: 'change', color: 'change', style: 'keep', mood: 'change' };
const tr = (key, values) => t('imageRemix.' + key, values);
const copy = value => value == null ? value : JSON.parse(JSON.stringify(value));
const text = (value, limit = 16000) => typeof value === 'string' ? value.slice(0, limit) : '';
const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\\/\u0000-\u001f]/.test(value);
const active = run => ['queued', 'running', 'canceling'].includes(run?.status);
const modelId = value => typeof value === 'string' && /^[\w][\w.-]{0,119}$/.test(value) ? value : '';
const safeSource = value => {
  if (!opaque(value?.id) || !opaque(value?.environmentId)) return null;
  const url = `/api/comfy/environments/${encodeURIComponent(value.environmentId)}/video/sources/${encodeURIComponent(value.id)}/file`;
  return { id: value.id, environmentId: value.environmentId, name: text(value.name, 240), width: Number(value.width) || 0, height: Number(value.height) || 0, url };
};
function safeRun(value) {
  if (!opaque(value?.id) || !['analysis', 'remix'].includes(value.kind) || !['queued', 'running', 'canceling', 'complete', 'failed', 'canceled', 'interrupted'].includes(value.status)) return null;
  return { ...copy(value), error: text(value.error, 2000), candidates: Array.isArray(value.candidates) ? value.candidates.slice(0, 3).filter(item => opaque(item?.id) && text(item.positivePrompt).trim()).map(item => ({ id: item.id, title: text(item.title, 240), summary: text(item.summary, 2000), positivePrompt: text(item.positivePrompt), keep: categories.filter(key => item.keep?.includes(key)), change: categories.filter(key => item.change?.includes(key)) })) : [] };
}
export function restoreImageRemix(value) {
  return { opened: value?.opened === true, source: safeSource(value?.source), analysisModelId: modelId(value?.analysisModelId), remixModelId: modelId(value?.remixModelId),
    choices: Object.fromEntries(categories.map(key => [key, ['keep', 'change'].includes(value?.choices?.[key]) ? value.choices[key] : defaults[key]])), idea: text(value?.idea, 2000),
    analysisRun: safeRun(value?.analysisRun), remixRun: safeRun(value?.remixRun), candidateSignature: text(value?.candidateSignature, 6000),
    request: value?.request && ['analysis', 'remix'].includes(value.request.kind) && value.request.input ? copy(value.request) : null,
    undo: value?.undo && typeof value.undo.before?.prompt === 'string' && typeof value.undo.after?.prompt === 'string' ? copy(value.undo) : null,
    appliedProof: opaque(value?.appliedProof?.runId) && opaque(value?.appliedProof?.candidateId) ? { runId: value.appliedProof.runId, candidateId: value.appliedProof.candidateId } : null };
}

export function createImageRemixAssistant({ fetcher = (...args) => fetch(...args), escapeHtml, icon = () => '', getContext = () => ({}), applyPrompt = () => false, onChange = () => {}, onBusyChange = () => {}, pollMs = 2000 } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])));
  let state = restoreImageRemix(), host, events, requests, timer, info, panelLayout, error = '', checking = false, importing = false, submitting = false, polling = false, canceling = false, choosingSource = false, unresolved = false, pickerMounted = false, lifecycle = 0, read = 0, contextKey = '', applied = false;
  const context = () => getContext() || {};
  const key = () => JSON.stringify([context().workId || '', context().environmentId || '']);
  const ownRun = () => active(state.analysisRun) ? state.analysisRun : active(state.remixRun) ? state.remixRun : null;
  const busy = () => Boolean(importing || submitting || ownRun() || state.request);
  const disabled = () => Boolean(context().disabled || !context().workId);
  const sourceReady = () => state.source && state.source.environmentId === context().environmentId;
  const models = () => info?.models || info?.groups?.flatMap(group => group.models || []) || [];
  const selected = kind => models().find(model => model.id === state[kind + 'ModelId']);
  const available = kind => {
    const model = selected(kind), native = info?.groups?.some(group => group.id === 'comfy' && group.models?.some(row => row.id === model?.id));
    return Boolean(model && model.available !== false && model[kind === 'analysis' ? 'canAnalyze' : 'canRemix'] !== false && (native || info?.[kind + 'Ready'] !== false));
  };
  const analysisReady = () => sourceReady() && state.analysisRun?.status === 'complete' && state.analysisRun.input?.sourceId === state.source.id && state.analysisRun.input?.environmentId === context().environmentId && state.analysisRun.input?.modelId === state.analysisModelId && text(state.analysisRun.analysis?.prompt).trim();
  const input = kind => ({ environmentId: context().environmentId, sourceId: state.source?.id, modelId: state[kind + 'ModelId'], ...(kind === 'remix' ? { analysisId: state.analysisRun?.id, keep: categories.filter(name => state.choices[name] === 'keep'), change: categories.filter(name => state.choices[name] === 'change'), idea: state.idea, locale: getLocale() } : {}) });
  const signature = () => JSON.stringify(input('remix'));
  const stale = () => !analysisReady() || state.candidateSignature !== signature();
  const changed = () => { onChange(); onBusyChange(); paint(); };
  async function request(url, body) {
    const response = await fetcher(url, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-AWIW-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: requests?.signal });
    const data = await response.json(); if (!response.ok) throw Object.assign(new Error(text(data?.error?.message || data?.error, 2000) || tr('error')), { statusCode: response.status }); return data;
  }
  const api = (suffix, body) => request('/api/image/remix' + suffix, body);
  const current = (own, captured) => host && own === lifecycle && captured === key();
  const iconButton = (action, label, name) => `<button type="button" class="button im-icon-button" data-im-action="${action}" aria-label="${esc(label)}" title="${esc(label)}">${icon(name)}</button>`;
  function render() {
    return `<details class="im-remix" data-im-panel${state.opened ? ' open' : ''}>
      <summary>${esc(tr('title'))}</summary>
      <div class="im-panel-header"><h3>${esc(tr('title'))}</h3><div class="im-header-actions">${iconButton('refresh',tr('refresh'),'refresh-cw')}${iconButton('close',tr('close'),'x')}</div></div>
      <div class="im-body">
        <div class="im-source" data-im-source hidden></div><div data-im-picker></div>
        <details class="im-model-options"${!state.analysisModelId||!state.remixModelId?' open':''}><summary>${esc(tr('aiModels'))}</summary><div class="im-models">${['analysis', 'remix'].map(kind => `<label><span>${esc(tr(kind + 'Model'))}</span><select data-im-model="${kind}" aria-label="${esc(tr(kind + 'Model'))}"></select><small class="im-muted" data-im-note="${kind}" hidden></small></label>`).join('')}</div></details>
        <div class="im-actions im-analysis-actions"><button type="button" class="button" data-im-action="analyze">${esc(tr('analyze'))}</button><button type="button" class="button" data-im-action="cancel" hidden>${esc(tr('cancel'))}</button><button type="button" class="button" data-im-action="clear-request" title="${esc(tr('unresolved'))}" hidden>${esc(tr('clearRequest'))}</button></div>
        <details class="im-analysis" data-im-analysis hidden><summary>${esc(tr('analyzed'))}</summary><pre data-im-analysis-prompt></pre></details><p class="im-muted" data-im-analysis-stale hidden>${esc(tr('analysisStale'))}</p>
        <fieldset class="im-choices"><legend>${esc(tr('choices'))}</legend>${categories.map(name => `<div class="im-choice"><span>${esc(tr(name))}</span><div class="im-choice-switch">${['keep', 'change'].map(choice => `<button type="button" data-im-category="${name}" data-im-choice="${choice}" aria-label="${esc(tr(name) + ': ' + tr(choice))}" aria-pressed="${state.choices[name] === choice}">${esc(tr(choice))}</button>`).join('')}</div></div>`).join('')}</fieldset>
        <label class="im-idea"><span>${esc(tr('idea'))}</span><input data-im-idea maxlength="2000" placeholder="${esc(tr('ideaPlaceholder'))}" value="${esc(state.idea)}"></label>
        <div class="im-actions im-suggest-actions"><button type="button" class="button primary" data-im-action="suggest">${esc(tr('suggest'))}</button><button type="button" class="button" data-im-action="undo" hidden>${esc(tr('undo'))}</button></div>
        <p class="im-muted" data-im-status role="status"></p><p class="im-error" data-im-error role="alert" hidden></p><p class="im-muted" data-im-stale hidden>${esc(tr('stale'))}</p><p class="im-muted" data-im-applied hidden>${esc(tr('applied'))}</p><div class="im-cards" data-im-cards></div>
        <p class="im-muted im-pixel-help">${esc(tr('pixelHelp'))}</p>
      </div></details>`;
  }
  const picker = createImageEditSourcePicker({ fetcher, escapeHtml: esc, icon, getMessage: (name, values) => ({ title: tr('source'), help: tr('pickerHelp'), assetsHelp: tr('assetHelp'), fileHelp: tr('fileHelp'), drop: tr('drop') })[name], onChoose: async value => {
    if (busy() || disabled() || !context().environmentId) return false;
    const own = lifecycle, captured = key(), environmentId = context().environmentId;
    importing = true; error = ''; changed();
    try {
      const body = value.assetId ? { assetId: value.assetId } : { dataUrl: value.imageDataUrl, name: value.name };
      const data = await request(`/api/comfy/environments/${encodeURIComponent(environmentId)}/video/sources`, body);
      if (!current(own, captured)) return null;
      const source = safeSource({ ...(data.source || data), environmentId }); if (!source) throw new Error(tr('error'));
      state.source = source; state.analysisRun = null; state.remixRun = null; state.candidateSignature = ''; state.undo = null; state.appliedProof = null; choosingSource = false; applied = false; changed(); return true;
    } finally { if (current(own, captured)) { importing = false; changed(); } }
  } });
  function mountPicker() { if (host && state.opened && !pickerMounted) { picker.mount(host.querySelector('[data-im-picker]')); pickerMounted = true; } }
  function panelToggled() {
    if (!host) return;
    const opened = host.querySelector('[data-im-panel]').open, changed = state.opened !== opened;
    state.opened = opened;
    if (opened) mountPicker();
    else { picker.unmount(); pickerMounted = false; host.querySelector('[data-im-picker]').innerHTML = ''; }
    if (changed) onChange();
    if (opened) {panelLayout?.refresh();void refresh();}
  }
  function setOpen(value) {
    if (!host) { state.opened = Boolean(value); return; }
    host.querySelector('[data-im-panel]').open = Boolean(value);
    panelToggled();
  }
  function reason(kind) {
    if (!context().environmentId) return tr('noEnvironment'); if (!sourceReady()) return tr('noSource'); if (checking) return tr('checking');
    if (!available(kind)) return selected(kind)?.reason || tr('selectModel'); if (info?.activeRun && active(info.activeRun) && info.activeRun.id !== ownRun()?.id) return tr('otherBusy');
    if (kind === 'remix' && !analysisReady()) return tr('analysisFirst'); if (kind === 'remix' && !categories.some(name => state.choices[name] === 'change')) return tr('changeRequired'); return '';
  }
  function paint() {
    if (!host) return;
    const blocked = disabled() || busy(); picker.setBusy(blocked || !context().environmentId);
    host.querySelector('[data-im-picker]').hidden = Boolean(state.source) && !choosingSource;
    const source = host.querySelector('[data-im-source]'); source.hidden = !state.source;
    if (state.source) {
      const markup = `<img src="${esc(state.source.url)}" alt="${esc(tr('source'))}"><div><strong title="${esc(state.source.name || tr('source'))}">${esc(state.source.name || tr('source'))}</strong><small>${state.source.width} × ${state.source.height}</small></div>${iconButton('replace',tr('replace'),'image').replace('<button ','<button '+(blocked?'disabled ':''))}`;
      if (source.innerHTML !== markup) source.innerHTML = markup;
    }
    for (const kind of ['analysis', 'remix']) {
      const select = host.querySelector(`[data-im-model="${kind}"]`), groups = info?.groups || [{ id: 'managed', models: models() }];
      const options = `<option value="">${esc(tr('chooseModel'))}</option>` + groups.map(group => `<optgroup label="${esc(tr(group.id === 'managed' ? 'managed' : 'native'))}">${(group.models || []).map(model => `<option value="${esc(model.id)}" ${model.available === false || model[kind === 'analysis' ? 'canAnalyze' : 'canRemix'] === false ? 'disabled' : ''}>${esc(model.name || model.id)}${model.available === false ? ' · ' + esc(model.reason || tr('unavailable')) : ''}</option>`).join('')}</optgroup>`).join('');
      if (select.dataset.content !== options) { select.innerHTML = options; select.dataset.content = options; } select.value = state[kind + 'ModelId']; select.disabled = blocked || checking;
      const note = host.querySelector(`[data-im-note="${kind}"]`); note.hidden = selected(kind)?.experimental !== true; note.textContent = tr('experimental');
    }
    for (const button of host.querySelectorAll('[data-im-category]')) { button.disabled = blocked; button.setAttribute('aria-pressed', String(state.choices[button.dataset.imCategory] === button.dataset.imChoice)); }
    const idea = host.querySelector('[data-im-idea]'); if (idea.value !== state.idea) idea.value = state.idea; idea.disabled = blocked;
    host.querySelector('[data-im-action=analyze]').disabled = blocked || Boolean(reason('analysis'));
    host.querySelector('[data-im-action=suggest]').disabled = blocked || Boolean(reason('remix'));
    host.querySelector('[data-im-action=refresh]').disabled = checking;
    const cancel = host.querySelector('[data-im-action=cancel]'); cancel.hidden = !ownRun(); cancel.disabled = canceling;
    const analysis = host.querySelector('[data-im-analysis]'); analysis.hidden = !state.analysisRun?.analysis?.prompt; host.querySelector('[data-im-analysis-prompt]').textContent = text(state.analysisRun?.analysis?.prompt);
    host.querySelector('[data-im-analysis-stale]').hidden = !state.analysisRun?.analysis?.prompt || Boolean(analysisReady());
    const run = ownRun(), status = host.querySelector('[data-im-status]'), idleReason = reason(state.analysisRun ? 'remix' : 'analysis');
    status.textContent = run ? tr(run.status === 'queued' ? 'queued' : 'running') + (run.totalStages ? ' ' + tr('progress', { completed: run.completedStages || 0, total: run.totalStages }) : '') : state.request ? tr('pending') : idleReason === tr('noSource') ? '' : idleReason;
    status.hidden = !status.textContent;
    const problem = host.querySelector('[data-im-error]'); problem.textContent = error || state.remixRun?.error || state.analysisRun?.error || ''; problem.hidden = !problem.textContent;
    const old = stale(), candidates = state.remixRun?.candidates || []; host.querySelector('[data-im-stale]').hidden = !candidates.length || !old; host.querySelector('[data-im-applied]').hidden = !applied;
    const cards = host.querySelector('[data-im-cards]'), markup = candidates.map(item => `<article class="im-card${old ? ' is-stale' : ''}"><header><h4>${esc(item.title)}</h4><button type="button" class="button" data-im-action="apply" data-im-id="${esc(item.id)}" ${old || blocked ? 'disabled' : ''}>${esc(tr('apply'))}</button></header><p>${esc(item.summary)}</p><p class="im-tags">${esc(tr('keep'))}: ${esc(item.keep.map(name => tr(name)).join(', '))}<br>${esc(tr('change'))}: ${esc(item.change.map(name => tr(name)).join(', '))}</p><details><summary>${esc(tr('details'))}</summary><pre lang="en">${esc(item.positivePrompt)}</pre></details></article>`).join('');
    if (cards.dataset.content !== markup) { cards.innerHTML = markup; cards.dataset.content = markup; }
    const undo = host.querySelector('[data-im-action=undo]'); undo.hidden = !state.undo; undo.disabled = disabled() || busy();
    let clear = host.querySelector('[data-im-action=clear-request]');
    if (!clear) { clear = host.ownerDocument.createElement('button'); clear.type = 'button'; clear.className = 'button'; clear.dataset.imAction = 'clear-request'; clear.textContent = tr('clearRequest'); host.querySelector('[data-im-action=refresh]').parentElement.append(clear); }
    clear.hidden = !state.request || !unresolved; clear.disabled = checking || submitting; clear.title = tr('unresolved');
  }
  function accept(run) {
    const value = safeRun(run); if (!value || value.input?.environmentId !== context().environmentId || value.input?.sourceId !== state.source?.id) return false;
    state[value.kind === 'analysis' ? 'analysisRun' : 'remixRun'] = value; if (value.kind === 'remix' && value.input) state.candidateSignature = JSON.stringify({ environmentId: value.input.environmentId, sourceId: value.input.sourceId, modelId: value.input.modelId, analysisId: value.input.analysisId, keep: value.input.keep, change: value.input.change, idea: value.input.idea || '', locale: value.input.locale || getLocale() }); return true;
  }
  async function refresh() {
    if (!host || !context().environmentId || checking) return;
    const own = lifecycle, captured = key(), stamp = ++read; checking = true; unresolved = false; error = ''; paint();
    try {
      const data = await api('/status?environmentId=' + encodeURIComponent(context().environmentId)); if (!current(own, captured) || stamp !== read) return;
      info = data; for (const kind of ['analysis', 'remix']) if (!state[kind + 'ModelId']) { const id = modelId(data[kind + 'ModelId']), model = models().find(row => row.id === id), native = data.groups?.some(group => group.id === 'comfy' && group.models?.some(row => row.id === id)); if (model && !native && !String(model.provider || '').startsWith('comfy')) state[kind + 'ModelId'] = id; }
      if (state.request) {
        const pending = state.request, recovered = [data.activeRun, ...(data.runs || [])].filter(Boolean).find(run => run.kind === pending.kind && Object.entries(pending.input).every(([name, value]) => JSON.stringify(run.input?.[name]) === JSON.stringify(value)) && (!run.createdAt || Date.parse(run.createdAt) >= pending.createdAt - 1000));
        if (recovered) {
          const detail = await api('/runs/' + encodeURIComponent(recovered.id)); if (!current(own, captured) || stamp !== read) return;
          const run = detail.run || detail; if (run.id === recovered.id && run.kind === pending.kind && accept(run)) state.request = null;
        } else if (!data.activeRun) unresolved = true;
      }
      changed(); await poll();
    } catch (issue) { if (current(own, captured) && issue.name !== 'AbortError') { error = issue.message; paint(); } }
    finally { if (current(own, captured) && stamp === read) { checking = false; paint(); } }
  }
  async function poll() {
    const run = ownRun(); if (!host || !run || polling) return;
    const own = lifecycle, captured = key(); polling = true;
    try { const data = await api('/runs/' + encodeURIComponent(run.id)); if (current(own, captured) && ownRun()?.id === run.id) { accept(data.run || data); changed(); } }
    catch (issue) { if (current(own, captured) && issue.name !== 'AbortError') { error = issue.message; paint(); } }
    finally { if (current(own, captured)) polling = false; }
  }
  async function start(kind) {
    if (disabled() || busy() || reason(kind)) return false;
    const own = lifecycle, captured = key(), body = input(kind); submitting = true; unresolved = false; state.request = { kind, input: copy(body), createdAt: Date.now() }; error = ''; applied = false; changed();
    try { const data = await api(kind === 'analysis' ? '/analyze' : '/runs', body); if (!current(own, captured)) return false; if (!accept(data.run || data)) throw new Error(tr('error')); state.request = null; changed(); return true; }
    catch (issue) { if (current(own, captured) && issue.name !== 'AbortError') { if (issue.statusCode) state.request = null; error = issue.message; changed(); } return false; }
    finally { if (current(own, captured)) { submitting = false; changed(); } }
  }
  async function cancel() {
    const run = ownRun(); if (!run || canceling) return;
    const own = lifecycle, captured = key(); canceling = true; paint();
    try { const data = await api('/runs/' + encodeURIComponent(run.id) + '/cancel', {}); if (current(own, captured)) { accept(data.run || data); changed(); } }
    catch (issue) { if (current(own, captured) && issue.name !== 'AbortError') { error = issue.message; paint(); } }
    finally { if (current(own, captured)) { canceling = false; paint(); } }
  }
  function sync() {
    if (!host) return;
    if (contextKey !== key()) {
      lifecycle++; read++; requests?.abort(); requests = new AbortController(); checking = importing = submitting = polling = canceling = false;
      const opened = state.opened; state = restoreImageRemix({ opened }); contextKey = key(); info = null; error = ''; applied = false; choosingSource = false; unresolved = false; onChange();
      if (state.opened) void refresh();
    }
    const undo = state.undo; if (undo && (context().prompt !== undo.after.prompt || context().negativePrompt !== undo.after.negativePrompt)) { state.undo = null; onChange(); }
    paint();
  }
  function unmount() { lifecycle++; read++; picker.unmount(); pickerMounted = false; panelLayout?.dispose();panelLayout=null;events?.abort(); requests?.abort(); clearInterval(timer); host = null; checking = importing = submitting = polling = canceling = false; unresolved = false; info = null; }
  function mount(element) {
    unmount(); host = element; if (!host) return;
    const Controller = host.ownerDocument.defaultView?.AbortController || globalThis.AbortController; events = new Controller(); requests = new AbortController(); contextKey = key(); host.innerHTML = render();panelLayout=bindImageRemixPanelLayout(host,{signal:events.signal}); mountPicker();
    host.querySelector('[data-im-panel]').addEventListener('toggle', panelToggled, { signal: events.signal });
    host.addEventListener('change', event => { const kind = event.target.dataset.imModel; if (!kind || busy() || disabled()) return; state[kind + 'ModelId'] = modelId(event.target.value); state.undo = null; applied = false; changed(); }, { signal: events.signal });
    host.addEventListener('input', event => { if (event.target.matches('[data-im-idea]') && !busy() && !disabled()) { state.idea = text(event.target.value, 2000); applied = false; changed(); } }, { signal: events.signal });
    host.addEventListener('click', event => {
      const choice = event.target.closest('[data-im-category]'); if (choice && !choice.disabled && !busy() && !disabled()) { state.choices[choice.dataset.imCategory] = choice.dataset.imChoice; applied = false; changed(); return; }
      const button = event.target.closest('[data-im-action]'); if (!button || button.disabled) return;
      const action = button.dataset.imAction;
      if (action === 'close') {setOpen(false);host.closest('.ci-workspace')?.querySelector('[data-ci-action="toggle-remix"]')?.focus();} else if (action === 'refresh') void refresh(); else if (action === 'analyze') void start('analysis'); else if (action === 'suggest') void start('remix'); else if (action === 'cancel') void cancel();
      else if (action === 'clear-request' && state.request && unresolved && !checking && !submitting) { state.request = null; unresolved = false; error = ''; changed(); }
      else if (action === 'replace' && !busy() && !disabled()) { choosingSource = true; paint(); host.querySelector('[data-im-picker] [data-ies-action=assets]')?.focus(); }
      else if (action === 'apply' && !busy() && !disabled() && !stale()) {
        const candidate = state.remixRun?.candidates.find(item => item.id === button.dataset.imId); if (!candidate) return;
        const before = { prompt: context().prompt || '', negativePrompt: context().negativePrompt || '' }, after = { ...before, prompt: candidate.positivePrompt };
        const previousProof = copy(state.appliedProof); if (applyPrompt(copy(after)) === false) return; state.undo = { before, after, previousProof }; state.appliedProof = { runId: state.remixRun.id, candidateId: candidate.id }; applied = true; changed();
      } else if (action === 'undo' && state.undo && !busy() && !disabled()) {
        const undo = state.undo; if (context().prompt === undo.after.prompt && context().negativePrompt === undo.after.negativePrompt && applyPrompt(copy(undo.before)) !== false) { state.undo = null; state.appliedProof = copy(undo.previousProof) || null; applied = false; changed(); }
      }
    }, { signal: events.signal });
    timer = setInterval(() => { if (ownRun()) void poll(); }, pollMs); timer.unref?.(); paint(); if (state.opened || ownRun() || state.request) void refresh();
  }
  return { render, mount, unmount, sync, busy, refresh, setOpen, getGenerationProof: () => copy(state.appliedProof), setGenerationProof(value) { state.appliedProof = opaque(value?.runId) && opaque(value?.candidateId) ? { runId: value.runId, candidateId: value.candidateId } : null; state.undo = null; changed(); }, exportState: () => copy(state), restoreState(value) { read++; state = restoreImageRemix(value); info = null; error = ''; applied = false; choosingSource = false; if (host) { const element = host; mount(element); } } };
}
