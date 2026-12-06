// The canvases as a space of the library (2026-12-02). What a canvas made is not part of the general assets: it stands here,
// canvas by canvas — the finished video, its places, props, cuts, pictures and sounds, what it uses now or its earlier takes —
// and is used from here. What the other features made while working (the Set studio, film takes, earlier work, tests) stands
// below the canvases. A canvas tells what it holds itself, so a joined video or a view cut out of a place is here too.
// (2026-12-07) Redesigned: the list shows each canvas by a picture of what it made; a canvas opens on its finished video
// playing large beside its name and what it holds, the cuts run as a strip in their order and play under the pointer, places
// and props sit side by side, pictures fill a wall that folds, and anything opens large with the ones beside it to step through.
import { t, getLocale } from './i18n.js';
import './locales/library-canvas.js';

const KINDS = ['film', 'cut', 'place', 'prop', 'picture', 'sound', 'take'];
const SECTIONS = [['set-studio', 'section_setStudio', 'layers'], ['film', 'section_film', 'video'], ['legacy', 'section_legacy', 'history'], ['test', 'section_test', 'scan'], ['internal', 'section_internal', 'folder']];
const PAGE = 60, FOLD = 24;
// The orders the list of canvases can be put in. (It came in the order of the last change only: a canvas made long ago and
// touched today stood first, and the order a person remembers — when they made it — could not be had.)
const ORDERS = { created: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)), oldest: (a, b) => String(a.createdAt).localeCompare(String(b.createdAt)), updated: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  name: (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }), most: (a, b) => b.used - a.used || String(b.createdAt).localeCompare(String(a.createdAt)) };
const ORDER_KEY = 'awiw.library-canvas.order';
const ARROW = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>';
const CHEVRON = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
// A cut's number in its name (C1, C4b): the strip runs in that order; cuts without one keep their place after them.
const cutNumber = title => { const found = /(?:^|[^A-Za-z])C(\d+)/.exec(String(title || '')); return found ? Number(found[1]) : Infinity; };

