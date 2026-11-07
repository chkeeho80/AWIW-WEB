import { t } from './i18n.js';
import './locales/image-edit-source-picker.js';

const defaultText = (key, values) => t('imageEditSource.' + key, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const MAX_BYTES = 10 * 1024 * 1024;
const formats = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif']);
const mediaTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);
const thumbnail = value => typeof value === 'string' && /^\/api\/gallery\/images\/[\w-]+\/thumbnail(?:\?v=[\w-]+)?$/.test(value) ? value : '';
const assetFormats = { image:formats, video:new Set(['mp4','webm','mov','m4v','mkv','avi']), audio:new Set(['wav','mp3','flac','ogg','oga','opus','m4a','aac']) };
const supportedAsset = (item, kind = 'image') => item && typeof item.id === 'string' && /^[\w-]+$/.test(item.id) && item.mediaType === kind && item.availability === 'available'
  && assetFormats[kind]?.has(String(item.format || item.file?.split('.').at(-1) || '').toLowerCase().replace(/^\./, ''));
let serial = 0;

// Choosing a source transfers only its registered identity or local file bytes.
// The shared editor owns import, capability checks and generation.
export function createImageEditSourcePicker({ escapeHtml = escape, icon = () => '', fetcher = (...args) => fetch(...args), onChoose = () => {}, onError = () => {}, onAssetsClose = () => {}, dialogContainer, assetsOnly = false, assetMediaType = 'image', getMessage } = {}) {
  if (!Object.hasOwn(assetFormats, assetMediaType) || assetMediaType !== 'image' && !assetsOnly) throw new Error('Choose a supported asset media type.');
  const tr = (key, values) => getMessage?.(key, values) ?? defaultText(key, values);
  const esc = escapeHtml, limit = 24, titleId = 'image-edit-assets-' + ++serial;
  let host = null, events = null, modal = null, opener = null, requestController = null, fileReader = null, timer = null;
  let epoch = 0, requestId = 0, dialogRevision = 0, readRevision = 0, query = '', offset = 0, total = 0, pageCount = 0, items = [];
  let externalBusy = false, choosing = false, reading = false, loading = false, error = '', assetError = '', dragDepth = 0;
  const busy = () => externalBusy || choosing || reading;
  const current = own => own === epoch && host?.isConnected;
  const dialogCurrent = (own, revision) => current(own) && modal?.isConnected && revision === dialogRevision;
  const button = (action, label, disabled = false) => `<button type="button" class="button" data-ies-action="${action}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;
  const sourceChoice = (action, symbol) => {
    const label = tr(action), help = tr(action === 'assets' ? 'assetsHelp' : 'fileHelp');
    return `<button type="button" class="ies-choice" data-ies-action="${action}" aria-label="${esc(label)}" title="${esc(label)}" ${busy() ? 'disabled' : ''}><span class="ies-choice-icon" aria-hidden="true">${icon(symbol)}</span><span class="ies-choice-copy"><strong>${esc(label)}</strong><small>${esc(help)}</small></span></button>`;
  };

  function render() {
    if (assetsOnly) return '';
    return `<section class="ies-landing" data-ies-landing><div class="ies-intro"><h2>${esc(tr('title'))}</h2><p>${esc(tr('help'))}</p></div><div class="ies-choices">${sourceChoice('assets','grid-2x2')}${sourceChoice('file','folder')}</div><div class="ies-drop" data-ies-drop title="${esc(tr('formats'))}"><strong>${esc(tr('drop'))}</strong><span>${esc(tr('formats'))}</span></div><input type="file" data-ies-file accept="image/png,image/jpeg,image/webp,image/avif,.png,.jpg,.jpeg,.webp,.avif" hidden><p class="ies-status" data-ies-status role="status" aria-live="polite"></p><p class="ies-error" data-ies-error role="alert" hidden></p><p class="ies-original">${esc(tr('original'))}</p></section>`;
  }
  function paintLanding() {
    if (!host) return;
    for (const control of host.querySelectorAll('.ies-landing [data-ies-action]')) control.disabled = busy();
    const input = host.querySelector('[data-ies-file]'); if (input) input.disabled = busy();
    const status = host.querySelector('[data-ies-status]'); if (status) status.textContent = reading ? tr('reading') : choosing ? tr('choosing') : '';
    const message = host.querySelector('[data-ies-error]'); if (message) { message.textContent = error; message.hidden = !error; }
    host.querySelector('[data-ies-landing]')?.setAttribute('aria-busy', String(busy()));
    host.querySelector('[data-ies-drop]')?.classList.toggle('is-dragging', dragDepth > 0 && !busy());
  }
  function paintAssets() {
    if (!modal) return;
    const errorRow = modal.querySelector('[data-ies-asset-error]'); errorRow.hidden = !assetError;
    errorRow.querySelector('p').textContent = assetError;
    const retry = errorRow.querySelector('button'); retry.disabled = loading || busy();
    const list = modal.querySelector('[data-ies-list]'); list.setAttribute('aria-busy', String(loading || choosing));
    list.innerHTML = loading ? `<p class="ies-empty" role="status">${esc(tr('loading'))}</p>` : items.length ? items.map(item => {
      const image = thumbnail(item.thumbnailUrl), name = item.file || item.name || item.id;
      const duration = Number(item.durationSeconds ?? item.duration ?? item.video?.duration ?? item.audio?.duration);
      const info = [item.width && item.height ? `${item.width} × ${item.height}` : '', assetMediaType !== 'image' && duration > 0 ? duration.toFixed(2)+' s' : '', String(item.format || '').toUpperCase()].filter(Boolean).join(' · ');
      return `<article class="ies-card"><div class="ies-thumb" aria-hidden="true">${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : icon(assetMediaType === 'audio' ? 'music' : assetMediaType === 'video' ? 'video' : 'image')}</div><strong title="${esc(name)}">${esc(name)}</strong><small>${esc(info)}</small><small class="ies-folder" title="${esc([item.sourceName, item.folder].filter(Boolean).join(' / '))}">${esc([item.sourceName, item.folder].filter(Boolean).join(' / '))}</small><button type="button" class="button" data-ies-choose="${esc(item.id)}" ${busy() ? 'disabled' : ''}>${esc(choosing ? tr('choosing') : tr('choose'))}</button></article>`;
    }).join('') : `<p class="ies-empty">${esc(tr(assetError ? 'loadFailed' : total ? 'pageEmpty' : query.trim() ? 'noMatches' : 'empty'))}</p>`;
    modal.querySelector('[data-ies-pages]').innerHTML = `<span>${esc(tr('range', { first: total ? offset + 1 : 0, last: Math.min(offset + pageCount, total), total }))}</span><div>${button('previous', tr('previous'), loading || busy() || offset === 0)}${button('next', tr('next'), loading || busy() || offset + limit >= total)}</div>`;
    modal.querySelector('[data-ies-search]').disabled = busy();
  }
  function report(message) { error = message; paintLanding(); onError(message); }
  async function loadAssets() {
    if (!modal) return;
    clearTimeout(timer); timer = null;
    const own = epoch, revision = dialogRevision, request = ++requestId;
    requestController?.abort(); requestController = new AbortController(); const signal = requestController.signal;
    loading = true; assetError = ''; paintAssets();
    try {
      const params = new URLSearchParams({ mediaType: assetMediaType, limit: String(limit), offset: String(offset), sort: 'recent', q: query.trim(), characterScope:'all' });
      const response = await fetcher('/api/gallery/images?' + params, { signal });
      const data = await response.json();
      if (!dialogCurrent(own, revision) || request !== requestId || signal.aborted) return;
      if (!response.ok) throw new Error(data?.error?.message || tr('loadFailed'));
      if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0) throw new Error(tr('loadFailed'));
      pageCount = data.items.length; items = data.items.filter(item => supportedAsset(item, assetMediaType)); total = data.total;
    } catch (problem) {
      if (dialogCurrent(own, revision) && request === requestId && !signal.aborted) { assetError = problem.message || tr('loadFailed'); items = []; pageCount = 0; total = 0; }
    } finally {
      if (dialogCurrent(own, revision) && request === requestId && !signal.aborted) { loading = false; paintAssets(); }
    }
  }
  function closeAssets({ restoreFocus = true } = {}) {
    dialogRevision++; requestId++; requestController?.abort(); requestController = null; clearTimeout(timer); timer = null; loading = false;
    const dialog = modal, focus = opener; modal = null; opener = null;
    if (dialog) { try { dialog.close(); } catch {} dialog.remove(); onAssetsClose(); }
    if (restoreFocus && focus?.isConnected) focus.focus({ preventScroll: true });
  }
  async function choose(value, fromAssets = false) {
    if (busy() || !host) return false;
    const own = epoch, revision = dialogRevision;
    choosing = true; error = ''; assetError = ''; paintLanding(); paintAssets();
    try {
      const result = await onChoose(value);
      if (!current(own)) return false;
      if (result === null) return false;
      if (result === false) {
        if (fromAssets && dialogCurrent(own, revision)) assetError = tr('openFailed'); else error = tr('openFailed');
        return false;
      }
      if (fromAssets && dialogCurrent(own, revision)) closeAssets({ restoreFocus: false });
      return true;
    } catch (problem) {
      if (current(own)) {
        const message = problem.message || tr('openFailed');
        if (fromAssets && dialogCurrent(own, revision)) assetError = message; else error = message;
      }
      return false;
    } finally { if (current(own)) { choosing = false; paintLanding(); paintAssets(); } }
  }
  function fileType(file) {
    const type = String(file?.type || '').toLowerCase();
    if (mediaTypes.has(type)) return type;
    if (type) return '';
    const extension = String(file?.name || '').split('.').at(-1).toLowerCase();
    return formats.has(extension) ? 'image/' + (extension === 'jpg' ? 'jpeg' : extension) : '';
  }
  async function importFile(file) {
    if (!host || busy() || !file) return false;
    const type = fileType(file), own = epoch, revision = ++readRevision;
    const currentRead = () => current(own) && revision === readRevision;
    if (!type) { report(tr('fileType')); return false; }
    if (!Number.isSafeInteger(file.size) || file.size > MAX_BYTES) { report(tr('fileSize')); return false; }
    if (file.size <= 0) { report(tr('fileEmpty')); return false; }
    reading = true; error = ''; paintLanding();
    try {
      const Reader = host.ownerDocument.defaultView?.FileReader || globalThis.FileReader;
      if (!Reader) throw new Error(tr('fileRead'));
      const data = await new Promise((resolve, reject) => {
        const reader = new Reader(); fileReader = reader;
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error(tr('fileRead')));
        reader.onabort = () => reject(new DOMException('Image source picker changed.', 'AbortError'));
        reader.readAsDataURL(file);
      });
      if (!currentRead()) return false;
      const match = typeof data === 'string' && data.match(/^data:([^;,]*);base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match || match[2].length % 4 !== 0 || match[2].length > Math.ceil(MAX_BYTES / 3) * 4 || (match[1] && match[1] !== 'application/octet-stream' && match[1] !== type)) throw new Error(tr('fileRead'));
      const decode = host.ownerDocument.defaultView?.atob || globalThis.atob;
      if (decode(match[2]).length !== file.size) throw new Error(tr('fileRead'));
      reading = false; fileReader = null;
      return await choose({ imageDataUrl: `data:${type};base64,${match[2]}`, name: String(file.name || 'Image.png') });
    } catch (problem) {
      if (currentRead() && problem.name !== 'AbortError') report(problem.message || tr('fileRead'));
      return false;
    } finally { if (currentRead()) { reading = false; fileReader = null; paintLanding(); } }
  }
  function cancelPendingRead() {
    if (!reading && !fileReader) return false;
    readRevision++;
    const reader = fileReader; fileReader = null; reading = false;
    try { reader?.abort(); } catch {}
    paintLanding(); return true;
  }
  function openFile() {
    if (!host || busy()) return false;
    const input = host.querySelector('[data-ies-file]'); if (!input) return false;
    error = ''; onError(''); paintLanding(); input.value = ''; input.click(); return true;
  }
  function openAssets() {
    if (!host?.isConnected || busy()) return false;
    closeAssets({ restoreFocus: false });
    error = ''; onError(''); paintLanding(); opener = host.ownerDocument.activeElement;
    query = ''; offset = 0; total = 0; pageCount = 0; items = []; assetError = '';
    modal = host.ownerDocument.createElement('dialog'); const dialog = modal;
    dialog.className = 'ies-dialog'; dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = `<header><div><h2 id="${titleId}">${esc(tr('assetsTitle'))}</h2><p>${esc(tr('assetsDescription'))}</p></div>${button('close', tr('close'))}</header><input type="search" data-ies-search placeholder="${esc(tr('search'))}" aria-label="${esc(tr('search'))}"><div class="ies-error-row" data-ies-asset-error hidden><p class="ies-error" role="alert"></p>${button('retry', tr('retry'))}</div><div class="ies-grid" data-ies-list></div><footer data-ies-pages></footer>`;
    const container=typeof dialogContainer==='function'?dialogContainer(host):dialogContainer;
    (container?.ownerDocument===host.ownerDocument&&container.isConnected?container:host).append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeAssets(); });
    dialog.addEventListener('close', () => { if (modal === dialog) closeAssets(); });
    dialog.addEventListener('error', event => { if (event.target.matches?.('.ies-thumb img')) event.target.remove(); }, true);
    dialog.addEventListener('input', event => {
      if (!event.target.matches('[data-ies-search]') || busy()) return;
      query = event.target.value; offset = 0; clearTimeout(timer); requestController?.abort(); requestId++; loading = true; assetError = ''; paintAssets();
      timer = setTimeout(() => void loadAssets(), 180);
    });
    dialog.addEventListener('click', event => {
      const source = event.target.closest('[data-ies-choose]');
      if (source && !source.disabled && !loading) {
        const item = items.find(value => value.id === source.dataset.iesChoose);
        if (supportedAsset(item, assetMediaType)) void choose({ assetId: item.id, name: item.file || item.name || item.id, ...(assetMediaType === 'image' ? {} : { asset:item }) }, true);
        return;
      }
      const control = event.target.closest('[data-ies-action]'); if (!control || control.disabled) return;
      const action = control.dataset.iesAction;
      if (action === 'close') closeAssets();
      else if (!busy() && ['retry', 'previous', 'next'].includes(action)) {
        if (action !== 'retry') offset = Math.max(0, offset + (action === 'next' ? limit : -limit));
        void loadAssets();
      }
    });
    dialog.showModal(); dialog.querySelector('[data-ies-search]').focus(); void loadAssets(); return true;
  }
  function hasFiles(event) { return [...(event.dataTransfer?.types || [])].includes('Files'); }
  function unmount() {
    epoch++; closeAssets({ restoreFocus: false }); events?.abort(); events = null;
    cancelPendingRead(); choosing = false; reading = false; dragDepth = 0; host = null;
  }
  function mount(element) {
    unmount(); host = element; if (!host) return;
    if (assetsOnly) return;
    const EventController = host.ownerDocument.defaultView?.AbortController || globalThis.AbortController;
    events = new EventController(); const signal = events.signal; host.innerHTML = render();
    host.addEventListener('click', event => {
      if (event.target.closest('.ies-dialog')) return;
      const control = event.target.closest('[data-ies-action]'); if (!control || control.disabled) return;
      if (control.dataset.iesAction === 'assets') openAssets();
      if (control.dataset.iesAction === 'file') openFile();
    }, { signal });
    host.addEventListener('change', event => { if (event.target.matches('[data-ies-file]')) { const file = event.target.files?.[0]; event.target.value = ''; void importFile(file); } }, { signal });
    host.addEventListener('dragenter', event => { if (!hasFiles(event) || event.target.closest?.('.ies-dialog')) return; event.preventDefault(); dragDepth++; paintLanding(); }, { signal });
    host.addEventListener('dragover', event => { if (!hasFiles(event) || event.target.closest?.('.ies-dialog')) return; event.preventDefault(); event.dataTransfer.dropEffect = busy() ? 'none' : 'copy'; }, { signal });
    host.addEventListener('dragleave', event => { if (!hasFiles(event)) return; dragDepth = Math.max(0, dragDepth - 1); paintLanding(); }, { signal });
    host.addEventListener('drop', event => {
      if (!hasFiles(event) || event.target.closest?.('.ies-dialog')) return;
      event.preventDefault(); dragDepth = 0; paintLanding(); if (busy()) return;
      const files = event.dataTransfer?.files;
      if (files?.length !== 1) { report(tr('singleFile')); return; }
      void importFile(files[0]);
    }, { signal });
    paintLanding();
  }
  return { render, mount, unmount, openAssets, closeAssets, openFile, cancelPendingRead, setBusy(value) {
    const next = Boolean(value); if (externalBusy === next) return;
    externalBusy = next; paintLanding(); paintAssets();
  } };
}
