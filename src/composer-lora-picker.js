// Add LoRAs, as a dial around the model in use. The model stands in the middle and only the LoRAs made for
// its family turn on an arc above it, as pictures; the wheel (or the arrow keys, or pressing a picture at the
// side) turns the arc, and pressing the picture in the middle adds it. "All" shows every family, and there the
// ComfyUI files that have no asset record stand at the end as name plates. Adding still checks that this
// ComfyUI environment uses the exact local file.
import { t } from './i18n.js';
import './locales/composer-lora-picker.js';
import { presentationFromAsset } from './composer-lora-assets.js';
import { loadWorkspaceStyles } from './lazy-workspace.js';

const tr = (key, values) => t('composerLoraPicker.' + key, values);
const nameKey = value => String(value || '').replaceAll('\\', '/');
const baseName = value => nameKey(value).split('/').pop();
const stem = value => baseName(value).replace(/\.[a-z0-9]+$/i, '');
const validFile = value => typeof value === 'string' && value.length > 0 && value.length <= 1024
  && !/[\u0000-\u001f]/.test(value) && !/^(?:[a-z]:|\/)/i.test(nameKey(value))
  && !nameKey(value).split('/').some(part => !part || part === '.' || part === '..');
const PAGE = 120, MOST = 1200, SIDE_FILES = new Set(['loras', 'vae', 'text_encoders', 'clip', 'clip_vision', 'embeddings', 'controlnet', 'upscale_models']);
const TONES = ['#f0997b', '#afa9ec', '#5dcaa5', '#ed93b1', '#85b7eb', '#fac775', '#97c459', '#d3d1c7'];
const tone = text => TONES[[...String(text)].reduce((sum, char) => sum + char.charCodeAt(0), 0) % TONES.length];
let serial = 0;

