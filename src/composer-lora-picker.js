import { t } from './i18n.js';
import './locales/composer-lora-picker.js';
import { presentationFromAsset } from './composer-lora-assets.js';

const tr = (key, values) => t('composerLoraPicker.' + key, values);
const nameKey = value => String(value || '').replaceAll('\\', '/');
const validFile = value => typeof value === 'string' && value.length > 0 && value.length <= 1024
  && !/[\u0000-\u001f]/.test(value) && !/^(?:[a-z]:|\/)/i.test(nameKey(value))
  && !nameKey(value).split('/').some(part => !part || part === '.' || part === '..');
let serial = 0;

export function createComposerLoraPicker({ escapeHtml, fetcher = (...args) => fetch(...args), onAdd = () => {}, getSelectedNames = () => [] } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const prefix = 'composer-lora-' + ++serial;
  let dialog = null, opener = null, focusReturn = null, epoch = 0, environmentId = '', files = [], tab = 'assets';
  let query = { assets: '', files: '' }, offset = { assets: 0, files: 0 }, assets = [], total = 0;
  let loading = false, error = '', notice = '', adding = '', searchTimer = null, listController = null, listSerial = 0;
  const requests = new Set(), added = new Set(), verified = new Map();
  const current = own => own === epoch && dialog?.isConnected;
  const selected = name => added.has(nameKey(name)) || [...(getSelectedNames() || [])].some(value => nameKey(value) === nameKey(name));
  const button = (action, label, { value = '', disabled = false, primary = false } = {}) => `<button type="button" class="button ${primary ? 'primary' : ''}" data-clp-action="${action}" data-value="${esc(value)}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;

  async function request(url, body, controller = new AbortController()) {
    const own = epoch; requests.add(controller);
    try {
      const response = await fetcher(url, { signal: controller.signal, method: body === undefined ? 'GET' : 'POST',
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
      const data = await response.json();
      if (!current(own) || controller.signal.aborted) throw new DOMException('LoRA picker changed.', 'AbortError');
      if (!response.ok) throw new Error(data.error?.message || data.message || tr('requestFailed'));
      return data;
    } finally { requests.delete(controller); }
  }

  function assetRow(asset) {
    const name = verified.get(asset.id), isAdded = name && selected(name), busy = adding === 'asset:' + asset.id;
    const presentation = presentationFromAsset(asset), image = presentation.previewUrl, title = presentation.displayName || tr('unnamed');
    const subtitle = [presentation.version, presentation.base].filter(Boolean).join(' · ');
    return `<article class="clp-row"><div class="clp-thumb" aria-hidden="true"><span>LoRA</span>${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''}</div>
      <div class="clp-row-text"><strong>${esc(title)}</strong>${subtitle ? `<small>${esc(subtitle)}</small>` : ''}<span class="clp-filename">${esc(asset.file || '')}</span>${asset.folder ? `<small class="clp-folder">${esc(asset.folder)}</small>` : ''}${asset.availability !== 'available' ? `<small class="clp-unavailable">${esc(tr('unavailable'))}</small>` : ''}</div>
      ${button('add-asset', tr(isAdded ? 'added' : busy ? 'verifying' : 'add'), { value: asset.id, disabled: Boolean(adding) || isAdded, primary: !isAdded })}</article>`;
  }
  function fileRow(name) {
    const normalized = nameKey(name), bits = normalized.split('/'), filename = bits.pop(), folder = bits.join('/');
    const isAdded = selected(name), busy = adding === 'file:' + name;
    return `<article class="clp-row clp-file-row"><div class="clp-file-icon" aria-hidden="true">LoRA</div><div class="clp-row-text"><strong>${esc(filename)}</strong><small class="clp-folder">${esc(folder || tr('rootFolder'))}</small></div>${button('add-file', tr(isAdded ? 'added' : busy ? 'adding' : 'add'), { value: name, disabled: Boolean(adding) || isAdded, primary: !isAdded })}</article>`;
  }
  function paint() {
    if (!dialog) return;
    for (const element of dialog.querySelectorAll('[data-clp-tab]')) {
      const active = element.dataset.clpTab === tab;
      element.setAttribute('aria-selected', String(active)); element.tabIndex = active ? 0 : -1;
    }
    const search = dialog.querySelector('[data-clp-search]');
    if (search.value !== query[tab]) search.value = query[tab];
    search.placeholder = tr(tab === 'assets' ? 'searchAssets' : 'searchFiles');
    search.setAttribute('aria-label', search.placeholder);
    dialog.querySelector('[data-clp-help]').textContent = tr(tab === 'assets' ? 'assetsHelp' : 'filesHelp');
    const alert = dialog.querySelector('[data-clp-error]'); alert.textContent = error; alert.hidden = !error;
    const status = dialog.querySelector('[data-clp-status]'); status.textContent = notice;
    const panel = dialog.querySelector('[data-clp-panel]'); panel.setAttribute('aria-labelledby', prefix + '-' + tab); panel.setAttribute('aria-busy', String(tab === 'assets' && loading));
    const matches = tab === 'files' ? files.filter(name => nameKey(name).toLocaleLowerCase().includes(query.files.trim().toLocaleLowerCase())) : [];
    const count = tab === 'assets' ? total : matches.length, limit = tab === 'assets' ? 24 : 40;
    const rows = tab === 'assets' ? assets : matches.slice(offset.files, offset.files + limit);
    panel.innerHTML = tab === 'assets' && loading ? `<p class="clp-empty" role="status">${esc(tr('loading'))}</p>`
      : rows.length ? rows.map(tab === 'assets' ? assetRow : fileRow).join('')
        : `<p class="clp-empty">${esc(tr(error ? 'loadFailed' : query[tab].trim() ? 'noMatches' : tab === 'assets' ? 'noAssets' : 'noFiles'))}</p>`;
    const first = count ? Math.min(offset[tab] + 1, count) : 0, last = Math.min(offset[tab] + rows.length, count);
    dialog.querySelector('[data-clp-pagination]').innerHTML = `<span>${esc(tr('range', { first, last, total: count }))}</span><div>${button('previous', tr('previous'), { disabled: offset[tab] === 0 || loading && tab === 'assets' })}${button('next', tr('next'), { disabled: offset[tab] + limit >= count || loading && tab === 'assets' })}</div>`;
  }
  async function loadAssets() {
    if (!dialog) return;
    const own = epoch, listing = ++listSerial;
    listController?.abort(); listController = new AbortController();
    loading = true; error = ''; paint();
    try {
      const parameters = new URLSearchParams({ group: 'loras', status: 'available', scope: 'models', q: query.assets, sort: 'name', limit: '24', offset: String(offset.assets) });
      const data = await request('/api/models?' + parameters, undefined, listController);
      if (!current(own) || listing !== listSerial) return;
      if (!Array.isArray(data.items)) throw new Error(tr('requestFailed'));
      assets = data.items.filter(item => item && typeof item.id === 'string').slice(0, 24);
      total = Number.isSafeInteger(data.total) && data.total >= 0 ? data.total : assets.length;
    } catch (failure) {
      if (current(own) && listing === listSerial && failure.name !== 'AbortError') { assets = []; total = 0; error = failure.message || tr('requestFailed'); }
    } finally { if (current(own) && listing === listSerial) { loading = false; paint(); } }
  }
  function changeTab(next, focus = false) {
    if (!['assets', 'files'].includes(next) || !dialog) return;
    clearTimeout(searchTimer); searchTimer = null; tab = next; error = ''; notice = '';
    if (next === 'files') { listController?.abort(); listSerial++; loading = false; paint(); }
    else void loadAssets();
    if (focus) dialog.querySelector(`[data-clp-tab="${next}"]`)?.focus();
  }
  async function add(kind, value) {
    if (adding || !dialog || !environmentId) return;
    const own = epoch, env = environmentId;
    const asset = kind === 'asset' ? assets.find(item => item.id === value) : null;
    if (kind === 'asset' && !asset) return;
    if (kind === 'file' && !files.includes(value)) return;
    adding = kind + ':' + value; error = ''; notice = ''; paint();
    try {
      let name = value, presentation = null;
      if (kind === 'asset') {
        if (typeof asset.fileRevision !== 'string' || !asset.fileRevision) throw new Error(tr('unverified'));
        const mapping = await request(`/api/comfy/environments/${encodeURIComponent(env)}/lora-transfer`, { modelId: value, fileRevision: asset.fileRevision });
        if (!current(own)) return;
        if (mapping.verified !== true || mapping.environmentId !== env || mapping.modelId !== value || mapping.fileRevision !== asset.fileRevision || !validFile(mapping.lora?.name)) throw new Error(tr('unverified'));
        name = mapping.lora.name; verified.set(value, name);
        presentation = presentationFromAsset(asset, { trainedWords: mapping.lora.trainedWords });
      }
      if (!current(own)) return;
      if (selected(name)) { notice = tr('alreadyAdded', { name }); return; }
      // Trigger words are optional presentation for deliberate user insertion.
      // Only the execution name and two weights belong in generation settings.
      await onAdd({ name, strengthModel: 1, strengthClip: 1, ...(presentation || {}) });
      if (!current(own)) return;
      added.add(nameKey(name)); notice = tr('addedNotice', { name });
    } catch (failure) { if (current(own) && failure.name !== 'AbortError') error = failure.message || tr('requestFailed'); }
    finally { if (current(own)) { adding = ''; paint(); } }
  }
  function close({ restoreFocus = true } = {}) {
    epoch++; clearTimeout(searchTimer); searchTimer = null; listSerial++;
    for (const controller of requests) controller.abort(); requests.clear(); listController = null;
    const previous = dialog, focus = opener, fallback = focusReturn; dialog = null; opener = null; focusReturn = null; adding = ''; loading = false;
    if (previous) { try { previous.close(); } catch {} previous.remove(); }
    if (restoreFocus && focus?.isConnected) focus.focus?.({ preventScroll: true });
    else if (restoreFocus && previous && typeof fallback === 'function') fallback();
  }
  function open({ host, environmentId: nextEnvironmentId, files: nextFiles = [], focusReturn: nextFocusReturn } = {}) {
    const focus = host?.ownerDocument?.activeElement;
    close({ restoreFocus: false });
    if (!host?.isConnected || typeof nextEnvironmentId !== 'string' || !nextEnvironmentId) return false;
    opener = focus; focusReturn = nextFocusReturn; environmentId = nextEnvironmentId;
    files = [...new Set((Array.isArray(nextFiles) ? nextFiles : []).filter(validFile))].sort((a, b) => a.localeCompare(b));
    tab = 'assets'; query = { assets: '', files: '' }; offset = { assets: 0, files: 0 }; assets = []; total = 0;
    error = ''; notice = ''; added.clear(); verified.clear();
    dialog = host.ownerDocument.createElement('dialog'); const modal = dialog;
    dialog.className = 'composer-lora-picker'; dialog.setAttribute('aria-labelledby', prefix + '-title');
    dialog.innerHTML = `<header class="clp-header"><div><h2 id="${prefix}-title">${esc(tr('title'))}</h2><p>${esc(tr('subtitle'))}</p></div>${button('close', tr('close'))}</header>
      <div class="clp-tabs" role="tablist" aria-label="${esc(tr('source'))}"><button type="button" role="tab" id="${prefix}-assets" aria-controls="${prefix}-panel" data-clp-tab="assets">${esc(tr('assets'))}</button><button type="button" role="tab" id="${prefix}-files" aria-controls="${prefix}-panel" data-clp-tab="files">${esc(tr('files'))}</button></div>
      <div class="clp-search"><input type="search" data-clp-search autocomplete="off"><p data-clp-help></p></div><p class="clp-error" role="alert" data-clp-error hidden></p><p class="clp-status" role="status" aria-live="polite" data-clp-status></p>
      <section class="clp-results" role="tabpanel" id="${prefix}-panel" data-clp-panel></section><footer class="clp-pagination" data-clp-pagination></footer>`;
    host.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('close', () => { if (dialog === modal) close(); });
    dialog.addEventListener('error', event => { if (event.target.matches?.('.clp-thumb img')) event.target.remove(); }, true);
    dialog.addEventListener('input', event => {
      if (!event.target.matches('[data-clp-search]')) return;
      query[tab] = event.target.value; offset[tab] = 0; notice = ''; clearTimeout(searchTimer);
      if (tab === 'files') paint();
      else { listController?.abort(); listSerial++; searchTimer = setTimeout(() => { searchTimer = null; void loadAssets(); }, 180); }
    });
    dialog.addEventListener('keydown', event => {
      if (!event.target.matches('[data-clp-tab]') || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); changeTab(event.key === 'Home' ? 'assets' : event.key === 'End' ? 'files' : tab === 'assets' ? 'files' : 'assets', true);
    });
    dialog.addEventListener('click', event => {
      const targetTab = event.target.closest('[data-clp-tab]'); if (targetTab) { changeTab(targetTab.dataset.clpTab); return; }
      const control = event.target.closest('[data-clp-action]'); if (!control || control.disabled) return;
      const { clpAction: action, value } = control.dataset;
      if (action === 'close') { close(); return; }
      if (action === 'add-asset' || action === 'add-file') { void add(action === 'add-asset' ? 'asset' : 'file', value); return; }
      if (action === 'previous' || action === 'next') { offset[tab] = Math.max(0, offset[tab] + (action === 'next' ? 1 : -1) * (tab === 'assets' ? 24 : 40)); if (tab === 'assets') void loadAssets(); else paint(); }
    });
    paint(); dialog.showModal(); dialog.querySelector('[data-clp-search]').focus(); void loadAssets();
    return true;
  }
  return { open, close, unmount: close };
}