export function createLibraryCanvas({ icon = () => '', escapeHtml = value => String(value ?? ''), fetcher = (...args) => fetch(...args) } = {}) {
  const tr = (key, values) => t('libraryCanvas.' + key, values), h = escapeHtml;
  let root = null, events = null, epoch = 0, watcher = null;
  const kept = () => { try { const value = globalThis.localStorage?.getItem(ORDER_KEY); return ORDERS[value] ? value : 'created'; } catch { return 'created'; } };
  const fresh = () => ({ order: kept(), canvases: null, sections: null, q: '', pick: null, state: 'used', items: null, hero: null, total: 0, error: '', view: null, film: 0, open: {}, environmentId: '' });
  let s = fresh();
  const api = async path => { const response = await fetcher(path, { headers: { 'x-awiw-request': '1' } }); const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body?.error?.message || tr('failed')); return body.data ?? body; };
  const clock = seconds => { const whole = Math.round(Number(seconds) || 0); return whole >= 60 ? `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}` : tr('seconds', { n: whole }); };
  const day = value => { const date = new Date(value); if (Number.isNaN(date.getTime())) return ''; try { return new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric' }).format(date); } catch { return date.toLocaleDateString(); } };
  // Where one thing is read from: a library asset, a file the canvas keeps itself, or a result the library has not listed.
  const source = (item, board, environmentId) => item.assetId ? { thumb: `/api/gallery/images/${encodeURIComponent(item.assetId)}/thumbnail`, file: `/api/gallery/images/${encodeURIComponent(item.assetId)}/file` }
    : item.fileId ? { thumb: `/api/canvas/boards/${encodeURIComponent(board)}/files/${encodeURIComponent(item.fileId)}/thumbnail`, file: `/api/canvas/boards/${encodeURIComponent(board)}/files/${encodeURIComponent(item.fileId)}` }
    : item.promptId ? { file: `/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(item.promptId)}&index=${encodeURIComponent(item.index)}` } : {};
  // A still of one thing: its small picture (a canvas file has one too, made by the server), the picture itself, or a video's first frame (a sound shows a note).
  const still = (item, board, environmentId) => { const from = source(item, board, environmentId);
    if (item.media === 'audio') return `<span class="lc-sound">${icon('music')}</span>`;
    if (from.thumb) return `<img src="${h(from.thumb)}" alt="" loading="lazy" draggable="false">`;
    if (!from.file) return '';
    return item.media === 'video' ? `<video src="${h(from.file)}#t=0.5" muted preload="metadata" playsinline tabindex="-1"></video>` : `<img src="${h(from.file)}" alt="" loading="lazy" draggable="false">`; };
  const keyOf = item => item.nodeId || item.assetId || `${item.promptId}:${item.index}`;
  const row = () => s.pick?.kind === 'canvas' ? s.canvases?.find(one => one.id === s.pick.id) : null;

  function paintList() { const box = root?.querySelector('[data-lc-list]'); if (!box) return;
    const count = root.querySelector('[data-lc-count]'); if (count) count.textContent = s.canvases?.length ? String(s.canvases.length) : '';
    if (!s.canvases) { box.innerHTML = `<p class="lc-note">${h(tr('loading'))}</p>`; return; }
    const needle = s.q.trim().toLowerCase(), rows = s.canvases.filter(one => !needle || (one.name || '').toLowerCase().includes(needle)).sort(ORDERS[s.order] || ORDERS.created);
    const sum = one => { const kinds = one.kinds || {}; const bits = ['film', 'cut', 'picture', 'place', 'prop'].filter(kind => kinds[kind]).slice(0, 2).map(kind => tr('short_' + kind, { n: kinds[kind] })); return bits.length ? bits.join(' · ') : tr('things', { n: one.used }); };
    const canvases = rows.length ? rows.map((one, index) => `<button type="button" class="lc-row" style="--i:${Math.min(index, 14)}" data-lc-canvas="${h(one.id)}" aria-pressed="${s.pick?.kind === 'canvas' && s.pick.id === one.id}"><span class="lc-row-pic">${one.cover ? still(one.cover, one.id, '') : icon('director-board')}</span><span class="lc-row-text"><strong>${h(one.name || tr('untitled'))}</strong><small>${h([day(one.createdAt), sum(one)].filter(Boolean).join(' · '))}</small></span></button>`).join('') : `<p class="lc-note">${h(tr(s.canvases.length ? 'none' : 'noCanvases'))}</p>`;
    const others = SECTIONS.filter(([key]) => Number(s.sections?.[key]) > 0).map(([key, label, glyph]) => `<button type="button" class="lc-row is-other" data-lc-section="${h(key)}" aria-pressed="${s.pick?.kind === 'section' && s.pick.id === key}"><span class="lc-row-pic">${icon(glyph)}</span><span class="lc-row-text"><strong>${h(tr(label))}</strong><small>${h(tr('things', { n: s.sections[key] }))}</small></span></button>`).join('');
    box.innerHTML = `<div class="lc-heading">${h(tr('canvases'))}</div>${canvases}${others ? `<div class="lc-heading">${h(tr('other'))}</div>${others}` : ''}`; }

  // What a canvas shows at the top: its finished videos (from what it uses now, kept while its earlier takes are looked at) or,
  // without one, the first cut, place or picture.
  const heroOf = items => { const films = items.filter(item => item.kind === 'film' && item.media === 'video'), still = ['cut', 'place', 'picture', 'prop'].map(kind => items.find(item => item.kind === kind && item.media !== 'audio')).find(Boolean); return { films, still: still || null }; };

  function hero(one) { const board = one.id, env = s.environmentId, made = s.hero || { films: [], still: null }, films = made.films, film = films[Math.min(s.film, films.length - 1)] || null;
    const glowFrom = film || made.still || one.cover, glowSrc = glowFrom ? source(glowFrom, board, env) : {}, glow = glowSrc.thumb || (glowFrom?.media === 'image' ? glowSrc.file : '');
    let player;
    if (film) { const from = source(film, board, env); player = `<div class="lc-player" data-lc-player><span class="lc-player-tag">${h(tr('kind_film'))}${films.length > 1 ? ` ${s.film + 1} / ${films.length}` : ''}</span><video src="${h(from.file)}" muted loop autoplay playsinline data-lc-film-video></video><button type="button" class="lc-player-open" data-lc-open="${h(keyOf(film))}" aria-label="${h(tr('enlarge'))}">${icon('scan')}</button>${films.length > 1 ? `<div class="lc-films">${films.map((one, index) => `<button type="button" data-lc-film="${index}" aria-pressed="${index === s.film}" title="${h(one.title || '')}">${still(one, board, env)}</button>`).join('')}</div>` : ''}</div>`; }
    else if (made.still) player = `<button type="button" class="lc-player is-still" data-lc-open="${h(keyOf(made.still))}">${still(made.still, board, env)}</button>`;
    else player = `<div class="lc-player is-empty">${icon('director-board')}</div>`;
    const kinds = one.kinds || {}, stats = KINDS.filter(kind => kind !== 'take' && kinds[kind]).slice(0, 5);
    const states = ['used', 'discarded'].map(state => `<button type="button" data-lc-state="${state}" aria-pressed="${s.state === state}">${h(tr(state))}<em>${one[state]}</em></button>`).join('');
    return `<header class="lc-hero"><div class="lc-glow"${glow ? ` style="background-image:url('${h(glow)}')"` : ''}></div><div class="lc-hero-row">${player}
      <div class="lc-info"><span class="lc-kicker">${h(tr('made', { n: one.used + one.discarded }))}</span><h2>${h(one.name || tr('untitled'))}</h2><p class="lc-dates">${h(tr('dates', { made: day(one.createdAt), changed: day(one.updatedAt) }))}</p>
      ${stats.length ? `<div class="lc-stats">${stats.map(kind => `<button type="button" data-lc-jump="${kind}"><b>${kinds[kind]}</b><span>${h(tr('kind_' + kind))}</span></button>`).join('')}</div>` : ''}
      <div class="lc-acts"><a class="lc-primary" href="#director/canvas?board=${encodeURIComponent(board)}">${ARROW}${h(tr('open'))}</a><div class="lc-seg" role="group" aria-label="${h(tr('stateLabel'))}"><span class="lc-seg-pill" aria-hidden="true"></span>${states}</div></div></div></div></header>`; }

  const caption = item => h(item.title || item.name || tr('unnamed'));
  const tile = (item, board, env, extra = '') => `<button type="button" class="lc-tile${extra}" data-lc-open="${h(keyOf(item))}"><span class="lc-frame">${still(item, board, env)}${item.media === 'video' && item.seconds ? `<em class="lc-time">${h(clock(item.seconds))}</em>` : ''}</span><span class="lc-cap">${caption(item)}</span></button>`;
  const section = (kind, count, body, extra = '', index = 0) => `<section class="lc-sec" id="lc-sec-${kind}" data-lc-sec="${kind}" style="--i:${index}"><div class="lc-sec-head"><h3>${h(tr('kind_' + kind))}</h3><span>${count}</span>${extra}</div>${body}</section>`;
  const wall = (kind, list, board, env) => { const folds = list.length > FOLD, open = !!s.open[kind];
    return `<div class="lc-fold${folds && !open ? ' is-folded' : ''}"><div class="lc-wall">${list.map(item => `<button type="button" class="lc-brick" data-lc-open="${h(keyOf(item))}">${still(item, board, env)}${item.title ? `<span>${caption(item)}</span>` : ''}</button>`).join('')}</div></div>${folds ? `<button type="button" class="lc-unfold" data-lc-fold="${kind}">${h(tr(open ? 'fold' : 'unfold', { n: list.length }))}</button>` : ''}`; };

  // The things in the order they are shown, which is also the order the large view steps through.
  function ordered() { const items = s.items || [], by = kind => items.filter(item => item.kind === kind);
    const cuts = by('cut').map((item, index) => ({ item, index, n: cutNumber(item.title) })).sort((a, b) => a.n - b.n || a.index - b.index).map(one => one.item);
    return { film: s.state === 'used' ? [] : by('film'), cut: cuts, place: by('place'), prop: by('prop'), picture: by('picture'), sound: by('sound'), take: by('take') }; }
  const viewable = () => { if (s.pick?.kind !== 'canvas') return (s.items || []).map(item => ({ assetId: item.id, media: item.mediaType || 'image', title: item.name || item.file || '', seconds: item.duration }));
    const groups = ordered(), base = KINDS.flatMap(kind => groups[kind]), lead = [...(s.hero?.films || []), s.hero?.still].filter(item => item && !base.includes(item)); return [...lead, ...base]; };

  function paintMain() { const box = root?.querySelector('[data-lc-main]'); if (!box) return; watcher?.disconnect(); watcher = null;
    if (!s.pick) { box.innerHTML = `<p class="lc-note lc-center">${h(tr(s.canvases && !s.canvases.length ? 'noCanvases' : 'loading'))}</p>`; return; }
    const one = row();
    if (s.pick.kind !== 'canvas') { const key = s.pick.id, label = tr(SECTIONS.find(([name]) => name === key)?.[1] || 'other');
      let body; if (s.error) body = `<p class="lc-note is-error">${h(s.error)}</p>`; else if (!s.items) body = `<p class="lc-note">${h(tr('loading'))}</p>`; else if (!s.items.length) body = `<p class="lc-note">${h(tr('none'))}</p>`;
      else body = `<div class="lc-wall">${viewable().map(item => `<button type="button" class="lc-brick" data-lc-open="${h(keyOf(item))}">${still(item, '', '')}${item.title ? `<span>${caption(item)}</span>` : ''}${item.media === 'video' && item.seconds ? `<em class="lc-time">${h(clock(item.seconds))}</em>` : ''}</button>`).join('')}</div>${s.items.length < s.total ? `<p class="lc-more"><button type="button" data-lc-more>${h(tr('more'))} · ${s.items.length} / ${s.total}</button></p>` : ''}`;
      box.innerHTML = `<header class="lc-plain-head"><span class="lc-kicker">${h(tr('other'))}</span><h2>${h(label)}</h2><p>${h(tr('things', { n: s.sections?.[key] || 0 }))}</p></header><div class="lc-content">${body}</div>`; return; }
    if (!one) { box.innerHTML = `<p class="lc-note lc-center">${h(tr('loading'))}</p>`; return; }
    const board = one.id, env = s.environmentId, top = hero(one);
    let body;
    if (s.error) body = `<p class="lc-note is-error">${h(s.error)}</p>`;
    else if (!s.items) body = `<p class="lc-note">${h(tr('loading'))}</p>`;
    else if (!s.items.length) body = `<p class="lc-note">${h(tr('none'))}</p>`;
    else { const groups = ordered(), present = KINDS.filter(kind => groups[kind].length); let index = 0; const parts = [];
      const jump = `<nav class="lc-jump" aria-label="${h(tr('jump'))}">${present.map((kind, at) => `<button type="button" data-lc-jump="${kind}" aria-current="${at === 0}">${h(tr('kind_' + kind))}<em>${groups[kind].length}</em></button>`).join('')}</nav>`;
      if (groups.film.length) parts.push(section('film', groups.film.length, `<div class="lc-shelf">${groups.film.map(item => tile(item, board, env, ' is-film')).join('')}</div>`, '', index++));
      if (groups.cut.length) parts.push(section('cut', groups.cut.length, `<div class="lc-strip" data-lc-strip>${groups.cut.map(item => { const n = cutNumber(item.title); return `<button type="button" class="lc-cut" data-lc-open="${h(keyOf(item))}" data-lc-cut="${h(keyOf(item))}"><span class="lc-frame">${still(item, board, env)}${Number.isFinite(n) ? `<b class="lc-num">C${n}</b>` : ''}${item.seconds ? `<em class="lc-time">${h(clock(item.seconds))}</em>` : ''}</span><span class="lc-cap">${caption(item)}</span></button>`; }).join('')}</div>`, `<p>${h(tr('cutHelp'))}</p>`, index++));
      if (groups.place.length || groups.prop.length) parts.push(`<div class="lc-pair">${['place', 'prop'].filter(kind => groups[kind].length).map(kind => section(kind, groups[kind].length, `<div class="lc-shelf">${groups[kind].map(item => tile(item, board, env, kind === 'prop' ? ' is-prop' : '')).join('')}</div>`, '', index++)).join('')}</div>`);
      if (groups.picture.length) parts.push(section('picture', groups.picture.length, wall('picture', groups.picture, board, env), '', index++));
      if (groups.sound.length) parts.push(section('sound', groups.sound.length, `<div class="lc-shelf">${groups.sound.map(item => tile(item, board, env, ' is-sound')).join('')}</div>`, '', index++));
      if (groups.take.length) parts.push(section('take', groups.take.length, wall('take', groups.take, board, env), `<p>${h(tr('takeHelp'))}</p>`, index++));
      body = jump + `<div class="lc-content">${parts.join('')}</div>`; }
    const scroller = box.scrollTop; box.innerHTML = top + body; box.scrollTop = s.keepScroll ? scroller : 0; s.keepScroll = false;
    pill(); watch(); }

  // The state switch's pill slides under the pressed one.
  function pill() { const group = root?.querySelector('.lc-seg'), pressed = group?.querySelector('[aria-pressed=true]'), mark = group?.querySelector('.lc-seg-pill'); if (!pressed || !mark) return; mark.style.left = pressed.offsetLeft + 'px'; mark.style.width = pressed.offsetWidth + 'px'; }
  // The kind bar marks the kind being looked at as the page scrolls.
  function watch() { const box = root?.querySelector('[data-lc-main]'), View = root?.ownerDocument.defaultView; if (!box || !View?.IntersectionObserver) return;
    watcher = new View.IntersectionObserver(entries => { const seen = entries.filter(entry => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (!seen) return;
      for (const button of root.querySelectorAll('.lc-jump [data-lc-jump]')) button.setAttribute('aria-current', String(button.dataset.lcJump === seen.target.dataset.lcSec)); }, { root: box, rootMargin: '-80px 0px -55% 0px' });
    for (const sec of box.querySelectorAll('[data-lc-sec]')) watcher.observe(sec); }

  function paintView() { const box = root?.querySelector('[data-lc-view]'); if (!box) return; const list = viewable(), at = s.view ? list.findIndex(item => keyOf(item) === s.view) : -1;
    if (at < 0) { box.classList.remove('is-open'); box.setAttribute('aria-hidden', 'true'); box.innerHTML = ''; return; }
    const item = list[at], board = row()?.id || '', env = s.environmentId, from = source(item, board, env);
    const media = item.media === 'video' ? `<video src="${h(from.file)}" controls autoplay loop playsinline></video>` : item.media === 'audio' ? `<div class="lc-view-sound">${icon('music')}<audio src="${h(from.file)}" controls autoplay></audio></div>` : `<img src="${h(from.file || from.thumb || '')}" alt="">`;
    const where = item.assetId ? `<a class="lc-ghost" href="#assets/${item.media === 'video' ? 'videos' : item.media === 'audio' ? 'music' : 'images'}?asset=${encodeURIComponent(item.assetId)}">${h(tr('openAsset'))}</a>` : '';
    const near = list.slice(Math.max(0, at - 9), at + 10), kind = item.kind ? tr('kind_' + item.kind) : '';
    box.innerHTML = `<div class="lc-view-box" role="dialog" aria-modal="true" aria-label="${caption(item)}"><header><div><strong>${caption(item)}</strong><span>${h([kind, `${at + 1} / ${list.length}`].filter(Boolean).join(' · '))}</span></div><div class="lc-view-acts">${where}<button type="button" class="lc-ghost" data-lc-close>${icon('x')}${h(tr('close'))}</button></div></header>
      <div class="lc-view-stage"><button type="button" class="lc-nav" data-lc-step="-1" aria-label="${h(tr('previous'))}"${list.length > 1 ? '' : ' disabled'}>${CHEVRON('m15 18-6-6 6-6')}</button><div class="lc-view-media" data-lc-view-media>${media}</div><button type="button" class="lc-nav" data-lc-step="1" aria-label="${h(tr('next'))}"${list.length > 1 ? '' : ' disabled'}>${CHEVRON('m9 18 6-6-6-6')}</button></div>
      ${list.length > 1 ? `<div class="lc-view-strip">${near.map(one => `<button type="button" data-lc-open="${h(keyOf(one))}" aria-current="${one === item}">${still(one, board, env)}</button>`).join('')}</div>` : ''}</div>`;
    box.classList.add('is-open'); box.removeAttribute('aria-hidden'); box.querySelector('.lc-view-strip [aria-current=true]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); }
  function step(by) { const list = viewable(); if (!list.length) return; const at = list.findIndex(item => keyOf(item) === s.view); s.view = keyOf(list[(at + by + list.length) % list.length]); paintView(); }

  async function load(more = false) { if (!s.pick) return; const mine = ++epoch; s.error = ''; if (!more) { s.items = null; s.total = 0; s.open = {}; } paintMain();
    try { if (s.pick.kind === 'canvas') { const found = await api(`/api/canvas/library/${encodeURIComponent(s.pick.id)}?state=${s.state}`); if (mine !== epoch) return; s.items = found.items || []; s.environmentId = found.environmentId || '';
        if (s.state === 'used' || !s.hero) { const made = heroOf(s.state === 'used' ? s.items : []); s.hero = made; s.film = 0; } }
      else { const found = await api('/api/gallery/images?' + new URLSearchParams({ mediaType: 'all', origin: s.pick.id, sort: 'recent', offset: String(more ? s.items.length : 0), limit: String(PAGE) })); if (mine !== epoch) return; s.items = more ? [...s.items, ...(found.items || [])] : found.items || []; s.total = found.total || 0; s.keepScroll = more; } }
    catch (error) { if (mine !== epoch) return; s.error = error?.message || tr('failed'); if (!more) s.items = []; }
    paintMain(); }

  function choose(pick) { s.pick = pick; s.state = 'used'; s.hero = null; s.film = 0; paintList(); void load(); }

  async function start() { try { const [canvases, origins] = await Promise.all([api('/api/canvas/library'), api('/api/gallery/origins?mediaType=all').catch(() => null)]); if (!root) return;
      s.canvases = canvases.canvases || []; s.sections = origins?.sections || {};
      const asked = new URLSearchParams((root.ownerDocument.defaultView.location.hash.split('?')[1]) || '').get('canvas'), first = s.canvases.find(one => one.id === asked) || [...s.canvases].sort(ORDERS[s.order] || ORDERS.created)[0];
      paintList(); if (first) choose({ kind: 'canvas', id: first.id }); else { const section = SECTIONS.find(([key]) => Number(s.sections[key]) > 0); if (section) choose({ kind: 'section', id: section[0] }); else paintMain(); } }
    catch (error) { if (!root) return; s.canvases = []; s.error = error?.message || tr('failed'); paintList(); paintMain(); } }

  // A cut plays where it stands while the pointer is on it (its video is made only then, so a long strip loads stills only).
  function hoverCut(cut, on) { const frame = cut?.querySelector('.lc-frame'); if (!frame) return; let video = frame.querySelector('[data-lc-live]');
    if (!on) { if (video) { video.pause(); video.remove(); } return; }
    if (video) return; const item = viewable().find(one => keyOf(one) === cut.dataset.lcCut); if (!item || item.media !== 'video') return; const from = source(item, row()?.id || '', s.environmentId); if (!from.file) return;
    video = root.ownerDocument.createElement('video'); Object.assign(video, { muted: true, loop: true, playsInline: true, src: from.file }); video.dataset.lcLive = ''; video.className = 'lc-live'; video.addEventListener('playing', () => video.classList.add('is-on'), { once: true }); frame.append(video); void video.play().catch(() => {}); }

  function mount(target) { unmount(); root = target; events = new (target.ownerDocument.defaultView.AbortController)(); const signal = events.signal; s = fresh();
    target.innerHTML = `<section class="library-canvas">
      <div class="lc-body"><aside class="lc-side"><header class="lc-side-head"><h1>${h(tr('title'))}<small data-lc-count></small></h1><div class="lc-tools"><label class="lc-search">${icon('search')}<input type="search" data-lc-search placeholder="${h(tr('search'))}" aria-label="${h(tr('search'))}"></label><select class="lc-order" data-lc-order aria-label="${h(tr('order'))}">${Object.keys(ORDERS).map(key => `<option value="${key}"${key === s.order ? ' selected' : ''}>${h(tr('order_' + key))}</option>`).join('')}</select></div></header><div class="lc-list" data-lc-list></div></aside><main class="lc-main" data-lc-main></main></div>
      <div class="lc-view" data-lc-view aria-hidden="true"></div></section>`;
    target.addEventListener('input', event => { if (event.target.matches('[data-lc-search]')) { s.q = event.target.value.slice(0, 120); paintList(); } }, { signal });
    target.addEventListener('change', event => { if (!event.target.matches('[data-lc-order]')) return; s.order = ORDERS[event.target.value] ? event.target.value : 'created'; try { globalThis.localStorage?.setItem(ORDER_KEY, s.order); } catch { /* the choice just is not kept */ } paintList(); }, { signal });
    target.addEventListener('click', event => { const at = selector => event.target.closest(selector);
      const canvas = at('[data-lc-canvas]'), section = at('[data-lc-section]'), state = at('[data-lc-state]'), open = at('[data-lc-open]'), jump = at('[data-lc-jump]'), film = at('[data-lc-film]'), fold = at('[data-lc-fold]'), move = at('[data-lc-step]');
      if (canvas) return choose({ kind: 'canvas', id: canvas.dataset.lcCanvas });
      if (section) return choose({ kind: 'section', id: section.dataset.lcSection });
      if (state && s.pick?.kind === 'canvas') { const next = state.dataset.lcState === 'discarded' ? 'discarded' : 'used'; if (next === s.state) return; s.state = next; return void load(); }
      if (jump) { const sec = root.querySelector(`[data-lc-sec="${CSS.escape(jump.dataset.lcJump)}"]`); if (sec) { const box = root.querySelector('[data-lc-main]'), bar = root.querySelector('.lc-jump'); box.scrollTo({ top: sec.offsetTop - (bar?.offsetHeight || 0) - 12, behavior: 'smooth' }); } return; }
      if (film) { s.film = Number(film.dataset.lcFilm) || 0; s.keepScroll = true; return paintMain(); }
      if (fold) { s.open[fold.dataset.lcFold] = !s.open[fold.dataset.lcFold]; s.keepScroll = true; return paintMain(); }
      if (move) return step(Number(move.dataset.lcStep) || 1);
      if (at('[data-lc-more]')) return void load(true);
      if (open) { s.view = open.dataset.lcOpen; return paintView(); }
      if (at('[data-lc-close]') || event.target.matches('[data-lc-view]') || event.target.matches('.lc-view-stage')) { s.view = null; return paintView(); } }, { signal });
    target.addEventListener('pointerover', event => { const cut = event.target.closest?.('[data-lc-cut]'); if (cut && !cut.contains(event.relatedTarget)) hoverCut(cut, true); }, { signal });
    target.addEventListener('pointerout', event => { const cut = event.target.closest?.('[data-lc-cut]'); if (cut && !cut.contains(event.relatedTarget)) hoverCut(cut, false); }, { signal });
    // A wheel over the cut strip moves it sideways.
    target.addEventListener('wheel', event => { const strip = event.target.closest?.('[data-lc-strip]'); if (!strip || Math.abs(event.deltaX) > Math.abs(event.deltaY) || strip.scrollWidth <= strip.clientWidth) return; const before = strip.scrollLeft; strip.scrollLeft += event.deltaY; if (strip.scrollLeft !== before) event.preventDefault(); }, { signal, passive: false });
    target.ownerDocument.addEventListener('keydown', event => { if (!s.view) return; if (event.key === 'Escape') { s.view = null; paintView(); } else if (event.key === 'ArrowRight') step(1); else if (event.key === 'ArrowLeft') step(-1); }, { signal });
    target.ownerDocument.defaultView.addEventListener('resize', pill, { signal });
    paintList(); paintMain(); void start(); }
  function unmount() { events?.abort(); events = null; watcher?.disconnect(); watcher = null; epoch++; if (root) root.innerHTML = ''; root = null; }
  return { mount, unmount };
}
