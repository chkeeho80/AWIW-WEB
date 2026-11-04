import { getLocale } from './i18n.js';

const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
const assetId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const thumb = value => typeof value === 'string' && /^\/api\/gallery\/images\/[A-Za-z0-9_-]+\/thumbnail(?:\?v=[a-f0-9]{16})?$/.test(value) ? value : '';
const supported = item => assetId(item?.id) && ['image', 'video'].includes(item.mediaType) && item.availability === 'available';
let serial = 0;

// Read existing asset identities. Importing/copying/reference preparation stays
// with the room's materials owner; a picker never changes the source library.
export function createSynaviqueAssetPicker({ fetcher = (...args) => fetch(...args), onChoose = () => {} } = {}) {
  let dialog, opener, events, request, timer, revision = 0, query = '', mediaType = 'image', offset = 0, total = 0, count = 0, loading = false, choosing = false;
  let excluded = new Set(), selected = new Map(), maximum = 6, items = [], error = '', refs = {};
  const pageSize = 24, titleId = 'synavique-assets-' + ++serial;
  const element = (tag, className = '', text) => { const value = dialog.ownerDocument.createElement(tag); value.className = className; if (text !== undefined) value.textContent = text; return value; };
  const button = (text, action) => { const value = element('button', 'synavique-button', text); value.type = 'button'; value.dataset.synAssetAction = action; return value; };
  const current = own => dialog?.isConnected && own === revision;
  function paint() {
    if (!dialog) return;
    const focusedAsset = dialog.ownerDocument.activeElement?.dataset?.assetId;
    refs.list.setAttribute('aria-busy', String(loading));
    refs.error.hidden = !error; refs.error.textContent = error;
    for (const control of refs.tabs.children) { control.setAttribute('aria-pressed', String(control.dataset.type === mediaType)); control.disabled = choosing; }
    refs.search.disabled = choosing;
    refs.list.replaceChildren(...(loading ? [element('p', 'synavique-asset-empty', tr('Loading assets…', '자산을 불러오는 중…'))] : items.length ? items.map(item => {
      const card = element('label', 'synavique-asset-card'), visual = element('span', 'synavique-asset-thumb'), url = thumb(item.thumbnailUrl);
      const name = String(item.file || item.name || item.id);
      if (url) { const image = element('img'); image.src = url; image.alt = ''; image.loading = 'lazy'; visual.append(image); image.addEventListener('error', () => { image.remove(); visual.prepend(element('span', '', item.mediaType === 'video' ? tr('Video', '영상') : tr('Image', '이미지'))); }, { once: true }); }
      else visual.textContent = item.mediaType === 'video' ? tr('Video', '영상') : tr('Image', '이미지');
      if (item.mediaType === 'video') visual.append(element('span', 'synavique-asset-video-mark', '▶'));
      const box = element('input'); box.type = 'checkbox'; box.checked = selected.has(item.id); box.disabled = choosing || excluded.has(item.id) || !box.checked && selected.size >= maximum;
      box.setAttribute('aria-label', excluded.has(item.id) ? tr(`${name} is already attached`, `${name}은(는) 이미 첨부되어 있습니다`) : tr(`Select ${name}`, `${name} 선택`));
      box.dataset.assetId = item.id;
      const heading = element('span', 'synavique-asset-name', name); heading.title = name;
      const dimensions = item.width && item.height ? `${item.width} × ${item.height}` : '';
      const information = element('small', '', [dimensions, String(item.format || '').toUpperCase()].filter(Boolean).join(' · '));
      card.classList.toggle('is-selected', box.checked); card.classList.toggle('is-excluded', excluded.has(item.id));
      card.append(visual, box, heading, information); return card;
    }) : [element('p', 'synavique-asset-empty', error ? tr('Assets could not be loaded.', '자산을 불러오지 못했습니다.') : query ? tr('No matching assets.', '일치하는 자산이 없습니다.') : tr('No available assets.', '사용할 수 있는 자산이 없습니다.'))]));
    refs.range.textContent = total ? `${offset + 1}–${Math.min(total, offset + count)} / ${total}` : '0';
    refs.previous.disabled = loading || choosing || offset === 0;
    refs.next.disabled = loading || choosing || offset + pageSize >= total;
    refs.add.disabled = choosing || !selected.size;
    refs.add.textContent = choosing ? tr('Adding…', '추가 중…') : tr(`Add selected (${selected.size})`, `선택한 자산 추가 (${selected.size})`);
    refs.selected.textContent = tr(`${selected.size} / ${maximum} selected`, `${maximum}개 중 ${selected.size}개 선택`);
    if (focusedAsset) [...refs.list.querySelectorAll('input[data-asset-id]')].find(control => control.dataset.assetId === focusedAsset)?.focus({ preventScroll: true });
  }
  async function load() {
    clearTimeout(timer); request?.abort(); request = new AbortController(); const signal = request.signal, own = ++revision;
    loading = true; error = ''; paint();
    try {
      const params = new URLSearchParams({ mediaType, limit: String(pageSize), offset: String(offset), sort: 'recent', q: query.trim(), characterScope:'all' });
      const response = await fetcher('/api/gallery/images?' + params, { signal, credentials: 'same-origin', headers: { 'X-AWIW-Request': '1' } });
      const data = await response.json();
      if (!current(own) || signal.aborted) return;
      if (!response.ok || !Array.isArray(data?.items) || !Number.isSafeInteger(data.total) || data.total < 0) throw new Error(data?.error?.message || tr('Assets could not be loaded.', '자산을 불러오지 못했습니다.'));
      count = data.items.length; total = data.total; items = data.items.filter(supported);
    } catch (problem) { if (current(own) && problem.name !== 'AbortError') { error = problem.message; items = []; count = total = 0; } }
    finally { if (current(own) && !signal.aborted) { loading = false; paint(); } }
  }
  function close({ focus = true } = {}) {
    revision++; clearTimeout(timer); request?.abort(); events?.abort();
    const target = opener, previous = dialog; dialog = null; refs = {}; selected.clear();
    if (previous) { try { previous.close(); } catch {} previous.remove(); }
    if (focus && target?.isConnected) target.focus({ preventScroll: true });
  }
  function open({ host, source, excludedIds = [], maxCount = 6 } = {}) {
    if (!host?.isConnected) return false;
    close({ focus: false }); opener = source || host.ownerDocument.activeElement;
    excluded = new Set(excludedIds); maximum = Math.max(0, Math.min(6, maxCount)); selected = new Map(); query = ''; mediaType = 'image'; offset = total = count = 0; items = []; error = ''; choosing = loading = false;
    dialog = host.ownerDocument.createElement('dialog'); dialog.className = 'synavique-asset-dialog'; dialog.setAttribute('aria-labelledby', titleId);
    events = new AbortController(); const options = { signal: events.signal };
    const heading = element('header', 'synavique-asset-heading'), title = element('h2', '', tr('Add from Assets', '자산에서 추가')); title.id = titleId;
    heading.append(title, button(tr('Close', '닫기'), 'close'));
    const controls = element('div', 'synavique-asset-controls'); refs.tabs = element('div', 'synavique-asset-tabs'); refs.tabs.setAttribute('aria-label', tr('Asset type', '자산 종류'));
    for (const [type, label] of [['image', tr('Images', '이미지')], ['video', tr('Videos', '영상')]]) { const control = button(label, 'type'); control.dataset.type = type; refs.tabs.append(control); }
    refs.search = element('input'); refs.search.type = 'search'; refs.search.placeholder = tr('Search your assets', '내 자산 검색'); refs.search.setAttribute('aria-label', refs.search.placeholder);
    controls.append(refs.tabs, refs.search);
    refs.error = element('p', 'synavique-asset-error'); refs.error.setAttribute('role', 'alert'); refs.error.hidden = true;
    refs.list = element('div', 'synavique-asset-list'); refs.list.setAttribute('role', 'group'); refs.list.setAttribute('aria-label', tr('Available assets', '사용할 수 있는 자산'));
    const pages = element('div', 'synavique-asset-pages'); refs.range = element('span'); refs.previous = button(tr('Previous', '이전'), 'previous'); refs.next = button(tr('Next', '다음'), 'next'); pages.append(refs.range, refs.previous, refs.next);
    const footer = element('footer', 'synavique-asset-footer'); refs.selected = element('span'); refs.add = button('', 'add'); footer.append(refs.selected, button(tr('Cancel', '취소'), 'close'), refs.add);
    dialog.append(heading, controls, refs.error, refs.list, pages, footer); host.append(dialog);
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); }, options);
    dialog.addEventListener('click', event => {
      const control = event.target.closest('[data-syn-asset-action]'); if (!control || control.disabled) return;
      const action = control.dataset.synAssetAction;
      if (action === 'close') { close(); return; }
      if (choosing) return;
      if (action === 'type') { mediaType = control.dataset.type; offset = 0; void load(); }
      else if (action === 'previous' || action === 'next') { offset = Math.max(0, offset + (action === 'next' ? pageSize : -pageSize)); void load(); }
      else if (action === 'add' && selected.size) {
        choosing = true; paint();
        const own = revision;
        void Promise.resolve(onChoose([...selected.values()])).then(value => { if (current(own)) { if (value !== false) close(); else { choosing = false; paint(); } } }, problem => { if (current(own)) { error = problem.message; choosing = false; paint(); } });
      }
    }, options);
    dialog.addEventListener('change', event => {
      const control = event.target.closest('input[data-asset-id]'); if (!control || control.disabled || choosing) return;
      const item = items.find(value => value.id === control.dataset.assetId); if (!item) return;
      if (control.checked && selected.size < maximum) selected.set(item.id, item); else selected.delete(item.id); paint();
    }, options);
    refs.search.addEventListener('input', () => { query = refs.search.value; offset = 0; request?.abort(); clearTimeout(timer); timer = setTimeout(() => void load(), 220); }, options);
    try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); }
    refs.search.focus(); void load(); return true;
  }
  return { open, close, destroy: () => close({ focus: false }) };
}
