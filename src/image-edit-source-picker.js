import { t } from '../shared/i18n.js';
import './locales/image-edit-source-picker.js';
import { buildGalleryFolderTree } from './gallery-folder-tree.js';
import { loadWorkspaceStyles } from './lazy-workspace.js';
import { escapeHtml } from '../shared/html-escape.js';
import { appRequestInit } from '../shared/app-request.js';

const defaultText = (key, values) => t('imageEditSource.' + key, values);
const escape = escapeHtml;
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
export function createImageEditSourcePicker({ escapeHtml = escape, icon = () => '', fetcher = (...args) => fetch(...args), onChoose = () => {}, onError = () => {}, onAssetsClose = () => {}, dialogContainer, assetsOnly = false, multiple = false, assetMediaType = 'image', workflowFilter = 'all', getMessage } = {}) {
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
  // --- Choosing from assets: a browser with ways to get to a picture (favourites, recently used, a character's pictures,
  // folders, models), search and sort, pictures by day, and one picture looked at closely before it is used. ---------------
  const sizes = { s: 8, m: 6, l: 4 }, recentKey = 'awiw.assetPicker.recent.' + assetMediaType, sizeKey = 'awiw.assetPicker.size';
  let flow = 'all'; const flows = ['all', 'present', 'absent'], hasFlow = item => !!(item?.hasWorkflow ?? item?.summary?.hasWorkflow ?? item?.metadata?.workflow) || !!(item?.hasPromptGraph ?? item?.summary?.hasPromptGraph ?? item?.metadata?.promptGraph), flowMatch = item => flow === 'all' || hasFlow(item) === (flow === 'present');
  let picks = new Map(); // several pictures at once (multiple): kept across folders until used
  let scope = { kind: 'all' }, sort = 'recent', size = 'm', selected = '', more = true, rail = null, railRevision = 0, expanded = new Set(), scrollObserver = null;
  const store = () => { try { return host?.ownerDocument.defaultView?.localStorage || null; } catch { return null; } };
  const readRecent = () => { try { const rows = JSON.parse(store()?.getItem(recentKey) || '[]'); return Array.isArray(rows) ? rows.filter(item => supportedAsset(item, assetMediaType)).slice(0, 40) : []; } catch { return []; } };
  const keepRecent = item => { try { store()?.setItem(recentKey, JSON.stringify([item, ...readRecent().filter(row => row.id !== item.id)].slice(0, 40))); } catch {} };
  const localDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const dayOf = value => { const date = new Date(value || 0); return value && Number.isFinite(date.getTime()) ? localDay(date) : ''; };
  const dayLabel = day => {
    if (!day) return tr('dayUnknown'); const today = new Date(), at = new Date(day + 'T00:00:00'), diff = Math.round((new Date(localDay(today) + 'T00:00:00') - at) / 86400000);
    const shown = at.toLocaleDateString(host?.ownerDocument.documentElement.lang || undefined, { month: 'long', day: 'numeric', ...(at.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) });
    return diff === 0 ? tr('today') + ' · ' + shown : diff === 1 ? tr('yesterday') + ' · ' + shown : shown;
  };
  const sameScope = (a, b) => a.kind === b.kind && (a.sourceId || '') === (b.sourceId || '') && (a.folder || '') === (b.folder || '') && (a.family || '') === (b.family || '') && (a.characterId || '') === (b.characterId || '');
  const count = value => Number(value || 0).toLocaleString();
  function railView() {
    const row = (target, label, amount, extra = '', depth = 0, toggle = '') => `<div class="ies-row-wrap" style="--ies-depth:${depth}">${toggle}<button type="button" class="ies-row${sameScope(scope, target) ? ' is-on' : ''}" data-ies-scope='${esc(JSON.stringify(target))}'>${extra}<span class="ies-row-label" title="${esc(label)}">${esc(label)}</span>${amount === undefined ? '' : `<small>${count(amount)}</small>`}</button></div>`;
    const quick = `<section><h4>${esc(tr('quick'))}</h4>${row({ kind: 'all' }, tr('all'), rail?.total, '<span class="ies-mark is-all"></span>')}${row({ kind: 'favorite' }, tr('favorites'), rail?.favorites, '<span class="ies-mark is-star"></span>')}${row({ kind: 'recent' }, tr('recent'), readRecent().length, '<span class="ies-mark is-recent"></span>')}</section>`;
    const people = rail?.characters?.length ? `<section><h4>${esc(tr('characters'))}</h4>${rail.characters.map(person => row({ kind: 'character', characterId: person.id, label: person.name }, person.name, person.ids.length, '<span class="ies-mark is-person"></span>')).join('')}</section>` : '';
    const branch = (node, depth) => { const key = JSON.stringify([node.sourceId, node.path]), open = expanded.has(key), kids = node.children?.length;
      return row({ kind: 'folder', sourceId: node.sourceId, folder: node.path || '', label: node.name }, node.name, node.count, '<span class="ies-mark is-folder"></span>', depth, kids ? `<button type="button" class="ies-caret" data-ies-expand='${esc(key)}' aria-expanded="${open}" aria-label="${esc(tr(open ? 'collapse' : 'expand'))}">${open ? '▾' : '▸'}</button>` : '<span class="ies-caret"></span>')
        + (open && kids ? node.children.map(child => branch(child, depth + 1)).join('') : ''); };
    const folders = rail?.tree?.length ? `<section><h4>${esc(tr('folders'))}</h4>${rail.tree.map(node => branch(node, 0)).join('')}</section>` : '';
    const families = (rail?.families || []).filter(row => row.count > 0 && row.value !== 'OTHER');
    const models = families.length ? `<section><h4>${esc(tr('models'))}</h4>${families.map(family => row({ kind: 'model', family: family.value, label: family.label }, family.label, family.count, '<span class="ies-mark is-model"></span>')).join('')}</section>` : '';
    return quick + people + folders + models;
  }
  function crumbView() {
    if (scope.kind !== 'folder') return `<span>${esc(tr('all'))}</span>${scope.kind === 'all' ? '' : ` › <b>${esc(scope.kind === 'favorite' ? tr('favorites') : scope.kind === 'recent' ? tr('recent') : scope.label || '')}</b>`}`;
    const root = rail?.tree?.find(node => node.sourceId === scope.sourceId), parts = String(scope.folder || '').split(/[\\/]/).filter(Boolean), steps = [];
    let path = ''; for (const part of parts) { path = path ? path + (scope.folder.includes('\\') ? '\\' : '/') + part : part; steps.push([part, path]); }
    return `<button type="button" data-ies-scope='${esc(JSON.stringify({ kind: 'all' }))}'>${esc(tr('all'))}</button> › <button type="button" data-ies-scope='${esc(JSON.stringify({ kind: 'folder', sourceId: scope.sourceId, folder: '', label: root?.name || '' }))}'>${esc(root?.name || '')}</button>`
      + steps.map(([name, value], index) => ' › ' + (index === steps.length - 1 ? `<b>${esc(name)}</b>` : `<button type="button" data-ies-scope='${esc(JSON.stringify({ kind: 'folder', sourceId: scope.sourceId, folder: value, label: name }))}'>${esc(name)}</button>`)).join('');
  }
  function tileView(item) {
    const image = thumbnail(item.thumbnailUrl), name = item.file || item.name || item.id;
    const picked = multiple && picks.has(item.id);
    return `<div class="ies-tile${item.id === selected ? ' is-selected' : ''}${picked ? ' is-picked' : ''}" data-ies-pick="${esc(item.id)}" title="${esc(name)}"${multiple ? ` aria-pressed="${picked}"` : ''}>${multiple ? `<span class="ies-check" aria-hidden="true">${picked ? [...picks.keys()].indexOf(item.id) + 1 : ''}</span>` : ''}<div class="ies-thumb" aria-hidden="true">${image ? `<img src="${esc(image)}" alt="" loading="lazy">` : icon(assetMediaType === 'audio' ? 'music' : assetMediaType === 'video' ? 'video' : 'image')}</div>${item.favorite ? '<span class="ies-mark is-star ies-tile-star"></span>' : ''}<span class="ies-tile-name">${esc(name)}</span>${multiple ? '' : `<button type="button" class="ies-quick" data-ies-choose="${esc(item.id)}" ${busy() ? 'disabled' : ''}>${esc(choosing ? tr('choosing') : tr('choose'))}</button>`}</div>`;
  }
  function detailView() {
    const item = items.find(row => row.id === selected);
    if (!item) return `<div class="ies-detail-empty">${icon(assetMediaType === 'audio' ? 'music' : assetMediaType === 'video' ? 'video' : 'image')}<p>${esc(tr('pickHint'))}</p></div>`;
    const name = item.file || item.name || item.id, large = assetMediaType === 'image' && typeof item.previewUrl === 'string' && /^\/api\/gallery\/images\/[\w-]+\/file$/.test(item.previewUrl) ? item.previewUrl : thumbnail(item.thumbnailUrl);
    const when = item.modified ? new Date(item.modified).toLocaleString(host?.ownerDocument.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const facts = [[tr('detailFolder'), [item.sourceName, item.folder].filter(Boolean).join(' › ')], [tr('detailDate'), when], [tr('detailSize'), [item.width && item.height ? `${item.width} × ${item.height}` : '', String(item.format || '').toUpperCase()].filter(Boolean).join(' · ')], [tr('detailModel'), item.summary?.baseModel || item.summary?.modelName || '']].filter(([, value]) => value);
    return `<div class="ies-detail-image">${large ? `<img src="${esc(large)}" alt="">` : icon('image')}</div><h3 title="${esc(name)}">${esc(name)}</h3><dl>${facts.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl><div class="ies-detail-tools"><button type="button" class="button" data-ies-action="favorite">${esc(tr(item.favorite ? 'favoriteRemove' : 'favoriteAdd'))}</button></div>`;
  }
  function paintAssets() {
    if (!modal) return;
    const errorRow = modal.querySelector('[data-ies-asset-error]'); errorRow.hidden = !assetError;
    errorRow.querySelector('p').textContent = assetError;
    const retry = errorRow.querySelector('button'); retry.disabled = loading || busy();
    modal.querySelector('[data-ies-rail]').innerHTML = railView();
    modal.querySelector('[data-ies-crumb]').innerHTML = crumbView();
    const list = modal.querySelector('[data-ies-list]'); list.setAttribute('aria-busy', String(loading || choosing)); list.style.setProperty('--ies-columns', sizes[size]);
    const groups = []; for (const item of items) { const day = scope.kind === 'recent' ? 'recent' : sort === 'name' ? 'all' : dayOf(item.modified); if (groups.at(-1)?.day !== day) groups.push({ day, rows: [] }); groups.at(-1).rows.push(item); }
    list.innerHTML = items.length ? groups.map(group => `${['recent', 'all'].includes(group.day) ? '' : `<p class="ies-day">${esc(dayLabel(group.day))}</p>`}<div class="ies-tiles">${group.rows.map(tileView).join('')}</div>`).join('')
      + (loading ? `<p class="ies-empty" role="status">${esc(tr('loading'))}</p>` : more && !['recent', 'character'].includes(scope.kind) ? `<div class="ies-more" data-ies-more>${button('next', tr('loadMore'), loading || busy())}</div>` : '')
      : loading ? `<p class="ies-empty" role="status">${esc(tr('loading'))}</p>` : `<p class="ies-empty">${esc(tr(assetError ? 'loadFailed' : total ? 'pageEmpty' : query.trim() ? 'noMatches' : 'empty'))}</p>`;
    modal.querySelector('[data-ies-pages]').innerHTML = `<span>${esc(tr('range', { first: items.length ? 1 : 0, last: items.length, total }))}</span>`;
    modal.querySelector('[data-ies-detail]').innerHTML = detailView();
    const use = modal.querySelector('[data-ies-use]');
    if (multiple) { use.disabled = busy() || !picks.size; use.textContent = choosing ? tr('choosing') : picks.size ? tr('useMany', { count: picks.size }) : tr('pickMany'); }
    else { use.disabled = busy() || !items.some(row => row.id === selected); use.textContent = choosing ? tr('choosing') : (assetMediaType === 'image' ? tr('useThis') : tr('choose')); }
    modal.querySelector('[data-ies-search]').disabled = busy();
    for (const node of modal.querySelectorAll('[data-ies-size]')) node.setAttribute('aria-pressed', String(node.dataset.iesSize === size));
    watchMore();
  }
  // More pictures come in as the end of the list is scrolled into view (or with the button where that cannot be watched).
  function watchMore() {
    scrollObserver?.disconnect(); scrollObserver = null;
    const View = host?.ownerDocument.defaultView; if (View?.requestAnimationFrame) View.requestAnimationFrame(() => checkMore());
  }
  function checkMore() {
    const list = modal?.querySelector('[data-ies-list]');
    if (!list || !modal.querySelector('[data-ies-more]') || loading || busy() || !more || !list.clientHeight) return;
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 400) { offset += pageCount || limit; void loadAssets({ append: true }); }
  }

  function report(message) { error = message; paintLanding(); onError(message); }
  async function loadRail() {
    const own = epoch, revision = dialogRevision, mine = ++railRevision, get = async url => { try { const response = await fetcher(url, {}); return response.ok ? await response.json() : null; } catch { return null; } };
    // The rail's "all" and favourites counts never depend on the workflow filter, so they are read once here.
    const [sources, facets, people, everything] = await Promise.all([get('/api/gallery/sources'), get('/api/gallery/facets?' + new URLSearchParams({ mediaType: assetMediaType })), assetMediaType === 'image' ? get('/api/character-studio/collection') : null,
      get('/api/gallery/images?' + new URLSearchParams({ mediaType: assetMediaType, limit: '1', offset: '0', characterScope: 'all' }))]);
    if (!dialogCurrent(own, revision) || mine !== railRevision) return;
    const characters = (people?.state?.items || []).filter(row => row && !row.deletedAt && row.canonicalId).map(row => ({ id: row.id, name: row.name || tr('unnamed'),
      ids: [...new Set([...(row.covers || []), ...Object.values(row.references || {}).filter(Boolean), ...Object.values(row.referenceHistory || {}).flat(), ...(row.candidates || [])].map(item => item?.assetId).filter(id => typeof id === 'string' && /^[\w-]+$/.test(id)))] })).filter(row => row.ids.length);
    rail = { ...(rail || {}), sources: (sources?.items || []).filter(row => Number(row.count) > 0), families: facets?.families || [], characters, ...(Number.isSafeInteger(everything?.total) ? { total: everything.total, favorites: everything.favorites } : {}) };
    if (Array.isArray(everything?.folders) && !rail.folders) rail.folders = everything.folders;
    buildTree(); paintAssets();
  }
  function buildTree() { if (rail?.sources && rail.folders) rail.tree = buildGalleryFolderTree(rail.sources, rail.folders, host?.ownerDocument.documentElement.lang || 'en', 'name'); }
  async function loadAssets({ append = false } = {}) {
    if (!modal) return;
    clearTimeout(timer); timer = null;
    const own = epoch, revision = dialogRevision, request = ++requestId;
    requestController?.abort(); requestController = new AbortController(); const signal = requestController.signal;
    if (!append) { offset = 0; items = []; selected = ''; more = true; }
    loading = true; assetError = ''; paintAssets();
    try {
      let rows, all;
      if (scope.kind === 'recent') { rows = readRecent().filter(item => !query.trim() || (item.file || item.name || '').toLowerCase().includes(query.trim().toLowerCase())).filter(flowMatch); all = rows.length; more = false; }
      else if (scope.kind === 'character') {
        const ids = rail?.characters?.find(row => row.id === scope.characterId)?.ids || [];
        const found = await Promise.all(ids.map(async id => { try { const response = await fetcher('/api/gallery/images/' + encodeURIComponent(id), { signal }); return response.ok ? await response.json() : null; } catch { return null; } }));
        rows = found.filter(item => supportedAsset(item, assetMediaType)).sort((a, b) => sort === 'name' ? String(a.file).localeCompare(String(b.file)) : (sort === 'oldest' ? 1 : -1) * String(a.modified).localeCompare(String(b.modified)))
          .filter(item => !query.trim() || (item.file || item.name || '').toLowerCase().includes(query.trim().toLowerCase())).filter(flowMatch); all = rows.length; more = false;
      } else {
        const params = new URLSearchParams({ mediaType: assetMediaType, limit: String(limit), offset: String(offset), sort, q: query.trim(), characterScope: 'all',
          ...(scope.kind === 'favorite' ? { favorite: 'true' } : {}), ...(scope.kind === 'folder' ? { sourceId: scope.sourceId, ...(scope.folder ? { folder: scope.folder } : {}) } : {}), ...(scope.kind === 'model' ? { modelFamily: scope.family } : {}), ...(flow !== 'all' ? { workflow: flow === 'present' ? 'any' : flow } : {}) });
        const response = await fetcher('/api/gallery/images?' + params, { signal });
        const data = await response.json();
        if (!dialogCurrent(own, revision) || request !== requestId || signal.aborted) return;
        if (!response.ok) throw new Error(data?.error?.message || tr('loadFailed'));
        if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0) throw new Error(tr('loadFailed'));
        pageCount = data.items.length; rows = data.items.filter(item => supportedAsset(item, assetMediaType)); all = data.total; more = offset + pageCount < data.total;
        if (scope.kind === 'all' && !query.trim()) { rail = { ...(rail || {}), ...(flow === 'all' ? { total: data.total, favorites: data.favorites } : {}) }; if (Array.isArray(data.folders) && !rail.folders) { rail.folders = data.folders; buildTree(); } }
      }
      if (!dialogCurrent(own, revision) || request !== requestId || signal.aborted) return;
      items = append ? [...new Map([...items, ...rows].map(item => [item.id, item])).values()] : rows; total = all;
      if (!selected && items.length) selected = items[0].id;
    } catch (problem) {
      if (dialogCurrent(own, revision) && request === requestId && !signal.aborted) { assetError = problem.message || tr('loadFailed'); if (!append) { items = []; pageCount = 0; total = 0; } }
    } finally {
      if (dialogCurrent(own, revision) && request === requestId && !signal.aborted) { loading = false; paintAssets(); }
    }
  }
  function closeAssets({ restoreFocus = true } = {}) {
    scrollObserver?.disconnect(); scrollObserver = null;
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
    // The window brings its own styles: a screen that forgot to list them once showed it as bare text.
    const styled = loadWorkspaceStyles(host.ownerDocument, ['/src/image-edit-source-picker.css']).catch(() => {});
    closeAssets({ restoreFocus: false });
    error = ''; onError(''); paintLanding(); opener = host.ownerDocument.activeElement;
    query = ''; offset = 0; total = 0; pageCount = 0; items = []; assetError = ''; scope = { kind: 'all' }; sort = 'recent'; flow = assetMediaType === 'image' && flows.includes(workflowFilter) ? workflowFilter : 'all'; selected = ''; more = true; rail = null; expanded = new Set(); picks = new Map();
    try { const kept = store()?.getItem(sizeKey); if (Object.hasOwn(sizes, kept)) size = kept; } catch {}
    modal = host.ownerDocument.createElement('dialog'); const dialog = modal;
    dialog.className = 'ies-dialog ies-browser'; dialog.setAttribute('aria-labelledby', titleId);
    dialog.innerHTML = `<header><div><h2 id="${titleId}">${esc(tr('assetsTitle'))}</h2><p>${esc(tr('assetsDescription'))}</p></div>${button('close', tr('close'))}</header>`
      + `<div class="ies-body"><aside class="ies-rail" data-ies-rail></aside><main class="ies-center"><div class="ies-tools"><input type="search" data-ies-search placeholder="${esc(assetMediaType === 'image' ? tr('searchWide') : tr('search'))}" aria-label="${esc(tr('search'))}"><select data-ies-sort aria-label="${esc(tr('sort'))}">${['recent', 'oldest', 'name'].map(value => `<option value="${value}">${esc(tr('sort_' + value))}</option>`).join('')}</select>${assetMediaType === 'image' ? `<div class="ies-sizes" role="group" aria-label="${esc(tr('flowFilter'))}">${flows.map(value => `<button type="button" data-ies-flow="${value}" aria-pressed="${value === flow}">${esc(tr('flow_' + value))}</button>`).join('')}</div>` : ''}<div class="ies-sizes" role="group" aria-label="${esc(tr('tileSize'))}">${Object.keys(sizes).map(value => `<button type="button" data-ies-size="${value}" aria-pressed="${value === size}">${esc(tr('size_' + value))}</button>`).join('')}</div></div>`
      + `<nav class="ies-crumb" data-ies-crumb aria-label="${esc(tr('where'))}"></nav><div class="ies-error-row" data-ies-asset-error hidden><p class="ies-error" role="alert"></p>${button('retry', tr('retry'))}</div><div class="ies-grid" data-ies-list></div></main><aside class="ies-detail" data-ies-detail></aside></div>`
      + `<footer><span data-ies-pages></span><p class="ies-keys">${esc(tr('keysHelp'))}</p>${button('close', tr('close'))}<button type="button" class="button primary" data-ies-use disabled>${esc((assetMediaType === 'image' ? tr('useThis') : tr('choose')))}</button></footer>`;
    const container=typeof dialogContainer==='function'?dialogContainer(host):dialogContainer;
    (container?.ownerDocument===host.ownerDocument&&container.isConnected?container:host).append(dialog);
    const togglePick = item => { if (!supportedAsset(item, assetMediaType)) return; if (picks.has(item.id)) picks.delete(item.id); else picks.set(item.id, item); selected = item.id; paintAssets(); };
    const useMany = async () => { const chosen = [...picks.values()]; if (!chosen.length) return; const done = await choose({ assets: chosen.map(item => ({ assetId: item.id, name: item.file || item.name || item.id })) }, true); if (done) chosen.forEach(keepRecent); };
    const use = async item => { if (multiple) { togglePick(item); return; } if (!supportedAsset(item, assetMediaType)) return; const done = await choose({ assetId: item.id, name: item.file || item.name || item.id, ...(assetMediaType === 'image' ? {} : { asset:item }) }, true); if (done) keepRecent(item); };
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeAssets(); });
    dialog.addEventListener('close', () => { if (modal === dialog) closeAssets(); });
    dialog.addEventListener('error', event => { if (event.target.matches?.('.ies-thumb img')) event.target.remove(); }, true);
    dialog.addEventListener('scroll', event => { if (event.target.matches?.('[data-ies-list]')) checkMore(); }, true);
    dialog.addEventListener('input', event => {
      if (!event.target.matches('[data-ies-search]') || busy()) return;
      query = event.target.value; offset = 0; clearTimeout(timer); requestController?.abort(); requestId++; loading = true; assetError = ''; paintAssets();
      timer = setTimeout(() => void loadAssets(), 180);
    });
    dialog.addEventListener('change', event => { if (event.target.matches('[data-ies-sort]') && !busy()) { sort = event.target.value; void loadAssets(); } });
    dialog.addEventListener('dblclick', event => { if (multiple) return; const tile = event.target.closest('[data-ies-pick]'); if (tile && !busy() && !loading) void use(items.find(value => value.id === tile.dataset.iesPick)); });
    dialog.addEventListener('keydown', event => {
      if (event.target.matches('input,select,textarea') || !items.length || busy()) return;
      const at = items.findIndex(row => row.id === selected), step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: sizes[size], ArrowUp: -sizes[size] }[event.key];
      if (step) { event.preventDefault(); selected = items[Math.min(items.length - 1, Math.max(0, (at < 0 ? 0 : at) + step))].id; paintAssets(); modal?.querySelector('.ies-tile.is-selected')?.scrollIntoView({ block: 'nearest' }); }
      else if (event.key === 'Enter' && at >= 0) { event.preventDefault(); void use(items[at]); }
    });
    dialog.addEventListener('click', event => {
      const source = event.target.closest('[data-ies-choose]');
      if (source && !source.disabled && !loading) { void use(items.find(value => value.id === source.dataset.iesChoose)); return; }
      if (event.target.closest('[data-ies-use]') && !busy()) { if (multiple) void useMany(); else void use(items.find(value => value.id === selected)); return; }
      const toggle = event.target.closest('[data-ies-expand]'); if (toggle) { const key = toggle.dataset.iesExpand; if (expanded.has(key)) expanded.delete(key); else expanded.add(key); paintAssets(); return; }
      const place = event.target.closest('[data-ies-scope]'); if (place && !busy()) { try { scope = JSON.parse(place.dataset.iesScope); } catch { return; } if (scope.kind === 'folder') expanded.add(JSON.stringify([scope.sourceId, scope.folder || ''])); void loadAssets(); return; }
      const tile = event.target.closest('[data-ies-pick]'); if (tile) { if (multiple && !busy()) { togglePick(items.find(value => value.id === tile.dataset.iesPick)); return; } selected = tile.dataset.iesPick; paintAssets(); return; }
      const flowed = event.target.closest('[data-ies-flow]'); if (flowed) { if (busy() || flow === flowed.dataset.iesFlow) return; flow = flowed.dataset.iesFlow; for (const node of modal.querySelectorAll('[data-ies-flow]')) node.setAttribute('aria-pressed', String(node.dataset.iesFlow === flow)); void loadAssets(); return; }
      const sized = event.target.closest('[data-ies-size]'); if (sized) { size = sized.dataset.iesSize; try { store()?.setItem(sizeKey, size); } catch {} paintAssets(); return; }
      const control = event.target.closest('[data-ies-action]'); if (!control || control.disabled) return;
      const action = control.dataset.iesAction;
      if (action === 'close') closeAssets();
      else if (action === 'favorite') { const item = items.find(value => value.id === selected); if (!item) return; const next = !item.favorite;
        void fetcher('/api/gallery/batch', appRequestInit({ ids: [item.id], action: 'favorite', favorite: next })).then(response => { if (response.ok) { item.favorite = next; if (rail) rail.favorites = Math.max(0, (rail.favorites || 0) + (next ? 1 : -1)); paintAssets(); } }).catch(() => {}); }
      else if (!busy() && action === 'retry') void loadAssets();
      else if (!busy() && ['previous', 'next'].includes(action)) { offset = Math.max(0, offset + (action === 'next' ? pageCount || limit : -limit)); void loadAssets({ append: action === 'next' }); }
    });
    dialog.style.opacity = '0'; void styled.finally(() => { dialog.style.opacity = ''; });
    dialog.showModal(); dialog.querySelector('[data-ies-search]').focus(); void loadAssets(); void loadRail(); return true;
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
