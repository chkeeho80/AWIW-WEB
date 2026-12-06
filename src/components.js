import { t, getLocale } from './i18n.js';
import { serverMessage } from './api-messages.js';
import { createFolderPicker } from './folder-picker.js';
import { createModelFileActions } from './model-actions.js';
import { createAssetRecordRemoval } from './asset-record-remove.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { createComponentBrowserView } from './components-browser.js';
import { createAssetNavigationPanel } from './asset-navigation-panel.js';
import { bindComposerSplitters } from './composer-regions.js';
import './locales/components.js';

const kinds = ['vae', 'text-encoder', 'clip-vision', 'controlnet', 'model-patch', 'upscaler', 'embedding', 'adapter'];
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pathKey = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const tr = (key, values) => t('components.' + key, values);

export function createComponents({ icon = () => '', escapeHtml = escape, toast = () => {}, navigate = () => {}, openModel = () => {}, onVisibilityChanged = () => {} } = {}) {
  const esc = value => escapeHtml(String(value ?? ''));
  const state = {
    items: [], sources: [], total: 0, facets: {}, job: null, loaded: false, loading: false, error: '',
    query: '', kind: 'all', sourceId: 'all', status: 'all', sort: 'name', selectedId: '', offset: 0, limit: 200, toTopShown: false, worksWith: null,
    selectionMode: false, selectedIds: new Set(),
    manager: false, environments: [], environmentId: '', environmentsLoaded: false, environmentLoading: false,
    discovery: null, discoveryLoading: false, discoveryError: '', manual: [], selected: new Set(),
    busy: false, picking: false, actionError: '',
  };
  let root = null, events = null, epoch = 0, listSequence = 0, discoverySequence = 0, environmentSequence = 0;
  let pollTimer = null, searchTimer = null, listRequest = null, discoveryRequest = null, composing = false, appending = null, shownDetail = '';
  const worksWithCache = new Map();
  const requests = new Set();
  let choicePickers = null;
  let inspectorSplitters = null, inspectorCollapsed = false;
  const inspectorStorageKey = 'awiw.asset-regions.components.inspector.collapsed';
  try { inspectorCollapsed = globalThis.localStorage?.getItem(inspectorStorageKey) === 'true'; } catch {}
  const picker = createFolderPicker({ esc, icon });
  const fileActions = createModelFileActions({ escapeHtml: esc, toast, onApplied: () => reload() });
  const recordRemoval = createAssetRecordRemoval({
    escapeHtml: esc, toast,
    recordPath: id => '/api/models/' + encodeURIComponent(id) + '/record',
    request: (path, method, body) => api(path, { method, body }),
    onApplied: async removed => {
      if (!root) return;
      ++listSequence; listRequest?.abort(); listRequest = null;
      const ids = new Set(removed.map(item => item.id));
      state.items = state.items.filter(item => !ids.has(item.id));
      for (const id of ids) state.selectedIds.delete(id);
      if (ids.has(state.selectedId)) state.selectedId = '';
      await reload();
    },
  });
  const current = token => root && token === epoch;
  const selectedAssets = () => state.items.filter(item => state.selectedIds.has(item.id));
  const selectionMissing = () => !state.loading && !searchTimer && !composing && state.selectedIds.size > 0 && selectedAssets().length === state.selectedIds.size && selectedAssets().every(item => item.availability === 'missing' && !item.remoteOnly);
  function toggleSelected(id) { if (!state.items.some(item => item.id === id)) return; if (state.selectedIds.has(id)) state.selectedIds.delete(id); else state.selectedIds.add(id); paint(); }
  const text = (key, values) => esc(tr(key, values));
  const number = value => Math.max(0, Number(value) || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
  const typeLabel = kind => kinds.includes(kind) ? tr('kind.' + kind) : kind || '—';
  const button = (action, label, { value = '', disabled = false, primary = false, aria = '', iconName = '' } = {}) => `<button type="button" class="button${primary ? ' primary' : ''}" data-c-action="${esc(action)}" data-value="${esc(value)}"${disabled ? ' disabled' : ''}${aria ? ` aria-label="${esc(aria)}" title="${esc(aria)}"` : ''}>${iconName ? icon(iconName) : ''}${esc(label)}</button>`;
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
  const navigation = createAssetNavigationPanel({ key: 'components', externalResize: true });
  const browserView = createComponentBrowserView({ state, kinds, esc, text, tr, number, typeLabel, button, option, bytes, hashState, icon, navigation, selectionMissing });
  function progress() {
    const scanningNow = scanning();
    // A completed preparation record must not mask a later file-watcher scan.
    const job = scanningNow && !liveJob() ? null : state.job;
    if (!job && !scanningNow) return '';
    if (job?.status === 'complete' && !job.failed && !job.error) return '';
    const phase = job?.status === 'paused' ? 'pausedPhase' : job?.status === 'error' ? 'errorPhase' : job?.status === 'complete' ? 'completePhase' : job?.phase === 'hash' ? 'hashPhase' : job?.phase === 'waiting' ? 'waitingPhase' : 'scanPhase';
    const total = Number(job?.total) || 0, completed = Number(job?.completed) || 0;
    const active = ['running', 'queued'].includes(job?.status);
    const currentFileBytes = job?.current && (active || job.status === 'paused') && Number(job.bytesTotal) > 0;
    const indexed = state.sources.filter(source => job || sourceScanning(source)).reduce((sum, source) => sum + Number(source.progress?.indexed || 0), 0);
    return `<section class="components-progress${job?.status === 'complete' ? ' is-complete' : ''}" aria-label="${text('queueTitle')}" data-component-job-status="${esc(job?.status || 'scanning')}"><div class="components-progress-top"><div><strong>${text(phase)}</strong><span>${job?.phase === 'scan' || !job && scanningNow ? text('scanProgress', { count: number(indexed) }) : total ? text('progress', { completed: number(completed), total: number(total) }) : ''}${job?.failed ? ` · ${text('failed', { count: number(job.failed) })}` : ''}</span></div><div class="components-buttons">${active ? button('pause', tr(job.phase === 'scan' ? 'pausePreparation' : 'pause'), { disabled: state.busy }) : job?.status === 'paused' ? button('resume', tr('resume'), { disabled: state.busy }) : job?.status === 'error' ? button('manage', tr('folders')) : ''}</div></div>${active || job?.status === 'paused' || !job ? `<progress aria-label="${text(phase)}"${total ? ` max="${total}" value="${Math.min(total, completed)}"` : ''}></progress>` : ''}${job?.current && (active || job?.status === 'paused') ? `<p class="components-current" title="${esc(job.current)}">${esc(job.current)}</p>` : ''}${currentFileBytes ? `<small>${text('bytesProgress', { completed: bytes(job.bytesCompleted || 0), total: bytes(job.bytesTotal) })}</small>` : ''}${active ? `<p class="components-help">${text('runningHelp')} ${text('pauseHelp')}</p>` : ''}${warning(job?.error)}</section>`;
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
    return `<dialog class="components-manager-dialog" data-c-scroll="manager" aria-labelledby="components-folders-title"><section class="components-manager"><header><div><h2 id="components-folders-title">${text('manageTitle')}</h2><p>${text('manageHelp')}</p></div>${button('close-manager', tr('close'))}</header>${warning(state.actionError)}<div class="components-environment"><label><span>${text('environment')}</span><select data-c-field="environment"${state.environmentLoading || state.busy ? ' disabled' : ''}>${state.environments.length ? '' : option('', tr('chooseEnvironment'), state.environmentId)}${state.environments.map(env => option(env.id, env.name || env.root || env.id, state.environmentId)).join('')}</select></label>${button('discover', tr('discover'), { disabled: !state.environmentId || state.discoveryLoading || state.busy })}${button('browse', tr('browse'), { disabled: state.busy || state.picking })}</div>${state.environmentsLoaded && !state.environments.length ? `<p class="components-help">${text('noEnvironments')} ${button('launcher', tr('launcher'))}</p>` : ''}<p class="components-help">${text('discoveryHelp')}</p>${folderSelectionControls()}${warning(state.discoveryError)}${state.discoveryLoading || state.environmentLoading ? `<p role="status">${text('discovering')}</p>` : ''}${state.discovery ? `<div class="components-discovered" data-c-scroll="discovered:${esc(state.environmentId)}">${discovered.map(folderRow).join('') || `<p class="components-help">${text('noDiscovered')}</p>`}</div>${(state.discovery.warnings || []).map(message => warning(typeof message === 'string' ? message : message.message || '')).join('')}` : ''}${manual.length ? `<h3>${text('manualFolders')}</h3><div class="components-discovered" data-c-scroll="manual">${manual.map(folderRow).join('')}</div>` : ''}<footer><div><strong data-c-selected-count>${text(selected.length ? 'selected' : 'noSelection', { count: selected.length })}</strong><p class="components-help">${text('registrationHelp')}</p></div>${button('register', tr(state.busy ? 'registering' : 'register'), { primary: true, disabled: state.busy || liveJob() || !selected.length })}</footer></section></dialog>`;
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
    const canHash = !liveJob() && state.items.some(item => item.availability === 'available' && hashState(item) !== 'fingerprint');
    const actions = canHash ? `<div class="components-preparation-actions">${button('start-hashes', tr('startHashes'), { disabled: state.busy })}</div>` : '';
    const headerActions = `<div class="components-header-actions" role="group" aria-label="${text('actions')}">${button('refresh', tr('refresh'), { disabled: state.loading })}${button('manage', tr('folders'), { iconName: 'folder' })}</div>`;
    return `<div class="components-workspace">${headerActions}${browserView.renderBrowser({ actions, status: `${!state.manager ? warning(state.actionError) : ''}${progress()}`, inspectorCollapsed })}${manager()}</div>`;
  }
  function bindInspector() {
    const layout = root?.querySelector('.components-browser-content');
    const panel = layout?.querySelector('.components-inspector-content');
    if (!layout || !panel) return;
    inspectorSplitters = bindComposerSplitters(layout, {
      key: 'awiw.asset-regions.components', breakpoint: 761,
      splitters: [...layout.querySelectorAll('[data-c-resize-inspector]')].map(handle => ({
        selector: handle, panel, variable: '--components-inspector-size', direction: -1,
        min: 280, max: 560, maxRatio: .45, isCollapsed: () => inspectorCollapsed,
      })),
    });
  }
  function toggleInspector() {
    inspectorCollapsed = !inspectorCollapsed;
    try { globalThis.localStorage?.setItem(inspectorStorageKey, String(inspectorCollapsed)); } catch {}
    const layout = root?.querySelector('.components-browser-content');
    const panel = layout?.querySelector('[data-c-inspector]');
    const resize = layout?.querySelector('[data-c-resize-inspector]');
    const content = panel?.querySelector('.components-inspector-content');
    const toggles = [...panel?.querySelectorAll('[data-c-action="toggle-inspector"]') || []];
    if (!panel || !toggles.length || !content) return;
    const moveFocus = inspectorCollapsed ? content.contains(document.activeElement) || resize === document.activeElement : toggles.some(toggle => toggle.dataset.cInspectorToggle === 'rail' && toggle === document.activeElement);
    layout.dataset.cInspectorCollapsed = panel.dataset.collapsed = String(inspectorCollapsed);
    content.hidden = inspectorCollapsed;
    if (resize) resize.hidden = inspectorCollapsed;
    panel.querySelector('[data-c-inspector-label]').hidden = !inspectorCollapsed;
    const label = tr(inspectorCollapsed ? 'showInspector' : 'hideInspector');
    for (const toggle of toggles) {
      toggle.hidden = inspectorCollapsed === (toggle.dataset.cInspectorToggle === 'header');
      toggle.setAttribute('aria-expanded', String(!inspectorCollapsed));
      toggle.setAttribute('aria-label', label); toggle.title = label;
    }
    if (moveFocus) toggles.find(toggle => !toggle.hidden)?.focus({ preventScroll: true });
    inspectorSplitters?.refresh();
  }
  function paint() {
    if (!root || composing || state.picking && document.querySelector('dialog.awiw-folder-picker[open]')) return;
    const focused = root.contains(document.activeElement) ? document.activeElement : null;
    const control = focused?.closest('.choice-picker')?.previousElementSibling || focused;
    const field = control?.dataset.cField;
    const folderKey = control?.dataset.cFolder;
    const manualKind = control?.dataset.cManualKind;
    const selectedItem = control?.dataset.cSelectItem;
    const action = control?.dataset.cAction, actionValue = control?.dataset.value;
    const navigationFocused = focused?.hasAttribute('data-asset-navigation-toggle');
    const inspectorResizeFocused = focused?.hasAttribute('data-c-resize-inspector');
    const scrollFocused = focused?.dataset.cScroll;
    const navigationScroll = root.querySelector('.asset-navigation-content')?.scrollTop;
    const scrollPositions = new Map([...root.querySelectorAll('[data-c-scroll]')].map(element => [element.dataset.cScroll, { top: element.scrollTop, left: element.scrollLeft }]));
    const rootScroll = { top: root.scrollTop, left: root.scrollLeft };
    const selection = field === 'query' ? [focused.selectionStart, focused.selectionEnd] : null;
    root.querySelector('.components-manager-dialog[open]')?.close();
    inspectorSplitters?.dispose(); inspectorSplitters = null;
    root.innerHTML = render();
    navigation.restore(root);
    bindInspector();
    const navigationContent = root.querySelector('.asset-navigation-content');
    if (navigationContent && navigationScroll !== undefined) navigationContent.scrollTop = navigationScroll;
    const dialog = root.querySelector('.components-manager-dialog');
    if (dialog) {
      dialog.showModal();
      dialog.addEventListener('cancel', event => { event.preventDefault(); closeManager(); }, { signal: events?.signal });
    }
    choicePickers = enhanceChoicePickers(root, { selector: 'select[data-c-field],select[data-c-manual-kind]', signal: events?.signal });
    const restoreFocus = element => {
      if (element?.hasAttribute('data-choice-picker-native') && element.hidden) element = element.nextElementSibling?.querySelector('.choice-picker-trigger:not([hidden])');
      element?.focus({ preventScroll: true });
    };
    if (field) {
      const input = root.querySelector(`[data-c-field="${field}"]`);
      restoreFocus(input);
      if (selection && input?.setSelectionRange) { try { input.setSelectionRange(...selection); } catch { /* A search input can reject selection in older browsers. */ } }
    } else if (folderKey !== undefined) [...root.querySelectorAll('[data-c-folder]')].find(input => input.dataset.cFolder === folderKey)?.focus({ preventScroll: true });
    else if (manualKind !== undefined) restoreFocus([...root.querySelectorAll('[data-c-manual-kind]')].find(input => input.dataset.cManualKind === manualKind));
    else if (selectedItem !== undefined) [...root.querySelectorAll('[data-c-select-item]')].find(input => input.dataset.cSelectItem === selectedItem)?.focus({ preventScroll: true });
    else if (action !== undefined) [...root.querySelectorAll('[data-c-action]')].find(control => control.dataset.cAction === action && control.dataset.value === actionValue && !control.disabled && !control.hidden)?.focus({ preventScroll: true });
    else if (navigationFocused) root.querySelector('[data-asset-navigation-toggle]:not([hidden])')?.focus({ preventScroll: true });
    else if (inspectorResizeFocused) root.querySelector('[data-c-resize-inspector]')?.focus({ preventScroll: true });
    else if (scrollFocused) [...root.querySelectorAll('[data-c-scroll]')].find(element => element.dataset.cScroll === scrollFocused)?.focus({ preventScroll: true });
    for (const element of root.querySelectorAll('[data-c-scroll]')) {
      const position = scrollPositions.get(element.dataset.cScroll);
      if (position) { element.scrollTop = position.top; element.scrollLeft = position.left; }
    }
    root.scrollTop = rootScroll.top; root.scrollLeft = rootScroll.left;
    // A newly chosen file draws its detail in; later repaints of the same file stay still.
    const detailNode = root.querySelector('.cx-detail');
    if (detailNode && detailNode.dataset.cDetail !== shownDetail) { if (shownDetail) detailNode.dataset.fresh = 'true'; shownDetail = detailNode.dataset.cDetail; }
    ensureWorksWith();
  }
  // The first file in the order the list shows it (type sections when sorted by name).
  function firstShown() {
    if (state.kind !== 'all' || !String(state.sort || 'name').startsWith('name')) return state.items[0]?.id || '';
    for (const kind of kinds) { const item = state.items.find(item => (item.componentKind || item.kind) === kind); if (item) return item.id; }
    return state.items[0]?.id || '';
  }
  // Choosing another file redraws only the detail and the selected mark; the
  // list, filters and folder tree stay as they are.
  function paintDetail({ keepScroll = false } = {}) {
    const body = root?.querySelector('[data-c-scroll="component-inspector"]'), aside = root?.querySelector('[data-c-inspector]');
    if (!body || !aside || composing || state.selectionMode) { paint(); return; }
    const template = document.createElement('template'); template.innerHTML = render();
    const nextAside = template.content.querySelector('[data-c-inspector]'), nextBody = nextAside?.querySelector('[data-c-scroll="component-inspector"]');
    if (!nextBody) { paint(); return; }
    const top = body.scrollTop;
    body.replaceChildren(...nextBody.childNodes); body.scrollTop = keepScroll ? top : 0;
    aside.dataset.cKind = nextAside.dataset.cKind; aside.classList.toggle('is-empty', nextAside.classList.contains('is-empty'));
    const footer = aside.querySelector('.components-inspector-actions'), nextFooter = nextAside.querySelector('.components-inspector-actions');
    if (footer && nextFooter) footer.replaceWith(nextFooter); else if (nextFooter) body.after(nextFooter); else footer?.remove();
    for (const row of root.querySelectorAll('[data-c-row]')) {
      const selected = row.dataset.cRow === state.selectedId; row.classList.toggle('is-selected', selected);
      row.querySelector('[data-c-action="select"]')?.setAttribute('aria-pressed', String(selected));
    }
    const detailNode = root.querySelector('.cx-detail');
    if (detailNode && detailNode.dataset.cDetail !== shownDetail) { if (shownDetail) detailNode.dataset.fresh = 'true'; shownDetail = detailNode.dataset.cDetail; }
    ensureWorksWith();
  }
  function ensureWorksWith() {
    const item = state.items.find(item => item.id === state.selectedId);
    if (!item || !item.base || item.base === 'Unknown' || state.worksWith?.id === item.id) return;
    const cached = worksWithCache.get(item.id);
    if (cached) { state.worksWith = { id: item.id, data: cached }; queueMicrotask(() => paintDetail({ keepScroll: true })); return; }
    const token = epoch, id = item.id; state.worksWith = { id, loading: true };
    api('/api/components/works-with?' + new URLSearchParams({ id })).then(data => { worksWithCache.set(id, data); if (current(token) && state.worksWith?.id === id) { state.worksWith = { id, data }; paintDetail({ keepScroll: true }); } })
      .catch(error => { if (current(token) && state.worksWith?.id === id && error.name !== 'AbortError') { state.worksWith = { id, error: error.message || 'failed' }; paintDetail({ keepScroll: true }); } });
  }
  // The list reads its next page by itself near the end and offers Back to top
  // once it is well scrolled.
  function listScrolled(scroller) {
    const shown = scroller.scrollTop > scroller.clientHeight * 1.5;
    if (shown !== state.toTopShown) {
      state.toTopShown = shown;
      const top = root?.querySelector('.cx-to-top');
      if (top) { top.dataset.shown = String(shown); if (shown) { top.removeAttribute('tabindex'); top.removeAttribute('aria-hidden'); } else { top.setAttribute('tabindex', '-1'); top.setAttribute('aria-hidden', 'true'); } }
    }
    if (scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - Math.max(900, scroller.clientHeight * 2)) void loadMore();
  }
  async function loadMore() {
    if (!root || appending || state.loading || searchTimer || composing || state.items.length >= state.total) return;
    const token = epoch, sequence = listSequence, controller = new AbortController(); appending = controller;
    try {
      const data = await api('/api/components?' + new URLSearchParams({ q: state.query, kind: state.kind, sourceId: state.sourceId, status: state.status, sort: state.sort, offset: state.items.length, limit: state.limit }), { controller });
      if (!current(token) || sequence !== listSequence || !Array.isArray(data.items)) return;
      const known = new Set(state.items.map(item => item.id));
      state.items = state.items.concat(data.items.filter(item => !known.has(item.id))); state.total = Math.max(0, Number(data.total) || 0);
      paint();
    } catch (error) { if (current(token) && error.name !== 'AbortError') state.error = error.message; }
    finally { if (appending === controller) appending = null; const scroller = current(token) && root.querySelector('[data-c-scroll="component-files"]'); if (scroller) (globalThis.requestAnimationFrame || setTimeout)(() => root && listScrolled(scroller)); }
  }
  function toTop() {
    const scroller = root?.querySelector('[data-c-scroll="component-files"]'); if (!scroller) return;
    if (document.documentElement.dataset.motion === 'reduced') { scroller.scrollTop = 0; return; }
    const start = Math.min(scroller.scrollTop, scroller.clientHeight * 2), began = performance.now(), duration = 520; scroller.scrollTop = start;
    const step = now => { const t = Math.min(1, (now - began) / duration); scroller.scrollTop = start * Math.pow(1 - t, 3); if (t < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
  }
  function closeManager() {
    state.manager = false; paint();
    root?.querySelector('[data-c-action="manage"]')?.focus({ preventScroll: true });
  }
  const editing = () => composing || searchTimer || state.picking || root?.querySelector('.choice-picker-trigger[aria-expanded="true"]');
  async function api(path, { body, method = body === undefined ? 'GET' : 'POST', controller = new AbortController() } = {}) {
    requests.add(controller);
    try {
      const response = await fetch(path, { signal: controller.signal, cache: 'no-store', method, ...(body === undefined ? { headers: { Accept: 'application/json' } } : { headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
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
    if (active || state.sources.length) pollTimer = setTimeout(() => { pollTimer = null; if (editing()) schedulePoll(); else void reload({ quiet: true }); }, active ? 1800 : 15000);
  }
  async function reload({ quiet = false } = {}) {
    if (!root) return;
    const token = epoch, sequence = ++listSequence;
    listRequest?.abort(); appending?.abort(); appending = null; const controller = listRequest = new AbortController();
    const limit = quiet ? Math.min(500, Math.max(state.limit, state.items.length)) : state.limit; state.offset = 0;
    state.loading = true; if (!quiet) { state.error = ''; paint(); }
    try {
      const data = await api('/api/components?' + new URLSearchParams({ q: state.query, kind: state.kind, sourceId: state.sourceId, status: state.status, sort: state.sort, offset: 0, limit }), { controller });
      if (!current(token) || sequence !== listSequence) return;
      if (!Array.isArray(data.items) || !Array.isArray(data.sources) || !Number.isFinite(data.total)) throw new Error(tr('invalidResponse'));
      state.items = data.items; state.sources = data.sources; state.total = Math.max(0, data.total); state.facets = data.facets || {}; state.job = data.job || null; state.loaded = true; state.error = '';
      const loadedIds = new Set(state.items.map(item => item.id));
      for (const id of state.selectedIds) if (!loadedIds.has(id)) state.selectedIds.delete(id);
      if (!state.items.some(item => item.id === state.selectedId)) state.selectedId = firstShown();
      if (data.settings) onVisibilityChanged(data.settings);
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
  function resetListPosition() {
    const list = root?.querySelector('[data-c-scroll="component-files"]');
    if (list) { list.scrollTop = 0; list.scrollLeft = 0; }
  }
  function queryChanged() {
    clearTimeout(searchTimer); searchTimer = null; state.offset = 0; state.selectedIds.clear();
    resetListPosition();
    if (!composing) searchTimer = setTimeout(() => { searchTimer = null; void reload(); }, 250);
  }
  function mount(element) {
    unmount(); root = element; events = new AbortController(); const signal = events.signal;
    navigation.mount(root, { signal });
    root.addEventListener('click', event => {
      const control = event.target.closest('[data-c-action]');
      if (!control) { const row = event.target.closest('[data-c-row]'); if (row && root.contains(row) && !event.target.closest('button, a, input, select, label')) { if (state.selectionMode) toggleSelected(row.dataset.cRow); else { state.selectedId = row.dataset.cRow; paintDetail(); } } return; }
      if (!root.contains(control) || control.disabled) return;
      const kind = control.dataset.cAction, value = control.dataset.value;
      if (kind === 'select') { if (state.selectionMode) toggleSelected(value); else { state.selectedId = value; paintDetail(); } }
      else if (kind === 'selection-mode') { state.selectionMode = !state.selectionMode; state.selectedIds.clear(); paint(); }
      else if (kind === 'select-loaded' && state.selectionMode && !state.loading && !searchTimer) { for (const item of state.items) state.selectedIds.add(item.id); paint(); }
      else if (kind === 'clear-selection') { state.selectedIds.clear(); paint(); }
      else if (kind === 'batch-remove-records' && state.selectionMode && selectionMissing()) recordRemoval.open(selectedAssets());
      else if (kind === 'toggle-inspector') toggleInspector();
      else if (kind === 'kind' && kinds.concat('all').includes(value)) { state.kind = value; state.offset = 0; state.selectedIds.clear(); resetListPosition(); void reload(); }
      else if (kind === 'source' && state.sources.some(source => source.id === value)) { state.sourceId = value; state.offset = 0; state.selectedIds.clear(); resetListPosition(); void reload(); }
      else if (kind === 'copy-hash') {
        const item = state.items.find(item => item.id === value);
        if (item?.id === state.selectedId && item.hashStatus === 'ready' && /^[a-f\d]{64}$/i.test(item.hash || '')) {
          const token = epoch;
          void Promise.resolve().then(() => navigator.clipboard.writeText(item.hash)).then(() => { if (current(token)) toast(tr('hashCopied')); }).catch(() => { if (current(token)) toast(tr('copyFailed')); });
        }
      }
      else if (kind === 'open' || kind === 'open-model') openModel(value);
      else if (kind === 'to-top') toTop();
      else if (kind === 'files') { const item = state.items.find(item => item.id === value); if (item?.availability === 'available') fileActions.open(item, state.sources); }
      else if (kind === 'remove-record') { const item = state.items.find(item => item.id === value); if (item?.availability === 'missing' && state.selectedId === value) recordRemoval.open(item); }
      else if (kind === 'manage') void manage();
      else if (kind === 'close-manager') closeManager();
      else if (kind === 'refresh') void reload();
      else if (kind === 'discover') void discover();
      else if (kind === 'browse') void browse();
      else if (kind === 'launcher') navigate('comfy', 'launcher');
      else if (kind === 'select-all-folders' && !state.busy) { for (const folder of folders().filter(selectableFolder)) state.selected.add(pathKey(folder.path)); updateFolderSelection(); }
      else if (kind === 'clear-folders' && !state.busy) { state.selected.clear(); updateFolderSelection(); }
      else if (kind === 'remove-folder' && !state.busy) { state.manual = state.manual.filter(folder => pathKey(folder.path) !== value); state.selected.delete(value); paint(); }
      else if (kind === 'reset') { state.query = ''; state.kind = 'all'; state.sourceId = 'all'; state.status = 'all'; state.sort = 'name'; state.offset = 0; state.selectedIds.clear(); resetListPosition(); void reload(); }
      else if (kind === 'previous' || kind === 'next') { state.offset = Math.max(0, state.offset + (kind === 'previous' ? -state.limit : state.limit)); state.selectedIds.clear(); resetListPosition(); void reload(); }
      else if (['register', 'pause', 'resume', 'start-hashes'].includes(kind)) void action(kind);
    }, { signal });
    root.addEventListener('scroll', event => { if (event.target?.dataset?.cScroll === 'component-files') listScrolled(event.target); }, { signal, capture: true, passive: true });
    root.addEventListener('input', event => { if (event.target.dataset.cField === 'query') { state.query = event.target.value; if (!event.isComposing) queryChanged(); } }, { signal });
    root.addEventListener('compositionstart', event => { if (event.target.dataset.cField === 'query') { composing = true; clearTimeout(searchTimer); searchTimer = null; } }, { signal });
    root.addEventListener('compositionend', event => { if (event.target.dataset.cField === 'query') { composing = false; state.query = event.target.value; queryChanged(); } }, { signal });
    root.addEventListener('change', event => {
      const target = event.target, field = target.dataset.cField;
      if (target.dataset.cSelectItem !== undefined && state.selectionMode) { toggleSelected(target.dataset.cSelectItem); }
      else if (field === 'environment' && !state.busy) { state.environmentId = target.value; void discover(); }
      else if (['sourceId', 'status', 'sort'].includes(field)) { state[field] = target.value; state.offset = 0; state.selectedIds.clear(); resetListPosition(); void reload(); }
      else if (target.dataset.cFolder !== undefined && !state.busy && !target.disabled) {
        const key = target.dataset.cFolder, folder = folders().find(folder => pathKey(folder.path) === key);
        if (!folder || !selectableFolder(folder)) return;
        if (target.checked) state.selected.add(key); else state.selected.delete(key);
        updateFolderSelection();
      }
      else if (target.dataset.cManualKind !== undefined && !state.busy) { const folder = state.manual.find(folder => pathKey(folder.path) === target.dataset.cManualKind); if (folder) folder.kind = target.value; }
    }, { signal });
    window.addEventListener('awiw:languagechange', paint, { signal });
    const refreshVisible = () => { if (!document.hidden && !state.loading && !editing()) void reload({ quiet: true }); else schedulePoll(); };
    window.addEventListener('focus', refreshVisible, { signal });
    document.addEventListener('visibilitychange', refreshVisible, { signal });
    paint(); void reload();
  }
  function unmount() {
    ++epoch; events?.abort(); events = null; for (const controller of requests) controller.abort(); requests.clear();
    clearTimeout(pollTimer); clearTimeout(searchTimer); pollTimer = null; searchTimer = null; listRequest = null; discoveryRequest = null;
    choicePickers?.destroy(); choicePickers = null;
    inspectorSplitters?.dispose(); inspectorSplitters = null;
    root?.querySelector('.components-manager-dialog[open]')?.close(); state.manager = false;
    picker.cancel(); fileActions.close(); recordRemoval.close(); root = null; composing = false; state.selectionMode = false; state.selectedIds.clear(); appending?.abort(); appending = null; shownDetail = ''; state.toTopShown = false;
    state.loading = false; state.discoveryLoading = false; state.environmentLoading = false; state.busy = false; state.picking = false;
  }
  return { render, mount, unmount, reload, refresh: reload };
}
