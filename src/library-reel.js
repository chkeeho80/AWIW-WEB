// Library › Videos as film strips. One strip is one day (a very full day is split by folder, a few thin days share a strip);
// the strip in the middle stands large and the frame under the pointer plays. The rail on the right is the whole library,
// newest at the top; the far view shows every video small. A video opens large with what can be done with it.
import { getLocale } from './i18n.js';
import { createAssetDelete } from './asset-delete.js';
import { createAssetMove } from './asset-move.js';
import { relatedModelTarget } from './related-assets.js';

const L = (ko, en) => getLocale() === 'ko' ? ko : en;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const PAGE = 60, STRIP_MAX = 60, THIN = 6, SHARED_MAX = 24;
const SLOT_H = [150, 520, 210, 130, 90], SLOT_Y = [-70, 176, 800, 1030, 1180], SLOT_O = [0, 1, .6, .32, .32];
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

// Strips: a day; a day with more than STRIP_MAX videos is split by folder and then by count; neighbouring thin days of one month share a strip.
function strips(items) {
  const days = new Map(); for (const v of items) { const key = dayKey(v); if (!days.has(key)) days.set(key, []); days.get(key).push(v); }
  const out = [];
  for (const [key, list] of days) {
    const month = key.slice(0, 7), name = dayName(key);
    if (list.length <= STRIP_MAX) { out.push({ key, month, name, list, days: 1 }); continue; }
    const folders = new Map(); for (const v of list) { const f = v.folder || ''; if (!folders.has(f)) folders.set(f, []); folders.get(f).push(v); }
    for (const [folder, part] of folders) for (let i = 0; i < part.length; i += STRIP_MAX) out.push({ key, month, name, note: [folders.size > 1 ? tail(folder) : '', part.length > STRIP_MAX ? Math.floor(i / STRIP_MAX) + 1 + ' / ' + Math.ceil(part.length / STRIP_MAX) : ''].filter(Boolean).join(' · '), list: part.slice(i, i + STRIP_MAX), days: 1, split: true });
  }
  const merged = [];
  for (const g of out) { const last = merged.at(-1); if (last && !last.split && !g.split && last.month === g.month && last.list.length < THIN && last.list.length + g.list.length <= SHARED_MAX) { last.list = last.list.concat(g.list); last.until = getLocale() === 'ko' ? Number(g.key.slice(8)) + '일' : String(Number(g.key.slice(8))); last.days += 1; } else merged.push({ ...g }); }
  return merged;
}

let remembered = null;