export function createComposerLoraPicker({ escapeHtml, fetcher = (...args) => fetch(...args), onAdd = () => {}, getSelectedNames = () => [] } = {}) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const prefix = 'composer-lora-' + ++serial;
  let dialog = null, opener = null, focusReturn = null, epoch = 0, environmentId = '', files = [];
  let model = { label: '', base: '' }, scope = 'fit', query = '', items = [], total = 0, fitTotal = null;
  let loading = false, error = '', notice = '', adding = '', searchTimer = null, listController = null, listSerial = 0;
  let rot = 0, target = 0, frame = 0;
  const requests = new Set(), added = new Map(), verified = new Map(), nodes = new Map();
  const current = own => own === epoch && dialog?.isConnected;
  const selected = name => added.has(nameKey(name)) || [...(getSelectedNames() || [])].some(value => nameKey(value) === nameKey(name));
  const isAdded = item => item.kind === 'file' ? selected(item.name) : Boolean(verified.get(item.asset.id) && selected(verified.get(item.asset.id)));
  const $ = selector => dialog.querySelector(selector);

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

  const fromAsset = asset => {
    const look = presentationFromAsset(asset);
    return { key: 'asset:' + asset.id, kind: 'asset', asset, title: look.displayName || tr('unnamed'), sub: [look.version, look.base || asset.base].filter(Boolean).join(' · '), image: look.previewUrl || '' };
  };
  const fromFile = name => ({ key: 'file:' + name, kind: 'file', name, title: stem(name), sub: tr('plainFile'), image: '' });

  // Which family the model in use belongs to: the app's own record of that model file says it.
  async function findBase(names) {
    for (const name of names.filter(validFile).slice(0, 4)) {
      try {
        const data = await request('/api/models?' + new URLSearchParams({ status: 'available', scope: 'models', q: stem(name), limit: '40' }));
        const hit = (data.items || []).find(row => !SIDE_FILES.has(row.group) && baseName(row.file).toLowerCase() === baseName(name).toLowerCase() && row.base && row.base !== 'Unknown');
        if (hit) return hit.base;
      } catch (failure) { if (failure.name === 'AbortError') throw failure; }
    }
    return '';
  }

  async function load() {
    if (!dialog) return;
    const own = epoch, listing = ++listSerial, fit = scope === 'fit' && Boolean(model.base), word = query.trim();
    listController?.abort(); listController = new AbortController();
    loading = true; error = ''; items = []; total = 0; rot = target = 0; paint();
    try {
      for (let offset = 0; offset < MOST; offset += PAGE) {
        const parameters = new URLSearchParams({ group: 'loras', status: 'available', scope: 'models', q: word, sort: 'name', limit: String(PAGE), offset: String(offset) });
        if (fit) parameters.set('base', model.base);
        const data = await request('/api/models?' + parameters, undefined, listController);
        if (!current(own) || listing !== listSerial) return;
        if (!Array.isArray(data.items)) throw new Error(tr('requestFailed'));
        const rows = data.items.filter(item => item && typeof item.id === 'string').map(fromAsset);
        items.push(...rows);
        total = Number.isSafeInteger(data.total) && data.total >= 0 ? data.total : items.length;
        if (fit && !word) fitTotal = total;
        if (offset === 0) { loading = false; rot = target = Math.min(3, Math.max(0, items.length - 1)); }
        paint();
        if (!rows.length || items.length >= total) break;
      }
      // Files ComfyUI has that the library does not know: no family, no picture, so they only join "All".
      if (!fit) {
        const known = new Set(items.map(item => baseName(item.asset.file).toLowerCase()));
        const plain = files.filter(name => !known.has(baseName(name).toLowerCase()) && (!word || nameKey(name).toLowerCase().includes(word.toLowerCase())));
        items.push(...plain.map(fromFile)); total += plain.length;
        if (!items.length) rot = target = 0;
      }
    } catch (failure) {
      if (current(own) && listing === listSerial && failure.name !== 'AbortError') { if (!items.length) total = 0; error = failure.message || tr('requestFailed'); }
    } finally { if (current(own) && listing === listSerial) { loading = false; paint(); } }
  }

  // --- the arc -------------------------------------------------------------------------------------------------------
  function card(item, index) {
    const element = dialog.ownerDocument.createElement('button');
    element.type = 'button'; element.className = 'clp-card' + (item.kind === 'file' ? ' is-plate' : ''); element.dataset.clpCard = String(index);
    element.innerHTML = `<span class="clp-card-face" style="--tone:${tone(item.title)}"><b>${esc(item.title)}</b>${item.image ? `<img src="${esc(item.image)}" alt="" loading="lazy" draggable="false">` : ''}</span><i class="clp-card-in" aria-hidden="true"></i>`;
    return element;
  }
  function place() {
    if (!dialog) return;
    const ring = $('[data-clp-ring]'), width = dialog.clientWidth, height = dialog.clientHeight;
    if (!width || !height) return;
    const top = Math.round(Math.min(112, height * .135)), tall = Math.min(height * .43, 400), wide = tall * .74, radius = Math.max(width * 1.1, 1200), step = wide * 1.14 / radius;
    const reach = Math.ceil((width / 2 + wide) / (wide * 1.14)) + 1, centre = Math.round(rot), keep = new Set();
    for (const [name, value] of [['--clp-w', wide], ['--clp-h', tall], ['--clp-y', top]]) dialog.style.setProperty(name, value + 'px');
    for (let index = Math.max(0, centre - reach); index <= Math.min(items.length - 1, centre + reach); index++) {
      const item = items[index], angle = (index - rot) * step; keep.add(item.key);
      let element = nodes.get(item.key);
      if (!element) { element = card(item, index); nodes.set(item.key, element); ring.append(element); }
      element.dataset.clpCard = String(index);
      const near = Math.max(0, 1 - Math.abs(index - rot)), x = width / 2 + radius * Math.sin(angle) - wide / 2, y = top + tall * .08 + radius * (1 - Math.cos(angle));
      element.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${(angle * 57.2958).toFixed(2)}deg) scale(${(1 + near * .16).toFixed(3)})`;
      element.style.zIndex = String(100 - Math.abs(index - centre));
      element.classList.toggle('is-mid', index === centre);
      element.classList.toggle('is-in', isAdded(item));
      element.tabIndex = index === centre ? 0 : -1;
      element.setAttribute('aria-label', item.title + (index === centre ? ' · ' + tr(isAdded(item) ? 'added' : 'press') : ''));
    }
    for (const [key, element] of nodes) if (!keep.has(key)) { element.remove(); nodes.delete(key); }
  }
  function turn() {
    frame = 0; if (!dialog) return;
    const before = Math.round(rot);
    rot += (target - rot) * .2; if (Math.abs(target - rot) < .002) rot = target;
    place(); if (Math.round(rot) !== before || rot === target) words();
    if (rot !== target) frame = requestAnimationFrame(turn);
  }
  function go(next) {
    target = Math.max(0, Math.min(items.length - 1, next)); notice = ''; error = '';
    if (!frame) frame = requestAnimationFrame(turn);
  }

  function words() {
    const item = items[Math.round(target)], inside = item && isAdded(item), busy = item && adding === item.key;
    $('[data-clp-name]').textContent = item ? item.title : '';
    $('[data-clp-sub]').textContent = item ? item.sub : '';
    const act = $('[data-clp-add]');
    act.hidden = !item; act.disabled = Boolean(adding) || Boolean(inside);
    act.textContent = !item ? '' : inside ? tr('added') : busy ? tr('verifying') : tr('press');
    act.classList.toggle('is-in', Boolean(inside));
    $('[data-clp-at]').textContent = items.length ? tr('at', { at: Math.round(target) + 1, total: Math.max(total, items.length) }) : '';
  }
  function paint() {
    if (!dialog) return;
    const fit = scope === 'fit' && Boolean(model.base);
    $('[data-clp-model]').textContent = model.label || tr('noModel');
    $('[data-clp-family]').textContent = model.base ? tr('family', { base: model.base }) : tr('familyUnknown');
    const scopes = $('[data-clp-scopes]'); scopes.hidden = !model.base;
    for (const element of scopes.querySelectorAll('[data-clp-scope]')) element.setAttribute('aria-pressed', String(element.dataset.clpScope === (fit ? 'fit' : 'all')));
    $('[data-clp-scope="fit"]').textContent = tr('fit', { base: model.base }) + (fitTotal === null ? '' : ' ' + fitTotal);
    const alert = $('[data-clp-error]'); alert.textContent = error; alert.hidden = !error;
    $('[data-clp-status]').textContent = notice;
    const empty = $('[data-clp-empty]');
    empty.hidden = loading ? false : items.length > 0;
    empty.textContent = loading ? tr('loading') : error ? tr('loadFailed') : query.trim() ? tr('noMatches') : fit ? tr('noFit', { base: model.base }) : tr('noAssets');
    $('[data-clp-ring]').setAttribute('aria-busy', String(loading));
    const tray = $('[data-clp-tray]'), names = [...added.values()];
    tray.innerHTML = names.length ? `<small>${esc(tr('inTray'))}</small>${names.map(name => `<span>${esc(name)}</span>`).join('')}` : `<small>${esc(tr('trayHint'))}</small>`;
    place(); words();
  }

  async function add(item) {
    if (adding || !dialog || !environmentId || !item) return;
    const own = epoch, env = environmentId;
    adding = item.key; error = ''; notice = ''; paint();
    try {
      let name = item.name, presentation = null;
      if (item.kind === 'asset') {
        const asset = item.asset;
        if (typeof asset.fileRevision !== 'string' || !asset.fileRevision) throw new Error(tr('unverified'));
        const mapping = await request(`/api/comfy/environments/${encodeURIComponent(env)}/lora-transfer`, { modelId: asset.id, fileRevision: asset.fileRevision });
        if (!current(own)) return;
        if (mapping.verified !== true || mapping.environmentId !== env || mapping.modelId !== asset.id || mapping.fileRevision !== asset.fileRevision || !validFile(mapping.lora?.name)) throw new Error(tr('unverified'));
        name = mapping.lora.name; verified.set(asset.id, name);
        presentation = presentationFromAsset(asset, { trainedWords: mapping.lora.trainedWords });
      } else if (!files.includes(name)) return;
      if (!current(own)) return;
      if (selected(name)) { notice = tr('alreadyAdded', { name: item.title }); return; }
      // Trigger words are optional presentation for deliberate user insertion.
      // Only the execution name and two weights belong in generation settings.
      await onAdd({ name, strengthModel: 1, strengthClip: 1, ...(presentation || {}) });
      if (!current(own)) return;
      added.set(nameKey(name), item.title);
    } catch (failure) { if (current(own) && failure.name !== 'AbortError') error = failure.message || tr('requestFailed'); }
    finally { if (current(own)) { adding = ''; paint(); } }
  }

  function close({ restoreFocus = true } = {}) {
    epoch++; clearTimeout(searchTimer); searchTimer = null; listSerial++; cancelAnimationFrame(frame); frame = 0;
    for (const controller of requests) controller.abort(); requests.clear(); listController = null; nodes.clear();
    const previous = dialog, focus = opener, fallback = focusReturn; dialog = null; opener = null; focusReturn = null; adding = ''; loading = false;
    if (previous) { previous._clpWatch?.disconnect(); try { previous.close(); } catch {} previous.remove(); }
    if (restoreFocus && focus?.isConnected) focus.focus?.({ preventScroll: true });
    else if (restoreFocus && previous && typeof fallback === 'function') fallback();
  }

  /** `model` is the model in use: `{ label, files }` (its file names) or `{ label, base }` (its family, when the host knows it). */
  function open({ host, environmentId: nextEnvironmentId, files: nextFiles = [], focusReturn: nextFocusReturn, model: nextModel = {} } = {}) {
    const focus = host?.ownerDocument?.activeElement;
    close({ restoreFocus: false });
    if (!host?.isConnected || typeof nextEnvironmentId !== 'string' || !nextEnvironmentId) return false;
    opener = focus; focusReturn = nextFocusReturn; environmentId = nextEnvironmentId;
    files = [...new Set((Array.isArray(nextFiles) ? nextFiles : []).filter(validFile))].sort((a, b) => a.localeCompare(b));
    model = { label: typeof nextModel.label === 'string' ? nextModel.label.slice(0, 120) : '', base: typeof nextModel.base === 'string' ? nextModel.base.slice(0, 80) : '' };
    scope = 'fit'; query = ''; items = []; total = 0; fitTotal = null; rot = target = 0;
    error = ''; notice = ''; added.clear(); verified.clear();
    const styled = loadWorkspaceStyles(host.ownerDocument, ['/src/composer-lora-picker.css']).catch(() => {});
    dialog = host.ownerDocument.createElement('dialog'); const modal = dialog;
    dialog.className = 'composer-lora-picker'; dialog.setAttribute('aria-labelledby', prefix + '-title');
    dialog.innerHTML = `<h2 class="clp-sr" id="${prefix}-title">${esc(tr('title'))}</h2>
      <header class="clp-top"><input type="search" data-clp-search autocomplete="off" placeholder="${esc(tr('search'))}" aria-label="${esc(tr('search'))}">
        <div class="clp-scopes" data-clp-scopes hidden><button type="button" data-clp-scope="fit" aria-pressed="true"></button><button type="button" data-clp-scope="all" aria-pressed="false">${esc(tr('all'))}</button></div>
        <button type="button" class="clp-done" data-clp-close>${esc(tr('close'))}</button></header>
      <section class="clp-ring" data-clp-ring aria-label="${esc(tr('title'))}"><p class="clp-empty" data-clp-empty role="status" hidden></p></section>
      <button type="button" class="clp-side is-prev" data-clp-step="-1" aria-label="${esc(tr('previous'))}"></button><button type="button" class="clp-side is-next" data-clp-step="1" aria-label="${esc(tr('next'))}"></button>
      <section class="clp-words"><strong data-clp-name></strong><small data-clp-sub></small><button type="button" class="clp-add" data-clp-add hidden></button>
        <p class="clp-error" role="alert" data-clp-error hidden></p><p class="clp-status" role="status" aria-live="polite" data-clp-status></p></section>
      <section class="clp-pivot"><small data-clp-family></small><b data-clp-model></b><span data-clp-at></span></section>
      <footer class="clp-tray" data-clp-tray></footer>`;
    host.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('close', () => { if (dialog === modal) close(); });
    dialog.addEventListener('error', event => { if (event.target.matches?.('.clp-card img')) event.target.remove(); }, true);
    dialog.addEventListener('input', event => {
      if (!event.target.matches('[data-clp-search]')) return;
      query = event.target.value; notice = ''; clearTimeout(searchTimer);
      listController?.abort(); listSerial++; searchTimer = setTimeout(() => { searchTimer = null; void load(); }, 220);
    });
    dialog.addEventListener('wheel', event => { event.preventDefault(); if (items.length) go(Math.round(target) + (event.deltaY + event.deltaX > 0 ? 1 : -1)); }, { passive: false });
    dialog.addEventListener('keydown', event => {
      const typing = event.target.matches?.('[data-clp-search]');
      if (event.key === 'ArrowLeft' && !typing) { event.preventDefault(); go(Math.round(target) - 1); }
      else if (event.key === 'ArrowRight' && !typing) { event.preventDefault(); go(Math.round(target) + 1); }
      else if (event.key === 'Home' && !typing) { event.preventDefault(); go(0); }
      else if (event.key === 'End' && !typing) { event.preventDefault(); go(items.length - 1); }
    });
    dialog.addEventListener('click', event => {
      if (event.target === dialog || event.target.closest('[data-clp-close]')) { close(); return; }
      const step = event.target.closest('[data-clp-step]'); if (step) { go(Math.round(target) + Number(step.dataset.clpStep)); return; }
      const pick = event.target.closest('[data-clp-scope]');
      if (pick) { if (pick.dataset.clpScope !== scope) { scope = pick.dataset.clpScope; void load(); } return; }
      const face = event.target.closest('[data-clp-card]');
      if (face) { const index = Number(face.dataset.clpCard); if (index !== Math.round(target)) go(index); else void add(items[index]); return; }
      if (event.target.closest('[data-clp-add]')) void add(items[Math.round(target)]);
    });
    if (typeof ResizeObserver === 'function') { dialog._clpWatch = new ResizeObserver(() => place()); dialog._clpWatch.observe(dialog); }
    dialog.style.opacity = '0'; void styled.finally(() => { if (dialog === modal) { modal.style.opacity = ''; place(); } });
    paint(); dialog.showModal(); $('[data-clp-search]').focus();
    const own = epoch, names = Array.isArray(nextModel.files) ? nextModel.files : [];
    void (async () => {
      if (!model.base && names.length) { try { const found = await findBase(names); if (!current(own)) return; model.base = found; } catch { if (!current(own)) return; } }
      void load();
    })();
    return true;
  }
  return { open, close, unmount: close };
}
