import { t } from './i18n.js';
import './locales/composer-video-assets.js';

const tr = (key, values) => t('videoAssets.' + key, values);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const thumbnail = value => typeof value === 'string' && /^\/api\/gallery\/images\/[\w-]+\/thumbnail(?:\?v=[\w-]+)?$/.test(value) ? value : '';
const duration = value => Number.isFinite(value) && value > 0 ? Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0') : '';
let serial = 0;

// Gallery remains the owner of the original file. The project imports its identity.
export function createVideoAssetPicker({ onSelect = async () => {}, fetcher = (...args) => fetch(...args) } = {}) {
  let dialog, opener, controller, timer, epoch = 0, requestId = 0, query = '', offset = 0, total = 0;
  let items = [], loading = false, adding = '', error = '', notice = '';
  const added = new Set(), limit = 24, titleId = 'video-assets-' + ++serial;
  const current = own => own === epoch && dialog?.isConnected;
  const button = (action, label, disabled = false) => `<button type="button" class="button" data-va-action="${action}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;
  function paint() {
    if (!dialog) return;
    const alert = dialog.querySelector('[data-va-error]'); alert.textContent = error; alert.hidden = !error;
    dialog.querySelector('[data-va-notice]').textContent = notice;
    const list = dialog.querySelector('[data-va-list]'); list.setAttribute('aria-busy', String(loading));
    list.innerHTML = loading ? `<p class="va-empty" role="status">${esc(tr('loading'))}</p>` : items.length ? items.map(item => {
      const selected = added.has(item.id), unavailable = item.availability !== 'available', image = thumbnail(item.thumbnailUrl);
      const info = [item.width && item.height ? `${item.width} × ${item.height}` : '', duration(item.duration), String(item.format || '').toUpperCase()].filter(Boolean).join(' · ');
      return `<article class="va-card"><div class="va-thumb" aria-hidden="true"><span>▶</span>${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : ''}</div><strong title="${esc(item.file)}">${esc(item.file || item.name)}</strong><small>${esc(info)}</small><small class="va-folder" title="${esc(item.relativePath)}">${esc([item.sourceName, item.folder].filter(Boolean).join(' / '))}</small>${unavailable ? `<small>${esc(tr('unavailable'))}</small>` : ''}<button type="button" class="button" data-va-add="${esc(item.id)}" ${adding || unavailable || selected ? 'disabled' : ''}>${esc(tr(selected ? 'added' : adding === item.id ? 'adding' : 'add'))}</button></article>`;
    }).join('') : `<p class="va-empty">${esc(tr(error ? 'loadFailed' : query.trim() ? 'noMatches' : 'empty'))}</p>`;
    dialog.querySelector('[data-va-pages]').innerHTML = `<span>${esc(tr('range', { first: total ? offset + 1 : 0, last: Math.min(offset + items.length, total), total }))}</span><div>${button('previous', tr('previous'), loading || !!adding || offset === 0)}${button('next', tr('next'), loading || !!adding || offset + limit >= total)}</div>`;
  }
  async function load() {
    if (!dialog) return;
    const own = epoch, request = ++requestId;
    controller?.abort(); controller = new AbortController(); const signal = controller.signal;
    loading = true; error = ''; paint();
    try {
      const params = new URLSearchParams({ mediaType: 'video', limit: String(limit), offset: String(offset), sort: 'recent', q: query.trim() });
      const response = await fetcher('/api/gallery/images?' + params, { signal });
      const data = await response.json();
      if (!current(own) || request !== requestId || signal.aborted) return;
      if (!response.ok) throw new Error(data.error?.message || tr('loadFailed'));
      items = (data.items || []).filter(item => item.mediaType === 'video'); total = Number(data.total) || 0;
    } catch (e) { if (current(own) && request === requestId && !signal.aborted) { error = e.message; items = []; total = 0; } }
    finally { if (current(own) && request === requestId) { loading = false; paint(); } }
  }
  async function add(id) {
    const item = items.find(item => item.id === id);
    if (loading || adding || added.has(id) || !item || item.availability !== 'available') return;
    const own = epoch; adding = id; error = ''; paint();
    try {
      const result = await onSelect({ ...item });
      if (current(own) && result !== false) { added.add(id); notice = tr('addedNotice', { name: item.file || item.name }); }
    } catch (e) { if (current(own)) error = e.message; }
    finally { if (current(own)) { adding = ''; paint(); dialog.querySelector('[data-va-action=close]')?.focus(); } }
  }
  function close({ restoreFocus = true } = {}) {
    epoch++; requestId++; controller?.abort(); controller = null; clearTimeout(timer);
    const modal = dialog, focus = opener; dialog = null; opener = null;
    if (modal) { try { modal.close(); } catch {} modal.remove(); }
    if (restoreFocus && focus?.isConnected) focus.focus({ preventScroll: true });
  }
  function open({ host = document.body } = {}) {
    close({ restoreFocus: false });
    if (!host?.isConnected) return false;
    opener = host.ownerDocument.activeElement;
    query = ''; offset = 0; total = 0; items = []; adding = ''; error = ''; notice = ''; added.clear();
    dialog = host.ownerDocument.createElement('dialog'); const modal = dialog;
    dialog.className = 'composer-video-assets'; dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = `<header><div><h2 id="${titleId}">${esc(tr('title'))}</h2><p>${esc(tr('help'))}</p></div>${button('close', tr('done'))}</header><input type="search" data-va-search placeholder="${esc(tr('search'))}" aria-label="${esc(tr('search'))}"><p class="va-error" data-va-error role="alert" hidden></p><p data-va-notice role="status" aria-live="polite"></p><div class="va-grid" data-va-list></div><footer data-va-pages></footer>`;
    host.append(modal);
    modal.addEventListener('cancel', event => { event.preventDefault(); close(); });
    modal.addEventListener('close', () => { if (dialog === modal) close(); });
    modal.addEventListener('error', event => { if (event.target.matches?.('.va-thumb img')) event.target.remove(); }, true);
    modal.addEventListener('input', event => {
      if (!event.target.matches('[data-va-search]')) return;
      query = event.target.value; offset = 0; clearTimeout(timer); controller?.abort(); requestId++; loading = true; paint();
      timer = setTimeout(() => void load(), 180);
    });
    modal.addEventListener('click', event => {
      const addButton = event.target.closest('[data-va-add]');
      if (addButton && !addButton.disabled) { void add(addButton.dataset.vaAdd); return; }
      const control = event.target.closest('[data-va-action]'); if (!control || control.disabled) return;
      const action = control.dataset.vaAction;
      if (action === 'close') close();
      else { offset = Math.max(0, offset + (action === 'next' ? limit : -limit)); void load(); }
    });
    modal.showModal(); modal.querySelector('[data-va-search]').focus(); void load(); return true;
  }
  return { open, close, destroy: close };
}
