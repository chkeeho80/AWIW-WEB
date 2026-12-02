// The canvases as a space of the library (2026-12-02). What a canvas made is not part of the general assets: it stands here,
// canvas by canvas — the finished video, its places, props, cuts, pictures and sounds, what it uses now or its earlier takes —
// and is used from here. What the other features made while working (the Set studio, film takes, earlier work, tests) stands
// below the canvases. A canvas tells what it holds itself, so a joined video or a view cut out of a place is here too.
import { t } from './i18n.js';
import './locales/library-canvas.js';

const KINDS = ['film', 'place', 'prop', 'cut', 'picture', 'sound', 'take'];
const SECTIONS = [['set-studio', 'section_setStudio'], ['film', 'section_film'], ['legacy', 'section_legacy'], ['test', 'section_test'], ['internal', 'section_internal']];
const PAGE = 60;
// The orders the list of canvases can be put in. (It came in the order of the last change only: a canvas made long ago and
// touched today stood first, and the order a person remembers — when they made it — could not be had.)
const ORDERS = { created: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)), oldest: (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)), updated: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  name: (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }), most: (a, b) => b.used - a.used || String(b.createdAt).localeCompare(String(a.createdAt)) };
const ORDER_KEY = 'awiw.library-canvas.order';

export function createLibraryCanvas({ icon = () => '', escapeHtml = value => String(value ?? ''), fetcher = (...args) => fetch(...args) } = {}) {
  const tr = (key, values) => t('libraryCanvas.' + key, values), h = escapeHtml;
  let root = null, events = null, epoch = 0;
  const kept = () => { try { const value = globalThis.localStorage?.getItem(ORDER_KEY); return ORDERS[value] ? value : 'created'; } catch { return 'created'; } };
  const s = { order: kept(), canvases: null, sections: null, q: '', pick: null, state: 'used', items: null, total: 0, loading: false, error: '', view: null };
  const api = async path => { const response = await fetcher(path, { headers: { 'x-awiw-request': '1' } }); const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body?.error?.message || tr('failed')); return body.data ?? body; };
  const clock = seconds => { const whole = Math.round(Number(seconds) || 0); return whole >= 60 ? `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}` : `${whole}s`; };
  // Where one thing is read from: a library asset, a file the canvas keeps itself, or a result the library has not listed.
  const source = (item, environmentId) => item.assetId ? { thumb: `/api/gallery/images/${encodeURIComponent(item.assetId)}/thumbnail`, file: `/api/gallery/images/${encodeURIComponent(item.assetId)}/file` }
    : item.fileId ? { file: `/api/canvas/boards/${encodeURIComponent(s.pick.id)}/files/${encodeURIComponent(item.fileId)}` }
    : { file: `/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(item.promptId)}&index=${encodeURIComponent(item.index)}` };

  function paintList() { const box = root?.querySelector('[data-lc-list]'); if (!box) return;
    if (!s.canvases) { box.innerHTML = `<p class="lc-note">${h(tr('loading'))}</p>`; return; }
    const needle = s.q.trim().toLowerCase(), rows = s.canvases.filter(row => !needle || (row.name || '').toLowerCase().includes(needle)).sort(ORDERS[s.order] || ORDERS.created);
    const canvases = rows.length ? rows.map(row => `<button type="button" class="lc-row" data-lc-canvas="${h(row.id)}" aria-pressed="${s.pick?.kind === 'canvas' && s.pick.id === row.id}"><span>${h(row.name || tr('untitled'))}</span><span>${row.used}</span></button>`).join('') : `<p class="lc-note">${h(tr(s.canvases.length ? 'none' : 'noCanvases'))}</p>`;
    const others = SECTIONS.filter(([key]) => Number(s.sections?.[key]) > 0).map(([key, label]) => `<button type="button" class="lc-row" data-lc-section="${h(key)}" aria-pressed="${s.pick?.kind === 'section' && s.pick.id === key}"><span>${h(tr(label))}</span><span>${s.sections[key]}</span></button>`).join('');
    box.innerHTML = `<div class="lc-heading">${h(tr('canvases'))}</div>${canvases}${others ? `<div class="lc-heading">${h(tr('other'))}</div>${others}` : ''}`; }

  const tile = (item, environmentId) => { const from = source(item, environmentId), video = item.media === 'video', sound = item.media === 'audio';
    const picture = sound ? `<span class="lc-sound">${icon('music')}</span>` : from.thumb ? `<img src="${h(from.thumb)}" alt="" loading="lazy" draggable="false">` : video ? `<video src="${h(from.file)}#t=0.1" muted preload="metadata" playsinline></video>` : `<img src="${h(from.file)}" alt="" loading="lazy" draggable="false">`;
    return `<button type="button" class="lc-tile" data-lc-open="${h(JSON.stringify({ file: from.file, media: item.media || '', title: item.title || '', assetId: item.assetId || '' }))}"><span class="lc-thumb">${picture}${video && item.seconds ? `<em>${h(clock(item.seconds))}</em>` : ''}</span><span class="lc-name">${h(item.title || item.name || tr('unnamed'))}</span></button>`; };

  function paintMain() { const box = root?.querySelector('[data-lc-main]'); if (!box) return;
    if (!s.pick) { box.innerHTML = `<p class="lc-note">${h(tr(s.canvases && !s.canvases.length ? 'noCanvases' : 'loading'))}</p>`; return; }
    const canvas = s.pick.kind === 'canvas', row = canvas ? s.canvases?.find(one => one.id === s.pick.id) : null, name = canvas ? row?.name || tr('untitled') : tr(SECTIONS.find(([key]) => key === s.pick.id)?.[1] || 'other');
    const head = `<header class="lc-main-head"><h2>${h(name)}</h2>${canvas ? `<a class="lc-open" href="#director/canvas?board=${encodeURIComponent(s.pick.id)}">${icon('external-link')}${h(tr('open'))}</a>` : ''}</header>`;
    const states = canvas ? `<div class="lc-states" role="group">${['used', 'discarded'].map(state => `<button type="button" data-lc-state="${state}" aria-pressed="${s.state === state}">${h(tr(state))} ${row ? row[state] : ''}</button>`).join('')}</div>` : '';
    let body;
    if (s.error) body = `<p class="lc-note is-error">${h(s.error)}</p>`;
    else if (!s.items) body = `<p class="lc-note">${h(tr('loading'))}</p>`;
    else if (!s.items.length) body = `<p class="lc-note">${h(tr('none'))}</p>`;
    else if (canvas) body = KINDS.map(kind => { const list = s.items.filter(item => item.kind === kind); return list.length ? `<section class="lc-kind"><h3>${h(tr('kind_' + kind))} <span>${list.length}</span></h3><div class="lc-grid">${list.map(item => tile(item, s.environmentId)).join('')}</div></section>` : ''; }).join('');
    else body = `<div class="lc-grid">${s.items.map(item => tile({ assetId: item.id, media: item.mediaType || 'image', title: item.name || item.file || '', seconds: item.duration }, '')).join('')}</div>${s.items.length < s.total ? `<p class="lc-more"><button type="button" data-lc-more>${h(tr('more'))} · ${s.items.length} / ${s.total}</button></p>` : ''}`;
    box.innerHTML = head + states + body; }

  function paintView() { const box = root?.querySelector('[data-lc-view]'); if (!box) return; const view = s.view; if (!view) { box.hidden = true; box.innerHTML = ''; return; }
    const media = view.media === 'video' ? `<video src="${h(view.file)}" controls autoplay playsinline></video>` : view.media === 'audio' ? `<audio src="${h(view.file)}" controls autoplay></audio>` : `<img src="${h(view.file)}" alt="">`;
    const where = view.assetId ? `<a href="#assets/${view.media === 'video' ? 'videos' : view.media === 'audio' ? 'music' : 'images'}?asset=${encodeURIComponent(view.assetId)}">${h(tr('openAsset'))}</a>` : '';
    box.innerHTML = `<div class="lc-view-box" role="dialog" aria-label="${h(view.title || tr('unnamed'))}"><header><strong>${h(view.title || tr('unnamed'))}</strong><span>${where}<button type="button" data-lc-close>${h(tr('close'))}</button></span></header><div class="lc-view-media">${media}</div></div>`; box.hidden = false; }

  async function load(more = false) { if (!s.pick) return; const mine = ++epoch; s.error = ''; if (!more) { s.items = null; s.total = 0; } paintMain();
    try { if (s.pick.kind === 'canvas') { const found = await api(`/api/canvas/library/${encodeURIComponent(s.pick.id)}?state=${s.state}`); if (mine !== epoch) return; s.items = found.items || []; s.environmentId = found.environmentId || ''; }
      else { const found = await api('/api/gallery/images?' + new URLSearchParams({ mediaType: 'all', origin: s.pick.id, sort: 'recent', offset: String(more ? s.items.length : 0), limit: String(PAGE) })); if (mine !== epoch) return; s.items = more ? [...s.items, ...(found.items || [])] : found.items || []; s.total = found.total || 0; } }
    catch (error) { if (mine !== epoch) return; s.error = error?.message || tr('failed'); if (!more) s.items = []; }
    paintMain(); }

  function choose(pick) { s.pick = pick; s.state = 'used'; paintList(); void load(); }

  async function start() { try { const [canvases, origins] = await Promise.all([api('/api/canvas/library'), api('/api/gallery/origins?mediaType=all').catch(() => null)]); if (!root) return;
      s.canvases = canvases.canvases || []; s.sections = origins?.sections || {};
      const asked = new URLSearchParams((root.ownerDocument.defaultView.location.hash.split('?')[1]) || '').get('canvas'), first = s.canvases.find(row => row.id === asked) || s.canvases[0];
      paintList(); if (first) choose({ kind: 'canvas', id: first.id }); else { const section = SECTIONS.find(([key]) => Number(s.sections[key]) > 0); if (section) choose({ kind: 'section', id: section[0] }); else paintMain(); } }
    catch (error) { if (!root) return; s.canvases = []; s.error = error?.message || tr('failed'); paintList(); paintMain(); } }

  function mount(target) { unmount(); root = target; events = new (target.ownerDocument.defaultView.AbortController)(); const signal = events.signal;
    Object.assign(s, { order: kept(), canvases: null, sections: null, q: '', pick: null, state: 'used', items: null, total: 0, error: '', view: null });
    target.innerHTML = `<section class="library-canvas"><header class="lc-top studio-heading"><div><span class="studio-kicker">${h(tr('kicker'))}</span><h1>${h(tr('title'))}</h1></div><p>${h(tr('description'))}</p></header>
      <div class="lc-body"><aside class="lc-side"><input type="search" class="lc-search" data-lc-search placeholder="${h(tr('search'))}" aria-label="${h(tr('search'))}"><select class="lc-order" data-lc-order aria-label="${h(tr('order'))}">${Object.keys(ORDERS).map(key => `<option value="${key}"${key === s.order ? ' selected' : ''}>${h(tr('order_' + key))}</option>`).join('')}</select><div class="lc-list" data-lc-list></div></aside><main class="lc-main" data-lc-main></main></div>
      <div class="lc-view" data-lc-view hidden></div></section>`;
    target.addEventListener('input', event => { if (event.target.matches('[data-lc-search]')) { s.q = event.target.value.slice(0, 120); paintList(); } }, { signal });
    target.addEventListener('change', event => { if (!event.target.matches('[data-lc-order]')) return; s.order = ORDERS[event.target.value] ? event.target.value : 'created'; try { globalThis.localStorage?.setItem(ORDER_KEY, s.order); } catch { /* the choice just is not kept */ } paintList(); }, { signal });
    target.addEventListener('click', event => { const at = selector => event.target.closest(selector);
      const canvas = at('[data-lc-canvas]'), section = at('[data-lc-section]'), state = at('[data-lc-state]'), open = at('[data-lc-open]');
      if (canvas) return choose({ kind: 'canvas', id: canvas.dataset.lcCanvas });
      if (section) return choose({ kind: 'section', id: section.dataset.lcSection });
      if (state && s.pick?.kind === 'canvas') { s.state = state.dataset.lcState === 'discarded' ? 'discarded' : 'used'; return void load(); }
      if (at('[data-lc-more]')) return void load(true);
      if (open) { try { s.view = JSON.parse(open.dataset.lcOpen); } catch { s.view = null; } return paintView(); }
      if (at('[data-lc-close]') || event.target.matches('[data-lc-view]')) { s.view = null; return paintView(); } }, { signal });
    target.ownerDocument.addEventListener('keydown', event => { if (event.key === 'Escape' && s.view) { s.view = null; paintView(); } }, { signal });
    paintList(); paintMain(); void start(); }
  function unmount() { events?.abort(); events = null; epoch++; if (root) root.innerHTML = ''; root = null; }
  return { mount, unmount };
}