export function createLibraryReel({ escapeHtml: esc, toast = () => {}, door = {}, openOld = () => {}, openEdit, openMotion, sendVideo, openSettings, openModel, openPrompt, onDetailChange = () => {} }) {
  let root = null, off = null, token = 0, watch = null;
  let all = [], shown = [], total = 0, groups = [], els = [], at = [], where = new Map(), fi = [], gi = 0, q = '', found = null;
  let over = -1, playTimer = 0, lastWheel = 0, dragging = false, farOn = false, farTimer = 0, findTimer = 0, big = null, loadingMore = false;
  let $strips, $cap, $rail, $ticks, $now, $peek, $far, $farIn, $float, $big, $find, $count, $empty;

  async function ask(path, method = 'GET', body) {
    const response = await fetch(path, { method, cache: 'no-store', headers: method === 'GET' ? { Accept: 'application/json' } : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), read = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(read.error?.message || read.error || String(response.status)); return read;
  }
  const page = (offset, query = '') => ask('/api/gallery/images?' + new URLSearchParams({ mediaType: 'video', limit: PAGE, offset, ...(query ? { q: query } : {}) }));
  const fileOps = { escapeHtml: esc, toast, onApplied: () => { closeBig(); reload(); } }, assetDelete = createAssetDelete(fileOps), assetMove = createAssetMove(fileOps);
  const current = () => groups[gi]?.list[fi[gi]] || null;
  const k = () => clamp((root?.clientHeight || 1080) / 1080, .55, 1.7);
  const stripName = g => g.until ? g.name + ' – ' + g.until : g.name;
  const meta = v => [len(v.duration), (v.width || '?') + '×' + (v.height || '?'), v.hasAudio ? L('소리 있음', 'with sound') : L('소리 없음', 'silent'), [v.sourceName, ...String(v.folder || '').split(/[\\/]/).filter(Boolean).slice(-2)].filter(Boolean).slice(-2).join(' › ')].filter(Boolean).join(' · ');

  // ── strips ──
  function build(items, keepId) {
    shown = items; groups = strips(items); fi = groups.map(() => 0); gi = 0; where = new Map(); over = -1;
    groups.forEach((g, i) => g.list.forEach((v, n) => where.set(v.id, [i, n])));
    const spot = keepId && where.get(keepId); if (spot) { gi = spot[0]; fi[gi] = spot[1]; }
    $strips.innerHTML = groups.map((g, i) => `<div class="lr-strip" data-lr-strip="${i}"><div class="lr-tag"><b>${esc(stripName(g))}</b>${g.note ? `<span class="lr-note" title="${esc(g.note)}">${esc(g.note)}</span>` : ''}<span>${L(g.list.length + '개', g.list.length + (g.list.length === 1 ? ' video' : ' videos'))}</span><em></em></div><div class="lr-win"><div class="lr-row"></div></div></div>`).join('');
    els = [...$strips.children];
    const sum = items.length || 1; let run = 0, lastLabel = -1; at = groups.map(g => { const p = (run + g.list.length / 2) / sum; run += g.list.length; return p; });
    $ticks.innerHTML = groups.map((g, i) => { const label = (i === 0 || groups[i - 1].month !== g.month) && at[i] - lastLabel > .04; if (label) lastLabel = at[i]; return `<i style="top:${(at[i] * 100).toFixed(2)}%"></i>${label ? `<b style="top:${(at[i] * 100).toFixed(2)}%">${monthName(g.month)}</b>` : ''}`; }).join('');
    $farIn.innerHTML = ''; root.classList.toggle('is-empty', !groups.length);
    $empty.innerHTML = groups.length ? '' : q ? `<h3>${L('찾는 영상이 없어요', 'Nothing matches')}</h3><p>${L('다른 말로 찾아 보세요. 프롬프트가 남아 있지 않은 영상은 파일 이름으로만 찾을 수 있어요.', 'Try other words. Videos without a saved prompt can only be found by file name.')}</p>` : `<h3>${L('아직 영상이 없어요', 'No videos yet')}</h3><p>${L('영상을 만들거나, 예전 화면의 폴더 관리에서 영상이 든 폴더를 추가하면 여기에 줄지어 놓여요.', 'Make a video, or add a folder of videos in the earlier screen, and they will line up here.')}</p>`;
    draw();
  }
  function fill(i) {
    const row = els[i].querySelector('.lr-row'); if (row.childElementCount) return;
    row.innerHTML = groups[i].list.map((v, n) => `<button type="button" class="lr-fr${v.availability && v.availability !== 'available' ? ' is-gone' : ''}" data-lr-fr="${n}" style="aspect-ratio:${ratio(v)}" aria-label="${esc(v.name || v.file || '')}"><img loading="lazy" decoding="async" src="${esc(v.thumbnailUrl || '')}" alt=""><span class="lr-len">${len(v.duration)}</span>${v.favorite ? '<span class="lr-heart">♥</span>' : ''}</button>`).join('');
  }
  function draw() {
    if (!root || !groups.length) { if ($cap) $cap.innerHTML = ''; stopPlay(); return; }
    const W = root.clientWidth, s = k(), free = W - 150 - 190;
    els.forEach((el, i) => {
      const d = i - gi, slot = d + 1; if (d < -1 || d > 3) { el.hidden = true; el.classList.remove('is-on'); return; }
      el.hidden = false; fill(i); const h = Math.round(SLOT_H[slot] * s);
      el.style.setProperty('--h', h + 'px'); el.style.setProperty('--y', Math.round(SLOT_Y[slot] * s + (slot ? 84 * (1 - s) : 0)) + 'px'); el.style.setProperty('--o', SLOT_O[slot]);
      el.classList.toggle('is-on', d === 0);
      const list = groups[i].list, gap = h * .022; let x = 0, mid = 0;
      for (let n = 0; n < list.length; n++) { const w = h * ratio(list[n]); if (n === fi[i]) { mid = x + w / 2; break; } x += w + gap; }
      el.style.setProperty('--x', -Math.max(0, Math.round(mid - free / 2)) + 'px');
      el.querySelectorAll('.lr-fr').forEach((f, n) => f.classList.toggle('is-on', d === 0 && n === fi[i]));
      el.querySelector('em').textContent = d === 0 ? (fi[i] + 1) + ' / ' + list.length : '';
    });
    const v = current(); $cap.style.top = Math.round((SLOT_Y[1] + SLOT_H[1]) * s + 84 * (1 - s) + 18) + 'px';
    $cap.innerHTML = `<div class="lr-cap-text"><h2>${esc(v.name || v.file || '')}</h2><p>${esc(meta(v))}</p></div><div class="lr-acts"><button type="button" class="is-main" data-lr-act="big">${L('크게 보기', 'Open')}</button>${openEdit ? `<button type="button" data-lr-act="edit">${L('편집으로', 'Edit')}</button>` : ''}${sendVideo ? `<button type="button" data-lr-act="send">${L('이어서 만들기', 'Continue in Create')}</button>` : ''}<button type="button" class="is-quiet${v.favorite ? ' is-loved' : ''}" data-lr-act="love" aria-label="${L('즐겨찾기', 'Favourite')}">${v.favorite ? '♥' : '♡'}</button></div>`;
    $now.style.top = at[gi] * 100 + '%'; play();
  }
  function stopPlay() { clearTimeout(playTimer); root?.querySelectorAll('.lr-fr video').forEach(x => x.remove()); root?.querySelectorAll('.lr-fr.is-live').forEach(x => x.classList.remove('is-live')); }
  function play() {
    stopPlay(); if (farOn || big || !groups.length) return;
    playTimer = setTimeout(() => {
      const n = over >= 0 ? over : fi[gi], f = els[gi]?.querySelector(`[data-lr-fr="${n}"]`), v = groups[gi]?.list[n]; if (!f || !v?.videoUrl || f.classList.contains('is-gone')) return;
      const video = document.createElement('video'); video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto'; video.src = v.videoUrl;
      video.oncanplay = () => { video.classList.add('is-ready'); }; f.classList.add('is-live'); f.append(video); video.play().catch(() => {});
    }, 380);
  }
  const moveG = n => { const next = clamp(gi + n, 0, groups.length - 1); if (next !== gi) { gi = next; over = -1; draw(); } };
  const moveF = n => { if (!groups.length) return; const next = clamp(fi[gi] + n, 0, groups[gi].list.length - 1); if (next !== fi[gi]) { fi[gi] = next; over = -1; draw(); } };
  const jump = i => { if (i !== gi && groups[i]) { gi = i; over = -1; draw(); } };

  // ── rail ──
  const nearest = y => { const r = $rail.getBoundingClientRect(), p = clamp((y - r.top) / r.height, 0, 1); let best = 0; for (let i = 1; i < at.length; i++) if (Math.abs(at[i] - p) < Math.abs(at[best] - p)) best = i; return best; };
  function peek(i) { const g = groups[i]; if (!g) return; $peek.style.top = at[i] * 100 + '%'; $peek.classList.add('is-on'); $peek.innerHTML = `<b>${esc(stripName(g))}</b><span>${monthName(g.month)} · ${L(g.list.length + '개', g.list.length + ' videos')}</span><div>${g.list.slice(0, 4).map(v => `<img src="${esc(v.thumbnailUrl || '')}" alt="">`).join('')}</div>`; }

  // ── far view ──
  function setFar(on) {
    if (!groups.length && on) return; farOn = on; $far.classList.toggle('is-on', on); root.querySelector('[data-lr-act="far"]').textContent = on ? L('가까이 보기', 'Near view') : L('멀리 보기', 'Far view'); $float.classList.remove('is-on'); clearTimeout(farTimer);
    if (on && !$farIn.childElementCount) {
      let html = '', month = ''; const counts = new Map(); for (const g of groups) counts.set(g.month, (counts.get(g.month) || 0) + g.list.length);
      for (const g of groups) { if (g.month !== month) { if (month) html += '</div>'; month = g.month; html += `<h3 data-lr-month="${month}">${monthName(month)}<span>${L(counts.get(month) + '개', counts.get(month) + ' videos')}</span></h3><div class="lr-far-tiles">`; } html += g.list.map(v => `<button type="button" data-lr-far="${esc(v.id)}" style="aspect-ratio:${ratio(v)}"><img loading="lazy" decoding="async" src="${esc(v.thumbnailUrl || '')}" alt=""></button>`).join(''); }
      $farIn.innerHTML = html + (month ? '</div>' : '');
    }
    if (on) { const h = $farIn.querySelector(`[data-lr-month="${groups[gi].month}"]`); $farIn.scrollTop = h ? h.offsetTop - 8 : 0; stopPlay(); } else play();
  }
  function floatOver(tile) {
    clearTimeout(farTimer); if (!tile) { $float.classList.remove('is-on'); return; }
    const spot = where.get(tile.dataset.lrFar); if (!spot) return; const v = groups[spot[0]].list[spot[1]];
    farTimer = setTimeout(() => {
      const r = tile.getBoundingClientRect(), s = root.getBoundingClientRect(), h = Math.round(420 * k()), w = h * ratio(v), video = $float.querySelector('video');
      Object.assign($float.style, { width: w + 'px', height: h + 'px', left: clamp(r.left - s.left + r.width / 2 - w / 2, 16, s.width - w - 16) + 'px', top: (r.top - s.top > h + 110 ? r.top - s.top - h - 12 : r.bottom - s.top + 12) + 'px' });
      video.poster = v.thumbnailUrl || ''; video.src = v.videoUrl; video.play().catch(() => {}); $float.classList.add('is-on');
    }, 160);
  }

  // ── a video opened large ──
  async function openBig(v, quiet) {
    if (!v) return; stopPlay(); const mine = big = { v, detail: null }; $big.classList.add('is-on'); drawBig();
    if (!quiet) onDetailChange({ type: 'video', id: v.id });
    try { const detail = await ask('/api/gallery/images/' + encodeURIComponent(v.id)); if (big === mine && root) { mine.detail = detail; drawBig(true); } } catch { /* the list item is enough to watch it */ }
  }
  function drawBig(keepVideo) {
    const { v, detail: d } = big, prompt = (d?.metadata?.positive || d?.videoGeneration?.settings?.prompt || '').trim();
    const models = (d?.relations || []).map(r => ({ r, t: relatedModelTarget(r) })).map(({ r, t }) => ({ id: t.local?.id || '', name: t.local?.name || r.reference?.name?.split(/[\\/]/).pop()?.replace(/\.\w+$/, '') || '' })).filter(m => m.name);
    const reuse = d?.availability === 'available' && d?.videoGeneration?.kind !== 'video-edit' && d?.videoGeneration?.settings && Object.keys(d.videoGeneration.settings).length;
    const here = where.get(v.id), order = here ? flat() : null, index = order ? order.findIndex(x => x.id === v.id) : -1;
    const side = `<header><small>${esc(dayName(dayKey(v)))}${index >= 0 ? ' · ' + (index + 1) + ' / ' + order.length : ''}</small><h2>${esc(v.name || v.file || '')}</h2><p>${esc(meta(v))}</p></header>
      <div class="lr-acts lr-big-acts">${openEdit ? `<button type="button" class="is-main" data-lr-act="edit">${L('편집으로', 'Edit')}</button>` : ''}${sendVideo ? `<button type="button" data-lr-act="send">${L('이어서 만들기', 'Continue in Create')}</button>` : ''}${openMotion ? `<button type="button" data-lr-act="motion">${L('동작 따라하기에 쓰기', 'Use as motion')}</button>` : ''}${reuse && openSettings ? `<button type="button" data-lr-act="reuse">${L('같은 설정으로 만들기', 'Make with these settings')}</button>` : ''}</div>
      ${prompt ? `<section><h4>${L('프롬프트', 'Prompt')}</h4><p class="lr-prompt">${esc(prompt)}</p>${openPrompt ? `<button type="button" class="lr-link" data-lr-act="prompt">${L('이 프롬프트로 이미지 만들기', 'Make an image with this prompt')}</button>` : ''}</section>` : d ? `<section><h4>${L('프롬프트', 'Prompt')}</h4><p class="lr-none">${L('이 영상에는 만든 정보가 남아 있지 않아요.', 'No generation details are saved in this video.')}</p></section>` : ''}
      ${models.length ? `<section><h4>${L('쓴 모델', 'Models used')}</h4><div class="lr-models">${models.map(m => m.id && openModel ? `<button type="button" data-lr-model="${esc(m.id)}">${esc(m.name)}</button>` : `<span>${esc(m.name)}</span>`).join('')}</div></section>` : ''}
      <footer><button type="button" class="${v.favorite ? 'is-loved' : ''}" data-lr-act="love">${v.favorite ? '♥ ' + L('즐겨찾기 해제', 'Unfavourite') : '♡ ' + L('즐겨찾기', 'Favourite')}</button><button type="button" data-lr-act="move">${L('옮기기', 'Move')}</button><button type="button" data-lr-act="delete">${L('지우기', 'Delete')}</button></footer>`;
    if (keepVideo && $big.querySelector('video')) { $big.querySelector('.lr-big-side').innerHTML = side; return; }
    $big.innerHTML = `<button type="button" class="lr-big-close" data-lr-act="big-close" aria-label="${L('닫기', 'Close')}">✕</button>${index > 0 ? `<button type="button" class="lr-big-step is-prev" data-lr-act="big-prev" aria-label="${L('이전 영상', 'Previous')}">‹</button>` : ''}${index >= 0 && index < order.length - 1 ? `<button type="button" class="lr-big-step is-next" data-lr-act="big-next" aria-label="${L('다음 영상', 'Next')}">›</button>` : ''}
      <div class="lr-big-screen"><video controls loop playsinline poster="${esc(v.thumbnailUrl || '')}" src="${esc(v.videoUrl || '')}" style="aspect-ratio:${(v.width || 9) / (v.height || 16)}"></video></div><aside class="lr-big-side">${side}</aside>`;
    const video = $big.querySelector('video'); video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
  }
  const flat = () => groups.flatMap(g => g.list);
  function stepBig(n) { if (!big) return; const order = flat(), i = order.findIndex(x => x.id === big.v.id), next = order[i + n]; if (i < 0 || !next) return; const spot = where.get(next.id); gi = spot[0]; fi[gi] = spot[1]; big = { v: next, detail: null }; onDetailChange({ type: 'video', id: next.id }); openBig(next, true); }
  function closeBig(quiet) { if (!big) return false; big = null; $big.classList.remove('is-on'); $big.querySelector('video')?.pause(); setTimeout(() => { if (!big && $big) $big.innerHTML = ''; }, 300); if (!quiet) onDetailChange(null); if (groups.length) draw(); return true; }
  async function love(v) {
    try { const result = await ask('/api/gallery/images/' + encodeURIComponent(v.id) + '/favorite', 'POST', { favorite: !v.favorite }); v.favorite = !!result.favorite; const spot = where.get(v.id); if (spot) { const row = els[spot[0]].querySelector('.lr-row'); row.innerHTML = ''; } if (big) drawBig(true); draw(); }
    catch (error) { toast(L('바꾸지 못했어요: ', 'Could not change it: ') + error.message, { kind: 'error' }); }
  }
  async function act(name, v) {
    if (!v) return; const data = { assetId: v.id, name: v.file || v.name };
    if (name === 'edit') return openEdit?.(data);
    if (name === 'send') return sendVideo?.({ ...data, mediaType: 'video' });
    if (name === 'motion') return openMotion?.({ ...data, mediaType: 'video', asset: big?.detail || v });
    if (name === 'reuse') { const g = big?.detail?.videoGeneration; return g && openSettings?.({ ...data, environmentId: g.environmentId, promptId: g.promptId, fileIndex: g.fileIndex, settings: structuredClone(g.settings) }); }
    if (name === 'prompt') { const m = big?.detail?.metadata, text = (m?.positive || big?.detail?.videoGeneration?.settings?.prompt || '').trim(); return text && openPrompt?.({ positive: text, negative: m?.negative || '', source: v.file, sourceReference: { type: 'gallery', id: v.id } }); }
    if (name === 'love') return love(v);
    if (name === 'move') return assetMove.open({ ...(big?.detail || v), kind: 'image' });
    if (name === 'delete') return assetDelete.open({ ...(big?.detail || v), kind: 'image' });
  }

  // A video asked for from another screen or by its address.
  async function openById(id) {
    if (big?.v.id === id) return; const spot = where.get(id);
    if (spot) { gi = spot[0]; fi[gi] = spot[1]; draw(); return openBig(groups[gi].list[fi[gi]], true); }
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
  function reload() { const mine = ++token, id = current()?.id; load(mine, id).catch(error => toast(error.message, { kind: 'error' })); }

  function bind() {
    off = new AbortController(); const o = { signal: off.signal };
    root.addEventListener('wheel', e => {
      if (farOn || big || !groups.length || e.target.closest('.lr-top')) return; e.preventDefault(); const now = Date.now(); if (now - lastWheel < 170) return;
      const side = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY), d = side ? (e.deltaX || e.deltaY) : e.deltaY; if (Math.abs(d) < 4) return; lastWheel = now; (side ? moveF : moveG)(d > 0 ? 1 : -1);
    }, { ...o, passive: false });
    document.addEventListener('keydown', e => {
      if (!root || e.defaultPrevented || document.querySelector('dialog[open]')) return; const typing = e.target.matches?.('input, textarea, [contenteditable]');
      if (e.key === 'Escape') { if (big) { closeBig(); e.preventDefault(); } else if (farOn) { setFar(false); e.preventDefault(); } else if (typing && $find.value) { $find.value = ''; find(''); } return; }
      if (typing) return;
      if (big) { if (e.key === 'ArrowRight') stepBig(1); else if (e.key === 'ArrowLeft') stepBig(-1); return; }
      if (e.key === 'z' || e.key === 'Z') return setFar(!farOn); if (farOn) return;
      if (e.key === 'ArrowDown') moveG(1); else if (e.key === 'ArrowUp') moveG(-1); else if (e.key === 'ArrowRight') moveF(1); else if (e.key === 'ArrowLeft') moveF(-1); else if (e.key === 'Enter') openBig(current()); else return;
      e.preventDefault();
    }, o);
    $strips.addEventListener('mouseover', e => { const f = e.target.closest('.lr-strip.is-on .lr-fr'), n = f ? Number(f.dataset.lrFr) : -1; if (n !== over) { over = n; play(); } }, o);
    $strips.addEventListener('mouseleave', () => { if (over >= 0) { over = -1; play(); } }, o);
    $rail.addEventListener('pointerdown', e => { if (!groups.length) return; dragging = true; $rail.setPointerCapture?.(e.pointerId); const i = nearest(e.clientY); peek(i); jump(i); }, o);
    $rail.addEventListener('pointermove', e => { if (!groups.length) return; const i = nearest(e.clientY); peek(i); if (dragging) jump(i); }, o);
    $rail.addEventListener('pointerup', () => { dragging = false; }, o); $rail.addEventListener('pointercancel', () => { dragging = false; }, o);
    $rail.addEventListener('pointerleave', () => { if (!dragging) $peek.classList.remove('is-on'); }, o);
    $farIn.addEventListener('mouseover', e => floatOver(e.target.closest('[data-lr-far]')), o); $far.addEventListener('mouseleave', () => floatOver(null), o);
    $find.addEventListener('input', e => { if (!e.isComposing) find($find.value); }, o); $find.addEventListener('compositionend', () => find($find.value), o);
    root.addEventListener('click', e => {
      const t = e.target, a = t.closest('[data-lr-act]')?.dataset.lrAct;
      if (a === 'far') return setFar(!farOn); if (a === 'old') return openOld();
      if (a === 'big-close') return void closeBig(); if (a === 'big-prev') return stepBig(-1); if (a === 'big-next') return stepBig(1);
      const model = t.closest('[data-lr-model]'); if (model) return openModel?.(model.dataset.lrModel);
      if (big) { if (a) act(a, big.v); else if (t === $big || t.classList.contains('lr-big-screen')) closeBig(); return; }
      const tile = t.closest('[data-lr-far]'); if (tile) { const spot = where.get(tile.dataset.lrFar); if (spot) { gi = spot[0]; fi[gi] = spot[1]; over = -1; setFar(false); draw(); } return; }
      if (a === 'big') return openBig(current()); if (a) return void act(a, current());
      const strip = t.closest('[data-lr-strip]'); if (!strip) return; const i = Number(strip.dataset.lrStrip), f = t.closest('.lr-fr'), n = f ? Number(f.dataset.lrFr) : -1;
      if (i === gi && f && n === fi[i]) return openBig(current());
      gi = i; if (f) fi[i] = n; over = -1; draw();
    }, o);
    watch = new ResizeObserver(() => { if (groups.length) draw(); }); watch.observe(root);
  }

  function mount(element) {
    root = element; root.className = 'library-reel is-loading'; const mine = ++token;
    root.innerHTML = `<header class="lr-top"><div class="lr-where">${L('라이브러리 · 영상', 'Library · Videos')}<b><span data-lr-total></span></b></div>
      <label class="lr-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg><input type="search" autocomplete="off" spellcheck="false" placeholder="${L('장면, 프롬프트, 파일 이름으로 찾기', 'Find by scene, prompt or file name')}"><span class="lr-count"></span></label>
      <div class="lr-tools"><button type="button" data-lr-act="far">${L('멀리 보기', 'Far view')}</button><button type="button" data-lr-act="old">${L('예전 화면', 'Earlier screen')}</button></div></header>
      <div class="lr-strips"></div><div class="lr-cap"></div><div class="lr-rail"><div class="lr-ticks"></div><i class="lr-now"></i><div class="lr-peek"></div></div>
      <p class="lr-hint">${L('휠 · 날짜 넘기기　　Shift+휠, ← → · 같은 날의 영상 넘기기　　오른쪽 레일 끌기 · 처음부터 끝까지　　Z · 멀리 보기', 'Wheel · days　　Shift+wheel, ← → · videos of the day　　Drag the rail · start to end　　Z · far view')}<span class="lr-more">${L('　　나머지 영상을 읽는 중…', '　　reading the rest…')}</span></p>
      <div class="lr-empty"></div><p class="lr-loading">${L('영상을 불러오는 중…', 'Bringing your videos…')}</p>
      <div class="lr-far"><div class="lr-far-in"></div><div class="lr-float"><video muted loop playsinline></video></div></div><div class="lr-big"></div>`;
    const $ = s => root.querySelector(s);
    $strips = $('.lr-strips'); $cap = $('.lr-cap'); $rail = $('.lr-rail'); $ticks = $('.lr-ticks'); $now = $('.lr-now'); $peek = $('.lr-peek'); $far = $('.lr-far'); $farIn = $('.lr-far-in'); $float = $('.lr-float'); $big = $('.lr-big'); $find = $('.lr-find input'); $count = $('.lr-count'); $empty = $('.lr-empty');
    q = ''; found = null; farOn = false; big = null; groups = []; els = [];
    bind(); door.open = id => openById(id); door.close = () => { closeBig(true); };
    load(mine, remembered).catch(error => { if (mine === token && root) { root.classList.remove('is-loading'); $empty.innerHTML = `<h3>${L('영상을 불러오지 못했어요', 'The videos could not be read')}</h3><p>${esc(error.message)}</p>`; root.classList.add('is-empty'); } });
  }
  function unmount() {
    if (!root) return; remembered = current()?.id || remembered; ++token; off?.abort(); watch?.disconnect(); clearTimeout(playTimer); clearTimeout(farTimer); clearTimeout(findTimer);
    assetDelete.close(); assetMove.close(); root.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); });
    door.open = null; door.close = null; root.innerHTML = ''; root = null; groups = []; els = []; all = []; shown = []; big = null; farOn = false;
  }
  return { mount, unmount };
}
