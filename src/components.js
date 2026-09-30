import { t, getLocale } from './i18n.js';
import { serverMessage } from './api-messages.js';
import { createFolderPicker } from './folder-picker.js';
import { createModelFileActions } from './model-actions.js';
import './locales/components.js';

const kinds = ['vae', 'text-encoder', 'clip-vision', 'controlnet', 'upscaler', 'embedding', 'adapter'];
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pathKey = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const tr = (key, values) => t('components.' + key, values);

export function createComponents({ icon = () => '', escapeHtml = escape, toast = () => {}, navigate = () => {}, openModel = () => {}, onVisibilityChanged = () => {} } = {}) {
  const esc = value => escapeHtml(String(value ?? ''));
  const state = {
    items: [], sources: [], total: 0, facets: {}, job: null, loaded: false, loading: false, error: '',
    query: '', kind: 'all', sourceId: 'all', offset: 0, limit: 60,
    manager: false, environments: [], environmentId: '', environmentsLoaded: false, environmentLoading: false,
    discovery: null, discoveryLoading: false, discoveryError: '', manual: [], selected: new Set(),
    busy: false, picking: false, actionError: '',
  };
  let root = null, events = null, epoch = 0, listSequence = 0, discoverySequence = 0, environmentSequence = 0;
  let pollTimer = null, searchTimer = null, listRequest = null, discoveryRequest = null, composing = false;
  const requests = new Set();
  const picker = createFolderPicker({ esc, icon });
  const fileActions = createModelFileActions({ escapeHtml: esc, toast, onApplied: () => reload() });
  const current = token => root && token === epoch;
  const text = (key, values) => esc(tr(key, values));
  const number = value => Math.max(0, Number(value) || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
  const typeLabel = kind => kinds.includes(kind) ? tr('kind.' + kind) : kind || '—';
  const button = (action, label, { value = '', disabled = false, primary = false, aria = '' } = {}) => `<button type="button" class="button${primary ? ' primary' : ''}" data-c-action="${esc(action)}" data-value="${esc(value)}"${disabled ? ' disabled' : ''}${aria ? ` aria-label="${esc(aria)}" title="${esc(aria)}"` : ''}>${esc(label)}</button>`;
  const option = (value, label, selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  const warning = message => message ? `<div class="components-notice" role="alert">${esc(serverMessage(message))}</div>` : '';
  const liveJob = () => ['running', 'queued', 'paused'].includes(state.job?.status);
  const sourceScanning = source => ['scanning', 'queued'].includes(source.status) || ['scanning', 'running', 'queued'].includes(source.progress?.status);
  const scanning = () => state.sources.some(sourceScanning);
  const bytes = value => {
    const n = Number(value); if (value == null || !Number.isFinite(n) || n < 0) return '—';
    if (n < 1024) return `${n} B`;
    const scale = Math.min(4, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / 1024 ** scale).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { maximumFractionDigits: 1 })} ${['B', 'KB', 'MB', 'GB', 'TB'][scale]}`;
  };
  function folders() {
    const entries = new Map();
    for (const folder of state.discovery?.folders || []) if (folder?.path) entries.set(pathKey(folder.path), { ...folder, manual: false });
    for (const folder of state.manual) if (!entries.has(pathKey(folder.path))) entries.set(pathKey(folder.path), { ...folder, exists: true, manual: true });
    return [...entries.values()];
  }
  const selectableFolder = folder => folder.exists === true && folder.disabled !== true && folder.selectable !== false;
  const selectedFolders = () => folders().filter(folder => selectableFolder(folder) && state.selected.has(pathKey(folder.path)));
  function hashState(item) {
    if (item.hashStatus === 'ready' && /^[a-f\d]{64}$/i.test(item.hash || '')) return 'fingerprint';
    if (item.availability === 'missing') return 'hashMissingFile';
    if (item.availability !== 'available') return 'hashUnavailable';
    if (['hashing', 'running', 'queued'].includes(item.hashStatus)) return 'hashing';
    if (['error', 'failed'].includes(item.hashStatus)) return 'hashError';
    return 'hashPending';
  }
  function row(item) {
    const name = item.displayName || item.name || item.file || '—';
    const kind = item.componentKind || item.kind;
    const source = state.sources.find(source => source.id === item.sourceId);
    const path = item.path || [source?.path, item.folder, item.file].filter(Boolean).join('/');
    const hash = hashState(item);
    const available = item.availability === 'available';
    return `<tr data-c-row="${esc(item.id)}"><td class="components-name" data-label="${text('name')}"><button type="button" data-c-action="open" data-value="${esc(item.id)}" aria-label="${text('openDetails', { name })}"><span class="components-file-icon" aria-hidden="true">${icon('file')}</span><span><strong title="${esc(name)}">${esc(name)}</strong><small>${text(available ? 'found' : item.availability === 'missing' ? 'missing' : 'unavailable')} · ${text('indexed')}</small></span></button></td><td class="components-type" data-label="${text('kind')}"><span>${esc(typeLabel(kind))}</span></td><td class="components-size" data-label="${text('size')}">${esc(bytes(item.sizeBytes))}</td><td class="components-path" data-label="${text('location')}"><span title="${esc(path)}">${esc(path || '—')}</span></td><td class="components-identity" data-label="${text('identity')}"><span data-hash-state="${esc(hash)}"${hash === 'fingerprint' ? ` title="SHA256: ${esc(item.hash)}"` : ''}>${text(hash)}</span><small><a href="#comfy/model-hub" title="${text('identityHelp')}">${text('identityCompare')}</a></small></td><td class="components-actions">${button('files', tr('fileActionsShort'), { value: item.id, disabled: !available, aria: tr('fileActions', { name }) })}</td></tr>`;
  }
  function list() {
    if (state.loading && !state.loaded) return `<div class="components-empty" role="status"><h2>${text('loading')}</h2></div>`;
    if (state.error && !state.items.length) return `<div class="components-empty"><h2>${text('failedList')}</h2><p role="alert">${esc(state.error)}</p>${button('refresh', tr('retry'))}</div>`;
    if (!state.items.length) {
      const filtered = state.query || state.kind !== 'all' || state.sourceId !== 'all';
      return `<div class="components-empty">${icon(filtered ? 'search' : 'box')}<h2>${text(filtered ? 'noResults' : 'emptyTitle')}</h2><p>${text(filtered ? 'noResultsHelp' : 'emptyHelp')}</p>${button(filtered ? 'reset' : 'manage', tr(filtered ? 'reset' : 'folders'), { primary: !filtered })}</div>`;
    }
    return `<div class="components-table-wrap"><table class="components-table"><caption class="sr-only">${text('title')}</caption><thead><tr>${['name', 'kind', 'size', 'location', 'identity', 'actions'].map(key => `<th scope="col">${text(key)}</th>`).join('')}</tr></thead><tbody>${state.items.map(row).join('')}</tbody></table></div>`;
  }
  function progress() {
    const scanningNow = scanning();
    // A completed preparation record must not mask a later file-watcher scan.
    const job = scanningNow && !liveJob() ? null : state.job;
    if (!job && !scanningNow) return '';
    const phase = job?.status === 'paused' ? 'pausedPhase' : job?.status === 'error' ? 'errorPhase' : job?.status === 'complete' ? 'completePhase' : job?.phase === 'hash' ? 'hashPhase' : job?.phase === 'waiting' ? 'waitingPhase' : 'scanPhase';
    const total = Number(job?.total) || 0, completed = Number(job?.completed) || 0;
    const active = ['running', 'queued'].includes(job?.status);
    const currentFileBytes = job?.current && (active || job.status === 'paused') && Number(job.bytesTotal) > 0;
    const indexed = state.sources.filter(source => job || sourceScanning(source)).reduce((sum, source) => sum + Number(source.progress?.indexed || 0), 0);
    return `<section class="components-progress" aria-label="${text('queueTitle')}" data-component-job-status="${esc(job?.status || 'scanning')}"><div class="components-progress-top"><div><strong>${text(phase)}</strong><span>${job?.phase === 'scan' || !job && scanningNow ? text('scanProgress', { count: number(indexed) }) : total ? text('progress', { completed: number(completed), total: number(total) }) : ''}${job?.failed ? ` · ${text('failed', { count: number(job.failed) })}` : ''}</span></div><div class="components-buttons">${active ? button('pause', tr(job.phase === 'scan' ? 'pausePreparation' : 'pause'), { disabled: state.busy }) : job?.status === 'paused' ? button('resume', tr('resume'), { disabled: state.busy }) : job?.status === 'error' ? button('manage', tr('folders')) : ''}</div></div>${active || job?.status === 'paused' || !job ? `<progress aria-label="${text(phase)}"${total ? ` max="${total}" value="${Math.min(total, completed)}"` : ''}></progress>` : ''}${job?.current ? `<p class="components-current" title="${esc(job.current)}">${esc(job.current)}</p>` : ''}${currentFileBytes ? `<small>${text('bytesProgress', { completed: bytes(job.bytesCompleted || 0), total: bytes(job.bytesTotal) })}</small>` : ''}${active ? `<p class="components-help">${text('runningHelp')} ${text('pauseHelp')}</p>` : ''}${warning(job?.error)}</section>`;
  }
  function folderRow(folder) {
    const key = pathKey(folder.path), missing = folder.exists === false;
    const disabled = !selectableFolder(folder) || state.busy;
    const badges = [folder.registered || folder.sourceId ? tr('registered') : '', missing ? tr('notFound') : ''].filter(Boolean);
    return `<div class="components-folder-row${missing ? ' is-missing' : ''}"><label><input type="checkbox" data-c-folder="${esc(key)}" aria-label="${text('selectFolder', { path: folder.path })}"${state.selected.has(key) ? ' checked' : ''}${disabled ? ' disabled' : ''}><span><strong>${esc(folder.label || typeLabel(folder.kind))}</strong><code>${esc(folder.path)}</code>${badges.length ? `<small>${esc(badges.join(' · '))}</small>` : ''}</span></label>${folder.manual ? `<select data-c-manual-kind="${esc(key)}" aria-label="${text('manualType', { path: folder.path })}"${state.busy ? ' disabled' : ''}>${option('', tr('autoKind'), folder.kind || '')}${kinds.map(kind => option(kind, typeLabel(kind), folder.kind)).join('')}</select>${button('remove-folder', '×', { value: key, disabled: state.busy, aria: tr('removeFolder', { path: folder.path }) })}` : `<span class="components-folder-kind">${esc(typeLabel(folder.kind))}</span>`}</div>`;
  }
  function manager() {
    if (!state.manager) return '';
    const all = folders(), discovered = all.filter(folder => !folder.manual), manual = all.filter(folder => folder.manual), selected = selectedFolders();
    return `<section class="components-manager" aria-labelledby="components-folders-title"><header><div><h2 id="components-folders-title">${text('manageTitle')}</h2><p>${text('manageHelp')}</p></div>${button('close-manager', tr('close'))}</header><div class="components-environment"><label><span>${text('environment')}</span><select data-c-field="environment"${state.environmentLoading || state.busy ? ' disabled' : ''}>${option('', tr('chooseEnvironment'), state.environmentId)}${state.environments.map(env => option(env.id, env.name || env.root || env.id, state.environmentId)).join('')}</select></label>${button('discover', tr('discover'), { disabled: !state.environmentId || state.discoveryLoading || state.busy })}${button('browse', tr('browse'), { disabled: state.busy || state.picking })}</div>${state.environmentsLoaded && !state.environments.length ? `<p class="components-help">${text('noEnvironments')} ${button('launcher', tr('launcher'))}</p>` : ''}<p class="components-help">${text('discoveryHelp')}</p>${folderSelectionControls()}${warning(state.discoveryError)}${state.discoveryLoading || state.environmentLoading ? `<p role="status">${text('discovering')}</p>` : ''}${state.discovery ? `<div class="components-discovered" data-c-scroll="discovered:${esc(state.environmentId)}">${discovered.map(folderRow).join('') || `<p class="components-help">${text('noDiscovered')}</p>`}</div>${(state.discovery.warnings || []).map(message => warning(typeof message === 'string' ? message : message.message || '')).join('')}` : ''}${manual.length ? `<h3>${text('manualFolders')}</h3><div class="components-discovered" data-c-scroll="manual">${manual.map(folderRow).join('')}</div>` : ''}<footer><div><strong data-c-selected-count>${text(selected.length ? 'selected' : 'noSelection', { count: selected.length })}</strong><p class="components-help">${text('registrationHelp')}</p></div>${button('register', tr(state.busy ? 'registering' : 'register'), { primary: true, disabled: state.busy || liveJob() || !selected.length })}</footer></section>`;
  }
  function folderSelectionControls() {
    const selectable = folders().filter(selectableFolder);
    return `<div class="components-folder-selection" role="group" aria-label="${text('folderSelection')}">${button('select-all-folders', tr('selectAllFolders'), { disabled: state.busy || !selectable.length })}${button('clear-folders', tr('clearFolderSelection'), { disabled: state.busy || !selectedFolders().length })}<span>${text('selectableFolders', { count: selectable.length })}</span></div>`;
  }
  function updateFolderSelection() {
    if (!root) return;
    const selected = selectedFolders();
    for (const input of root.querySelectorAll('[data-c-folder]')) input.checked = !input.disabled && state.selected.has(input.dataset.cFolder);
    for (const count of root.querySelectorAll('[data-c-selected-count]')) count.textContent = tr(selected.length ? 'selected' : 'noSelection', { count: selected.length });
    const register = root.querySelector('[data-c-action="register"]');
    if (register) register.disabled = state.busy || liveJob() || !selected.length;
    const clear = root.querySelector('[data-c-action="clear-folders"]');
    if (clear) clear.disabled = state.busy || !selected.length;
  }
  function render() {
    const facetKinds = state.facets.kinds || [];
    const canHash = !liveJob() && state.items.some(item => item.availability === 'available' && hashState(item) !== 'fingerprint');
    return `<div class="components-workspace"><header class="components-heading"><div><h1>${text('title')}</h1><p>${text('intro')}</p><small>${text('typesHint')}</small></div><div class="components-buttons">${button('refresh', tr('refresh'), { disabled: state.loading })}${button('manage', tr('folders'), { primary: true })}</div></header>${manager()}${warning(state.actionError)}${progress()}<section class="components-library" aria-label="${text('title')}"><div class="components-toolbar"><label class="components-search"><span class="sr-only">${text('search')}</span>${icon('search')}<input type="search" data-c-field="query" value="${esc(state.query)}" placeholder="${text('search')}" autocomplete="off"></label><label><span class="sr-only">${text('kind')}</span><select data-c-field="kind">${option('all', tr('allKinds'), state.kind)}${kinds.map(kind => { const count = facetKinds.find(facet => facet.id === kind)?.count; return option(kind, `${typeLabel(kind)}${count == null ? '' : ' (' + number(count) + ')'}`, state.kind); }).join('')}</select></label><label class="components-source-filter"><span class="sr-only">${text('location')}</span><select data-c-field="sourceId">${option('all', tr('allFolders'), state.sourceId)}${state.sources.map(source => option(source.id, source.name || source.path, state.sourceId)).join('')}</select></label><span class="components-count">${text('count', { count: number(state.total) })}</span></div>${state.items.length ? warning(state.error) : ''}<div aria-busy="${state.loading}" data-components-list>${list()}</div><footer class="components-pagination"><span role="status" aria-live="polite">${text('range', { start: number(state.total ? state.offset + 1 : 0), end: number(Math.min(state.offset + state.items.length, state.total)), total: number(state.total) })}</span><div class="components-buttons">${button('previous', tr('previous'), { disabled: state.loading || !state.offset })}${button('next', tr('next'), { disabled: state.loading || state.offset + state.limit >= state.total })}</div></footer></section><div class="components-footnote"><p>${text('identityHelp')}</p>${canHash ? button('start-hashes', tr('startHashes'), { disabled: state.busy }) : ''}</div></div>`;
  }
  function paint() {
    if (!root || composing) return;
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    const field = focused?.dataset.cField;
    const folderKey = focused?.dataset.cFolder;
    const manualKind = focused?.dataset.cManualKind;
    const action = focused?.dataset.cAction, actionValue = focused?.dataset.value;
    const scrollPositions = new Map([...root.querySelectorAll('[data-c-scroll]')].map(element => [element.dataset.cScroll, { top: element.scrollTop, left: element.scrollLeft }]));
    const rootScroll = { top: root.scrollTop, left: root.scrollLeft };
    const selection = field === 'query' ? [focused.selectionStart, focused.selectionEnd] : null;
    root.innerHTML = render();
    if (field) {
      const input = root.querySelector(`[data-c-field="${field}"]`);
      input?.focus({ preventScroll: true });
      if (selection && input?.setSelectionRange) { try { input.setSelectionRange(...selection); } catch { /* A search input can reject selection in older browsers. */ } }
    } else if (folderKey !== undefined) [...root.querySelectorAll('[data-c-folder]')].find(input => input.dataset.cFolder === folderKey)?.focus({ preventScroll: true });
    else if (manualKind !== undefined) [...root.querySelectorAll('[data-c-manual-kind]')].find(input => input.dataset.cManualKind === manualKind)?.focus({ preventScroll: true });
    else if (action !== undefined) [...root.querySelectorAll('[data-c-action]')].find(control => control.dataset.cAction === action && control.dataset.value === actionValue && !control.disabled)?.focus({ preventScroll: true });
    for (const element of root.querySelectorAll('[data-c-scroll]')) {
      const position = scrollPositions.get(element.dataset.cScroll);
      if (position) { element.scrollTop = position.top; element.scrollLeft = position.left; }
    }
    root.scrollTop = rootScroll.top; root.scrollLeft = rootScroll.left;
  }
  async function api(path, { body, controller = new AbortController() } = {}) {
    requests.add(controller);
    try {
      const response = await fetch(path, { signal: controller.signal, cache: 'no-store', ...(body === undefined ? { headers: { Accept: 'application/json' } } : { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(serverMessage(data?.error?.message || data?.message) || tr('requestFailed', { status: response.status }));
      if (!data || typeof data !== 'object') throw new Error(tr('invalidResponse'));
      return data;
    } finally { requests.delete(controller); }
  }
  function schedulePoll() {
    clearTimeout(pollTimer); pollTimer = null;
    if (!root || document.hidden) return;
    const active = ['running', 'queued'].includes(state.job?.status) || scanning();
    // Registered folders can change in Explorer after the last job finishes.
    // Read the current library at a lower rate; only the server schedules work.
    if (active || state.sources.length) pollTimer = setTimeout(() => { pollTimer = null; if (composing || searchTimer) schedulePoll(); else void reload({ quiet: true }); }, active ? 1800 : 15000);
  }
  async function reload({ quiet = false } = {}) {
    if (!root) return;
    const token = epoch, sequence = ++listSequence;
    listRequest?.abort(); const controller = listRequest = new AbortController();
    state.loading = true; if (!quiet) { state.error = ''; paint(); }
    try {
      const data = await api('/api/components?' + new URLSearchParams({ q: state.query, kind: state.kind, sourceId: state.sourceId, sort: 'name', offset: state.offset, limit: state.limit }), { controller });
      if (!current(token) || sequence !== listSequence) return;
      if (!Array.isArray(data.items) || !Array.isArray(data.sources) || !Number.isFinite(data.total)) throw new Error(tr('invalidResponse'));
      state.items = data.items; state.sources = data.sources; state.total = Math.max(0, data.total); state.facets = data.facets || {}; state.job = data.job || null; state.loaded = true; state.error = '';
      if (data.settings) onVisibilityChanged(data.settings);
      if (state.offset && state.offset >= state.total) { state.offset = Math.max(0, Math.ceil(state.total / state.limit) - 1) * state.limit; return await reload(); }
    } catch (error) {
      if (current(token) && sequence === listSequence && error.name !== 'AbortError') state.error = error.message || tr('invalidResponse');
    } finally {
      if (current(token) && sequence === listSequence) { state.loading = false; listRequest = null; paint(); schedulePoll(); }
    }
  }
  async function discover() {
    discoveryRequest?.abort(); const controller = discoveryRequest = new AbortController();
    const token = epoch, sequence = ++discoverySequence, environmentId = state.environmentId;
    state.discovery = null; state.discoveryError = '';
    state.selected = new Set(state.manual.map(folder => pathKey(folder.path)).filter(key => state.selected.has(key)));
    if (!environmentId) { state.discoveryLoading = false; paint(); return; }
    state.discoveryLoading = true; paint();
    try {
      const data = await api('/api/components/discovery?' + new URLSearchParams({ environmentId }), { controller });
      if (!current(token) || sequence !== discoverySequence || state.environmentId !== environmentId) return;
      if (!Array.isArray(data.folders)) throw new Error(tr('invalidResponse'));
      state.discovery = data;
    } catch (error) { if (current(token) && sequence === discoverySequence && error.name !== 'AbortError') state.discoveryError = error.message; }
    finally { if (current(token) && sequence === discoverySequence) { state.discoveryLoading = false; discoveryRequest = null; paint(); } }
  }
  async function manage() {
    state.manager = true; paint();
    if (state.environmentLoading) return;
    const token = epoch, sequence = ++environmentSequence;
    state.environmentLoading = true; state.discoveryError = ''; paint();
    try {
      const data = await api('/api/comfy/environments');
      if (!current(token) || sequence !== environmentSequence) return;
      if (!Array.isArray(data.items)) throw new Error(tr('invalidResponse'));
      state.environments = data.items; state.environmentsLoaded = true;
      if (!state.environments.some(env => env.id === state.environmentId)) state.environmentId = state.environments[0]?.id || '';
      state.environmentLoading = false;
      if (state.environmentId && state.manager) await discover();
    } catch (error) { if (current(token) && sequence === environmentSequence && error.name !== 'AbortError') state.discoveryError = error.message; }
    finally { if (current(token) && sequence === environmentSequence) { state.environmentLoading = false; paint(); } }
  }
  async function browse() {
    if (state.busy || state.picking) return;
    const token = epoch; state.picking = true; state.actionError = ''; paint();
    try {
      const path = await picker.choose({ initialPath: state.manual.at(-1)?.path || '', title: tr('browseTitle'), signal: events?.signal });
      if (!current(token) || !path) return;
      const key = pathKey(path);
      if (!folders().some(folder => pathKey(folder.path) === key)) state.manual.push({ path, kind: '' });
      state.selected.add(key);
    } catch (error) { if (current(token) && error.name !== 'AbortError') state.actionError = error.message; }
    finally { if (current(token)) { state.picking = false; paint(); } }
  }
  async function action(kind) {
    if (state.busy) return;
    const token = epoch, selected = selectedFolders();
    if (kind === 'register' && (!selected.length || liveJob())) return;
    state.busy = true; state.actionError = ''; paint();
    try {
      const data = kind === 'register' ? await api('/api/components/sources', { body: { folders: selected.map(folder => ({ path: folder.path, ...(kinds.includes(folder.kind) ? { kind: folder.kind } : {}) })), ...(state.environmentId ? { environmentId: state.environmentId } : {}) } }) : await api('/api/components/hashes', { body: { action: kind === 'start-hashes' ? 'start' : kind, ...(state.sourceId !== 'all' && kind === 'start-hashes' ? { sourceIds: [state.sourceId] } : {}) } });
      if (!current(token)) return;
      if (data.job) state.job = data.job;
      if (data.settings) onVisibilityChanged(data.settings);
      if (kind === 'register') { state.selected.clear(); toast(tr('registeredStarted')); }
      await reload({ quiet: true });
      if (kind === 'register' && state.manager && state.environmentId && current(token)) await discover();
    } catch (error) { if (current(token) && error.name !== 'AbortError') state.actionError = error.message; }
    finally { if (current(token)) { state.busy = false; paint(); schedulePoll(); } }
  }
  function queryChanged() {
    clearTimeout(searchTimer); searchTimer = null; state.offset = 0;
    if (!composing) searchTimer = setTimeout(() => { searchTimer = null; void reload(); }, 250);
  }
  function mount(element) {
    unmount(); root = element; events = new AbortController(); const signal = events.signal;
    root.addEventListener('click', event => {
      const control = event.target.closest('[data-c-action]');
      if (!control) { const row = event.target.closest('[data-c-row]'); if (row && root.contains(row) && !event.target.closest('button, a, input, select')) openModel(row.dataset.cRow); return; }
      if (!root.contains(control) || control.disabled) return;
      const kind = control.dataset.cAction, value = control.dataset.value;
      if (kind === 'open') openModel(value);
      else if (kind === 'files') { const item = state.items.find(item => item.id === value); if (item?.availability === 'available') fileActions.open(item, state.sources); }
      else if (kind === 'manage') void manage();
      else if (kind === 'close-manager') { state.manager = false; paint(); }
      else if (kind === 'refresh') void reload();
      else if (kind === 'discover') void discover();
      else if (kind === 'browse') void browse();
      else if (kind === 'launcher') navigate('comfy', 'launcher');
      else if (kind === 'select-all-folders' && !state.busy) { for (const folder of folders().filter(selectableFolder)) state.selected.add(pathKey(folder.path)); updateFolderSelection(); }
      else if (kind === 'clear-folders' && !state.busy) { state.selected.clear(); updateFolderSelection(); }
      else if (kind === 'remove-folder' && !state.busy) { state.manual = state.manual.filter(folder => pathKey(folder.path) !== value); state.selected.delete(value); paint(); }
      else if (kind === 'reset') { state.query = ''; state.kind = 'all'; state.sourceId = 'all'; state.offset = 0; void reload(); }
      else if (kind === 'previous' || kind === 'next') { state.offset = Math.max(0, state.offset + (kind === 'previous' ? -state.limit : state.limit)); void reload(); }
      else if (['register', 'pause', 'resume', 'start-hashes'].includes(kind)) void action(kind);
    }, { signal });
    root.addEventListener('input', event => { if (event.target.dataset.cField === 'query') { state.query = event.target.value; if (!event.isComposing) queryChanged(); } }, { signal });
    root.addEventListener('compositionstart', event => { if (event.target.dataset.cField === 'query') { composing = true; clearTimeout(searchTimer); searchTimer = null; } }, { signal });
    root.addEventListener('compositionend', event => { if (event.target.dataset.cField === 'query') { composing = false; state.query = event.target.value; queryChanged(); } }, { signal });
    root.addEventListener('change', event => {
      const target = event.target, field = target.dataset.cField;
      if (field === 'environment' && !state.busy) { state.environmentId = target.value; void discover(); }
      else if (field === 'kind' || field === 'sourceId') { state[field] = target.value; state.offset = 0; void reload(); }
      else if (target.dataset.cFolder !== undefined && !state.busy && !target.disabled) {
        const key = target.dataset.cFolder, folder = folders().find(folder => pathKey(folder.path) === key);
        if (!folder || !selectableFolder(folder)) return;
        if (target.checked) state.selected.add(key); else state.selected.delete(key);
        updateFolderSelection();
      }
      else if (target.dataset.cManualKind !== undefined && !state.busy) { const folder = state.manual.find(folder => pathKey(folder.path) === target.dataset.cManualKind); if (folder) folder.kind = target.value; }
    }, { signal });
    window.addEventListener('awiw:languagechange', paint, { signal });
    const refreshVisible = () => { if (!document.hidden && !state.loading && !composing && !searchTimer) void reload({ quiet: true }); else schedulePoll(); };
    window.addEventListener('focus', refreshVisible, { signal });
    document.addEventListener('visibilitychange', refreshVisible, { signal });
    paint(); void reload();
  }
  function unmount() {
    ++epoch; events?.abort(); events = null; for (const controller of requests) controller.abort(); requests.clear();
    clearTimeout(pollTimer); clearTimeout(searchTimer); pollTimer = null; searchTimer = null; listRequest = null; discoveryRequest = null;
    picker.cancel(); fileActions.close(); root = null; composing = false;
    state.loading = false; state.discoveryLoading = false; state.environmentLoading = false; state.busy = false; state.picking = false;
  }
  return { render, mount, unmount, reload, refresh: reload };
}
