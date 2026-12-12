// Library › Videos as one film. Every video is a frame on a single film that bends away to both sides around a wide drum;
// the frame in the middle faces you and plays. The line below is the whole library, newest on the left; the far view shows
// every video small. A video opens large with what can be done with it. Folders, choosing what to show, choosing several
// and the details are all here; the earlier three-column screen is no longer used for videos.
import { getLocale } from './i18n.js';
import { createAssetDelete } from './asset-delete.js';
import { bindHoldDelete, createHeldDeletes } from './hold-delete.js';
import { createAssetMove } from './asset-move.js';
import { createAssetRecordRemoval } from './asset-record-remove.js';
import { relatedModelTarget } from './related-assets.js';
import { createReelFolders } from './library-reel-folders.js';
import { createGalleryModelSearch, hasLookupIdentity } from './gallery-model-search.js';
import { createReelPick, pickAll, pickQuery, pickLabel, pickNarrow } from './library-reel-pick.js';
import { pageZoom } from './ui-geometry.js';

const L = (ko, en) => getLocale() === 'ko' ? ko : en;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PAGE = 60, FH = 430, GAP = 10, LEAD = 190, BY = 452, PAD = 26, R = 1500, EDGE = 1.5, STEP = 32;
const len = s => { s = Math.round(s || 0); return s >= 60 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : '0:' + String(s).padStart(2, '0'); };
const ratio = v => clamp((v.width || 9) / (v.height || 16), .5, 1.9);
const dayKey = v => { const d = new Date(v.modified || 0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function dayName(key) {
  const [y, m, d] = key.split('-').map(Number), now = new Date(), n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 864e5);
  if (n === 0) return L('오늘', 'Today'); if (n === 1) return L('어제', 'Yesterday');
  const ko = getLocale() === 'ko', text = ko ? `${m}월 ${d}일` : new Date(y, m - 1, d).toLocaleDateString('en', { month: 'short', day: 'numeric' });
  return y === now.getFullYear() ? text : ko ? `${y}년 ${text}` : `${text}, ${y}`;
}
const monthName = key => { const [y, m] = key.split('-').map(Number); return y + '. ' + String(m).padStart(2, '0'); };
const tail = path => String(path || '').split(/[\\/]/).filter(Boolean).slice(-1)[0] || '';

// One day is one stretch of the film; it starts with a blank frame that carries the date.
function days(items) {
  const map = new Map(); for (const v of items) { const key = dayKey(v); if (!map.has(key)) map.set(key, []); map.get(key).push(v); }
  return [...map].map(([key, list]) => ({ key, month: key.slice(0, 7), name: dayName(key), list }));
}

let remembered = null;

export function createLibraryReel({ escapeHtml: esc, toast = () => {}, door = {}, openEdit, openMotion, sendVideo, openWorkflow, openSettings, openModel, openPrompt, onDetailChange = () => {} }) {
  let root = null, off = null, token = 0, watch = null;
  let all = [], shown = [], total = 0, groups = [], cells = [], frames = [], vis = [], els = [], where = new Map(), cur = -1, q = '', found = null;
  let pos = 0, target = 0, vel = 0, raf = 0, idle = 0, drag = null, drawn = '', lift = 0, liftGoal = 0, restAt = 0, restTimer = 0, lastWheel = 0, wheelFrom = -1, wheelDir = 0, noteTimer = 0, playTimer = 0, farOn = false, farTimer = 0, findTimer = 0, big = null, loadingMore = false;
  let $stage, $film, $ribbon, $frames, $glow, $cap, $all, $segs, $months, $now, $tip, $far, $farIn, $float, $big, $find, $count, $empty;

  async function ask(path, method = 'GET', body) {
    const response = await fetch(path, { method, cache: 'no-store', headers: method === 'GET' ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), read = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(read.error?.message || read.error || String(response.status)); return read;
  }
  const page = (offset, query = '') => ask('/api/gallery/images?' + new URLSearchParams({ mediaType: 'video', limit: PAGE, offset, ...pickQuery(pick), ...(query ? { q: query } : {}) }));
  const fileOps = { escapeHtml: esc, toast, onApplied: () => { closeBig(); if (choosing) setChoosing(false); reload(); } }, assetDelete = createAssetDelete(fileOps), assetMove = createAssetMove(fileOps), recordRemoval = createAssetRecordRemoval({ request: ask, ...fileOps });
  // A video whose file is already gone (deleted with its record kept, or removed outside AWIW) keeps only its library record: the record is what can be removed.
  const goneRecord = v => ({ id: v.id, file: v.file, name: v.name || v.file, path: v.relativePath || v.path || v.folder || '', availability: 'missing' });
  let bigCollections = [], bigEdit = false, bigBusy = false;
  const modelSearch = createGalleryModelSearch({ request: ask, getDetail: () => big?.detail, openModel, onLinked: detail => { if (big && detail?.id === big.v.id) { big.detail = detail; drawBig(true); toast(L('모델을 이었어요', 'Model linked'), { kind: 'success' }); } } });
  let pick = pickAll(), choosing = false, lastChosen = -1, selMenu = '', selCollections = null, selBusy = false, $sel = null; const chosen = new Set();
  // What the film shows was chosen anew: it is laid again from the start, and a search in progress is run again.
  const picker = createReelPick({ ask, escapeHtml: esc, toast, onPick: next => { pick = next; closeLayer(); title(); root.classList.add('is-loading'); root.classList.remove('is-empty'); stopPlay(); const mine = ++token; all = []; load(mine).then(() => { if (q && mine === token) find(q); }).catch(error => toast(error.message, { kind: 'error' })); } });
  const title = () => { const el = root?.querySelector('[data-lr-picked]'); if (el) { const text = pickLabel(pick); el.textContent = text ? ' › ' + text : ''; root.classList.toggle('is-picked', !!text); } };
  const layerOpen = () => folders.isOpen() || picker.isOpen();
  const closeLayer = () => { root?.classList.remove('is-folders'); if (frames.length) render(); };
  const openPick = () => { if (big) closeBig(); if (farOn) setFar(false); stopPlay(); root.classList.add('is-folders'); picker.open(root.querySelector('.lr-pick'), pick); };
  const folders = createReelFolders({ ask, escapeHtml: esc, toast, onChanged: () => reload() });
  const openFolders = () => { if (big) closeBig(); if (farOn) setFar(false); stopPlay(); root.classList.add('is-folders'); folders.open(root.querySelector('.lr-folders')); };
  const closeFolders = () => { if (!folders.close()) return false; closeLayer(); return true; };
  const current = () => frames[cur]?.v || null;
  const k = () => clamp((root?.clientHeight || 1080) / 1080, .55, 1.7);
  const mid = c => c.x + c.w / 2, notes = new Map();
  // How much the frame in the middle grows when the film rests.
  const grow = () => (root?.clientHeight || 1080) >= 900 ? 1.3 : 1.15;
  const count = n => L(n.toLocaleString() + '개', n.toLocaleString() + (n === 1 ? ' video' : ' videos'));
  const meta = v => [len(v.duration), (v.width || '?') + '×' + (v.height || '?'), v.hasAudio ? L('소리 있음', 'with sound') : L('소리 없음', 'silent'), [v.sourceName, ...String(v.folder || '').split(/[\\/]/).filter(Boolean).slice(-2)].filter(Boolean).slice(-2).join(' › ')].filter(Boolean).join(' · ');

  // ── the film ──
  function build(items, keepId) {
    shown = items; groups = days(items); cells = []; frames = []; where = new Map(); let x = 0;
    for (const g of groups) { g.from = frames.length; cells.push({ lead: g, x, w: LEAD }); x += LEAD + GAP; for (const v of g.list) { const w = Math.round(FH * ratio(v)), c = { v, g, x, w, n: frames.length }; cells.push(c); frames.push(c); where.set(v.id, c.n); x += w + GAP; } }
    const keep = where.get(keepId), first = frames[keep === undefined ? 0 : keep]; cur = -1; drawn = ''; vel = 0; pos = target = first ? mid(first) : 0;
    const sum = frames.length || 1; $segs.innerHTML = groups.map(g => `<i style="left:${(g.from / sum * 100).toFixed(3)}%;width:${(g.list.length / sum * 100).toFixed(3)}%"></i>`).join('');
    let last = -1, month = ''; $months.innerHTML = groups.map(g => { if (g.month === month) return ''; month = g.month; const p = g.from / sum; if (last >= 0 && p - last < .09) return ''; last = p; return `<span style="left:${(p * 100).toFixed(2)}%">${monthName(month)}</span>`; }).join('');
    $farIn.innerHTML = ''; if (choosing) { const keep = new Set(items.map(v => v.id)); for (const id of [...chosen]) if (!keep.has(id)) chosen.delete(id); drawSel(); } root.classList.toggle('is-empty', !groups.length);
    $empty.innerHTML = groups.length ? '' : q ? `<h3>${L('찾는 영상이 없어요', 'Nothing matches')}</h3><p>${L('다른 말로 찾아 보세요. 프롬프트가 남아 있지 않은 영상은 파일 이름으로만 찾을 수 있어요.', 'Try other words. Videos without a saved prompt can only be found by file name.')}</p>` : pickNarrow(pick) ? `<h3>${L('여기에 맞는 영상이 없어요', 'Nothing here')}</h3><p>${esc(pickLabel(pick))}</p><button type="button" class="lr-link" data-lr-act="pick-all">${L('전체 영상 보기', 'Show all videos')}</button>` : `<h3>${L('아직 영상이 없어요', 'No videos yet')}</h3><p>${L('영상을 만들거나, 위의 폴더에서 영상이 든 폴더를 추가하면 여기에 줄지어 놓여요.', 'Make a video, or add a folder of videos under Folders above, and they will line up here.')}</p>`;
    layout();
  }
  // The film is one unbroken ribbon of narrow slices around the drum. It turns by one perforation and snaps back, so it seems to run on.
  function layout() {
    if (!root) return; const s = k(), w = root.clientWidth / s;
    $stage.style.transform = `scale(${s})`; $stage.style.width = w + 'px'; $film.style.perspectiveOrigin = `${w / 2}px ${BY}px`; $glow.style.left = w / 2 + 'px';
    if (!$ribbon.childElementCount) { let html = ''; for (let d = -Math.ceil(R * EDGE / STEP) * STEP; d <= R * EDGE + STEP; d += STEP) { const th = d / R; html += `<i style="transform:rotateY(${th.toFixed(5)}rad) translate3d(-17px,0,${R}px);--dim:${Math.max(.2, Math.cos(th) ** 1.6).toFixed(3)}"></i>`; } $ribbon.innerHTML = html; }
    $cap.style.top = Math.round((BY + FH / 2 * grow() + 28) * s) + 'px'; drawn = ''; render(); fit();
  }
  function nearest(p) { let lo = 0, hi = frames.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (frames[m].x + frames[m].w < p) lo = m + 1; else hi = m; } const a = frames[lo], b = frames[Math.max(0, lo - 1)]; return Math.abs(mid(a) - p) <= Math.abs(mid(b) - p) ? a : b; }
  function render() {
    if (!root) return; if (!frames.length) { $frames.innerHTML = ''; $cap.innerHTML = ''; $cap.classList.remove('is-on'); $glow.style.backgroundImage = ''; stopPlay(); return; }
    const w = root.clientWidth / k(), reach = R * EDGE + 300; vis = cells.filter(c => c.x + c.w > pos - reach && c.x < pos + reach); const key = vis.length ? vis[0].x + ':' + vis.at(-1).x : '';
    if (key !== drawn) {
      drawn = key; cur = -1;
      $frames.innerHTML = vis.map(c => c.lead ? `<div class="lr-cell is-lead" data-lr-day="${c.lead.from}" style="width:${c.w + GAP}px"><div class="lr-lead"><b>${esc(c.lead.name)}</b><span>${count(c.lead.list.length)}</span></div></div>`
        : `<div class="lr-cell" data-lr-n="${c.n}" style="width:${c.w + GAP}px"><div class="lr-fr${c.v.availability && c.v.availability !== 'available' ? ' is-gone' : ''}${c.v.heldGone ? ' is-held' : ''}" style="width:${c.w}px"><img draggable="false" decoding="async" src="${esc(c.v.thumbnailUrl || '')}" alt=""><span class="lr-len">${len(c.v.duration)}</span>${c.v.favorite ? '<span class="lr-heart">♥</span>' : ''}</div></div>`).join('');
      els = [...$frames.children];
    }
    // Every frame stays a flat rectangle and turns with the film, so perspective does the shrinking.
    // When the film rests, the frame in the middle comes forward and grows, and its neighbours make room.
    const near = nearest(pos), S = grow(), push = lift * near.w * (S - 1) / 2;
    vis.forEach((c, i) => {
      const me = c === near, th = (mid(c) - pos + (me ? 0 : Math.sign(mid(c) - mid(near)) * push)) / R, el = els[i], out = Math.abs(th) > EDGE; el.style.visibility = out ? 'hidden' : ''; if (out) return;
      const sc = me ? 1 + lift * (S - 1) : 1;
      el.style.transform = `translate3d(${(w / 2).toFixed(1)}px,${BY}px,${-R}px) rotateY(${th.toFixed(4)}rad) translate3d(${(-(c.w + GAP) / 2 * sc).toFixed(1)}px,0,${(R + 1 + (me ? lift * 40 : 0)).toFixed(1)}px)${sc > 1.001 ? ` scale(${sc.toFixed(4)})` : ''}`; el.style.setProperty('--dim', Math.max(.22, Math.cos(th) ** 1.6).toFixed(3));
    });
    $ribbon.style.transform = `translate3d(${(w / 2).toFixed(1)}px,${BY}px,${-R}px) rotateY(${(-(((pos % STEP) + STEP) % STEP) / R).toFixed(5)}rad)`;
    const c = near, settled = Math.abs(pos - target) < 1.5 && !drag;
    // Resting means staying put for a moment: a frame passing through the middle is not at rest.
    if (!settled) { restAt = 0; clearTimeout(restTimer); } else if (!restAt) { restAt = performance.now(); clearTimeout(restTimer); restTimer = setTimeout(() => { if (root) render(); }, 440); }
    liftGoal = settled && restAt && performance.now() - restAt >= 420 && !big && !farOn && !layerOpen() ? 1 : 0; if (lift !== liftGoal) go();
    $now.style.left = ((c.n + .5) / frames.length * 100).toFixed(3) + '%';
    if (c.n !== cur) { cur = c.n; els.forEach(el => el.classList.toggle('is-on', Number(el.dataset.lrN) === cur)); $glow.style.backgroundImage = c.v.thumbnailUrl ? `url("${c.v.thumbnailUrl}")` : ''; caption(); stopPlay(); }
    $cap.classList.toggle('is-on', settled); if (settled && !$frames.querySelector('.is-on video')) play();
  }
  function caption() {
    const v = current(), c = frames[cur]; if (!v) return;
    $cap.innerHTML = `<small>${esc(c.g.name)} · ${(cur + 1).toLocaleString()} / ${frames.length.toLocaleString()}</small><div class="lr-cap-text"><h2>${esc(v.name || v.file || '')}</h2><p>${esc(meta(v))}</p></div><div class="lr-cap-more"></div><div class="lr-acts"><button type="button" class="is-main" data-lr-act="big">${L('크게 보기', 'Open')}</button>${v.availability === 'missing' ? `<span class="lr-cap-gone">${L('파일 없음 · 기록만 남음', 'File gone · record only')}</span>` : `${openEdit ? `<button type="button" data-lr-act="edit">${L('편집으로', 'Edit')}</button>` : ''}${sendVideo ? `<button type="button" data-lr-act="send">${L('이어서 만들기', 'Continue in Create')}</button>` : ''}`}<button type="button" class="is-quiet${v.favorite ? ' is-loved' : ''}" data-lr-act="love" aria-label="${L('즐겨찾기', 'Favourite')}">${v.favorite ? '♥' : '♡'}</button></div>`;
    fit(); note(v);
  }
  // What the resting video was made with, under its name: read once the film has rested for a moment.
  // The text under the frame gives way to the library line: first the prompt goes to one line and the models go, then both go.
  function fit() {
    if (!$cap || !$all) return; $cap.classList.remove('is-tight', 'is-tighter');
    const over = () => $cap.getBoundingClientRect().bottom > $all.getBoundingClientRect().top + 4;
    if (over()) { $cap.classList.add('is-tight'); if (over()) $cap.classList.add('is-tighter'); }
  }
  function note(v) {
    const show = n => { const more = $cap?.querySelector('.lr-cap-more'); if (!more || current() !== v) return; more.innerHTML = (n.prompt ? `<p class="lr-cap-prompt">${esc(n.prompt)}</p>` : '') + (n.models.length ? `<p class="lr-cap-models">${L('쓴 모델', 'Made with')} · ${esc(n.models.slice(0, 3).map(m => m.name).join(', '))}${n.models.length > 3 ? ' +' + (n.models.length - 3) : ''}</p>` : ''); fit(); };
    clearTimeout(noteTimer); if (notes.has(v.id)) return show(notes.get(v.id));
    noteTimer = setTimeout(async () => {
      try {
        const d = await ask('/api/gallery/images/' + encodeURIComponent(v.id));
        const n = { prompt: (d?.metadata?.positive || d?.videoGeneration?.settings?.prompt || '').trim(), models: (d?.relations || []).map(r => ({ r, t: relatedModelTarget(r) })).map(({ r, t: to }) => ({ id: to.local?.id || '', name: to.local?.name || r.reference?.name?.split(/[\\/]/).pop()?.replace(/\.\w+$/, '') || '' })).filter(m => m.name) };
        notes.set(v.id, n); if (root) show(n);
      } catch { /* the name and length are enough */ }
    }, 500);
  }
  function stopPlay() { clearTimeout(playTimer); root?.querySelectorAll('.lr-fr video').forEach(x => x.remove()); }
  function play() {
    clearTimeout(playTimer); if (farOn || big || !frames.length) return;
    playTimer = setTimeout(() => {
      const f = $frames?.querySelector('.lr-cell.is-on .lr-fr'), v = current(); if (!f || !v?.videoUrl || f.classList.contains('is-gone') || f.querySelector('video')) return;
      const video = document.createElement('video'); video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto'; video.src = v.videoUrl;
      video.oncanplay = () => { video.classList.add('is-ready'); }; f.append(video); video.play().catch(() => {});
    }, 300);
  }
  const lim = p => frames.length ? clamp(p, mid(frames[0]), mid(frames.at(-1))) : 0;
  function tick() {
    raf = 0; if (!root) return;
    if (!drag || drag.all) { if (Math.abs(vel) > .3) { target = lim(target + vel); vel *= .94; if (Math.abs(vel) <= .3) snap(); } const gap = target - pos; pos += Math.abs(gap) < .4 ? gap : gap * (drag ? .3 : .16); }
    lift += (liftGoal - lift) * (liftGoal < lift ? .45 : .2); if (Math.abs(liftGoal - lift) < .004) lift = liftGoal;
    render(); if (pos !== target || Math.abs(vel) > .3 || lift !== liftGoal) raf = requestAnimationFrame(tick);
  }
  const go = () => { if (!raf) raf = requestAnimationFrame(tick); };
  const center = n => { const c = frames[clamp(n, 0, frames.length - 1)]; if (!c) return; vel = 0; target = mid(c); go(); };
  const snap = () => { if (frames.length) center(nearest(target).n); };
  // Put a frame in the middle at once, without the film running there.
  const seat = n => { const c = frames[n]; if (!c) return; vel = 0; pos = target = mid(c); render(); };
  const dayStep = n => { const c = frames[nearest(target).n]; if (!c) return; const i = groups.indexOf(c.g), g = groups[clamp(i + n, 0, groups.length - 1)]; center(n < 0 && c.n > c.g.from ? c.g.from : g.from); };
  const allAt = x => { const r = $all.getBoundingClientRect(); return clamp(Math.floor((x - r.left) / r.width * frames.length), 0, frames.length - 1); };
  function tipAt(x) { const c = frames[allAt(x)], r = $all.getBoundingClientRect(); if (!c) return; $tip.innerHTML = `<b>${esc(c.g.name)}</b>${monthName(c.g.month)} · ${count(c.g.list.length)}`; const z = pageZoom(); $tip.style.left = clamp((x - r.left) / z, 60, r.width / z - 60) + 'px'; $tip.classList.add('is-on'); }

  // ── far view ──
  function setFar(on) {
    if (!groups.length && on) return; farOn = on; $far.classList.toggle('is-on', on); root.querySelector('[data-lr-act="far"]').textContent = on ? L('가까이 보기', 'Near view') : L('멀리 보기', 'Far view'); $float.classList.remove('is-on'); clearTimeout(farTimer); if (!on) setChoosing(false);
    if (on && !$farIn.childElementCount) {
      let html = '', month = ''; const counts = new Map(); for (const g of groups) counts.set(g.month, (counts.get(g.month) || 0) + g.list.length);
      for (const g of groups) { if (g.month !== month) { if (month) html += '</div>'; month = g.month; html += `<h3 data-lr-month="${month}">${monthName(month)}<span>${L(counts.get(month) + '개', counts.get(month) + ' videos')}</span><button type="button" class="lr-link lr-far-month" data-lr-act="choose-month" data-month="${month}">${L('이 달 모두', 'Whole month')}</button></h3><div class="lr-far-tiles">`; } html += g.list.map(v => `<button type="button" data-lr-far="${esc(v.id)}"${chosen.has(v.id) ? ' class="is-chosen"' : ''} style="aspect-ratio:${ratio(v)}"><img loading="lazy" decoding="async" src="${esc(v.thumbnailUrl || '')}" alt=""></button>`).join(''); }
      $farIn.innerHTML = html + (month ? '</div>' : '');
    }
    if (on) { const h = $farIn.querySelector(`[data-lr-month="${frames[cur]?.g.month || groups[0].month}"]`); $farIn.scrollTop = h ? h.offsetTop - 8 : 0; stopPlay(); } else play();
  }
  function floatOver(tile) {
    clearTimeout(farTimer); if (!tile || choosing) { $float.classList.remove('is-on'); return; }
    const v = frames[where.get(tile.dataset.lrFar)]?.v; if (!v) return;
    farTimer = setTimeout(() => {
      // Boxes are divided by the page zoom: the floating video is placed and sized in the page's own pixels, from the far view it sits in.
      const z = pageZoom(), r0 = tile.getBoundingClientRect(), s0 = ($float.offsetParent || root).getBoundingClientRect(), r = { left: r0.left / z, top: r0.top / z, width: r0.width / z, bottom: r0.bottom / z }, s = { left: s0.left / z, top: s0.top / z, width: s0.width / z }, h = Math.round(420 * k()), w = h * ratio(v), video = $float.querySelector('video');
      Object.assign($float.style, { width: w + 'px', height: h + 'px', left: clamp(r.left - s.left + r.width / 2 - w / 2, 16, s.width - w - 16) + 'px', top: (r.top - s.top > h + 110 ? r.top - s.top - h - 12 : r.bottom - s.top + 12) + 'px' });
      video.poster = v.thumbnailUrl || ''; video.src = v.videoUrl; video.play().catch(() => {}); $float.classList.add('is-on');
    }, 160);
  }

  // ── choosing several in the far view ──
  const chosenList = () => shown.filter(v => chosen.has(v.id));
  function setChoosing(on) {
    if (choosing === on) return; choosing = on; if (!on) { chosen.clear(); lastChosen = -1; selMenu = ''; }
    root.classList.toggle('is-choosing', on); const b = root.querySelector('[data-lr-act="choose"]'); if (b) b.textContent = on ? L('고르기 끝', 'Done choosing') : L('고르기', 'Choose');
    $farIn.querySelectorAll('.is-chosen').forEach(x => x.classList.remove('is-chosen')); $float.classList.remove('is-on'); drawSel();
  }
  function mark(id, on) { if (on && !chosen.has(id) && chosen.size >= 500) return false; on ? chosen.add(id) : chosen.delete(id); $farIn.querySelector(`[data-lr-far="${CSS.escape(id)}"]`)?.classList.toggle('is-chosen', on); return true; }
  function choose(id, range) {
    const n = where.get(id); if (n === undefined) return; let full = false;
    if (range && lastChosen >= 0) { for (let i = Math.min(n, lastChosen); i <= Math.max(n, lastChosen); i++) if (!mark(frames[i].v.id, true)) { full = true; break; } }
    else if (!mark(id, !chosen.has(id))) full = true;
    lastChosen = n; if (full) toast(L('한 번에 500개까지 고를 수 있어요', 'Up to 500 can be chosen at once')); drawSel();
  }
  function chooseMonth(month) {
    const list = groups.filter(g => g.month === month).flatMap(g => g.list), every = list.every(v => chosen.has(v.id)); let full = false;
    for (const v of list) if (!mark(v.id, !every)) { full = true; break; }
    if (full) toast(L('한 번에 500개까지 고를 수 있어요', 'Up to 500 can be chosen at once')); drawSel();
  }
  function drawSel() {
    root.classList.toggle('has-chosen', chosen.size > 0); if (!choosing) { $sel.innerHTML = ''; return; }
    const n = chosen.size, here = n > 0 && chosenList().every(v => v.availability !== 'missing'), gone = n > 0 && chosenList().every(v => v.availability === 'missing'), b = (name, label, off, cls = '') => `<button type="button" data-lr-act="${name}"${cls ? ` class="${cls}"` : ''}${off ? ' disabled' : ''}>${label}</button>`;
    const menu = selMenu ? `<div class="lr-sel-menu"><h4>${selMenu === 'add' ? L('어느 컬렉션에 넣을까요', 'Add to which collection') : L('어느 컬렉션에서 뺄까요', 'Take out of which collection')}</h4>${!selCollections ? `<p>${L('읽는 중…', 'Reading…')}</p>` : selCollections.length ? selCollections.map(c => `<button type="button" data-lr-act="sel-collection" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join('') : `<p>${L('아직 컬렉션이 없어요. 왼쪽 위 글자를 눌러 만들 수 있어요.', 'No collections yet. Make one from the title at the top left.')}</p>`}</div>` : '';
    $sel.innerHTML = menu + `<div class="lr-sel-line"><b>${n ? L(n.toLocaleString() + '개 고름', n.toLocaleString() + ' chosen') : L('영상을 눌러 고르세요 · Shift를 누른 채 누르면 사이의 것까지', 'Click videos to choose · Shift-click takes everything between')}</b>${n ? b('sel-love', L('즐겨찾기', 'Favourite'), selBusy) + b('sel-unlove', L('즐겨찾기 풀기', 'Unfavourite'), selBusy) + b('sel-add', L('컬렉션에 넣기', 'Add to collection'), selBusy, selMenu === 'add' ? 'is-now' : '') + b('sel-take', L('컬렉션에서 빼기', 'Take out of collection'), selBusy, selMenu === 'take' ? 'is-now' : '') + b('sel-move', L('옮기기', 'Move'), selBusy || !here) + (gone ? b('sel-record', L('남은 기록 지우기', 'Remove records'), selBusy, 'is-risky') : b('sel-delete', L('지우기', 'Delete'), selBusy || !here, 'is-risky')) + b('sel-clear', L('고르기 풀기', 'Clear')) : ''}</div>`;
  }
  async function selAct(name, el) {
    if (name === 'sel-clear') { chosen.clear(); lastChosen = -1; selMenu = ''; $farIn.querySelectorAll('.is-chosen').forEach(x => x.classList.remove('is-chosen')); return drawSel(); }
    const list = chosenList(); if (!list.length) return;
    if (name === 'sel-move') return assetMove.open(list.map(v => ({ ...v, kind: 'image' })));
    if (name === 'sel-delete') return assetDelete.open(list.map(v => ({ ...v, kind: 'image' })));
    if (name === 'sel-record') return recordRemoval.open(list.map(goneRecord));
    if (name === 'sel-add' || name === 'sel-take') {
      const want = name === 'sel-add' ? 'add' : 'take'; selMenu = selMenu === want ? '' : want; drawSel(); if (!selMenu) return;
      try { selCollections = (await ask('/api/gallery/collections?mediaType=video')).items || []; } catch (error) { selCollections = []; toast(error.message, { kind: 'error' }); }
      return drawSel();
    }
    const ids = list.map(v => v.id), body = name === 'sel-collection' ? { ids, action: 'collection', collectionId: el.dataset.id, mode: selMenu === 'take' ? 'remove' : 'add' } : { ids, action: 'favorite', favorite: name === 'sel-love' };
    selBusy = true; drawSel();
    try {
      await ask('/api/gallery/batch', 'POST', body);
      if (name === 'sel-collection') { toast(selMenu === 'take' ? L(`${ids.length}개를 컬렉션에서 뺐어요`, `${ids.length} taken out of the collection`) : L(`${ids.length}개를 컬렉션에 넣었어요`, `${ids.length} added to the collection`), { kind: 'success' }); selMenu = ''; }
      else { for (const v of list) v.favorite = name === 'sel-love'; drawn = ''; toast(name === 'sel-love' ? L(`${ids.length}개를 즐겨찾기에 넣었어요`, `${ids.length} added to favourites`) : L(`${ids.length}개를 즐겨찾기에서 뺐어요`, `${ids.length} removed from favourites`), { kind: 'success' }); }
    } catch (error) { toast(L('바꾸지 못했어요: ', 'Could not change it: ') + error.message, { kind: 'error' }); }
    selBusy = false; drawSel();
  }

  // ── a video opened large ──
  async function openBig(v, quiet) {
    if (!v) return; stopPlay(); bigEdit = false; modelSearch.close(); const fresh = !$big.classList.contains('is-on'), mine = big = { v, detail: null }; $big.classList.add('is-on'); root.classList.add('is-big'); drawBig(); if (fresh) fly(false);
    if (!quiet) onDetailChange({ type: 'video', id: v.id });
    try { const [detail, cols] = await Promise.all([ask('/api/gallery/images/' + encodeURIComponent(v.id)), ask('/api/gallery/collections?mediaType=video').catch(() => null)]); if (big === mine && root) { mine.detail = detail; if (cols) bigCollections = cols.items || []; drawBig(true); } } catch { /* the list item is enough to watch it */ }
  }
  function drawBig(keepVideo) {
    const { v, detail: d } = big, prompt = (d?.metadata?.positive || d?.videoGeneration?.settings?.prompt || '').trim();
    const models = (d?.relations || []).map(r => ({ r, t: relatedModelTarget(r) })).map(({ r, t }) => ({ key: r.referenceKey || '', mine: !!r.userLink, link: !!(r.canLink && r.referenceKey && (!t.local || r.userLink)), id: t.local?.id || '', name: t.local?.name || r.reference?.name?.split(/[\\/]/).pop()?.replace(/\.\w+$/, '') || '' })).filter(m => m.name);
    const gone = (d || v).availability === 'missing', reuse = d?.availability === 'available' && d?.videoGeneration?.kind !== 'video-edit' && d?.videoGeneration?.settings && Object.keys(d.videoGeneration.settings).length;
    const index = where.has(v.id) ? where.get(v.id) : -1, order = frames;
    const mine = new Set((d?.collections || []).map(c => typeof c === 'string' ? c : c.id)), tags = [...new Set([...(d?.annotation?.tags || []), ...((d?.originalMetadata || d?.metadata)?.tags || [])].filter(x => typeof x === 'string' && x.trim()))], notes = String(d?.annotation?.notes || '').trim();
    const flow = d?.metadata?.workflow ? 'workflow' : d?.metadata?.promptGraph ? 'graph' : '';
    const more = !d ? '' : `${bigCollections.length ? `<section><h4>${L('컬렉션', 'Collections')}</h4><div class="lr-words">${bigCollections.map(c => `<button type="button" class="${mine.has(c.id) ? 'is-now' : ''}" data-lr-act="collect" data-id="${esc(c.id)}"${bigBusy ? ' disabled' : ''} title="${mine.has(c.id) ? L('누르면 뺍니다', 'Click to take out') : L('누르면 넣습니다', 'Click to add')}">${mine.has(c.id) ? '✓ ' : ''}${esc(c.name)}</button>`).join('')}</div></section>` : ''}
      <section><h4>${L('태그와 메모', 'Tags and notes')}${bigEdit ? '' : `<button type="button" class="lr-link" data-lr-act="note-edit">${tags.length || notes ? L('고치기', 'Edit') : L('적기', 'Add')}</button>`}</h4>
        ${bigEdit ? `<form class="lr-note-form" data-lr-note-form><input name="tags" autocomplete="off" maxlength="4000" value="${esc((d.annotation?.tags || []).join(', '))}" placeholder="${L('태그 · 쉼표로 나눠 적어요', 'Tags · separate with commas')}"><textarea name="notes" rows="3" maxlength="32768" placeholder="${L('메모', 'Notes')}">${esc(d.annotation?.notes || '')}</textarea><div><button type="submit" class="lr-link"${bigBusy ? ' disabled' : ''}>${L('저장', 'Save')}</button><button type="button" data-lr-act="note-cancel">${L('그만두기', 'Cancel')}</button></div></form>`
          : tags.length || notes ? `${tags.length ? `<p class="lr-tags">${tags.map(x => `<span>${esc(x)}</span>`).join('')}</p>` : ''}${notes ? `<p class="lr-notes">${esc(notes)}</p>` : ''}` : `<p class="lr-none">${L('아직 적은 것이 없어요.', 'Nothing written yet.')}</p>`}</section>
      <section><h4>${L('파일', 'File')}</h4><p class="lr-path">${esc(d.path || d.relativePath || d.file || '')}</p><div class="lr-words">${d.availability === 'available' && d.videoUrl ? `<a href="${esc(d.videoUrl)}" download="${esc(d.file || '')}">${L('내려받기', 'Download')}</a>` : ''}${flow && openWorkflow ? `<button type="button" data-lr-act="flow">${L('워크플로 열기', 'Open workflow')}</button>` : ''}</div></section>`;
    const row = (name, title, text, main) => `<button type="button" class="lr-do${main ? ' is-main' : ''}" data-lr-act="${name}"><b>${title}</b><span>${text}</span><i>→</i></button>`;
    const side = `<header><small>${esc(dayName(dayKey(v)))}${index >= 0 ? ' · ' + (index + 1).toLocaleString() + ' / ' + order.length.toLocaleString() : ''}${index >= 0 ? `<span class="lr-big-steps"><button type="button" data-lr-act="big-prev" aria-label="${L('이전 영상', 'Previous')}"${index > 0 ? '' : ' disabled'}>‹</button><button type="button" data-lr-act="big-next" aria-label="${L('다음 영상', 'Next')}"${index < order.length - 1 ? '' : ' disabled'}>›</button></span>` : ''}</small><h2>${esc(v.name || v.file || '')}</h2><p>${esc(meta(v))}</p></header>
      ${gone ? `<p class="lr-gone"><b>${L('파일이 없어요', 'The file is gone')}</b>${L('이 영상 파일은 지워졌거나 폴더에서 사라졌어요. 라이브러리에는 기록만 남아 있어서 편집하거나 다른 화면으로 보낼 수 없어요. 아래 ‘남은 기록 지우기’로 기록도 지울 수 있어요.', 'This video file was deleted or left its folder. Only its library record is left, so it cannot be edited or sent to other screens. Remove record below clears the record too.')}</p>` : `<nav class="lr-dos">${openEdit ? row('edit', L('편집으로', 'Edit'), L('편집 화면에서 열어요', 'Opens in the editor'), true) : ''}${sendVideo ? row('send', L('이어서 만들기', 'Continue in Create'), L('만들기로 보내 이어서 만들어요', 'Sends it to Create to carry on from it')) : ''}${openMotion ? row('motion', L('동작 따라하기에 쓰기', 'Use as motion'), L('동작 화면의 참고 영상으로 써요', 'Becomes the reference video in Motion')) : ''}${reuse && openSettings ? row('reuse', L('같은 설정으로 만들기', 'Make with these settings'), L('쓴 모델과 값을 만들기에 불러와요', 'Brings its models and values into Create')) : ''}</nav>`}
      ${prompt ? `<section><h4>${L('프롬프트', 'Prompt')}<button type="button" class="lr-link" data-lr-act="copy">${L('복사', 'Copy')}</button></h4><p class="lr-prompt">${esc(prompt)}</p>${openPrompt ? `<button type="button" class="lr-link" data-lr-act="prompt">${L('이 프롬프트로 이미지 만들기', 'Make an image with this prompt')}</button>` : ''}</section>` : d ? `<section><h4>${L('프롬프트', 'Prompt')}</h4><p class="lr-none">${L('이 영상에는 만든 정보가 남아 있지 않아요.', 'No generation details are saved in this video.')}</p></section>` : ''}
      ${models.length ? `<section><h4>${L('쓴 모델', 'Models used')}${(d?.generationReferences || d?.metadata?.references || []).some(hasLookupIdentity) ? `<button type="button" class="lr-link" data-lr-act="resolve"${bigBusy ? ' disabled' : ''}>${L('다시 확인', 'Check again')}</button>` : ''}</h4><div class="lr-models">${models.map(m => `<div class="lr-model">${m.id && openModel ? `<button type="button" data-lr-model="${esc(m.id)}">${esc(m.name)}</button>` : `<span title="${L('내 모델과 이어지지 않았어요', 'Not linked to one of your models')}">${esc(m.name)}</span>`}${m.link ? `<button type="button" class="lr-model-do" data-lr-act="find-model" data-id="${esc(m.key)}"${bigBusy ? ' disabled' : ''}>${m.mine ? L('연결 바꾸기', 'Change link') : L('찾아 잇기', 'Find and link')}</button>` : ''}${m.mine ? `<button type="button" class="lr-model-do" data-lr-act="unlink-model" data-id="${esc(m.key)}"${bigBusy ? ' disabled' : ''}>${L('연결 풀기', 'Unlink')}</button>` : ''}</div>`).join('')}</div></section>` : ''}
      ${more}
      <footer><button type="button" class="${v.favorite ? 'is-loved' : ''}" data-lr-act="love">${v.favorite ? '♥ ' + L('즐겨찾기 해제', 'Unfavourite') : '♡ ' + L('즐겨찾기', 'Favourite')}</button>${gone ? `<button type="button" data-lr-act="record" class="is-risky" title="${L('파일은 이미 없어요. 라이브러리에 남은 기록만 지웁니다', 'The file is already gone. Only its library record is removed')}">${L('남은 기록 지우기', 'Remove record')}</button>` : `<button type="button" data-lr-act="move">${L('옮기기', 'Move')}</button><button type="button" data-lr-act="delete" data-hold-delete title="${L('누르고 있는 동안 필름에서 잘려 나가고, 다 잘리면 휴지통으로 보냅니다. 손을 떼면 돌아와요. 기록은 남습니다', 'While held it is cut out of the film; when cut it goes to the Recycle Bin. Let go to keep it. The record stays')}">${L('꾹 눌러 지우기', 'Hold to delete')}</button>`}</footer>`;
    if (keepVideo && $big.querySelector('video')) { const box = $big.querySelector('.lr-big-side'), top = box.scrollTop; box.innerHTML = side; box.scrollTop = top; if (bigEdit) box.querySelector('.lr-note-form input')?.focus(); return; }
    $big.innerHTML = `<div class="lr-big-screen"><video controls loop playsinline poster="${esc(v.thumbnailUrl || '')}" src="${esc(v.videoUrl || '')}"></video></div><aside class="lr-big-side">${side}</aside>
      <button type="button" class="lr-big-close" data-lr-act="big-close" aria-label="${L('닫기', 'Close')}">✕</button>`;
    sizeBig(); const video = $big.querySelector('video'); video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
  }
  // The opened video is about one and a half times the resting frame, and leaves room for its details beside it.
  function sizeBig() {
    const video = $big?.querySelector('.lr-big-screen video'); if (!video || !big || !root) return;
    const r = (big.v.width || 9) / (big.v.height || 16), W = root.clientWidth, H = root.clientHeight, side = Math.min(380, W * .3), h = Math.max(160, Math.min(H * .8, (W - 120 - 64 - side) / r));
    video.style.height = Math.round(h) + 'px'; video.style.width = Math.round(h * r) + 'px';
  }
  // The video grows out of the frame in the middle of the film, and goes back into it.
  function fly(back) {
    const video = $big.querySelector('.lr-big-screen video'), a = $frames.querySelector('.lr-cell.is-on .lr-fr')?.getBoundingClientRect(); if (!video || !a?.width) return;
    const b = video.getBoundingClientRect(); if (!b.width) return;
    const z = pageZoom(), from = `translate(${((a.left + a.width / 2 - b.left - b.width / 2) / z).toFixed(1)}px,${((a.top + a.height / 2 - b.top - b.height / 2) / z).toFixed(1)}px) scale(${(a.width / b.width).toFixed(4)},${(a.height / b.height).toFixed(4)})`;
    video.animate(back ? [{ transform: 'none' }, { transform: from }] : [{ transform: from }, { transform: 'none' }], { duration: back ? 380 : 620, easing: 'cubic-bezier(.22,.9,.24,1)', fill: back ? 'forwards' : 'none' });
  }
  function stepBig(n) { if (!big) return; const i = where.get(big.v.id), next = frames[i + n]?.v; if (i === undefined || !next) return; center(i + n); big = { v: next, detail: null }; onDetailChange({ type: 'video', id: next.id }); openBig(next, true); }
  function closeBig(quiet) { if (!big) return false; big = null; fly(true); $big.classList.remove('is-on'); setTimeout(() => { if (!big && root) root.classList.remove('is-big'); }, 330); $big.querySelector('video')?.pause(); setTimeout(() => { if (!big && $big) $big.innerHTML = ''; }, 300); if (!quiet) onDetailChange(null); if (frames.length) render(); return true; }
  async function love(v) {
    try { const result = await ask('/api/gallery/images/' + encodeURIComponent(v.id) + '/favorite', 'POST', { favorite: !v.favorite }); v.favorite = !!result.favorite; drawn = ''; if (big) drawBig(true); else caption(); render(); }
    catch (error) { toast(L('바꾸지 못했어요: ', 'Could not change it: ') + error.message, { kind: 'error' }); }
  }
  async function saveNote(form) {
    const d = big?.detail, mine = big; if (!d || bigBusy) return; const data = new FormData(form), tags = [...new Set(String(data.get('tags') || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean))];
    if (tags.length > 50 || tags.some(x => [...x].length > 80)) return toast(L('태그는 50개까지, 하나에 80자까지예요', 'Up to 50 tags of 80 characters each'), { kind: 'error' });
    bigBusy = true;
    try { const saved = await ask('/api/gallery/images/' + encodeURIComponent(d.id) + '/annotation', 'POST', { tags, notes: String(data.get('notes') || '') }); d.annotation = { ...d.annotation, ...(saved.annotation || { tags, notes: String(data.get('notes') || '') }) }; bigEdit = false; toast(L('저장했어요', 'Saved'), { kind: 'success' }); }
    catch (error) { toast(L('저장하지 못했어요: ', 'Could not save: ') + error.message, { kind: 'error' }); }
    bigBusy = false; if (big === mine) drawBig(true);
  }
  async function act(name, v, el) {
    if (!v) return; const data = { assetId: v.id, name: v.file || v.name };
    if (name === 'edit') return openEdit?.(data);
    if (name === 'send') return sendVideo?.({ ...data, mediaType: 'video' });
    if (name === 'motion') return openMotion?.({ ...data, mediaType: 'video', asset: big?.detail || v });
    if (name === 'reuse') { const g = big?.detail?.videoGeneration; return g && openSettings?.({ ...data, environmentId: g.environmentId, promptId: g.promptId, fileIndex: g.fileIndex, settings: structuredClone(g.settings) }); }
    if (name === 'prompt') { const m = big?.detail?.metadata, text = (m?.positive || big?.detail?.videoGeneration?.settings?.prompt || '').trim(); return text && openPrompt?.({ positive: text, negative: m?.negative || '', source: v.file, sourceReference: { type: 'gallery', id: v.id } }); }
    if (name === 'copy') { const m = big?.detail?.metadata, text = (m?.positive || big?.detail?.videoGeneration?.settings?.prompt || '').trim(); return text && navigator.clipboard?.writeText(text).then(() => toast(L('프롬프트를 복사했어요', 'Prompt copied')), () => toast(L('복사하지 못했어요', 'Could not copy'), { kind: 'error' })); }
    if (name === 'love') return love(v);
    const d = big?.detail;
    if (name === 'note-edit' || name === 'note-cancel') { bigEdit = name === 'note-edit'; return drawBig(true); }
    if (name === 'flow' && d) return openWorkflow?.({ name: d.name, workflow: d.metadata.workflow || d.metadata.promptGraph, format: d.metadata.workflow ? 'comfy-ui' : 'comfy-api', source: { type: 'gallery', id: d.id } });
    if (name === 'find-model') return modelSearch.open(el?.dataset.id);
    if ((name === 'unlink-model' || name === 'resolve') && d && !bigBusy) {
      const mine = big; bigBusy = true; drawBig(true);
      try {
        const next = name === 'resolve' ? await ask('/api/gallery/images/' + encodeURIComponent(d.id) + '/resolve', 'POST', {}) : await ask('/api/gallery/images/' + encodeURIComponent(d.id) + '/model-links', 'DELETE', { referenceKey: el?.dataset.id, modelLinksRevision: d.modelLinksRevision });
        if (big === mine && next?.id === d.id) big.detail = next; toast(name === 'resolve' ? L('모델을 다시 확인했어요', 'Models checked again') : L('연결을 풀었어요', 'Link removed'), { kind: 'success' });
      } catch (error) { toast(L('하지 못했어요: ', 'Could not do it: ') + error.message, { kind: 'error' }); }
      bigBusy = false; if (big === mine) drawBig(true); return;
    }
    if (name === 'collect' && d && !bigBusy) {
      const id = el?.dataset.id, ids = new Set((d.collections || []).map(c => typeof c === 'string' ? c : c.id)), mine = big; ids.has(id) ? ids.delete(id) : ids.add(id); bigBusy = true; drawBig(true);
      try { await ask('/api/gallery/images/' + encodeURIComponent(d.id) + '/collections', 'POST', { ids: [...ids] }); d.collections = [...ids]; }
      catch (error) { toast(L('바꾸지 못했어요: ', 'Could not change it: ') + error.message, { kind: 'error' }); }
      bigBusy = false; if (big === mine) drawBig(true); return;
    }
    if (name === 'move') return assetMove.open({ ...(big?.detail || v), kind: 'image' });
    if (name === 'delete') return heldDelete(v);
    if (name === 'record') return recordRemoval.open([goneRecord(big?.detail || v)]);
  }

  // A video asked for from another screen or by its address.
  async function openById(id) {
    if (big?.v.id === id) return; const spot = where.get(id);
    if (spot !== undefined) { seat(spot); return openBig(frames[spot].v, true); }
    try { const d = await ask('/api/gallery/images/' + encodeURIComponent(id)); if (root) openBig(d, true); } catch { toast(L('이 영상은 라이브러리에 없어요', 'This video is not in your library'), { kind: 'error' }); onDetailChange(null, { replace: true }); }
  }

  // ── find ──
  function find(text) {
    q = text.trim(); clearTimeout(findTimer); const mine = found = {};
    if (!q) { found = null; $count.textContent = ''; build(all, current()?.id); return; }
    findTimer = setTimeout(async () => {
      try {
        const first = await page(0, q); if (found !== mine || !root) return; let items = first.items;
        for (let offset = PAGE; offset < Math.min(first.total, 600); offset += PAGE) { const more = await page(offset, q); if (found !== mine || !root) return; items = items.concat(more.items); }
        $count.textContent = L(first.total + '개', first.total + ' found') + (first.total > items.length ? L(` 중 ${items.length}개 표시`, `, ${items.length} shown`) : ''); if (farOn) setFar(false); build(items);
      } catch (error) { if (found === mine) toast(L('찾지 못했어요: ', 'Could not search: ') + error.message, { kind: 'error' }); }
    }, 280);
  }

  // ── loading ──
  async function load(mine, keepId) {
    const first = await page(0); if (mine !== token || !root) return;
    total = first.total; all = first.items; root.querySelector('[data-lr-total]').textContent = total.toLocaleString(); root.classList.remove('is-loading');
    const want = door.want; door.want = ''; if (!q) build(all, keepId);
    if (want) openById(want);
    loadingMore = total > all.length; root.classList.toggle('is-more', loadingMore);
    for (let offset = PAGE; offset < total; offset += PAGE * 6) {
      const pages = await Promise.all([0, 1, 2, 3, 4, 5].map(n => offset + n * PAGE).filter(o => o < total).map(o => page(o))); if (mine !== token || !root) return;
      all = all.concat(pages.flatMap(p => p.items));
    }
    loadingMore = false; root.classList.remove('is-more');
    if (!q) { build(all, big?.v.id || current()?.id || keepId); if (farOn) setFar(true); }
  }
  // A video whose delete was held: its frame stays as a faint ghost in the film while Undo is offered, then it really goes to the Recycle Bin.
  const held = createHeldDeletes();
  function heldDelete(v) {
    const asset = { ...(big?.detail || v), kind: 'image' }, back = () => { v.heldGone = false; drawn = ''; if (root && frames.length) render(); };
    v.heldGone = true; drawn = ''; closeBig();
    held.add({ name: v.name || v.file || '', undo: back, commit: async () => { try { if (!await assetDelete.quick(asset)) back(); } catch (error) { back(); throw error; } } });
  }
  function reload() { const mine = ++token, id = current()?.id; load(mine, id).catch(error => toast(error.message, { kind: 'error' })); }

  function bind() {
    off = new AbortController(); const o = { signal: off.signal };
    bindHoldDelete(root, { signal: off.signal, selector: '[data-lr-act="delete"]', target: () => $big?.querySelector('.lr-big-screen video'), onDone: () => { if (big?.v) heldDelete(big.v); } });
    root.addEventListener('wheel', e => {
      if (farOn || big || layerOpen() || !frames.length || e.target.closest('.lr-top')) return; e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (!d) return; vel = 0;
      // A mouse wheel notch is one frame (two when turned fast); a touchpad runs the film freely and it settles on the frame it was heading for.
      if (e.deltaMode || Math.abs(d) >= 40) { clearTimeout(idle); idle = 0; const now = performance.now(), fast = now - lastWheel < 70; lastWheel = now; return center(nearest(target).n + Math.sign(d) * (fast ? 2 : 1)); }
      if (!idle) wheelFrom = nearest(target).n; wheelDir = Math.sign(d); target = lim(target + d * 1.7); go(); clearTimeout(idle);
      idle = setTimeout(() => { idle = 0; let n = nearest(target).n; if (n === wheelFrom && Math.abs(target - mid(frames[n])) > 24) n += wheelDir; center(n); }, 150);
    }, { ...o, passive: false });
    document.addEventListener('keydown', e => {
      if (!root || e.defaultPrevented || document.querySelector('dialog[open]')) return; const typing = e.target.matches?.('input, textarea, [contenteditable]');
      if (e.key === 'Escape') { if (choosing && !layerOpen()) { if (selMenu) { selMenu = ''; drawSel(); } else setChoosing(false); e.preventDefault(); } else if (picker.isOpen()) { picker.escape(); if (!picker.isOpen()) closeLayer(); e.preventDefault(); } else if (folders.isOpen()) { closeFolders(); e.preventDefault(); } else if (big) { if (bigEdit) { bigEdit = false; drawBig(true); } else closeBig(); e.preventDefault(); } else if (farOn) { setFar(false); e.preventDefault(); } else if (typing && $find.value) { $find.value = ''; find(''); } return; }
      if (typing || layerOpen()) return;
      if (big) { if (e.key === 'ArrowRight') stepBig(1); else if (e.key === 'ArrowLeft') stepBig(-1); return; }
      if (e.key === 'z' || e.key === 'Z') return setFar(!farOn); if (farOn || !frames.length) return;
      if (e.key === 'ArrowRight') center(nearest(target).n + 1); else if (e.key === 'ArrowLeft') center(nearest(target).n - 1); else if (e.key === 'ArrowDown') dayStep(1); else if (e.key === 'ArrowUp') dayStep(-1); else if (e.key === 'Home') center(0); else if (e.key === 'End') center(frames.length - 1); else if (e.key === 'Enter') openBig(current()); else return;
      e.preventDefault();
    }, o);
    $stage.addEventListener('pointerdown', e => { if (e.button || !e.target.closest('.lr-cell') || !frames.length) return; clearTimeout(idle); vel = 0; drag = { x: e.clientX, moved: 0, t: performance.now(), v: 0 }; $stage.setPointerCapture?.(e.pointerId); }, o);
    $stage.addEventListener('pointermove', e => { if (!drag || drag.all) return; const dx = (e.clientX - drag.x) / k(), t = performance.now(); drag.v = -dx / Math.max(1, t - drag.t) * 16; drag.t = t; drag.x = e.clientX; drag.moved += Math.abs(dx); if (drag.moved > 4) { stopPlay(); pos = target = lim(pos - dx); go(); } }, o);
    const drop = e => {
      const d = drag; drag = null; if (!d || d.all) return;
      if (d.moved <= 4) { const cell = document.elementFromPoint(e.clientX, e.clientY)?.closest('.lr-cell'); if (!cell) return; if (cell.dataset.lrDay) return center(Number(cell.dataset.lrDay)); const n = Number(cell.dataset.lrN); return n === cur && Math.abs(pos - target) < 2 ? openBig(current()) : center(n); }
      vel = clamp(d.v || 0, -140, 140); if (Math.abs(vel) <= .3) snap(); go();
    };
    $stage.addEventListener('pointerup', drop, o); $stage.addEventListener('pointercancel', () => { if (drag && !drag.all) { drag = null; snap(); } }, o);
    $all.addEventListener('pointerdown', e => { if (e.button || !frames.length) return; drag = { all: true }; $all.setPointerCapture?.(e.pointerId); stopPlay(); tipAt(e.clientX); center(allAt(e.clientX)); }, o);
    $all.addEventListener('pointermove', e => { if (!frames.length) return; tipAt(e.clientX); if (drag?.all) center(allAt(e.clientX)); }, o);
    const letGo = () => { if (drag?.all) { drag = null; go(); } };
    $all.addEventListener('pointerup', letGo, o); $all.addEventListener('pointercancel', letGo, o); $all.addEventListener('pointerleave', () => { if (!drag?.all) $tip.classList.remove('is-on'); }, o);
    $farIn.addEventListener('mouseover', e => floatOver(e.target.closest('[data-lr-far]')), o); $far.addEventListener('mouseleave', () => floatOver(null), o);
    $find.addEventListener('input', e => { if (!e.isComposing) find($find.value); }, o); $find.addEventListener('compositionend', () => find($find.value), o);
    root.addEventListener('click', e => {
      if (folders.isOpen()) { if (folders.click(e) && !folders.isOpen()) closeLayer(); return; }
      if (picker.isOpen()) { if (picker.click(e) && !layerOpen()) closeLayer(); return; }
      const t = e.target, a = t.closest('[data-lr-act]')?.dataset.lrAct;
      if (a === 'folders') return openFolders(); if (a === 'pick') return openPick(); if (a === 'pick-all') return picker.reset();
      if (a === 'far') return setFar(!farOn);
      if (a === 'choose') return setChoosing(!choosing); if (a === 'choose-month') return chooseMonth(t.closest('[data-month]').dataset.month); if (a?.startsWith('sel-')) return void selAct(a, t.closest('[data-lr-act]'));
      if (a === 'big-close') return void closeBig(); if (a === 'big-prev') return stepBig(-1); if (a === 'big-next') return stepBig(1);
      const model = t.closest('[data-lr-model]'); if (model) return openModel?.(model.dataset.lrModel);
      if (big) { if (a) act(a, big.v, t.closest('[data-lr-act]')); else if (t === $big || t.classList.contains('lr-big-screen')) closeBig(); return; }
      const tile = t.closest('[data-lr-far]'); if (tile && choosing) return choose(tile.dataset.lrFar, e.shiftKey); if (tile) { const n = where.get(tile.dataset.lrFar); if (n !== undefined) { setFar(false); seat(n); } return; }
      if (a === 'big') return openBig(current()); if (a) return void act(a, current());
    }, o);
    root.addEventListener('submit', e => { picker.submit(e); const form = e.target.closest?.('[data-lr-note-form]'); if (form) { e.preventDefault(); saveNote(form); } }, o);
    watch = new ResizeObserver(() => { layout(); sizeBig(); }); watch.observe(root);
  }

  function mount(element) {
    root = element; root.className = 'library-reel is-loading'; const mine = ++token;
    root.innerHTML = `<header class="lr-top"><button type="button" class="lr-where" data-lr-act="pick" title="${L('무엇을 볼지 고르기', 'Choose what to show')}">${L('라이브러리 · 영상', 'Library · Videos')}<span data-lr-picked></span><b><span data-lr-total></span><i>⌄</i></b></button>
      <label class="lr-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg><input type="search" autocomplete="off" spellcheck="false" placeholder="${L('장면, 프롬프트, 파일 이름으로 찾기', 'Find by scene, prompt or file name')}"><span class="lr-count"></span></label>
      <div class="lr-tools"><button type="button" class="lr-choose" data-lr-act="choose">${L('고르기', 'Choose')}</button><button type="button" data-lr-act="folders">${L('폴더', 'Folders')}</button><button type="button" data-lr-act="far">${L('멀리 보기', 'Far view')}</button></div></header>
      <div class="lr-stage"><div class="lr-glow"></div><div class="lr-film"><div class="lr-ribbon"></div><div class="lr-frames"></div></div></div><div class="lr-cap"></div>
      <div class="lr-all"><div class="lr-segs"></div><div class="lr-months"></div><i class="lr-now"></i><div class="lr-tip"></div></div>
      <p class="lr-hint">${L('휠, 끌기, ← → · 필름 넘기기　　↑ ↓ · 날짜 넘기기　　아래 줄 끌기 · 처음부터 끝까지　　Z · 멀리 보기', 'Wheel, drag, ← → · run the film　　↑ ↓ · days　　Drag the line below · start to end　　Z · far view')}<span class="lr-more">${L('　　나머지 영상을 읽는 중…', '　　reading the rest…')}</span></p>
      <div class="lr-empty"></div><p class="lr-loading">${L('영상을 불러오는 중…', 'Bringing your videos…')}</p>
      <div class="lr-far"><div class="lr-far-in"></div><div class="lr-float"><video muted loop playsinline></video></div><div class="lr-sel"></div></div><div class="lr-big"></div><div class="lr-folders"></div><div class="lr-folders lr-pick"></div>`;
    const $ = s => root.querySelector(s);
    $stage = $('.lr-stage'); $film = $('.lr-film'); $ribbon = $('.lr-ribbon'); $frames = $('.lr-frames'); $glow = $('.lr-glow'); $cap = $('.lr-cap'); $all = $('.lr-all'); $segs = $('.lr-segs'); $months = $('.lr-months'); $now = $('.lr-now'); $tip = $('.lr-tip'); $far = $('.lr-far'); $farIn = $('.lr-far-in'); $float = $('.lr-float'); $big = $('.lr-big'); $find = $('.lr-find input'); $count = $('.lr-count'); $empty = $('.lr-empty'); $sel = $('.lr-sel'); choosing = false; chosen.clear(); selMenu = '';
    q = ''; found = null; farOn = false; big = null; drag = null; groups = []; cells = []; frames = []; els = []; cur = -1;
    bind(); title(); door.open = id => openById(id); door.close = () => { closeBig(true); };
    load(mine, remembered).catch(error => { if (mine === token && root) { root.classList.remove('is-loading'); $empty.innerHTML = `<h3>${L('영상을 불러오지 못했어요', 'The videos could not be read')}</h3><p>${esc(error.message)}</p>`; root.classList.add('is-empty'); } });
  }
  function unmount() {
    void held.flush();
    if (!root) return; remembered = current()?.id || remembered; ++token; off?.abort(); watch?.disconnect(); cancelAnimationFrame(raf); raf = 0; clearTimeout(idle); idle = 0; clearTimeout(restTimer); clearTimeout(noteTimer); clearTimeout(playTimer); clearTimeout(farTimer); clearTimeout(findTimer);
    assetDelete.close(); assetMove.close(); recordRemoval.close(); modelSearch.close(); folders.unmount(); picker.unmount(); root.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); });
    door.open = null; door.close = null; root.innerHTML = ''; root = null; groups = []; cells = []; frames = []; els = []; all = []; shown = []; big = null; farOn = false; drag = null;
  }
  return { mount, unmount };
}
