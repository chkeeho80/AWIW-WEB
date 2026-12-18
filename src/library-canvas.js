// The canvases as a space of the library. What a canvas made is not part of the general assets: it stands here with its canvas.
// (2026-12-10) A canvas is shown as the film it made. The film plays in the middle; the cut that is playing is named beside it,
// and what that cut was made from — its place, its people, its props — is wired into the film as on the canvas itself, changing
// with the cut. Under it the film lies as its cuts, each as wide as it is long. The wheel turns to the next canvas. One step
// back all canvases stand as posters; one step in is everything the canvas made, by kind, and its earlier takes.
// A canvas with nothing joined yet plays its cuts in their order; one with pictures only shows them one after another.
import { t, getLocale } from '../shared/i18n.js';
import './locales/library-canvas.js';
import './locales/director-canvas.js';
import { appRequest } from '../shared/app-request.js';
import { renderLibraryTitle } from './library-title.js';

const KINDS = ['film', 'cut', 'place', 'prop', 'picture', 'sound', 'take'];
const SECTIONS = [['set-studio', 'section_setStudio'], ['film', 'section_film'], ['legacy', 'section_legacy'], ['test', 'section_test'], ['internal', 'section_internal']];
const PAGE = 60;
const ORDERS = { created: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)), updated: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  name: (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }), most: (a, b) => b.used - a.used || String(b.createdAt).localeCompare(String(a.createdAt)) };
const ORDER_KEY = 'awiw.library-canvas.order';
const SVG = d => `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ARROW = SVG('<path d="M7 17 17 7M8 7h9v9"/>'), PLAY = SVG('<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>'), LEFT = SVG('<path d="m15 18-6-6 6-6"/>'), RIGHT = SVG('<path d="m9 18 6-6-6-6"/>');
const SOUND_ON = SVG('<path d="M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 6a9 9 0 0 1 0 12"/>'), SOUND_OFF = SVG('<path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6"/>');
// A cut's number in its name (C1, C4b): cuts not joined yet play in that order. A cut set aside by name is left out.
const cutNumber = title => { const found = /(?:^|[^A-Za-z])C(\d+)/.exec(String(title || '')); return found ? Number(found[1]) : Infinity; };
const setAside = title => /^\s*\((?:보류|held|hold)\)/i.test(String(title || ''));
const cutLabel = title => { const found = /(?:^|[^A-Za-z])(C\d+[a-z]?)/i.exec(String(title || '')); return found ? found[1] : ''; };
const cutName = title => String(title || '').replace(/^\s*C\d+[a-z]?(?:-\d+[a-z]?)?\s*/i, '').trim() || String(title || '');
const plainName = title => String(title || '').replace(/^(?:장소|옷|소품|Place|Clothes|Prop)\s*·\s*/i, '');

export function createLibraryCanvas({ icon = () => '', escapeHtml = value => String(value ?? ''), fetcher = (...args) => fetch(...args) } = {}) {
  const tr = (key, values) => t('libraryFilm.' + key, values), h = escapeHtml;
  let root = null, events = null, epoch = 0, frame = 0, slideTimer = 0, wheelAt = 0;
  const kept = () => { try { const value = globalThis.localStorage?.getItem(ORDER_KEY); return ORDERS[value] ? value : 'created'; } catch { return 'created'; } };
  // canvases: the list in its order. at: the one on the stage. one: what it made (its items, how its film came to be).
  const fresh = () => ({ order: kept(), canvases: null, sections: {}, at: 0, one: null, parts: [], starts: [], total: 0, part: -1, mode: 'wait', muted: true, error: '',
    layer: '', q: '', state: 'used', items: null, section: '', sectionItems: null, sectionTotal: 0, view: null, cache: new Map() });
  let s = fresh();
  const $ = name => root?.querySelector(`[data-lc="${name}"]`);
  const api = async path => { const body = await appRequest(path, { fetcher, fallback: tr('failed') }); return body.data ?? body; };
  const clock = seconds => { const whole = Math.max(0, Math.round(Number(seconds) || 0)); return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`; };
  const day = value => { const date = new Date(value); if (Number.isNaN(date.getTime())) return ''; try { return new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { month: 'long', day: 'numeric' }).format(date); } catch { return date.toLocaleDateString(); } };
  // Where one thing is read from: a library asset, a file the canvas keeps itself, or a result the library has not listed.
  const source = (item, board, environmentId) => item?.assetId ? { thumb: `/api/gallery/images/${encodeURIComponent(item.assetId)}/thumbnail`, file: `/api/gallery/images/${encodeURIComponent(item.assetId)}/file` }
    : item?.fileId ? { thumb: `/api/canvas/boards/${encodeURIComponent(board)}/files/${encodeURIComponent(item.fileId)}/thumbnail`, file: `/api/canvas/boards/${encodeURIComponent(board)}/files/${encodeURIComponent(item.fileId)}` }
    : item?.promptId ? { thumb: '', file: `/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(item.promptId)}&index=${encodeURIComponent(item.index)}` } : { thumb: '', file: '' };
  const cur = () => s.canvases?.[s.at] || null;
  const from = item => source(item, cur()?.id || '', s.one?.environmentId || '');
  const still = item => { const got = from(item); if (item.media === 'audio') return `<span class="lc-note-mark">${icon('music')}</span>`; if (got.thumb) return `<img src="${h(got.thumb)}" alt="" loading="lazy" draggable="false">`; if (!got.file) return '';
    return item.media === 'video' ? `<video src="${h(got.file)}#t=0.5" muted preload="metadata" playsinline tabindex="-1"></video>` : `<img src="${h(got.file)}" alt="" loading="lazy" draggable="false">`; };
  const keyOf = item => item.nodeId || item.assetId || `${item.promptId}:${item.index}`;
  const caption = item => h(item.title || item.name || tr('unnamed'));
  const sorted = () => { const needle = s.q.trim().toLowerCase(); return (s.canvases || []).filter(one => !needle || (one.name || '').toLowerCase().includes(needle)); };

  // ---------- the stage ----------
  function size() { if (!root) return; const W = root.clientWidth, H = root.clientHeight; if (!W || !H) return; const k = Math.max(.72, Math.min(W / 1660, H / 1000)); root.style.setProperty('--k', k.toFixed(4));
    root.classList.toggle('is-narrow', W < 1250); const film = $('film'); if (!film) return;
    const [w, hgt] = String(s.one?.screening?.ratio || cur()?.ratio || '9:16').split(':').map(Number), r = (w || 9) / (hgt || 16), side = (W < 1250 ? 330 : 500) * k, maxH = H - 330 * k, maxW = Math.max(220, W - 2 * side);
    let fh = maxH, fw = fh * r; if (fw > maxW) { fw = maxW; fh = fw / r; } film.style.width = Math.round(fw) + 'px'; film.style.height = Math.round(fh) + 'px'; }

  function paintRoll(swap) { const one = cur(), list = s.canvases || []; if (!one) return; const n = list.length, kinds = one.kinds || {}, bits = [];
    $('title').textContent = one.name || tr('untitled');
    if (kinds.film) bits.push(tr('fact_film')); for (const kind of ['cut', 'place', 'prop', 'picture', 'sound']) if (kinds[kind]) bits.push(tr('fact_' + kind, { n: `<b>${kinds[kind]}</b>` }));
    $('facts').innerHTML = [h(day(one.createdAt)), ...bits.slice(0, 3)].filter(Boolean).join('<i>·</i>');
    $('prev').textContent = n > 1 ? '↑ ' + (list[(s.at - 1 + n) % n].name || tr('untitled')) : ''; $('next').textContent = n > 1 ? '↓ ' + (list[(s.at + 1) % n].name || tr('untitled')) : '';
    $('far').innerHTML = `${h(tr('far'))} <b>${n}</b>`; $('crumbN').textContent = String(n); $('all').innerHTML = `${h(tr('everything'))} <b>${one.used}</b>`; $('takes').textContent = one.discarded ? tr('takes', { n: one.discarded }) : '';
    $('open').setAttribute('href', `#director/film?board=${encodeURIComponent(one.id)}`);
    if (swap) { const roll = $('roll'); roll.classList.remove('is-swap'); void roll.offsetWidth; roll.classList.add('is-swap'); } }

  // The film as the library plays it: the cuts the last join takes, in its order — or, with nothing joined, the cuts by their numbers.
  function plan() { const one = s.one, items = one?.items || [], byNode = new Map(items.filter(item => item.nodeId).map(item => [item.nodeId, item])), screening = one?.screening || {};
    const film = screening.film ? byNode.get(screening.film.nodeId) : null; let cuts = film ? (screening.film.parts || []).map(id => byNode.get(id)).filter(item => item?.media === 'video') : [];
    if (!cuts.length) cuts = items.filter(item => item.kind === 'cut' && item.media === 'video' && !setAside(item.title)).map((item, index) => ({ item, index, n: cutNumber(item.title) })).sort((a, b) => a.n - b.n || a.index - b.index).map(row => row.item);
    const made = item => (screening.made?.[item.nodeId] || []).map(row => row.role === 'person' ? { ...row, media: 'image' } : byNode.get(row.nodeId) ? { ...byNode.get(row.nodeId), role: row.role } : null).filter(Boolean).slice(0, 5);
    s.parts = cuts.map(item => ({ item, seconds: Math.max(1, Number(item.seconds) || 5), made: made(item) })); s.starts = []; let run = 0; for (const part of s.parts) { s.starts.push(run); run += part.seconds; } s.total = run;
    s.film = film && film.media === 'video' ? film : null; s.mode = s.film ? 'film' : s.parts.length ? 'cuts' : 'stills';
    s.stills = items.filter(item => item.media === 'image' && ['picture', 'place', 'prop'].includes(item.kind)); }

  function paintStage() { const one = cur(); if (!one) return; const video = $('video'), poster = $('poster'), filmBox = $('film'); clearTimeout(slideTimer); s.part = -1;
    video.pause(); video.removeAttribute('src'); video.load(); video.classList.remove('is-on'); poster.classList.remove('is-on'); filmBox.classList.remove('is-paused');
    const cover = one.cover ? source(one.cover, one.id, '') : null; $('glow').style.backgroundImage = cover?.thumb ? `url("${cover.thumb}")` : 'none';
    if (cover?.thumb) { poster.src = cover.thumb; poster.classList.add('is-on'); } else poster.removeAttribute('src');
    $('made').innerHTML = ''; $('wires').innerHTML = ''; root.classList.toggle('is-waiting', !s.one);
    if (!s.one) { $('tag').textContent = s.error || tr('loading'); $('track').innerHTML = ''; $('line').hidden = true; $('cut').hidden = true; size(); return; }
    plan(); size(); const parts = s.parts;
    $('track').innerHTML = parts.map((part, index) => { const got = from(part.item); return `<button type="button" class="lc-seg" data-lc-seg="${index}" style="--w:${Math.max(part.seconds, 2)}">${got.thumb ? `<img src="${h(got.thumb)}" alt="" loading="lazy" draggable="false">` : ''}<b>${h(cutLabel(part.item.title))}</b><em>${Math.round(part.seconds)}${h(tr('sec'))}</em></button>`; }).join('');
    $('line').hidden = !parts.length; $('cut').hidden = !parts.length; $('sound').hidden = s.mode === 'stills';
    if (s.mode === 'film') { $('tag').textContent = tr('tag_film'); $('lineHead').innerHTML = tr('line_film', { n: `<b>${parts.length}</b>` }); video.loop = true; video.muted = s.muted; video.src = from(s.film).file; void video.play().catch(() => {}); }
    else if (s.mode === 'cuts') { $('tag').textContent = tr('tag_cuts'); $('lineHead').innerHTML = tr('line_cuts', { n: `<b>${parts.length}</b>` }); video.loop = false; playPart(0); }
    else { $('tag').textContent = tr(s.stills.length ? 'tag_stills' : 'tag_none'); $('clock').textContent = ''; slides(0); }
    if (parts.length) tick(0, true); }

  function playPart(index) { const part = s.parts[index], video = $('video'); if (!part || !video) return; video.dataset.part = String(index); video.muted = s.muted; video.src = from(part.item).file; void video.play().catch(() => {}); }
  function slides(index) { const list = s.stills || [], poster = $('poster'); if (!poster || !list.length) return; const got = from(list[index % list.length]); if (list.length === 1 && poster.classList.contains('is-on') && index) return;
    poster.classList.remove('is-on'); slideTimer = setTimeout(() => { if (!root) return; poster.onload = () => poster.classList.add('is-on'); poster.src = got.file || got.thumb; slideTimer = setTimeout(() => slides(index + 1), 3800); }, 260); }

  // The cut that is playing: its number and name, its place on the line, and what it was made from, wired into the film.
  function tick(index, force) { const part = s.parts[index]; if (!part || (index === s.part && !force)) return; s.part = index; const title = part.item.title;
    $('cutNum').textContent = cutLabel(title) || String(index + 1); $('cutName').textContent = cutName(title) || tr('unnamed'); $('cutOf').textContent = tr('cutOf', { at: index + 1, n: s.parts.length, s: Math.round(part.seconds) });
    const cut = $('cut'); cut.classList.remove('is-tick'); void cut.offsetWidth; cut.classList.add('is-tick');
    for (const seg of $('track').children) { const n = Number(seg.dataset.lcSeg); seg.classList.toggle('is-now', n === index); seg.classList.toggle('is-past', n < index); }
    $('made').innerHTML = `<div class="lc-made-head">${h(tr('madeFrom'))}</div>` + (part.made.length ? part.made.map((made, n) => { const got = from(made), pic = got.thumb || got.file;
      return `<button type="button" class="lc-ing is-${made.role}" style="--i:${n}" ${made.nodeId ? `data-lc-open="${h(made.nodeId)}"` : made.assetId ? `data-lc-asset="${h(made.assetId)}"` : 'disabled'}><span class="lc-ing-pic">${pic ? `<img src="${h(pic)}" alt="" draggable="false">` : ''}</span><span class="lc-ing-text"><small>${h(tr('role_' + made.role))}</small><strong>${h(plainName(made.title) || tr('unnamed'))}</strong></span></button>`; }).join('') : `<div class="lc-made-none">${h(tr('madeNone'))}</div>`);
    const glow = from(part.item).thumb; if (glow) $('glow').style.backgroundImage = `url("${glow}")`;
    root.ownerDocument.defaultView.requestAnimationFrame(wire); }

  // Thin lines from each thing to the film, as on the canvas.
  // On large screens the whole page is zoomed (1.25 / 1.5): bounding boxes come back multiplied by that zoom while
  // the lines, the playhead and the tip are placed in the page's own pixels, so every distance is divided by it.
  const zoomOf = el => { const w = el?.offsetWidth; return w ? (el.getBoundingClientRect().width / w) || 1 : 1; };
  function wire() { const svg = $('wires'), film = $('film'); if (!svg || !film) return; const pics = [...root.querySelectorAll('.lc-ing-pic')], base = root.getBoundingClientRect(), f = film.getBoundingClientRect(); if (!pics.length || root.classList.contains('is-narrow')) { svg.innerHTML = ''; return; }
    const z = zoomOf(root), x0 = (f.right - base.left) / z + 2, mid = (f.top - base.top + f.height / 2) / z, n = pics.length;
    svg.innerHTML = pics.map((pic, index) => { const r = pic.getBoundingClientRect(), x1 = (r.left - base.left) / z - 10, y1 = (r.top - base.top + r.height / 2) / z, y0 = mid + (index - (n - 1) / 2) * Math.min(46, f.height / z / (n + 1)), dx = (x1 - x0) * .5, length = Math.hypot(x1 - x0, y1 - y0) * 1.25;
      return `<path style="--len:${length.toFixed(0)}" d="M${x1.toFixed(1)},${y1.toFixed(1)} C${(x1 - dx).toFixed(1)},${y1.toFixed(1)} ${(x0 + dx).toFixed(1)},${y0.toFixed(1)} ${x0.toFixed(1)},${y0.toFixed(1)}"/><circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="3.2"/>`; }).join(''); }

  function playhead() { if (!root) return; frame = root.ownerDocument.defaultView.requestAnimationFrame(playhead); const video = $('video'), mark = $('play'); if (!video || !mark) return;
    if (!s.parts.length || !s.total || !s.one || s.layer) { mark.hidden = true; return; } let at = 0;
    if (s.mode === 'film') { if (!video.duration) { mark.hidden = true; return; } at = video.currentTime / video.duration * s.total; }
    else { const index = Number(video.dataset.part) || 0; at = (s.starts[index] || 0) + Math.min(video.currentTime || 0, s.parts[index]?.seconds || 0); }
    let index = s.starts.findLastIndex(start => start <= at + .01); if (index < 0) index = 0; tick(index);
    const seg = $('track').children[index]; if (seg) { const r = seg.getBoundingClientRect(), line = $('line').getBoundingClientRect(), within = Math.min(1, Math.max(0, (at - s.starts[index]) / s.parts[index].seconds)); mark.style.left = (r.left - line.left + r.width * within) / zoomOf($('line')) + 'px'; mark.hidden = false; }
    $('clock').textContent = `${clock(at)} / ${clock(s.mode === 'film' && video.duration ? video.duration : s.total)}`; }

  function seek(index) { const video = $('video'); if (!s.parts[index] || !video) return; if (s.mode === 'film') { if (!video.duration) return; video.currentTime = s.starts[index] / s.total * video.duration + .02; void video.play().catch(() => {}); } else if (s.mode === 'cuts') playPart(index); $('film').classList.remove('is-paused'); }
  function toggle() { const video = $('video'); if (!video || s.mode === 'stills' || !s.one) return; if (video.paused) { void video.play().catch(() => {}); $('film').classList.remove('is-paused'); } else { video.pause(); $('film').classList.add('is-paused'); } }
  function sound() { s.muted = !s.muted; const video = $('video'); if (video) video.muted = s.muted; const button = $('sound'); button.innerHTML = s.muted ? SOUND_OFF : SOUND_ON; button.setAttribute('aria-pressed', String(!s.muted)); }

  async function show(index, swap = true) { const list = s.canvases || []; if (!list.length) return; s.at = (index + list.length) % list.length; const one = cur(), mine = ++epoch; s.one = s.cache.get(one.id) || null; s.error = ''; s.state = 'used'; s.items = null;
    paintRoll(swap); paintStage(); const view = root.ownerDocument.defaultView; try { view.history.replaceState(view.history.state, '', '#assets/film?canvas=' + encodeURIComponent(one.id)); } catch { /* the address just does not follow */ }
    if (s.one) return;
    try { const found = await api(`/api/canvas/library/${encodeURIComponent(one.id)}?state=used`); s.cache.set(one.id, found); if (mine !== epoch || !root) return; s.one = found; }
    catch (error) { if (mine !== epoch || !root) return; s.error = error?.message || tr('failed'); }
    paintStage(); }

  // ---------- one step back: every canvas ----------
  function paintFar() { const box = $('farBody'); if (!box) return; const rows = sorted(), one = cur();
    const posters = rows.length ? rows.map((row, index) => { const pic = row.cover ? source(row.cover, row.id, '').thumb : '', kinds = row.kinds || {};
      const what = kinds.film ? `<em>${h(tr('poster_film'))}</em>` : kinds.cut ? h(tr('fact_cut', { n: kinds.cut })) : kinds.picture ? h(tr('fact_picture', { n: kinds.picture })) : h(tr('things', { n: row.used }));
      return `<button type="button" class="lc-poster${row === one ? ' is-current' : ''}" data-lc-canvas="${h(row.id)}" style="--i:${Math.min(index, 40)}"><span class="lc-poster-pic">${pic ? `<img src="${h(pic)}" alt="" loading="lazy" draggable="false">` : `<i class="lc-mark">${icon('director-board')}</i>`}</span><strong>${h(row.name || tr('untitled'))}</strong><small>${h(day(row.createdAt))}<i>·</i>${what}</small></button>`; }).join('') : `<p class="lc-quiet">${h(tr('none'))}</p>`;
    const others = SECTIONS.filter(([key]) => Number(s.sections?.[key]) > 0).map(([key, label]) => `<button type="button" data-lc-section="${h(key)}">${h(tr(label))} <b>${s.sections[key]}</b></button>`).join('');
    box.innerHTML = `<div class="lc-wall">${posters}</div>${others ? `<div class="lc-other"><span>${h(tr('other'))}</span>${others}</div>` : ''}`; }
  function paintOrders() { const box = $('orders'); if (box) box.innerHTML = Object.keys(ORDERS).map(key => `<button type="button" data-lc-order="${key}" aria-pressed="${key === s.order}">${h(tr('order_' + key))}</button>`).join(''); }

  // ---------- one step in: everything it made ----------
  const grouped = () => { const items = s.items || [], by = kind => items.filter(item => item.kind === kind); const cuts = by('cut').map((item, index) => ({ item, index, n: cutNumber(item.title) })).sort((a, b) => a.n - b.n || a.index - b.index).map(row => row.item);
    return { film: by('film'), cut: cuts, place: by('place'), prop: by('prop'), picture: by('picture'), sound: by('sound'), take: by('take') }; };
  const viewable = () => s.layer === 'section' ? (s.sectionItems || []).map(item => ({ assetId: item.id, media: item.mediaType || 'image', title: item.name || item.file || '', seconds: item.duration })) : (() => { const groups = grouped(); return KINDS.flatMap(kind => groups[kind]); })();
  // (A thing another film uses too says so, in the words the add window of the canvas says it with.)
  const alsoIn = item => item.alsoIn?.length ? t('directorCanvas.pickerAlsoIn', { names: item.alsoIn.map(one => one.name || tr('unnamed')).join(', ') }) : '';
  const brick = item => `<button type="button" class="lc-brick is-${h(item.kind || 'picture')}${item.media === 'video' ? ' is-video' : ''}" data-lc-open="${h(keyOf(item))}"${alsoIn(item) ? ` title="${h(alsoIn(item))}"` : ''}>${still(item)}${item.media === 'video' && item.seconds ? `<em>${h(clock(item.seconds))}</em>` : ''}${item.title ? `<span>${caption(item)}</span>` : ''}</button>`;
  function paintAll() { const box = $('allBody'), one = cur(); if (!box || !one) return;
    $('allTitle').textContent = one.name || tr('untitled');
    $('states').innerHTML = ['used', 'discarded'].map(state => `<button type="button" data-lc-state="${state}" aria-pressed="${s.state === state}">${h(tr(state))} <b>${one[state]}</b></button>`).join('');
    if (s.error) { box.innerHTML = `<p class="lc-quiet">${h(s.error)}</p>`; return; } if (!s.items) { box.innerHTML = `<p class="lc-quiet">${h(tr('loading'))}</p>`; return; } if (!s.items.length) { box.innerHTML = `<p class="lc-quiet">${h(tr('none'))}</p>`; return; }
    const groups = grouped(); box.innerHTML = KINDS.filter(kind => groups[kind].length).map((kind, index) => `<section class="lc-kind" style="--i:${index}"><h3>${h(tr('kind_' + kind))} <b>${groups[kind].length}</b></h3><div class="lc-bricks is-${kind}">${groups[kind].map(brick).join('')}</div></section>`).join(''); }
  async function loadAll() { const one = cur(); if (!one) return; const mine = ++epoch; s.error = '';
    if (s.state === 'used' && s.one) { s.items = s.one.items || []; paintAll(); return; } s.items = null; paintAll();
    try { const found = await api(`/api/canvas/library/${encodeURIComponent(one.id)}?state=${s.state}`); if (mine !== epoch || !root) return; s.items = found.items || []; } catch (error) { if (mine !== epoch || !root) return; s.error = error?.message || tr('failed'); s.items = []; }
    paintAll(); }
  function paintSection() { const box = $('sectionBody'); if (!box) return; $('sectionTitle').textContent = tr(SECTIONS.find(([key]) => key === s.section)?.[1] || 'other');
    if (s.error) { box.innerHTML = `<p class="lc-quiet">${h(s.error)}</p>`; return; } if (!s.sectionItems) { box.innerHTML = `<p class="lc-quiet">${h(tr('loading'))}</p>`; return; }
    box.innerHTML = `<div class="lc-bricks">${viewable().map(brick).join('')}</div>${s.sectionItems.length < s.sectionTotal ? `<p class="lc-more"><button type="button" data-lc-more>${h(tr('more'))} · ${s.sectionItems.length} / ${s.sectionTotal}</button></p>` : ''}`; }
  async function loadSection(more = false) { const mine = ++epoch; s.error = ''; if (!more) { s.sectionItems = null; s.sectionTotal = 0; paintSection(); }
    try { const found = await api('/api/gallery/images?' + new URLSearchParams({ mediaType: 'all', origin: s.section, sort: 'recent', offset: String(more ? s.sectionItems.length : 0), limit: String(PAGE) })); if (mine !== epoch || !root) return; s.sectionItems = more ? [...s.sectionItems, ...(found.items || [])] : found.items || []; s.sectionTotal = found.total || 0; }
    catch (error) { if (mine !== epoch || !root) return; s.error = error?.message || tr('failed'); if (!more) s.sectionItems = []; }
    paintSection(); }

  function layer(name) { s.layer = name; for (const key of ['far', 'all', 'section']) { const box = $(key + 'Layer'); box.classList.toggle('is-open', key === name); if (key === name) box.removeAttribute('aria-hidden'); else box.setAttribute('aria-hidden', 'true'); }
    root.classList.toggle('is-under', !!name); if (!name) { const held = root.ownerDocument.activeElement; if (held && root.contains(held)) held.blur(); } const video = $('video'); if (name) video?.pause(); else if (video && s.one && s.mode !== 'stills' && !$('film').classList.contains('is-paused')) void video.play().catch(() => {});
    if (name === 'far') { paintOrders(); paintFar(); $('search')?.focus?.({ preventScroll: true }); } if (name === 'all') { s.state = 'used'; void loadAll(); } if (name === 'section') void loadSection(); }

  // ---------- one thing, large ----------
  function paintView() { const box = $('view'); if (!box) return; const list = s.viewList || [], at = s.view ? list.findIndex(item => keyOf(item) === s.view) : -1;
    if (at < 0) { box.classList.remove('is-open'); box.setAttribute('aria-hidden', 'true'); box.innerHTML = ''; return; }
    const item = list[at], got = from(item), media = item.media === 'video' ? `<video src="${h(got.file)}" controls autoplay loop playsinline></video>` : item.media === 'audio' ? `<div class="lc-view-sound">${icon('music')}<audio src="${h(got.file)}" controls autoplay></audio></div>` : `<img src="${h(got.file || got.thumb || '')}" alt="">`;
    const where = item.assetId ? `<a href="#assets/${item.media === 'video' ? 'videos' : item.media === 'audio' ? 'music' : 'images'}?asset=${encodeURIComponent(item.assetId)}">${h(tr('openAsset'))}</a>` : '', kind = item.role ? tr('role_' + item.role) : item.kind ? tr('kind_' + item.kind) : '';
    box.innerHTML = `<div class="lc-view-top"><div><strong>${caption(item)}</strong><span>${h([kind, list.length > 1 ? `${at + 1} / ${list.length}` : '', alsoIn(item)].filter(Boolean).join(' · '))}</span></div>${where}<button type="button" data-lc-close>${h(tr('close'))} ${icon('x')}</button></div>
      <div class="lc-view-stage"><button type="button" class="lc-view-nav" data-lc-step="-1" aria-label="${h(tr('previous'))}"${list.length > 1 ? '' : ' hidden'}>${LEFT}</button><div class="lc-view-media">${media}</div><button type="button" class="lc-view-nav" data-lc-step="1" aria-label="${h(tr('next'))}"${list.length > 1 ? '' : ' hidden'}>${RIGHT}</button></div>`;
    box.classList.add('is-open'); box.removeAttribute('aria-hidden'); $('video')?.pause(); }
  function openView(key, list) { s.viewList = list; s.view = key; paintView(); }
  function closeView() { s.view = null; paintView(); const video = $('video'); if (!s.layer && video && s.one && s.mode !== 'stills' && !$('film').classList.contains('is-paused')) void video.play().catch(() => {}); }
  function step(by) { const list = s.viewList || []; if (list.length < 2) return; const at = list.findIndex(item => keyOf(item) === s.view); s.view = keyOf(list[(at + by + list.length) % list.length]); paintView(); }

  async function start() { try { const [canvases, origins] = await Promise.all([api('/api/canvas/library'), api('/api/gallery/origins?mediaType=all').catch(() => null)]); if (!root) return;
      s.canvases = (canvases.canvases || []).sort(ORDERS[s.order] || ORDERS.created); s.sections = origins?.sections || {};
      if (!s.canvases.length) { root.classList.add('is-empty'); $('tag').textContent = tr('noCanvases'); return; }
      const asked = new URLSearchParams((root.ownerDocument.defaultView.location.hash.split('?')[1]) || '').get('canvas'), at = s.canvases.findIndex(one => one.id === asked); void show(at < 0 ? 0 : at, false); }
    catch (error) { if (!root) return; s.canvases = []; root.classList.add('is-empty'); $('tag').textContent = error?.message || tr('failed'); } }

  function mount(target) { unmount(); root = target; const view = target.ownerDocument.defaultView; events = new view.AbortController(); const signal = events.signal; s = fresh();
    target.innerHTML = `<section class="library-canvas is-waiting">
      <div class="lc-glow" data-lc="glow"></div><div class="lc-veil"></div>
      <header class="lc-top">${renderLibraryTitle({ name: tr('crumb'), className: 'lc-crumb', attributes: 'data-lc-layer="far"', count: '', countAttributes: 'data-lc="crumbN"' })}<span class="lc-grow"></span><button type="button" class="lc-word" data-lc="far" data-lc-layer="far"></button><button type="button" class="lc-word" data-lc="all" data-lc-layer="all"></button><a class="lc-go" data-lc="open" href="#director/film">${ARROW}${h(tr('open'))}</a></header>
      <div class="lc-roll" data-lc="roll"><button type="button" class="lc-near" data-lc="prev" data-lc-turn="-1"></button><h1 data-lc="title"></h1><p class="lc-facts" data-lc="facts"></p><button type="button" class="lc-near" data-lc="next" data-lc-turn="1"></button></div>
      <div class="lc-cut" data-lc="cut" hidden><div class="lc-cut-num" data-lc="cutNum"></div><div class="lc-cut-name" data-lc="cutName"></div><div class="lc-cut-of" data-lc="cutOf"></div></div>
      <svg class="lc-wires" data-lc="wires" aria-hidden="true"></svg>
      <div class="lc-film" data-lc="film"><span class="lc-tag" data-lc="tag">${h(tr('loading'))}</span><button type="button" class="lc-sound" data-lc="sound" aria-label="${h(tr('sound'))}" aria-pressed="false">${SOUND_OFF}</button><img class="lc-fade" data-lc="poster" alt="" draggable="false"><video class="lc-fade" data-lc="video" muted playsinline></video><span class="lc-big" aria-hidden="true"><i>${PLAY}</i></span></div>
      <div class="lc-made" data-lc="made"></div>
      <div class="lc-line" data-lc="line" hidden><div class="lc-line-head" data-lc="lineHead"></div><div class="lc-clock" data-lc="clock"></div><div class="lc-track" data-lc="track"></div><div class="lc-play" data-lc="play" hidden></div><div class="lc-tip" data-lc="tip"></div></div>
      <footer class="lc-foot"><span>${h(tr('hint_canvas'))}</span><span>${h(tr('hint_cut'))}</span><span>${h(tr('hint_pause'))}</span><span class="lc-grow"></span><button type="button" data-lc="takes" data-lc-layer="all" data-lc-takes></button></footer>
      <div class="lc-layer" data-lc="farLayer" aria-hidden="true"><div class="lc-layer-top"><h2>${h(tr('title'))}</h2><label class="lc-find">${icon('search')}<input type="search" data-lc="search" placeholder="${h(tr('search'))}" aria-label="${h(tr('search'))}"></label><div class="lc-words" data-lc="orders"></div><span class="lc-grow"></span><button type="button" class="lc-word" data-lc-back>${h(tr('back'))} ${icon('x')}</button></div><p class="lc-layer-say">${h(tr('farSay'))}</p><div data-lc="farBody"></div></div>
      <div class="lc-layer" data-lc="allLayer" aria-hidden="true"><div class="lc-layer-top"><h2 data-lc="allTitle"></h2><div class="lc-words" data-lc="states"></div><span class="lc-grow"></span><button type="button" class="lc-word" data-lc-back>${h(tr('back'))} ${icon('x')}</button></div><div data-lc="allBody"></div></div>
      <div class="lc-layer" data-lc="sectionLayer" aria-hidden="true"><div class="lc-layer-top"><h2 data-lc="sectionTitle"></h2><span class="lc-grow"></span><button type="button" class="lc-word" data-lc-layer="far">${h(tr('toCanvases'))}</button><button type="button" class="lc-word" data-lc-back>${h(tr('back'))} ${icon('x')}</button></div><div data-lc="sectionBody"></div></div>
      <div class="lc-view" data-lc="view" aria-hidden="true"></div></section>`;
    root = target.querySelector('.library-canvas');
    const video = $('video');
    video.addEventListener('playing', () => { video.classList.add('is-on'); }, { signal });
    video.addEventListener('ended', () => { if (s.mode === 'cuts' && s.parts.length) playPart((Number(video.dataset.part) + 1) % s.parts.length); }, { signal });
    root.addEventListener('click', event => { const on = selector => event.target.closest(selector);
      const turn = on('[data-lc-turn]'), seg = on('[data-lc-seg]'), layerButton = on('[data-lc-layer]'), canvas = on('[data-lc-canvas]'), order = on('[data-lc-order]'), section = on('[data-lc-section]'), state = on('[data-lc-state]'), open = on('[data-lc-open]'), asset = on('[data-lc-asset]'), move = on('[data-lc-step]');
      if (move) return step(Number(move.dataset.lcStep) || 1);
      if (on('[data-lc-close]') || event.target.matches('.lc-view-stage, .lc-view')) return closeView();
      if (on('.lc-view')) return;
      if (on('[data-lc-back]')) return layer('');
      if (turn) return void show(s.at + Number(turn.dataset.lcTurn));
      if (seg) return seek(Number(seg.dataset.lcSeg));
      if (on('[data-lc="sound"]')) return sound();
      if (layerButton) { layer(layerButton.dataset.lcLayer); if ('lcTakes' in layerButton.dataset) { s.state = 'discarded'; void loadAll(); } return; }
      if (canvas) { const at = s.canvases.findIndex(one => one.id === canvas.dataset.lcCanvas); layer(''); return void show(at); }
      if (order) { s.order = ORDERS[order.dataset.lcOrder] ? order.dataset.lcOrder : 'created'; try { globalThis.localStorage?.setItem(ORDER_KEY, s.order); } catch { /* the choice just is not kept */ } const one = cur(); s.canvases.sort(ORDERS[s.order]); s.at = Math.max(0, s.canvases.indexOf(one)); paintOrders(); paintFar(); return paintRoll(false); }
      if (section) { s.section = section.dataset.lcSection; return layer('section'); }
      if (state) { const next = state.dataset.lcState === 'discarded' ? 'discarded' : 'used'; if (next === s.state) return; s.state = next; return void loadAll(); }
      if (on('[data-lc-more]')) return void loadSection(true);
      if (asset) return openView(asset.dataset.lcAsset, [{ assetId: asset.dataset.lcAsset, media: 'image', role: 'person', title: asset.querySelector('strong')?.textContent || '' }]);
      if (open) { if (s.layer) return openView(open.dataset.lcOpen, viewable()); const part = s.parts[s.part]; return openView(open.dataset.lcOpen, (part?.made || []).filter(item => item.nodeId)); }
      if (on('[data-lc="film"]')) return toggle(); }, { signal });
    // A picture that cannot be read gives way to the mark of a canvas (a poster) or is left out.
    root.addEventListener('error', event => { const img = event.target; if (img?.tagName !== 'IMG' || img.dataset.lc) return; const poster = img.closest('.lc-poster-pic'); if (img.closest('.lc-mark')) return; if (poster) poster.innerHTML = `<i class="lc-mark">${icon('director-board')}</i>`; else img.remove(); }, { signal, capture: true });
    root.addEventListener('input', event => { if (event.target.matches('[data-lc="search"]')) { s.q = event.target.value.slice(0, 120); paintFar(); } }, { signal });
    root.addEventListener('pointermove', event => { const seg = event.target.closest?.('[data-lc-seg]'), tip = $('tip'); if (!tip) return; if (!seg) { tip.classList.remove('is-on'); return; } const part = s.parts[Number(seg.dataset.lcSeg)], r = seg.getBoundingClientRect(), line = $('line').getBoundingClientRect(); tip.textContent = part?.item.title || ''; tip.style.left = (r.left - line.left + r.width / 2) / zoomOf($('line')) + 'px'; tip.classList.add('is-on'); }, { signal });
    // The wheel turns to the next canvas (one per turn of the wheel), only on the stage itself.
    root.addEventListener('wheel', event => { if (s.layer || s.view || Math.abs(event.deltaY) < 8) return; event.preventDefault(); const now = view.performance.now(); if (now - wheelAt < 520) return; wheelAt = now; void show(s.at + (event.deltaY > 0 ? 1 : -1)); }, { signal, passive: false });
    target.ownerDocument.addEventListener('keydown', event => { if (!root || event.target.matches?.('input, textarea, select') && event.key !== 'Escape') return;
      if (s.view) { if (event.key === 'Escape') closeView(); else if (event.key === 'ArrowRight') step(1); else if (event.key === 'ArrowLeft') step(-1); return; }
      if (s.layer) { if (event.key === 'Escape') layer(s.layer === 'section' ? 'far' : ''); return; }
      if (event.key === 'ArrowDown') { event.preventDefault(); void show(s.at + 1); } else if (event.key === 'ArrowUp') { event.preventDefault(); void show(s.at - 1); }
      else if (event.key === 'ArrowRight') seek(Math.min(s.part + 1, s.parts.length - 1)); else if (event.key === 'ArrowLeft') seek(Math.max(s.part - 1, 0));
      else if (event.key === ' ') { event.preventDefault(); toggle(); } else if (event.key === 'm' || event.key === 'M') sound(); }, { signal });
    view.addEventListener('resize', () => { size(); wire(); }, { signal });
    $('film').addEventListener('transitionend', wire, { signal });
    size(); frame = view.requestAnimationFrame(playhead); void start(); }
  function unmount() { events?.abort(); events = null; epoch++; clearTimeout(slideTimer); const host = root?.parentElement; if (root) { root.ownerDocument.defaultView.cancelAnimationFrame(frame); root.querySelector('video')?.pause(); } if (host) host.innerHTML = ''; root = null; }
  return { mount, unmount };
}
