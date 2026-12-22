import { t } from '../shared/i18n.js';
import { renderFolderBrowserEntry } from './folder-browser.js';
import './locales/folder-picker.js';
import { escapeHtml } from '../shared/html-escape.js';
import { appRequestInit } from '../shared/app-request.js';

const tr = key => t(`folderPicker.${key}`);
const escape = escapeHtml;
let nextDialog = 0;
const defaultIcon = name => name === 'folder' ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 7V5h6l2 2h10v12H3Z"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>';
async function readResponse(response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || data.message || tr('requestFailed'));
  return data;
}
const requestNative = async ({ initialPath, signal }) => readResponse(await fetch('/api/directories/pick', appRequestInit({ initialPath }, { signal })));
const requestDirectories = async (path, { signal }) => readResponse(await fetch('/api/directories?path=' + encodeURIComponent(path), { signal }));

// Shortcuts that share a name (two folders called "models") are told apart by the folder they stand in.
function named(shortcuts) {
  return shortcuts.map(item => shortcuts.some(other => other !== item && other.name === item.name) ? { ...item, name: item.path.split(/[\\/]/).filter(Boolean).slice(-2).join(' › ') } : item);
}

// The dialog belongs to document.body, so workspace rerenders do not destroy it.
// Callers receive a selection only; opening the picker never registers or scans it.
export function createFolderPicker({ nativePick = requestNative, browseDirectories = requestDirectories, esc = escape, icon = defaultIcon, inApp = false } = {}) {
  // inApp: the folder is chosen in this window only; no system window is asked for.
  if (inApp) nativePick = async () => ({ supported: false });
  let active = null;
  function finish(state, value) {
    if (active !== state || state.finished) return;
    state.finished = true; active = null;
    state.nativeController.abort(); state.browserController?.abort(); state.events.abort();
    state.externalSignal?.removeEventListener('abort', state.externalAbort);
    if (state.dialog.open) state.dialog.close();
    state.dialog.remove();
    if (state.previousFocus?.isConnected !== false) state.previousFocus?.focus?.({ preventScroll: true });
    state.resolve(value);
  }
  function cancel() { if (active) finish(active, null); }
  function render(state, focus = false) {
    if (active !== state) return;
    const folder = state.directory, entries = folder?.path ? folder.items || [] : state.roots;
    const row = item => renderFolderBrowserEntry({ checkboxHtml: '', nameHtml: esc(item.name === 'Home' ? tr('home') : item.name || item.path), browseAttributes: `data-folder-picker-action="browse" data-path="${esc(item.path)}"`, disabled: state.loading, icon });
    state.dialog.innerHTML = `<div class="awiw-folder-picker-heading"><h2 id="${state.titleId}">${esc(state.title)}</h2><button type="button" class="button subtle" data-folder-picker-action="cancel" aria-label="${esc(tr('cancel'))}">×</button></div>${state.mode === 'native' ? `<section class="awiw-folder-picker-pending"><span class="awiw-folder-picker-spinner" aria-hidden="true"></span><p role="status">${esc(tr('nativePending'))}</p><p class="muted small">${esc(tr('nativeHelp'))}</p><button type="button" class="button" data-folder-picker-action="web">${esc(tr('chooseInAwiw'))}</button></section>` : `<section class="awiw-folder-picker-browser">${inApp ? '' : `<p class="muted small">${esc(tr('fallbackHelp'))}</p>`}${state.nativeError ? `<p class="awiw-folder-picker-error" role="status">${esc(state.nativeError)}</p>` : ''}<form data-folder-picker-form class="awiw-folder-picker-path"><label class="field"><span>${esc(tr('pathLabel'))}</span><input data-folder-picker-path value="${esc(state.path)}" placeholder="${esc(tr('pathPlaceholder'))}" autocomplete="off" spellcheck="false"></label><button class="button" type="submit" ${state.loading ? 'disabled' : ''}>${esc(tr('go'))}</button></form><div class="awiw-folder-picker-navigation"><button type="button" class="button" data-folder-picker-action="browse" data-path="" ${state.loading ? 'disabled' : ''}>${esc(tr('locations'))}</button><button type="button" class="button" data-folder-picker-action="browse" data-path="${esc(folder?.parent || '')}" ${state.loading || !folder?.parent ? 'disabled' : ''}>${esc(tr('parent'))}</button>${state.shortcuts.length ? `<span class="awiw-folder-picker-shortcuts" role="group" aria-label="${esc(tr('shortcuts'))}">${state.shortcuts.map(item => `<button type="button" class="button" data-folder-picker-action="browse" data-path="${esc(item.path)}" title="${esc(item.path)}" ${state.loading ? 'disabled' : ''}>${esc(item.name || item.path)}</button>`).join('')}</span>` : ''}</div>${state.error ? `<p class="awiw-folder-picker-error" role="alert">${esc(state.error)}</p>` : ''}<div class="awiw-folder-picker-directories ${folder?.path && state.roots.length ? 'has-locations' : ''}" aria-busy="${state.loading}">${folder?.path && state.roots.length ? `<aside class="awiw-folder-picker-locations" aria-label="${esc(tr('locations'))}">${state.roots.map(row).join('')}</aside>` : ''}<div class="folder-directory-list awiw-folder-picker-list" tabindex="-1" aria-label="${esc(tr('currentPath'))}">${state.loading ? `<p role="status">${esc(tr('loading'))}</p>` : entries.map(row).join('') || `<p class="muted">${esc(tr('noFolders'))}</p>`}</div></div><div class="awiw-folder-picker-selection"><span>${esc(tr('selectedFolder'))}</span><code>${esc(folder?.path || tr('chooseLocation'))}</code></div></section>`}<footer class="awiw-folder-picker-footer"><button type="button" class="button" data-folder-picker-action="cancel">${esc(tr('cancel'))}</button>${state.mode === 'web' ? `<button type="button" class="button primary" data-folder-picker-action="select" ${state.loading || state.error || !folder?.path ? 'disabled' : ''}>${esc(tr('useFolder'))}</button>` : ''}</footer>`;
    if (focus) state.dialog.querySelector(state.mode === 'native' ? '[data-folder-picker-action="web"]' : '.awiw-folder-picker-list')?.focus();
  }
  async function browse(state, path) {
    if (active !== state || state.mode !== 'web') return;
    state.browserController?.abort(); const controller = state.browserController = new AbortController(), revision = ++state.revision;
    state.loading = true; state.error = ''; state.path = path; render(state);
    try {
      const [directory, roots] = await Promise.all([browseDirectories(path, { signal: controller.signal }), state.roots.length || !path ? null : browseDirectories('', { signal: controller.signal }).catch(() => null)]);
      if (active !== state || controller.signal.aborted || revision !== state.revision) return;
      state.directory = directory; state.path = directory.path || '';
      if (directory.roots?.length) state.roots = directory.roots;
      else if (roots?.roots?.length) state.roots = roots.roots;
      state.loading = false; render(state, true);
    } catch (error) {
      if (active !== state || controller.signal.aborted || revision !== state.revision) return;
      state.loading = false; state.error = error.message || tr('requestFailed'); render(state);
      state.dialog.querySelector('[data-folder-picker-path]')?.focus();
    }
  }
  function useWeb(state) {
    if (active !== state || state.mode === 'web') return;
    state.nativeController.abort(); state.mode = 'web'; void browse(state, state.initialPath);
  }
  async function startNative(state) {
    try {
      const result = await nativePick({ initialPath: state.initialPath, signal: state.nativeController.signal });
      if (active !== state || state.nativeController.signal.aborted || state.mode !== 'native') return;
      if (result?.supported && result.cancelled) finish(state, null);
      else if (result?.supported && typeof result.path === 'string' && result.path) finish(state, result.path);
      else useWeb(state);
    } catch (error) {
      if (active === state && !state.nativeController.signal.aborted && state.mode === 'native') { state.nativeError = error.message || tr('requestFailed'); useWeb(state); }
    }
  }
  // shortcuts: folders the caller offers beside the locations (the downloads settings offers the registered model folders).
  function choose({ initialPath = '', title = tr('title'), signal, shortcuts = [] } = {}) {
    cancel();
    if (signal?.aborted || !globalThis.document?.body || !globalThis.document?.createElement) return Promise.resolve(null);
    return new Promise(resolveChoice => {
      const dialog = document.createElement('dialog'); dialog.className = 'awiw-folder-picker';
      const state = { shortcuts: named(Array.isArray(shortcuts) ? shortcuts.filter(item => item?.path) : []), dialog, titleId: `awiw-folder-picker-title-${++nextDialog}`, title, initialPath: String(initialPath || ''), path: String(initialPath || ''), mode: 'native', directory: null, roots: [], loading: false, error: '', revision: 0, finished: false, nativeController: new AbortController(), events: new AbortController(), resolve: resolveChoice, previousFocus: document.activeElement, externalSignal: signal };
      active = state; dialog.setAttribute('aria-labelledby', state.titleId); dialog.setAttribute('aria-modal', 'true');
      dialog.addEventListener('cancel', event => { event.preventDefault(); finish(state, null); }, { signal: state.events.signal });
      dialog.addEventListener('close', () => finish(state, null), { signal: state.events.signal });
      dialog.addEventListener('click', event => {
        const control = event.target.closest('[data-folder-picker-action]'); if (!control || control.disabled) return;
        const action = control.dataset.folderPickerAction;
        if (action === 'cancel') finish(state, null);
        else if (action === 'web') useWeb(state);
        else if (action === 'browse') void browse(state, control.dataset.path || '');
        else if (action === 'select' && !state.loading && !state.error && state.directory?.path) finish(state, state.directory.path);
      }, { signal: state.events.signal });
      dialog.addEventListener('input', event => { if (event.target.matches('[data-folder-picker-path]')) state.path = event.target.value; }, { signal: state.events.signal });
      dialog.addEventListener('submit', event => { if (event.target.matches('[data-folder-picker-form]')) { event.preventDefault(); void browse(state, state.dialog.querySelector('[data-folder-picker-path]')?.value ?? state.path); } }, { signal: state.events.signal });
      // Modern browsers provide focus trapping and Esc through showModal().
      dialog.addEventListener('keydown', event => { if (event.key === 'Escape' && typeof dialog.showModal !== 'function') { event.preventDefault(); finish(state, null); } }, { signal: state.events.signal });
      state.externalAbort = () => finish(state, null); signal?.addEventListener('abort', state.externalAbort, { once: true });
      document.body.append(dialog); render(state);
      try { if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', ''); }
      catch { finish(state, null); return; }
      dialog.querySelector('[data-folder-picker-action="web"]')?.focus();
      void startNative(state);
    });
  }
  return { choose, cancel };
}
