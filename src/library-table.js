import { getLocale } from './i18n.js';
import { openReminique, memoryIcon } from './reminique.js';

// Library › Images as one table: every picture lies on a single surface. Distance is the only control —
// the wheel walks closer or steps back, dragging moves, and a picture you walk up to opens where it lies.
// Far away the screen draws tiny "far tiles" from a few sheets (backend/gallery-table.mjs); real thumbnails
// are asked for only for what is close. The old three-column screen stays as the place for tidying.
const H = 150, GAP = 18, CELL = 16, SHOOT_GAP = 8 * 60, SHOOT_MAX = 40;
const THUMB_BUDGET = 56e6, LIME = '#d8f36a';
const L = (ko, en) => getLocale() === 'ko' ? ko : en;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

import { relatedModelTarget, relatedPreviewUrl } from './related-assets.js';
import { createAssetDelete } from './asset-delete.js';
import { createGalleryModelSearch, hasLookupIdentity } from './gallery-model-search.js';
import { createGalleryFilenameLookup } from './gallery-filename-lookup.js';
import { createAssetMove } from './asset-move.js';
import { createAssetRecordRemoval } from './asset-record-remove.js';
import { createGalleryComparison } from './gallery-comparison.js';
import { createFolderPicker } from './folder-picker.js';
import { sourceProgress } from './asset-progress.js';
import { createMetadataWorkflowDraft } from './comfy-metadata-workflow.js';
import { imageGenerationSettings } from './image-generation-settings.js';
import { pageZoom } from './ui-geometry.js';
import { appRequest, appRequestInit } from './app-request.js';
export function createLibraryTable({ escapeHtml, toast, openImage, openVideo, openPromptReference, openCreate, door, openModel, openMotion, openStudio, openWorkflow, openMetadataWorkflow, openImageSettings }) {
  let root = null, canvas = null, ctx = null, events = null, raf = 0, alive = 0, statusTimer = 0, findTimer = 0, settleTimer = 0, resizeObserver = null;
  let data = null, units = [], islands = [], world = { w: 1, h: 1 }, by = 'time', query = '', searching = false;
  const ISLAND_GAP = 230, ROW_GAP = 330;
  let vw = 1, vh = 1, dpr = 1, frame = 0, anim = null, flight = 0, flying = false, hover = null, focus = null, drag = null;
  const cam = { x: 0, y: 0, k: 1 }; let remembered = null, landing = false, resume = false, doors = [];
  let sheets = [], sheetVersion = -1, tilesKey = '', snap = null, layoutMark = 0, sheetMark = 0;
  const thumbs = new Map(), pending = new Map(), failed = new Map(); let thumbPixels = 0, wanted = [], loading = 0, listMark = 0, freshTimer = 0, freshRun = false, watchTimer = 0;
  const $ = selector => root?.querySelector(selector);
  const esc = value => escapeHtml(String(value ?? ''));
  const number = value => Number(value).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
  const url = index => '/api/gallery/images/' + encodeURIComponent(data.ids[index]);
  const titled = name => name.replace(/(^|[\s.])([a-z])/g, (all, lead, letter) => lead + letter.toUpperCase());
  const modelName = index => titled(data.models[data.model[index]]) || L('모델 정보 없음', 'No model recorded');
  const schedule = () => { if (!raf && root) raf = requestAnimationFrame(draw); };

  // ---- what lies where ---------------------------------------------------------------
  function shoots() {
    // One shoot: neighbours in time from the same folder and model, each within eight minutes of the last.
    // While picking, a shoot you clicked lies spread out: each of its pictures stands alone and is picked by itself.
    const made = []; let current = null;
    for (let i = 0; i < data.ids.length; i++) {
      const last = current?.pics[current.pics.length - 1], alone = spread.size > 0 && spread.has(data.ids[i]);
      if (alone) { made.push({ pics: [i], top: i, x: 0, y: 0, w: 0, px: 0, py: 0, hit: true, island: null, alone: true }); current = null; continue; }
      if (current && data.folder[last] === data.folder[i] && data.model[last] === data.model[i] && data.t[last] - data.t[i] < SHOOT_GAP && current.pics.length < SHOOT_MAX) current.pics.push(i);
      else made.push(current = { pics: [i], top: i, x: 0, y: 0, w: 0, px: 0, py: 0, hit: true, island: null });
    }
    return made;
  }
  function groupOf(unit) {
    const i = unit.pics[0];
    if (by === 'model') { const name = data.models[data.model[i]]; return { key: 'm' + data.model[i], title: titled(name) || L('모델 정보 없음', 'No model recorded'), order: name ? '0' + name.toLocaleLowerCase() : '1' }; }
    if (by === 'folder') { const name = data.folderTop[data.folder[i]]; return { key: 'f' + name, title: name, order: name.toLocaleLowerCase() }; }
    if (by === 'shape') { const r = (data.w[i] || 1) / (data.h[i] || 1), k = r > 1.15 ? [L('가로', 'Landscape'), 1] : r < .87 ? [L('세로', 'Portrait'), 0] : [L('정사각', 'Square'), 2]; return { key: 's' + k[1], title: k[0], order: String(k[1]) }; }
    const d = new Date(data.t[i] * 1000), y = d.getFullYear(), m = d.getMonth();
    return { key: y + '-' + m, title: getLocale() === 'ko' ? `${m + 1}월` : MONTHS[m], sub: String(y), order: String(9e15 - new Date(y, m).getTime()) };
  }
  function layout() {
    const groups = new Map();
    for (const unit of units) { const g = groupOf(unit); let found = groups.get(g.key); if (!found) groups.set(g.key, found = { ...g, units: [] }); found.units.push(unit); }
    const made = [...groups.values()].sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : 0);
    let area = 0;
    for (const island of made) {
      let sum = 0; island.pics = 0;
      for (const unit of island.units) { const i = unit.top; unit.w = Math.round(H * clamp((data.w[i] || 1) / (data.h[i] || 1), .6, 1.9)); sum += (unit.w + GAP) * (H + GAP); island.pics += unit.pics.length; }
      island.w = clamp(Math.sqrt(sum * 1.75), 460, 1e6);
      let x = 0, y = 0; island.rows = [];
      let row = { y: 0, units: [] }; island.rows.push(row);
      for (const unit of island.units) {
        if (x + unit.w > island.w && x) { x = 0; y += H + GAP; row = { y, units: [] }; island.rows.push(row); }
        unit.lx = x; unit.ly = y; unit.island = island; row.units.push(unit); x += unit.w + GAP;
      }
      island.h = y + H; area += (island.w + ISLAND_GAP) * (island.h + ROW_GAP);
    }
    const target = Math.sqrt(area * (vw / Math.max(300, vh - 140)) * 1.08);
    let bx = 0, top = 0, rowH = 0, maxX = 0;
    for (const island of made) {
      if (bx && bx + island.w > target) { bx = 0; top += rowH + ROW_GAP; rowH = 0; }
      island.x = bx; island.y = top;
      for (const unit of island.units) { unit.x = bx + unit.lx; unit.y = top + unit.ly; }
      maxX = Math.max(maxX, bx + island.w); bx += island.w + ISLAND_GAP; rowH = Math.max(rowH, island.h);
    }
    islands = made; world = { w: maxX, h: top + rowH }; layoutMark++;
  }
  function arrange(next) {
    for (const unit of units) { unit.px = unit.x; unit.py = unit.y; }
    by = next; layout(); anim = { t0: performance.now(), ms: 950 }; hover = null;
    fly(fitCamera(light()), 950, false);
  }
  // Finding moves nothing: what matches stays lit, the rest steps back.
  // Names, models and folders are matched here at once. What a picture's prompt says and the tags on it are asked of the library, and light up when the answer comes. '#word' finds a tag only.
  let farHits = null, farFor = '', seekTimer = 0, seekRun = 0;
  function seek(done) {
    const q = query.trim(), run = ++seekRun; clearTimeout(seekTimer); if (farFor !== q) { farHits = null; farFor = ''; }
    if (!q || q === '★' || /^\.[a-z0-9]{2,5}$/i.test(q) || !data || farFor === q) return; const tag = q.startsWith('#') ? q.slice(1).trim() : '', shelf = q.startsWith('@') ? q.slice(1).trim().toLocaleLowerCase() : ''; if ((q.startsWith('#') && !tag) || (q.startsWith('@') && !shelf)) return;
    seekTimer = setTimeout(async () => {
      try {
        let collectionId = ''; if (shelf) { shelves = (await (await fetch('/api/gallery/collections?mediaType=image', { headers: { Accept: 'application/json' } })).json()).items || []; collectionId = (shelves.find(item => item.name.toLocaleLowerCase() === shelf) || shelves.find(item => item.name.toLocaleLowerCase().includes(shelf)))?.id || ''; if (!collectionId) { if (run === seekRun) { farHits = new Set(); farFor = q; done?.(); } return; } }
        const read = await (await fetch('/api/gallery/images?mediaType=image&only=ids&' + new URLSearchParams(shelf ? { collectionId } : tag ? { tag } : { q }), { headers: { Accept: 'application/json' } })).json();
        if (run !== seekRun || !root || !data || !Array.isArray(read.ids)) return;
        data.at ||= new Map(data.ids.map((id, i) => [id, i])); farHits = new Set(read.ids.map(id => data.at.get(id)).filter(i => i !== undefined)); farFor = q; done?.();
      } catch { /* names still match */ }
    }, 320);
  }
  function light() {
    const q = query.trim().toLocaleLowerCase(), kindOnly = /^\.[a-z0-9]{2,5}$/.test(q), tagOnly = q.startsWith('#') || q.startsWith('@'), far = farFor === query.trim() ? farHits : null; searching = Boolean(q); let box = null;
    for (const unit of units) {
      unit.hit = !q || (kindOnly ? unit.pics.some(i => data.files[i].toLocaleLowerCase().endsWith(q)) : q === '★' ? unit.pics.some(i => data.favoriteSet.has(i)) : (!tagOnly && unit.pics.some(i => (data.files[i] + ' ' + data.models[data.model[i]] + ' ' + data.folders[data.folder[i]]).toLocaleLowerCase().includes(q))) || (far ? unit.pics.some(i => far.has(i)) : false));
      if (q && unit.hit) box = box ? { x0: Math.min(box.x0, unit.x), y0: Math.min(box.y0, unit.y), x1: Math.max(box.x1, unit.x + unit.w), y1: Math.max(box.y1, unit.y + H) } : { x0: unit.x, y0: unit.y, x1: unit.x + unit.w, y1: unit.y + H };
    }
    const count = $('[data-lt-found]'); if (count) count.textContent = q ? L(`${number(units.reduce((n, u) => n + (u.hit ? u.pics.length : 0), 0))}장 비춤`, `${number(units.reduce((n, u) => n + (u.hit ? u.pics.length : 0), 0))} lit`) : '';
    if (picking) drawTray();
    return box;
  }

  // ---- the camera -----------------------------------------------------------------------
  function fitCamera(box, pad = 70) {
    if (!box) { const k0 = clamp(Math.min((vw - 140) / world.w, (vh - 250) / world.h), .008, 1.6); box = { x0: 0, y0: -70 / k0, x1: world.w, y1: world.h }; }
    const w = Math.max(1, box.x1 - box.x0), h = Math.max(1, box.y1 - box.y0), k = clamp(Math.min((vw - pad * 2) / w, (vh - 120 - pad) / h), .008, 1.6);
    return { k, x: (vw - w * k) / 2 - box.x0 * k, y: 100 + (vh - 100 - 40 - h * k) / 2 - box.y0 * k };
  }
  // The table never leaves the screen: you cannot walk off into the dark and lose it.
  function keepInView() {
    const w = world.w * cam.k, h = world.h * cam.k;
    cam.x = clamp(cam.x, vw * .35 - w, vw * .65); cam.y = clamp(cam.y, vh * .4 - h, vh * .62);
  }
  // Where the screen opens: close to the first piles (the newest pictures), large enough to look at.
  function nearCamera() {
    let count = 0, box = null;
    for (const island of islands) {
      if (box && (count >= 40 || island.y > box.y0 + 1)) break;
      box = box ? { ...box, x1: island.x + island.w, y1: Math.max(box.y1, island.y + island.h) } : { x0: island.x, y0: island.y, x1: island.x + island.w, y1: island.y + island.h }; count += island.units.length;
    }
    const k = clamp(Math.min((vw - 120) / (box.x1 - box.x0), (vh - 260) / (box.y1 - box.y0)), .95, 1.3);
    return { k, x: Math.max(60, (vw - (box.x1 - box.x0) * k) / 2) - box.x0 * k, y: 190 - box.y0 * k };
  }
  function fly(to, ms = 900, arc = true) {
    const from = { ...cam }, id = ++flight, t0 = performance.now(), cx = vw / 2, cy = vh / 2;
    const c0 = { x: (cx - from.x) / from.k, y: (cy - from.y) / from.k }, c1 = { x: (cx - to.x) / to.k, y: (cy - to.y) / to.k };
    const lift = arc ? clamp(Math.hypot(c1.x - c0.x, c1.y - c0.y) * Math.min(from.k, to.k) / 1400, 0, .62) : 0;
    flying = true;
    return new Promise(done => {
      const step = now => {
        if (id !== flight || !root) { done(false); return; }
        const t = clamp((now - t0) / ms, 0, 1), e = ease(t), k = Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * e) * (1 - lift * Math.sin(Math.PI * t));
        cam.k = k; cam.x = cx - (c0.x + (c1.x - c0.x) * e) * k; cam.y = cy - (c0.y + (c1.y - c0.y) * e) * k;
        if (t < 1) { schedule(); requestAnimationFrame(step); } else { Object.assign(cam, to); flying = false; schedule(); done(true); }
      };
      requestAnimationFrame(step);
    });
  }

  // ---- pictures: far tiles first, real thumbnails for what is close -------------------------
  function loadSheets(version) {
    sheetVersion = version;
    for (let page = 0; page < data.sheets; page++) {
      const image = new Image(); image.decoding = 'async';
      image.onload = () => { if (root && sheetVersion === version) { sheets[page] = image; sheetMark++; schedule(); } };
      image.src = `/api/gallery/table/sheets/${page}?mediaType=image&v=${encodeURIComponent(tilesKey + '-' + version)}`;
    }
  }
  function pump() {
    while (loading < 6 && wanted.length) {
      const want = wanted.shift(), index = want.index, have = thumbs.get(index);
      if (pending.has(index) || (have && (have.full || !want.full)) || (failed.get(index) || 0) > performance.now()) continue;
      const token = alive, mark = listMark; loading++; pending.set(index, true);
      fetch(url(index) + '/thumbnail').then(response => { if (!response.ok) throw new Error(String(response.status)); return response.blob(); })
        .then(blob => createImageBitmap(blob, want.full ? undefined : { resizeHeight: 168, resizeQuality: 'medium' }))
        .then(bitmap => {
          if (token !== alive || mark !== listMark) { bitmap.close(); return; }
          const old = thumbs.get(index); if (old) { thumbPixels -= old.bitmap.width * old.bitmap.height; old.bitmap.close(); }
          thumbs.set(index, { bitmap, full: Boolean(want.full), used: frame }); thumbPixels += bitmap.width * bitmap.height;
          if (thumbPixels > THUMB_BUDGET) { for (const [key, entry] of [...thumbs].sort((a, b) => a[1].used - b[1].used)) { if (thumbPixels <= THUMB_BUDGET * .8 || entry.used >= frame - 2) break; thumbPixels -= entry.bitmap.width * entry.bitmap.height; entry.bitmap.close(); thumbs.delete(key); } }
          schedule();
        }).catch(() => { if (mark === listMark) failed.set(index, performance.now() + 6000); })
        .finally(() => { if (token !== alive || mark !== listMark) return; pending.delete(index); loading--; pump(); });
    }
  }

  // ---- drawing -----------------------------------------------------------------------------
  function drawUnit(unit, x, y, k, want) {
    const sx = x * k + cam.x, sy = y * k + cam.y, sw = unit.w * k, sh = H * k;
    if (sx > vw || sy > vh || sx + sw < 0 || sy + sh < 0) return;
    const isFocus = focus?.unit === unit, index = unit.top, alpha = gone(index) ? .05 : focus ? (isFocus ? 1 : .09) : searching && !unit.hit ? .06 : 1;
    ctx.globalAlpha = alpha;
    if (sh > 64 && unit.pics.length > 1 && !isFocus && alpha === 1) {
      // the rest of the shoot, tucked under the top picture
      for (const [dx, dy, turn, tone] of [[5, 4, .035, '#232325'], [-4, 6, -.04, '#2b2b2e']]) { ctx.save(); ctx.translate(sx + sw / 2 + dx * Math.min(1.6, sh / 150), sy + sh / 2 + dy * Math.min(1.6, sh / 150)); ctx.rotate(turn); ctx.fillStyle = tone; ctx.fillRect(-sw / 2, -sh / 2, sw, sh); ctx.restore(); }
    }
    const entry = sh >= 26 ? thumbs.get(index) : null, round = sh > 56;
    if (round) { ctx.save(); ctx.beginPath(); ctx.roundRect(sx, sy, sw, sh, Math.min(8, sh * .045)); ctx.clip(); }
    if (entry) {
      entry.used = frame; const b = entry.bitmap, ratio = sw / sh, source = b.width / b.height;
      let cw = b.width, ch = b.height; if (source > ratio) cw = b.height * ratio; else ch = b.width / ratio;
      ctx.drawImage(b, (b.width - cw) / 2, (b.height - ch) / 2, cw, ch, sx, sy, sw, sh);
    } else {
      const sheet = sheets[Math.floor(index / (data.sheetCells * data.sheetCells))], cell = index % (data.sheetCells * data.sheetCells);
      if (sheet) ctx.drawImage(sheet, (cell % data.sheetCells) * CELL + .5, Math.floor(cell / data.sheetCells) * CELL + .5, CELL - 1, CELL - 1, sx, sy, sw, sh);
      else { ctx.fillStyle = '#1d1d1f'; ctx.fillRect(sx, sy, sw, sh); }
    }
    if (round) ctx.restore();
    if (sh >= 26 && alpha > .5) { const full = sh * dpr > 190; if (!entry || (full && !entry.full)) want.push({ index, full, d: Math.abs(sx + sw / 2 - vw / 2) + Math.abs(sy + sh / 2 - vh / 2) }); }
    if (sh > 64 && unit.pics.length > 1 && !isFocus) {
      const text = String(unit.pics.length), size = clamp(sh * .085, 10.5, 14); ctx.font = `600 ${size}px Inter, "Noto Sans KR", system-ui, sans-serif`;
      const tw = ctx.measureText(text).width + size * 1.1, th = size * 1.7, bx = sx + sw - tw - 6, byy = sy + sh - th - 6;
      ctx.fillStyle = 'rgba(12,12,13,.74)'; ctx.beginPath(); ctx.roundRect(bx, byy, tw, th, th / 2); ctx.fill();
      ctx.fillStyle = '#ecebe7'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText(text, bx + tw / 2, byy + th / 2 + .5);
    }
    if (sh > 40 && data.favoriteSet.has(index) && !isFocus) { ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(sx + 10, sy + 10, 3.5, 0, Math.PI * 2); ctx.fill(); }
    if (searching && unit.hit && sh > 12 && !focus) { ctx.strokeStyle = LIME; ctx.lineWidth = sh > 60 ? 2 : 1; ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2); }
    if (hover === unit && !focus) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(sx - 2, sy - 2, sw + 4, sh + 4, round ? 9 : 2); ctx.stroke(); }
  }
  // Far away a picture is a few pixels: nothing but its far tile is drawn, so ten thousand of them stay quick.
  function drawFar(unit, x, y, k) {
    const sx = x * k + cam.x, sy = y * k + cam.y, sw = unit.w * k, sh = H * k;
    if (sx > vw || sy > vh || sx + sw < 0 || sy + sh < 0) return;
    const index = unit.top, cells = data.sheetCells * data.sheetCells, sheet = sheets[(index / cells) | 0], cell = index % cells, dim = focus ? unit !== focus.unit : searching && !unit.hit;
    if (dim) ctx.globalAlpha = focus ? .09 : .06; if (gone(index)) ctx.globalAlpha = .05;
    if (sheet) ctx.drawImage(sheet, (cell % data.sheetCells) * CELL + .5, ((cell / data.sheetCells) | 0) * CELL + .5, CELL - 1, CELL - 1, sx, sy, sw, sh);
    else { ctx.fillStyle = '#1d1d1f'; ctx.fillRect(sx, sy, sw, sh); }
    if (dim) ctx.globalAlpha = 1;
    else if (hover === unit) { ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.5; ctx.strokeRect(sx - 2, sy - 2, sw + 4, sh + 4); }
  }
  // Seen from far away the whole table is one picture: it is painted once and reused until something on it changes.
  function snapshot() {
    const scale = Math.min(fitCamera().k * 2.2, 8000 / Math.max(1, world.w), 8000 / Math.max(1, world.h)) * dpr, key = [layoutMark, sheetMark, query.trim().toLocaleLowerCase(), vw, vh, dpr].join('|');
    if (snap?.key === key) return snap;
    const made = snap?.canvas || document.createElement('canvas'); made.width = Math.max(1, Math.ceil(world.w * scale)); made.height = Math.max(1, Math.ceil(world.h * scale));
    const pen = made.getContext('2d'), cells = data.sheetCells * data.sheetCells; pen.imageSmoothingQuality = 'low'; pen.clearRect(0, 0, made.width, made.height);
    for (const unit of units) {
      const index = unit.top, sheet = sheets[(index / cells) | 0], cell = index % cells; pen.globalAlpha = gone(index) ? .05 : searching && !unit.hit ? .06 : 1;
      if (sheet) pen.drawImage(sheet, (cell % data.sheetCells) * CELL + .5, ((cell / data.sheetCells) | 0) * CELL + .5, CELL - 1, CELL - 1, unit.x * scale, unit.y * scale, unit.w * scale, H * scale);
      else { pen.fillStyle = '#1d1d1f'; pen.fillRect(unit.x * scale, unit.y * scale, unit.w * scale, H * scale); }
    }
    return snap = { canvas: made, key, k: scale / dpr };
  }
  function draw(now) {
    raf = 0; if (!root || !data) return; frame++; const started = performance.now();
    const k = cam.k, want = [], far = H * k < 12, paint = far ? drawFar : drawUnit;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, vw, vh); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = far || flying || anim ? 'low' : 'high'; ctx.globalAlpha = 1;
    let a = 1; if (anim) { a = ease(clamp((now - anim.t0) / anim.ms, 0, 1)); if (now - anim.t0 >= anim.ms) anim = null; }
    const whole = a >= 1 && !focus && islands.length ? snapshot() : null;
    if (whole && k <= whole.k * 1.02) {
      ctx.drawImage(whole.canvas, cam.x, cam.y, world.w * k, world.h * k);
      if (hover) { const sx = hover.x * k + cam.x, sy = hover.y * k + cam.y; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.5; ctx.strokeRect(sx - 2, sy - 2, hover.w * k + 4, H * k + 4); }
    }
    else if (a < 1) { ctx.imageSmoothingEnabled = false; for (const unit of units) paint(unit, unit.px + (unit.x - unit.px) * a, unit.py + (unit.y - unit.py) * a, k, want); }
    else {
      const x0 = -cam.x / k, y0 = -cam.y / k, x1 = (vw - cam.x) / k, y1 = (vh - cam.y) / k;
      for (const island of islands) {
        if (island.x > x1 || island.x + island.w < x0 || island.y > y1 || island.y + island.h < y0) continue;
        const first = Math.max(0, Math.floor((y0 - island.y - H) / (H + GAP))), last = Math.min(island.rows.length - 1, Math.floor((y1 - island.y) / (H + GAP)));
        for (let r = first; r <= last; r++) for (const unit of island.rows[r].units) { if (unit.x > x1) break; if (unit.x + unit.w < x0 || unit === focus?.unit) continue; paint(unit, unit.x, unit.y, k, want); }
      }
      if (focus) drawUnit(focus.unit, focus.unit.x, focus.unit.y, k, want);
    }
    if (a >= 1 && !focus && (chosenUnits.length || marquee)) {
      ctx.globalAlpha = 1; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      for (const unit of chosenUnits) {
        const sx = unit.x * k + cam.x, sy = unit.y * k + cam.y, sw = unit.w * k, sh = H * k; if (sx > vw || sy > vh || sx + sw < 0 || sy + sh < 0) continue;
        ctx.fillStyle = 'rgba(216,243,106,.2)'; ctx.fillRect(sx, sy, sw, sh); ctx.strokeStyle = LIME; ctx.lineWidth = sh > 60 ? 2.5 : 1.5; ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2);
        if (sh > 44) {
          const r = clamp(sh * .07, 9, 13), cx = sx + r + 7, cy = sy + r + 7; ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#141412'; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(cx - r * .42, cy + r * .02); ctx.lineTo(cx - r * .1, cy + r * .34); ctx.lineTo(cx + r * .44, cy - r * .3); ctx.stroke();
          if (unit.sel < unit.pics.length) { const text = `${unit.sel}/${unit.pics.length}`; ctx.font = '600 11.5px Inter, "Noto Sans KR", system-ui, sans-serif'; const tw = ctx.measureText(text).width + 14; ctx.fillStyle = 'rgba(12,12,13,.8)'; ctx.beginPath(); ctx.roundRect(cx + r + 5, cy - 10, tw, 20, 10); ctx.fill(); ctx.fillStyle = LIME; ctx.fillText(text, cx + r + 12, cy + .5); }
        }
      }
      if (marquee) { const x = Math.min(marquee.x0, marquee.x1), y = Math.min(marquee.y0, marquee.y1), w = Math.abs(marquee.x1 - marquee.x0), h = Math.abs(marquee.y1 - marquee.y0); ctx.fillStyle = 'rgba(216,243,106,.1)'; ctx.fillRect(x, y, w, h); ctx.strokeStyle = LIME; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, w, h); }
    }
    ctx.globalAlpha = focus ? .14 : a < 1 ? Math.abs(a - .5) * 2 : 1;
    // group names keep their size on screen however far away you are
    const big = clamp(170 * k + 14, 17, 34), small = clamp(big * .4, 11, 13);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const over = ROW_GAP * k < 64;
    for (const island of islands) {
      const sx = island.x * k + cam.x, sy = island.y * k + cam.y, iw = island.w * k, ih = island.h * k;
      if (sx > vw || sy - 70 > vh || sx + iw < 0 || sy + ih < 0) continue;
      const count = `${island.sub ? island.sub + ' · ' : ''}${L(`${number(island.pics)}장`, number(island.pics))}`;
      if (over) {
        // far away the name lies over the corner of its pile, so the piles can sit close together
        if (iw < 74 || ih < 34) continue;
        const size = clamp(iw * .09, 12, 19); ctx.font = `650 ${size}px Inter, "Noto Sans KR", system-ui, sans-serif`;
        const title = fit(island.title, iw - 34), tw = ctx.measureText(title).width; ctx.font = `400 ${Math.max(10.5, size * .62)}px Inter, "Noto Sans KR", system-ui, sans-serif`;
        const extra = tw + ctx.measureText(count).width + 44 < iw ? count : '', cw = extra ? ctx.measureText(extra).width + 8 : 0, ph = size * 1.75, px = sx + 5, py = Math.max(sy + 5, Math.min(84, sy + ih - ph - 5));
        ctx.fillStyle = 'rgba(12,12,13,.84)'; ctx.beginPath(); ctx.roundRect(px, py, tw + cw + 26, ph, ph / 2); ctx.fill();
        ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(px + 11, py + ph / 2, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.textBaseline = 'middle'; ctx.fillStyle = '#9a988f'; if (extra) ctx.fillText(extra, px + 26 + tw - 2, py + ph / 2 + .5);
        ctx.font = `650 ${size}px Inter, "Noto Sans KR", system-ui, sans-serif`; ctx.fillStyle = '#f1efe8'; ctx.fillText(title, px + 19, py + ph / 2 + .5); ctx.textBaseline = 'alphabetic';
        continue;
      }
      const room = (island.w + ISLAND_GAP * .7) * k - 22; if (sy < -10 || room < 26) continue;
      ctx.fillStyle = LIME; ctx.beginPath(); ctx.arc(sx + 4, sy - small - big * .62 - 12, big > 26 ? 3.5 : 2.5, 0, Math.PI * 2); ctx.fill();
      ctx.font = `650 ${big}px Inter, "Noto Sans KR", system-ui, sans-serif`; ctx.fillStyle = '#f1efe8'; ctx.fillText(fit(island.title, room - 18), sx + 18, sy - small - 22);
      ctx.font = `400 ${small}px Inter, "Noto Sans KR", system-ui, sans-serif`; ctx.fillStyle = '#9a988f';
      ctx.fillText(fit(`${island.sub ? island.sub + ' · ' : ''}${L(`촬영 ${number(island.units.length)}번 · ${number(island.pics)}장`, `${number(island.units.length)} shoots · ${number(island.pics)} pictures`)}`, room), sx + 1, sy - 12);
    }
    ctx.globalAlpha = 1;
    if (want.length && !flying && !anim) { want.sort((p, q) => p.d - q.d); wanted = want.slice(0, 260); pump(); } else if (flying || anim) wanted = [];
    if (anim) schedule();
    canvas.dataset.ltDrawMs = (performance.now() - started).toFixed(1);
  }
  function fit(text, room) {
    if (ctx.measureText(text).width <= room) return text;
    let cut = text.length; while (cut > 1 && ctx.measureText(text.slice(0, cut) + '…').width > room) cut--;
    return text.slice(0, cut) + '…';
  }
  function unitAt(px, py) {
    if (anim) return null; const x = (px - cam.x) / cam.k, y = (py - cam.y) / cam.k;
    for (const island of islands) {
      if (x < island.x || x > island.x + island.w || y < island.y || y > island.y + island.h) continue;
      const row = island.rows[Math.floor((y - island.y) / (H + GAP))]; if (!row || y - island.y - row.y > H) return null;
      return row.units.find(unit => x >= unit.x && x <= unit.x + unit.w) || null;
    }
    return null;
  }

  // ---- the landing: a wall dealt from the whole library, different on every visit ---------
  // It answers before you go anywhere: a word typed or a pile pointed at re-deals the wall with what is there.
  const WALL = [[4, 1, 1, 1], [5, 1, 2, 2], [7, 1, 1, 1], [8, 1, 2, 1], [10, 1, 1, 2], [11, 1, 2, 1], [4, 2, 1, 1], [7, 2, 1, 1], [8, 2, 1, 1], [9, 2, 1, 1], [11, 2, 1, 1], [12, 2, 1, 1],
    [1, 3, 1, 1], [2, 3, 2, 2], [4, 3, 2, 1], [6, 3, 1, 1], [7, 3, 2, 2], [9, 3, 1, 1], [10, 3, 1, 1], [11, 3, 2, 2], [1, 4, 1, 1], [4, 4, 1, 1], [5, 4, 2, 1], [9, 4, 2, 1],
    [1, 5, 2, 2], [3, 5, 1, 1], [4, 5, 2, 1], [6, 5, 2, 2], [8, 5, 1, 1], [9, 5, 1, 1], [10, 5, 3, 2], [3, 6, 1, 1], [4, 6, 1, 1], [5, 6, 1, 1], [8, 6, 2, 1]];
  // A small library gets fewer, larger places: a wall never repeats a picture to look full.
  const WALL_MID = [[4, 1, 3, 2], [7, 1, 2, 2], [9, 1, 2, 2], [11, 1, 2, 2], [1, 3, 3, 2], [4, 3, 2, 2], [6, 3, 3, 2], [9, 3, 2, 2], [11, 3, 2, 2], [1, 5, 2, 2], [3, 5, 3, 2], [6, 5, 2, 2], [8, 5, 3, 2], [11, 5, 2, 2]];
  const WALL_FEW = [[4, 1, 5, 4], [9, 1, 4, 2], [9, 3, 4, 2], [1, 3, 3, 4], [4, 5, 5, 2], [9, 5, 4, 2]];
  let wallPool = [], wallTimer = 0, wallHold = 0, previewTimer = 0, wallShape = null, wallStill = false;
  function shapeWall(shape) {
    if (shape === wallShape && $('[data-lt-wall] .lt-cell')) return; wallShape = shape; const wall = $('[data-lt-wall]');
    for (const cell of [...wall.querySelectorAll('.lt-cell')]) cell.remove();
    wall.insertAdjacentHTML('beforeend', shape.map(([c, r, w, h]) => `<button type="button" class="lt-cell is-bare" data-lt-land-pic data-c="${c}" data-r="${r}" data-wide="${w * 1.25 > h * 1.6 ? 1 : 0}"${w * h >= 4 ? ' data-big="1"' : ''} style="grid-column:${c}/span ${w};grid-row:${r}/span ${h};--d:${((c + r * 1.6) * .026).toFixed(3)}s;--hue:${(c * 47 + r * 83) % 360}"><span class="lt-cap"></span></button>`).join(''));
  }
  const anyOf = list => list[Math.floor(Math.random() * list.length)];
  function pick(wide, used) {
    for (let n = 0; n < 16; n++) { const unit = anyOf(wallPool); if (!used.has(unit) && (n > 10 || (unit.w / H > 1.1) === wide)) return unit; }
    return wallPool.find(unit => !used.has(unit)) || anyOf(wallPool);
  }
  function setCell(cell, unit, delay = 0) {
    const img = new Image(), when = new Date(data.t[unit.top] * 1000); img.alt = ''; img.draggable = false; img.style.transitionDelay = `${delay}ms`; cell.unit = unit; cell.classList.remove('is-bare');
    cell.querySelector('.lt-cap').textContent = `${getLocale() === 'ko' ? `${when.getFullYear()}년 ${when.getMonth() + 1}월 ${when.getDate()}일` : `${MONTHS[when.getMonth()]} ${when.getDate()}, ${when.getFullYear()}`} · ${modelName(unit.top)}`;
    img.onload = () => {
      img.onload = null; if (!root || cell.unit !== unit) return; const old = [...cell.querySelectorAll('img')]; cell.append(img);
      requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add('is-in')));
      setTimeout(() => { img.style.transitionDelay = ''; for (const item of old) item.remove(); }, delay + 1200);
      // A large place shows the thumbnail at once and sharpens when the original has arrived.
      if (cell.dataset.big) { const sharp = new Image(); sharp.onload = () => { if (root && cell.unit === unit && img.isConnected) img.src = sharp.src; }; sharp.src = `${url(unit.top)}/file`; }
    };
    img.src = `${url(unit.top)}/thumbnail`;
  }
  function deal(list) {
    wallPool = list; const distinct = [...new Set(list)], count = distinct.length;
    shapeWall(count >= WALL.length ? WALL : count >= WALL_MID.length ? WALL_MID : WALL_FEW);
    const cells = [...$('[data-lt-wall]').querySelectorAll('.lt-cell')], used = new Set(); wallStill = count <= cells.length;
    if (wallStill) for (let i = distinct.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [distinct[i], distinct[j]] = [distinct[j], distinct[i]]; }
    cells.forEach((cell, i) => {
      const unit = wallStill ? distinct[i] : pick(cell.dataset.wide === '1', used), delay = (Number(cell.dataset.c) + Number(cell.dataset.r) * 1.6) * 26;
      if (!unit) { cell.unit = null; cell.classList.add('is-bare'); cell.querySelector('.lt-cap').textContent = ''; for (const img of [...cell.querySelectorAll('img')]) img.remove(); return; }
      used.add(unit); setCell(cell, unit, delay);
    });
  }
  // The usual wall: what you made lately mixed with pictures from anywhere in the library.
  function usualPool() { if (units.length <= WALL.length) return units.slice(); const pool = units.slice(0, 36); for (let n = 0; n < 220; n++) pool.push(anyOf(units)); return pool; }
  function say(text) { const line = $('[data-lt-land-say]'); if (line) line.textContent = text || L('이름 · 모델 · 폴더를 쓰면 벽이 먼저 보여 줘요', 'Type a name, model or folder and the wall shows it first'); }
  function buildLanding() {
    const total = data.ids.length, few = units.length < WALL_MID.length;
    $('[data-lt-total]').textContent = L(`${number(total)}장`, `${number(total)} pictures`);
    doors = [];
    const first = islands[0]; if (first && by === 'time') doors.push({ kind: 'time', key: first.key, title: getLocale() === 'ko' ? `${first.sub}년 ${first.title}` : `${first.title} ${first.sub}`, count: first.pics, all: first.units });
    if (data.favoriteSet.size) doors.push({ kind: 'favorite', title: L('즐겨찾기', 'Favourites'), count: data.favoriteSet.size, all: units.filter(unit => unit.pics.some(i => data.favoriteSet.has(i))) });
    const counts = new Map(); for (const unit of units) { const m = data.model[unit.pics[0]]; if (!data.models[m]) continue; let row = counts.get(m); if (!row) counts.set(m, row = { kind: 'model', key: 'm' + m, title: titled(data.models[m]), count: 0, all: [] }); row.count += unit.pics.length; row.all.push(unit); }
    doors.push(...[...counts.values()].sort((a, b) => b.count - a.count).slice(0, (few ? 3 : 6) - doors.length));
    const note = !total ? L('아직 그림이 없어요 · 만들면 이 벽에 걸려요', 'No pictures yet · what you make hangs on this wall')
      : few ? L('장의 그림 · 만들수록 벽이 채워져요', 'pictures · the wall fills as you make more')
      : L('장의 그림 · 벽은 들를 때마다 다르게 뽑아요', 'pictures · a different wall every visit');
    const make = `<button type="button" class="lt-make" data-lt-create>${L('그림 만들러 가기', 'Make a picture')}</button>`;
    wallShape = null; root.classList.toggle('is-empty', !total);
    $('[data-lt-wall]').innerHTML = `<div class="lt-word">
        <small><button type="button" data-lt-descend title="${L('전체를 표로 보기', 'See them all on the table')}">${L('라이브러리 · 이미지', 'Library · Images')}</button></small>
        <b>${number(total)}</b>
        <span>${note}</span>
        ${total ? `<input data-lt-land-q type="text" placeholder="${L('찾는 것을 써 보세요', 'Type what you are looking for')}" title="${L('파일 이름·모델·폴더, 프롬프트에 든 말로 찾아요. #을 붙이면 그 태그가 붙은 그림만, @을 붙이면 그 컬렉션에 든 그림만, .png처럼 쓰면 그 형식의 그림만 찾아요', 'Finds by file name, model, folder and words in the prompt. Start with # for a tag only, @ for a collection only, or write .png for that format only')}" autocomplete="off" spellcheck="false"><em data-lt-land-say></em>` : ''}
        <nav>${doors.map((door, i) => `<button type="button" data-lt-door="${i}">${esc(door.title)}<i>${number(door.count)}</i></button>`).join('')}${few ? make : ''}${!total ? `<button type="button" data-lt-folders>${L('폴더 등록하기', 'Register a folder')}</button>` : ''}</nav>
      </div>`;
    say(); deal(usualPool());
    clearInterval(wallTimer); wallTimer = setInterval(() => {
      if (!root) { clearInterval(wallTimer); return; } if (!landing || wallStill || document.hidden || Date.now() < wallHold || root.querySelector('.lt-cell:hover')) return;
      const cells = [...$('[data-lt-wall]').querySelectorAll('.lt-cell')], cell = anyOf(cells), used = new Set(cells.map(item => item.unit)); setCell(cell, pick(cell.dataset.wide === '1', used));
    }, 2400);
  }
  function showLanding(instant = false) {
    if (!data) return; if (focus) closeFocus(false);
    if (query) { query = ''; const input = $('[data-lt-q]'); if (input) input.value = ''; light(); }
    // Stepping down puts you where you last stood; only a first visit starts at the newest pictures.
    landing = true; hover = null; if (instant && units.length) Object.assign(cam, remembered && remembered.count === data.ids.length && remembered.by === by ? remembered.cam : nearCamera()); buildLanding(); root.classList.add('is-landing'); root.classList.remove('is-arrived');
    requestAnimationFrame(() => requestAnimationFrame(() => { root?.classList.add('is-arrived'); $('[data-lt-land-q]')?.focus({ preventScroll: true }); }));
    if (units.length) schedule();
  }
  function descend(to) { if (!landing || !units.length) return; landing = false; clearInterval(wallTimer); clearTimeout(previewTimer); root.classList.remove('is-landing', 'is-arrived'); if (to) return fly(to, 1050, false); schedule(); }
  // What the wall shows for a word: the same matching the table uses to light pictures.
  function wallFind(value) {
    query = value.trim(); const main = $('[data-lt-q]'); if (main) main.value = query; seek(() => { if (root && landing && query === value.trim()) wallShow(); }); return wallShow();
  }
  function wallShow() {
    const box = light(); wallHold = Date.now() + 6000;
    if (!query) { say(); deal(usualPool()); return null; }
    if (!units.length) return null;
    const hits = units.filter(unit => unit.hit); let count = 0; for (const unit of hits) count += unit.pics.length;
    say(hits.length ? L(`${number(count)}장을 찾았어요 · Enter를 누르면 책상의 그 자리로 가요`, `${number(count)} found · press Enter to go to where they lie`) : L('맞는 그림이 없어요', 'Nothing matches'));
    if (hits.length) deal(hits); return box;
  }
  async function throughDoor(door) {
    if (door.kind === 'favorite') { query = '★'; const input = $('[data-lt-q]'); if (input) input.value = '★'; const box = light(); descend(box ? fitCamera(box, 150) : undefined); return; }
    if (door.kind !== by) { for (const unit of units) { unit.px = unit.x; unit.py = unit.y; } by = door.kind; layout(); anim = { t0: performance.now(), ms: 950 }; for (const item of $('[data-lt-arrange]').children) item.classList.toggle('is-on', item.dataset.ltBy === by); moveSeg(); }
    const island = islands.find(item => item.key === door.key); if (!island) { descend(); return; }
    const k = clamp(Math.min((vw - 160) / island.w, (vh - 300) / island.h), .62, 1.2);
    descend({ k, x: Math.max(70, (vw - island.w * k) / 2) - island.x * k, y: 200 - island.y * k });
  }

  // ---- a picture you have walked up to ----------------------------------------------------
  function heroBox(unit) {
    const k = Math.min((vh - 230) / H, vw * .4 / unit.w), w = unit.w * k, h = H * k;
    return { x: Math.max(64, vw * .25 - w / 2), y: Math.max(96, (vh - h) / 2 - 16), w, h, k };
  }
  async function openFocus(unit, before, instant = false) {
    const box = heroBox(unit), target = { k: box.k, x: box.x - unit.x * box.k, y: box.y - unit.y * box.k };
    focus = { unit, pic: unit.top, before: focus?.before || before, box }; hover = null;
    root.classList.add('is-focused'); root.classList.remove('is-settled'); $('[data-lt-threads]').innerHTML = ''; $('[data-lt-hero]').classList.remove('is-in');
    $('[data-lt-tint]').style.backgroundImage = `url("${url(unit.top)}/thumbnail")`;
    const far = Math.abs(Math.log(target.k / cam.k)) + Math.hypot(target.x - cam.x, target.y - cam.y) / 900;
    // Coming back to a picture you had open, you stand before it at once: the flight is for going somewhere new.
    if (instant) { Object.assign(cam, target); schedule(); }
    const arrived = instant || await fly(target, clamp(520 + far * 170, 620, 1250));
    if (!arrived || focus?.unit !== unit) return;
    gather();
  }
  function closeFocus(goBack = true) {
    const was = focus; if (!was) return; if (was.asked) { was.asked = false; door?.closed?.(); } closeMore(); nameLookup.stop(); focus = null;
    root.classList.remove('is-focused', 'is-settled'); $('[data-lt-threads]').innerHTML = ''; $('[data-lt-hero]').classList.remove('is-in');
    if (goBack) { const unit = was.unit, k = cam.k * .42; fly(was.before && was.before.k < cam.k * .8 ? was.before : { k, x: vw / 2 - (unit.x + unit.w / 2) * k, y: vh / 2 - (unit.y + H / 2) * k }, 760, false); } else schedule();
  }
  // ---- the models a picture was made with: shown, opened, found and linked ---------------------
  async function ask(path, method = 'GET', body) {
    return appRequest(path, { method, body, cache: 'no-store' });
  }
  function modelsChanged(detail, whole) {
    const token = focus; if (!token?.detail || token.detail.id !== detail.id) return;
    token.detail = whole ? detail : { ...token.detail, relations: detail.relations, summary: detail.summary, modelLinksRevision: detail.modelLinksRevision ?? token.detail.modelLinksRevision };
    drawModels(token.detail); placeKin();
  }
  const nameLookup = createGalleryFilenameLookup({ request: ask, getDetail: () => focus?.detail, onDetail: detail => modelsChanged(detail, false), onError: error => toast?.(error.message, { kind: 'error' }) });
  const modelSearch = createGalleryModelSearch({ request: ask, getDetail: () => focus?.detail, openModel: id => { resume = true; openModel?.(id); }, onLinked: detail => { nameLookup.stop(); modelsChanged(detail, true); toast?.(L('모델을 연결했어요', 'Model linked'), { kind: 'success' }); } });
  async function unlinkModel(key) {
    const d = focus?.detail; if (!d || linking || !d.relations?.some(r => r.referenceKey === key && r.userLink)) return; linking = true; nameLookup.stop();
    try { modelsChanged(await ask(`/api/gallery/images/${encodeURIComponent(d.id)}/model-links`, 'DELETE', { referenceKey: key, modelLinksRevision: d.modelLinksRevision }), true); toast?.(L('연결을 해제했어요', 'Link removed'), { kind: 'success' }); }
    catch (error) { toast?.(error.message, { kind: 'error' }); } finally { linking = false; }
  }
  // A file of the same name found on Civitai is only offered; the answer is kept per file name on the server.
  async function answerMatch(key, choice, modelId) {
    const d = focus?.detail; if (!d || linking) return; linking = true; nameLookup.stop();
    try { modelsChanged(await ask(`/api/gallery/images/${encodeURIComponent(d.id)}/model-lookup`, 'POST', { referenceKey: key, choice, ...(modelId ? { modelId } : {}) }), true); if (focus?.checking) nameLookup.start(); toast?.(choice === 'confirmed' ? L('이 모델로 연결했어요 · 같은 파일을 쓴 다른 그림에도 적용돼요', 'Linked · this also holds for other pictures made with the same file') : choice === 'refused' ? L('연결하지 않았어요 · 같은 파일을 쓴 다른 그림에도 묻지 않아요', 'Not linked · other pictures made with the same file will not ask either') : L('답을 지웠어요', 'Answer cleared'), { kind: 'success' }); }
    catch (error) { toast?.(error.message, { kind: 'error' }); } finally { linking = false; }
  }
  async function resolveModels(button) {
    const d = focus?.detail; if (!d || linking) return; linking = true; button.disabled = true; button.textContent = L('확인하는 중…', 'Checking…');
    try { modelsChanged(await ask(`/api/gallery/images/${encodeURIComponent(d.id)}/resolve`, 'POST', {}), true); }
    catch (error) { toast?.(error.message, { kind: 'error' }); if (focus?.detail === d) drawModels(d); } finally { linking = false; }
  }
  let linking = false;
  function drawModels(detail) {
    const kin = $('[data-lt-kin]'), links = (detail.relations || []).filter(r => r.reference?.name);
      const spot = kin.querySelector('[data-lt-models]');
      if (spot && links.length) {
        const order = kind => { const k = String(kind || '').toLowerCase(); return /lora|lycoris|locon/.test(k) ? 1 : !k || /checkpoint|diffusion|unet|model/.test(k) ? 0 : 2; };
        const names = { vae: 'VAE', text_encoder: L('글 읽는 모델', 'Text encoder'), clip: L('글 읽는 모델', 'Text encoder') }, count = [0, 0, 0];
        // While checking, what there is to judge comes first; the count by kind is unaffected.
        const asks = r => focus?.checking && !r.userLink && !r.remote && !relatedModelTarget(r).local && ((r.candidates || []).some(c => c.offer) || r.filenameLookup?.status === 'matched' && r.filenameLookup.proposal) ? 0 : 1;
        const sorted = links.map((r, i) => ({ r, i, o: order(r.reference.kind), q: asks(r) })).sort((a, b) => a.q - b.q || a.o - b.o || a.i - b.i);
        spot.innerHTML = sorted.map(({ r, o }) => {
          count[o]++; const link = relatedModelTarget(r), file = r.reference.name.split(/[\\/]/).pop().replace(/\.(safetensors|ckpt|pt|gguf)$/i, ''), seen = r.filenameLookup || {}, checking = !!focus?.checking, quiet = !r.userLink && !link.local && !r.remote, cand = quiet ? (r.candidates || []).find(c => c.offer) : null, mine = checking ? cand : null, said = null, offer = checking && quiet && !cand && seen.status === 'matched' && seen.proposal ? seen.proposal : null, named = !!cand, turned = quiet && !cand ? (r.localAnswers || []).find(a => a.choice === 'refused') : null, byName = !r.userLink && String(link.local?.basis || '').startsWith('filename · confirmed'), name = r.remote?.name || link.local?.name || file;
          const preview = relatedPreviewUrl(r.remote?.previewUrl || offer?.previewUrl);
          const looking = checking && quiet && !cand ? { queued: L('Civitai에서 이름으로 찾는 중…', 'Looking it up on Civitai by name…'), searching: L('Civitai에서 이름으로 찾는 중…', 'Looking it up on Civitai by name…'), 'not-found': L('이름이 같은 파일을 찾지 못함', 'No file of that name found'), ambiguous: L('이름이 같은 파일이 여럿 · 찾기로 골라요', 'Several files of that name · choose with Find'), incomplete: L('다 찾지 못함 · 찾기로 골라요', 'Search incomplete · choose with Find'), error: L('지금은 이름으로 찾을 수 없음', 'Lookup unavailable right now'), refused: L('Civitai의 같은 이름 파일은 아니라고 함', 'You said the Civitai file of this name is not it') }[seen.status] || '' : '';
          const where = quiet && !mine && !offer ? looking : byName ? L('내 라이브러리 · 이름으로 확인함', 'In my library · confirmed by name') : mine ? L(`내 라이브러리의 '${mine.name}'일까요? 파일 이름이 같아요`, `Is it '${mine.name}' in my library? The file name is the same`) : !r.userLink && link.local && said?.choice === 'confirmed' && said.modelId === link.local.id ? L('내 라이브러리 · 파일 이름이 같음 · 맞다고 확인함', 'In my library · same file name · you confirmed it') : offer ? L(`Civitai의 '${offer.name}'일까요? 파일 이름이 같아요`, `Is it '${offer.name}' on Civitai? The file name is the same`) : !r.userLink && !link.local && !r.remote && seen.status === 'refused' ? L('이름이 같은 Civitai 파일은 아니라고 했어요', 'You said the Civitai file of this name is not it') : !r.userLink && !link.local && r.remote?.basis === 'filename' ? L('Civitai · 파일 이름이 같음 · 맞다고 확인함', 'Civitai · same file name · you confirmed it') : r.userLink ? L(link.local ? '직접 연결 · 내 라이브러리' : '직접 연결 · Civitai', link.local ? 'Linked by you · in my library' : 'Linked by you · Civitai') : looking || (link.local?.basis === 'filename' ? L('내 라이브러리 · 파일 이름이 같음', 'In my library · same file name') : !link.local && r.remote?.basis === 'filename' ? L('Civitai · 파일 이름이 같음', 'Civitai · same file name') : '') || { local: L('내 라이브러리', 'In my library'), remote: 'Civitai', review: L('후보 확인 필요', 'Needs a check'), unresolved: L('연결된 모델 없음', 'Not linked') }[link.state];
          const can = r.canLink && r.referenceKey && detail.modelLinksRevision, key = esc(r.referenceKey || '');
          const answer = (choice, label, model = '') => `<button type="button" data-lt-match="${choice}" data-key="${key}"${model ? ` data-model="${esc(model)}"` : ''}>${label}</button>`;
          const tools = (byName && r.referenceKey ? answer('clear', L('확인 취소', 'Take back'), link.local.id) : '') + (turned && checking && r.referenceKey ? answer('clear', L('아니라고 한 내 파일 다시 보기', 'See my file I said no to again'), turned.modelId) : '') + (mine && r.referenceKey ? answer('confirmed', L('맞아요', 'Yes, it is'), mine.id) + answer('refused', L('아니에요', 'No'), mine.id) : !r.userLink && r.referenceKey && said && (said.choice === 'refused' ? !link.local : said.modelId === link.local?.id) ? answer('clear', said.choice === 'refused' ? L('내 파일 다시 묻기', 'Ask about my file again') : L('확인 취소', 'Take back'), said.modelId) : '') + (offer && can ? answer('confirmed', L('맞아요', 'Yes, it is')) + answer('refused', L('아니에요', 'No')) : !r.userLink && !link.local && can && (seen.status === 'refused' || (r.remote?.basis === 'filename' && seen.confirmed)) ? answer('clear', seen.status === 'refused' ? L('다시 묻기', 'Ask again') : L('확인 취소', 'Take back')) : '') + (link.state === 'review' && openModel && !named ? link.candidates.slice(0, 4).map(c => `<button type="button" data-lt-model="${esc(c.id)}" title="${L('이 후보를 모델 화면에서 보기', 'See this candidate on the model screen')}">${esc(c.name)}</button>`).join('') : '') + (can && r.userLink ? `<button type="button" data-lt-find="${key}">${L('연결 바꾸기', 'Change link')}</button><button type="button" data-lt-unlink="${key}">${L('연결 해제', 'Unlink')}</button>` : can && link.target && !link.local ? `<button type="button" data-lt-find="${key}">${L('다른 모델로 연결', 'Link another')}</button>` : '');
          const kind = o === 0 ? L('모델', 'Model') : o === 1 ? 'LoRA' : names[String(r.reference.kind).toLowerCase()] || r.reference.kind || L('그 밖', 'Other');
          const body = `<div class="lt-disc"${link.local || mine ? ` data-lt-local="${esc((link.local || mine).id)}"${mine ? ' data-lt-keep-name' : ''}` : ''}>${esc(name.replace(/[^A-Za-z0-9가-힣]/g, '').slice(0, 2).toUpperCase() || '?')}${preview ? `<img src="${esc(preview)}" alt="" loading="lazy">` : ''}</div><div><b title="${esc(name)}">${esc(name)}</b><span${named ? ' data-lt-named' : ''}>${esc(kind)}${where ? ' · ' + esc(where) : ''}</span></div>`;
          const target = link.target || (offer ? 'civitai:' + offer.versionId : '');
          const row = mine && openModel ? `<button type="button" class="lt-model is-link is-offer" data-lt-model="${esc(mine.id)}" title="${L('내 라이브러리의 이 모델을 열어 맞는지 봐요', 'Open this model of my library to see whether it is the one')}">${body}</button>` : offer && openModel ? `<button type="button" class="lt-model is-link is-offer" data-lt-model="${esc(target)}" title="${L('Civitai의 이 모델을 열어 맞는지 봐요', 'Open this Civitai model to see whether it is the one')}">${body}</button>` : link.target && openModel ? `<button type="button" class="lt-model is-link" data-lt-model="${esc(link.target)}" title="${L('모델 화면에서 열기', 'Open on the model screen')}">${body}</button>`
            : can ? `<button type="button" class="lt-model is-link is-find" data-lt-find="${key}" title="${L('Civitai에서 찾아 연결하기', 'Find it on Civitai and link it')}">${body}<i>${L('찾기', 'Find')}</i></button>` : `<div class="lt-model">${body}</div>`;
          if (mine || offer) {
            // Checking by hand: what the picture wrote beside the file it might be, with enough to judge — cover, title, version, base, maker and the way to its page.
            const maker = offer ? (typeof offer.creator === 'string' ? offer.creator : offer.creator?.username || '') : '', page = offer ? `https://civitai.com/models/${encodeURIComponent(offer.modelId)}?modelVersionId=${encodeURIComponent(offer.versionId)}` : '';
            const open = mine ? mine.id : 'civitai:' + offer.versionId, pick = choice => `<button type="button"${choice === 'confirmed' ? ' class="is-yes"' : ''} data-lt-match="${choice}" data-key="${key}"${mine ? ` data-model="${esc(mine.id)}"` : ''}>${choice === 'confirmed' ? L('맞아요', 'Yes, it is') : L('아니에요', 'No')}</button>`;
            return `<div class="lt-ask"${mine ? ` data-lt-ask="${esc(mine.id)}"` : ''}><button type="button" class="lt-ask-cover" data-lt-model="${esc(open)}" title="${L('모델 화면에서 열어 봐요', 'Open on the model screen')}">${preview ? `<img src="${esc(preview)}" alt="" loading="lazy">` : ''}</button><div class="lt-ask-say"><small>${esc(kind)} · ${L('그림에 적힌 이름', 'the picture wrote')} <q>${esc(file)}</q></small><b data-lt-ask-title>${esc(offer ? offer.name : mine.name)}</b><span data-lt-ask-meta>${esc(offer ? [offer.version, offer.baseModel, maker].filter(Boolean).join(' · ') : '')}</span><em>${mine ? L('내 라이브러리에 있는 파일 · 이름만 같아요', 'A file in my library · only the name is the same') : L('Civitai에서 찾은 파일 · 이름만 같아요', 'A file found on Civitai · only the name is the same')}</em><p>${r.referenceKey ? pick('confirmed') + pick('refused') : ''}<button type="button" class="lt-ask-go" data-lt-model="${esc(open)}">${L('모델 화면', 'Model screen')}</button><a class="lt-ask-go" data-lt-ask-page target="_blank" rel="noopener noreferrer"${page ? ` href="${esc(page)}"` : ' hidden'}>${L('Civitai에서 보기', 'See on Civitai')} ↗</a>${turned && r.referenceKey ? `<button type="button" class="lt-ask-go" data-lt-match="clear" data-key="${key}" data-model="${esc(turned.modelId)}">${L('아니라고 한 내 파일 다시 보기', 'See my file I said no to again')}</button>` : ''}</p></div></div>`;
          }
          return tools ? `<div class="lt-model-box">${row}<p>${tools}</p></div>` : row;
        }).join('');
        // A model of this library shows its own cover and title, read the way the model screen reads them.
        for (const disc of spot.querySelectorAll('[data-lt-local]')) fetch(`/api/models/${encodeURIComponent(disc.dataset.ltLocal)}`, { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(model => {
          if (!model || !disc.isConnected) return; const title = model.metadataSummary?.title || model.displayName, src = model.hasPreview ? `/api/models/${encodeURIComponent(disc.dataset.ltLocal)}/preview?v=${encodeURIComponent(model.previewRevision || '')}` : relatedPreviewUrl(model.remotePreview);
          if (title && 'ltKeepName' in disc.dataset) { const line = disc.nextElementSibling?.querySelector('span'); if (line) { line.textContent = line.textContent.replace(/'[^']*'/, () => `'${title}'`); line.title = line.textContent; } }
          else if (title) { const b = disc.nextElementSibling?.querySelector('b'); if (b) { b.textContent = title; b.title = title; } }
          if (src && !disc.querySelector('img')) { const img = new Image(); img.alt = ''; img.src = src; disc.append(img); }
        }).catch(() => {});
        for (const card of spot.querySelectorAll('[data-lt-ask]')) fetch(`/api/models/${encodeURIComponent(card.dataset.ltAsk)}`, { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(model => {
          if (!model || !card.isConnected) return; const sum = model.metadataSummary || {}, version = model.civitai?.version, src = model.hasPreview ? `/api/models/${encodeURIComponent(model.id)}/preview?v=${encodeURIComponent(model.previewRevision || '')}` : relatedPreviewUrl(model.remotePreview);
          const title = sum.title || model.displayName; if (title) card.querySelector('[data-lt-ask-title]').textContent = title;
          card.querySelector('[data-lt-ask-meta]').textContent = [version?.name, sum.baseModel || model.base, sum.creator].filter(Boolean).join(' · ');
          if (src && !card.querySelector('.lt-ask-cover img')) { const img = new Image(); img.alt = ''; img.src = src; card.querySelector('.lt-ask-cover').append(img); }
          const page = card.querySelector('[data-lt-ask-page]'); if (version?.modelId && version?.id) { page.href = `https://civitai.com/models/${encodeURIComponent(version.modelId)}?modelVersionId=${encodeURIComponent(version.id)}`; page.hidden = false; }
          placeKin();
        }).catch(() => {});
        const busy = links.some(r => ['queued', 'searching'].includes(r.filenameLookup?.status)), loose = links.some(r => { const link = relatedModelTarget(r); return !link.local && !r.remote && !r.userLink && ['idle', 'not-found', 'incomplete', 'error'].includes(r.filenameLookup?.status); });
        const again = (detail.generationReferences || detail.metadata?.references || []).some(hasLookupIdentity);
        const head = spot.previousElementSibling; if (head) head.innerHTML = `<em>${L('만든 재료', 'Made with')}</em> · ${[[L('모델', 'Model'), count[0]], ['LoRA', count[1]], [L('그 밖', 'Other'), count[2]]].filter(item => item[1]).map(item => `${item[0]} ${item[1]}`).join(' · ')}`
          + (links.some(r => !r.userLink && !r.remote && !relatedModelTarget(r).local) ? `<button type="button" data-lt-check${focus?.checking ? ' class="is-on"' : ''} title="${L('이 그림의 연결 안 된 모델에 대해, 이름이 같은 파일을 내 라이브러리와 Civitai에서 찾아 보여 줘요. 맞는지는 직접 보고 정해요', 'For this picture\'s unlinked models, shows files of the same name from my library and Civitai. You look and decide')}">${focus?.checking ? L('확인 접기', 'Close the check') : L('이름 같은 파일 확인', 'Check same-name files')}</button>` : '')
          + (again ? `<button type="button" data-lt-resolve title="${L('그림에 적힌 모델 정보로 Civitai에서 다시 확인합니다', 'Check Civitai again with the model details stored in the picture')}">${L('다시 확인', 'Check again')}</button>` : '');
      }
  }
  function gather() {
    $('[data-lt-hero]').dataset.reminiqueAsset = data.ids[focus.pic];
    const { unit, box } = focus, pic = focus.pic, left = box.x + box.w + 96, when = new Date(data.t[pic] * 1000), token = focus;
    token.detail = null; nameLookup.stop(); closeMore(); $('[data-lt-act="more"]')?.classList.add('is-wait');
    const hero = $('[data-lt-hero]'); Object.assign(hero.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
    hero.onload = () => { if (focus === token && focus.pic === pic) hero.classList.add('is-in'); }; hero.classList.remove('is-in'); hero.src = url(pic) + '/file';
    const acts = $('[data-lt-acts]'); acts.style.left = box.x + 'px'; acts.style.top = box.y + box.h + 18 + 'px';
    // Under a narrow picture the row keeps to the picture's side of the screen: only the first button keeps its word.
    acts.classList.remove('is-tight'); const wide = [...acts.querySelectorAll('[data-lt-act]')].reduce((sum, item) => sum + item.offsetWidth + 8, 0); acts.classList.toggle('is-tight', wide - 8 > box.w + 84);
    for (const item of acts.querySelectorAll('[data-lt-act]')) item.title = acts.classList.contains('is-tight') ? item.textContent : '';
    acts.querySelector('[data-lt-act="favorite"]').classList.toggle('is-on', data.favoriteSet.has(pic));
    const about = $('[data-lt-about]'); about.style.left = left + 'px'; about.style.width = Math.max(260, vw - left - 60) + 'px';
    const words = data.files[pic].replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().split(/\s+/).slice(0, 14);
    const day = getLocale() === 'ko' ? `${when.getFullYear()}년 ${when.getMonth() + 1}월 ${when.getDate()}일` : `${MONTHS[when.getMonth()]} ${when.getDate()}, ${when.getFullYear()}`;
    about.innerHTML = `<div class="lt-file">${esc(data.folders[data.folder[pic]])} · ${esc(data.files[pic])}<b data-lt-prompt-mark hidden> · ${L('프롬프트', 'Prompt')}</b></div>
      <div class="lt-facts"><span><b>${L('크기', 'Size')}</b>${data.w[pic]} × ${data.h[pic]}</span><span><b>${L('만든 날', 'Made')}</b>${esc(day)}</span></div>
      <h1>${words.map((word, i) => `<span style="transition-delay:${(.1 + i * .04).toFixed(2)}s">${esc(word)}&nbsp;</span>`).join('')}</h1>
      <div class="lt-said-acts" data-lt-said-acts hidden><button type="button" data-lt-say="full" data-lt-has-text>${L('전체 보기', 'Show all')}</button><button type="button" data-lt-say="copy" data-lt-has-text>${L('복사', 'Copy')}</button><button type="button" data-lt-say="edit">${L('프롬프트 쓰기', 'Write a prompt')}</button></div><div class="lt-rewrite" data-lt-rewrite hidden></div>`;
    about.classList.remove('is-full'); token.text = '';
    const image = (index, h, cls = '', count = 0) => `<button class="lt-pic ${cls}" data-lt-pic="${index}" style="--kh:${h}px"><img src="${url(index)}/thumbnail" alt="" loading="lazy" style="aspect-ratio:${data.w[index] || 1}/${data.h[index] || 1}">${count > 1 ? `<small>${count}</small>` : ''}</button>`;
    const others = (test, limit) => { const found = []; for (const other of units) { if (other !== unit && test(other.pics[0])) { found.push(other); if (found.length >= limit) break; } } return found; };
    const dayKey = when.toDateString(), sameModel = data.models[data.model[pic]] ? others(i => data.model[i] === data.model[pic], 7) : [], sameDay = others(i => new Date(data.t[i] * 1000).toDateString() === dayKey, 7);
    const rows = [];
    if (unit.pics.length > 1) rows.push({ h: 104, html: `<h2><em>${L('같은 촬영', 'Same shoot')}</em> · ${L(unit.pics.length + '장', unit.pics.length + ' pictures')}</h2><div class="lt-row">${unit.pics.slice(0, 12).map(i => image(i, 104, i === pic ? 'is-now' : '')).join('')}</div>` });
    rows.push({ h: 54, html: `<h2><em>${L('만든 재료', 'Made with')}</em></h2><div class="lt-models" data-lt-models><div class="lt-model"><div class="lt-disc">${esc(modelName(pic).replace(/[^A-Za-z0-9가-힣]/g, '').slice(0, 2).toUpperCase() || '?')}</div><div><b>${esc(modelName(pic))}</b><span>${data.models[data.model[pic]] ? '' : L('이 그림에는 만든 기록이 없어요', 'This picture has no generation record')}</span></div></div></div>` });
    if (sameModel.length) rows.push({ h: 84, html: `<h2><em>${L('같은 모델', 'Same model')}</em>${L('로 만든 다른 촬영 — 누르면 그 자리로 가요', ' — other shoots; click to fly there')}</h2><div class="lt-row">${sameModel.map(o => image(o.top, 84, o.pics.length > 1 ? 'is-roll' : '', o.pics.length)).join('')}</div>` });
    if (sameDay.length) rows.push({ h: 84, html: `<h2><em>${L('같은 날', 'Same day')}</em> · ${esc(day)}</h2><div class="lt-row">${sameDay.map(o => image(o.top, 84, o.pics.length > 1 ? 'is-roll' : '', o.pics.length)).join('')}</div>` });
    const top = 276, need = rows.reduce((n, r) => n + r.h + 30, 0), space = clamp((vh - top - 50 - need) / Math.max(1, rows.length - 1), 20, 50), kin = $('[data-lt-kin]');
    Object.assign(kin.style, { left: left + 'px', top: top + 'px', width: Math.max(260, vw - left - 40) + 'px' }); kin.scrollTop = 0; kin.style.setProperty('--space', space + 'px');
    kin.innerHTML = rows.map((r, i) => `<section style="--d:${(.1 + i * .1).toFixed(2)}s">${r.html}</section>`).join('');
    placeKin(top); requestAnimationFrame(() => requestAnimationFrame(() => { if (focus === token) root.classList.add('is-settled'); }));
    fetch(url(pic), { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(detail => {
      if (!detail || focus !== token || focus.pic !== pic) return;
      token.detail = detail; $('[data-lt-act="more"]')?.classList.remove('is-wait');
      const text = String(detail.annotation?.positive || detail.metadata?.positive || '').trim(), links = (detail.relations || []).filter(r => r.reference?.name);
      { const said = about.querySelector('[data-lt-said-acts]'); said.hidden = false; for (const item of said.querySelectorAll('[data-lt-has-text]')) item.hidden = !text; if (text) said.querySelector('[data-lt-say="edit"]').textContent = L('고치기', 'Edit'); else placeKin(Math.max(276, about.offsetHeight + 120)); }
      if (text) { token.text = text; placeKin(306); const said = text.split(/\s+/), h1 = about.querySelector('h1'); h1.classList.add('is-said'); h1.title = text; h1.innerHTML = said.slice(0, 30).map((word, i) => `<span style="transition-delay:${(i * .02).toFixed(2)}s">${esc(word)}&nbsp;</span>`).join('') + (said.length > 30 ? '<span>…</span>' : ''); about.querySelector('[data-lt-prompt-mark]').hidden = false; }
      if (typeof detail.favorite === 'boolean') { detail.favorite ? data.favoriteSet.add(pic) : data.favoriteSet.delete(pic); acts.querySelector('[data-lt-act="favorite"]').classList.toggle('is-on', detail.favorite); }
      drawModels(detail); const spot = kin.querySelector('[data-lt-models]');
      const meta = detail.metadata || {}, settings = (Array.isArray(meta.parameters) ? meta.parameters : []).filter(item => item && item.label && String(item.label).toLowerCase() !== 'size' && item.value !== '' && item.value != null);
      const negative = String(detail.annotation?.negative || meta.negative || '').trim(), bytes = Number(detail.size) || 0, size = bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : bytes ? Math.round(bytes / 1024) + ' KB' : '';
      const file = [String(detail.format || '').toUpperCase(), size, detail.hasWorkflow || detail.summary?.hasWorkflow ? L('워크플로 있음', 'Has workflow') : ''].filter(Boolean).join(' · ');
      kin.querySelector('[data-lt-set]')?.remove();
      const set = document.createElement('section'); set.dataset.ltSet = ''; set.style.setProperty('--d', '.1s');
      set.innerHTML = `<h2><em>${L('만든 설정', 'Settings')}</em>${settings.length ? '' : ' · ' + L('이 그림에는 기록된 설정이 없어요', 'none recorded in this picture')}</h2>
        ${settings.length ? `<div class="lt-params">${settings.map(item => `<span><b>${esc(item.label)}</b>${esc(item.value)}</span>`).join('')}</div>` : ''}
        ${negative ? `<p class="lt-neg" title="${esc(negative)}"><b>${L('빼는 것', 'Negative')}</b>${esc(negative)}</p>` : ''}
        <p class="lt-path" title="${esc(detail.path || '')}"><b>${L('파일', 'File')}</b>${esc(file)}${detail.path ? ' · ' + esc(detail.path) : ''}</p>`;
      (spot?.closest('section') || kin.lastElementChild).after(set);
      // What you added yourself: tags, collections, a note. Each change is saved as it is made.
      const clean = list => (Array.isArray(list) ? list : []).filter(tag => typeof tag === 'string' && tag.trim()).slice(0, 50);
      token.mine = { id: data.ids[pic], tags: clean(detail.annotation?.tags), given: clean((detail.originalMetadata || detail.metadata)?.tags), notes: String(detail.annotation?.notes || ''), collections: new Set((detail.collections || []).map(item => typeof item === 'string' ? item : item?.id).filter(Boolean)) };
      kin.querySelector('[data-lt-mine]')?.remove(); const mine = document.createElement('section'); mine.dataset.ltMine = ''; mine.style.setProperty('--d', '.16s'); set.after(mine);
      renderMine(); placeKin();
      if (!shelves) fetch('/api/gallery/collections?mediaType=image', { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(read => { if (!read) return; shelves = read.items || []; if (focus === token) { renderMine(); placeKin(); } }).catch(() => {});
    }).catch(() => {});
  }
  // The prompt and what is left out can be rewritten; the picture file itself is never changed, and the first wording can be put back.
  function rewrite() {
    const d = focus?.detail, about = $('[data-lt-about]'), box = about.querySelector('[data-lt-rewrite]'); if (!d) return;
    const first = d.originalMetadata || {}, changed = String(d.annotation?.positive ?? '') !== '' && d.annotation.positive !== (first.positive || '') || String(d.annotation?.negative ?? '') !== '' && d.annotation.negative !== (first.negative || '');
    box.innerHTML = `<label>${L('프롬프트', 'Prompt')}<textarea data-lt-re="positive" rows="5" maxlength="32768" spellcheck="false">${esc(d.annotation?.positive || d.metadata?.positive || '')}</textarea></label>
      <label>${L('빼는 것', 'Left out')}<textarea data-lt-re="negative" rows="2" maxlength="32768" spellcheck="false">${esc(d.annotation?.negative || d.metadata?.negative || '')}</textarea></label>
      <p><button type="button" class="is-go" data-lt-say="save">${L('저장', 'Save')}</button><button type="button" data-lt-say="cancel">${L('취소', 'Cancel')}</button>${changed ? `<button type="button" data-lt-say="original">${L('처음 글로 되돌리기', 'Back to the first wording')}</button>` : ''}<small>${L('그림 파일은 바뀌지 않아요. 이 앱에 적어 두는 글이에요', 'The picture file is not changed. This wording is kept in the app')}</small></p>`;
    box.hidden = false; about.classList.add('is-rewriting'); placeKin(about.offsetHeight + 124); box.querySelector('textarea').focus();
  }
  async function saveRewrite(original) {
    const token = focus, d = token?.detail, box = $('[data-lt-rewrite]'); if (!d || token.saving) return; const first = d.originalMetadata || {};
    const body = original ? { positive: first.positive || '', negative: first.negative || '' } : { positive: box.querySelector('[data-lt-re="positive"]').value, negative: box.querySelector('[data-lt-re="negative"]').value };
    token.saving = true;
    try { await send(`/api/gallery/images/${encodeURIComponent(d.id)}/annotation`, body); if (focus === token) { $('[data-lt-about]').classList.remove('is-rewriting', 'is-full'); gather(); toast?.(original ? L('처음 글로 되돌렸어요', 'Back to the first wording') : L('프롬프트를 저장했어요', 'Prompt saved'), { kind: 'success' }); } }
    catch (error) { toast?.(L('저장하지 못했어요: ', 'Could not save: ') + error.message, { kind: 'error' }); } finally { token.saving = false; }
  }
  let shelves = null;
  async function send(path, body) {
    return appRequest(path, { body });
  }
  function renderMine(keep) {
    const mine = focus?.mine, box = $('[data-lt-mine]'); if (!mine || !box) return;
    box.innerHTML = `<h2><em>${L('내가 붙인 것', 'Added by me')}</em></h2>
      <div class="lt-mine-row"><b>${L('태그', 'Tags')}</b>${mine.tags.map(tag => `<span class="lt-mytag"><button type="button" class="lt-tagfind" data-lt-tagfind="${esc(tag)}" title="${L('이 태그가 붙은 그림 찾기', 'Find pictures with this tag')}">${esc(tag)}</button><button type="button" data-lt-untag="${esc(tag)}" aria-label="${L('태그 빼기', 'Remove tag')}">×</button></span>`).join('')}${mine.given.filter(tag => !mine.tags.some(own => own.toLowerCase() === tag.toLowerCase())).map(tag => `<span class="lt-mytag is-given"><button type="button" class="lt-tagfind" data-lt-tagfind="${esc(tag)}" title="${L('그림 파일에 들어 있던 태그 · 눌러서 같은 태그 찾기', 'A tag stored in the picture file · click to find the same tag')}">${esc(tag)}</button></span>`).join('')}<input data-lt-tag-in type="text" maxlength="80" placeholder="${L('+ 태그 쓰고 Enter', '+ tag, then Enter')}" autocomplete="off" spellcheck="false"></div>
      <div class="lt-mine-row"><b>${L('컬렉션', 'Collections')}</b>${(shelves || []).map(item => `<button type="button" class="lt-shelf${mine.collections.has(item.id) ? ' is-on' : ''}" data-lt-shelf="${esc(item.id)}">${esc(item.name)}</button>${mine.collections.has(item.id) ? `<button type="button" class="lt-shelf-see" data-lt-shelffind="${esc(item.name)}" title="${L('이 컬렉션에 든 그림 모아 보기', 'See the pictures in this collection')}" aria-label="${L('이 컬렉션에 든 그림 모아 보기', 'See the pictures in this collection')}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4-4"/></svg></button>` : ''}`).join('')}<input data-lt-shelf-in type="text" maxlength="120" placeholder="${L('+ 새 컬렉션 쓰고 Enter', '+ new collection, then Enter')}" autocomplete="off" spellcheck="false"></div>
      <div class="lt-mine-row"><b>${L('메모', 'Note')}</b><textarea data-lt-note rows="1" maxlength="4000" placeholder="${L('메모 쓰기', 'Write a note')}" spellcheck="false">${esc(mine.notes)}</textarea></div>`;
    const note = box.querySelector('[data-lt-note]'); note.style.height = 'auto'; note.style.height = note.scrollHeight + 'px';
    if (keep) box.querySelector(keep)?.focus();
  }
  // Change first, save behind it; a refused save puts the old state back and says why.
  function changeMine(change, save, keep) {
    const token = focus, mine = token?.mine; if (!mine) return;
    // One change at a time, in the order they were made: a tag typed while the last one is still saving is not lost.
    mine.line = (mine.line || Promise.resolve()).then(async () => {
      const before = { tags: [...mine.tags], notes: mine.notes, collections: new Set(mine.collections) };
      if (change(mine) === false) return; if (focus === token) { renderMine(keep); placeKin(); }
      try { await save(mine); } catch (error) { Object.assign(mine, before); toast?.(L('저장하지 못했어요: ', 'Could not save: ') + error.message, { kind: 'error' }); if (focus === token) { renderMine(keep); placeKin(); } }
    });
  }
  const saveTags = mine => send(`/api/gallery/images/${encodeURIComponent(mine.id)}/annotation`, { tags: mine.tags });
  const saveShelves = mine => send(`/api/gallery/images/${encodeURIComponent(mine.id)}/collections`, { ids: [...mine.collections] });
  // The panel under the prompt starts lower when there is a prompt to read, lower still when it is shown whole.
  // On a tall screen the whole block sits level with the middle of the picture; when it is longer than the screen it starts at the top and scrolls.
  function placeKin(base) {
    if (!focus) return; if (base) focus.kinBase = base; else base = focus.kinBase || 276;
    const kin = $('[data-lt-kin]'), about = $('[data-lt-about]'), TOP = 96, room = vh - TOP - 16; kin.style.maxHeight = 'none';
    const total = base - TOP + kin.scrollHeight, shift = total < room ? Math.round(clamp(focus.box.y + focus.box.h / 2 - (TOP + total / 2), 0, room - total)) : 0;
    about.style.top = TOP + shift + 'px'; kin.style.top = base + shift + 'px'; kin.style.maxHeight = Math.max(160, vh - base - shift - 16) + 'px'; threads();
  }
  function threads() {
    if (!focus) return; const box = focus.box, kin = $('[data-lt-kin]'), top = parseFloat(kin.style.top), sx = box.x + box.w, sy = box.y + box.h / 2, ex = parseFloat(kin.style.left) - 16;
    $('[data-lt-threads]').innerHTML = [...kin.children].map((section, i) => { const ay = top + section.offsetTop - kin.scrollTop + 7, mx = sx + (ex - sx) * .5; if (ay < top - 2 || ay > top + kin.clientHeight) return ''; return `<path d="M${sx} ${sy} C${mx} ${sy} ${mx} ${ay} ${ex} ${ay}" style="--len:${(Math.hypot(ex - sx, ay - sy) * 1.25).toFixed(0)};--d:${(.05 + i * .1).toFixed(2)}s"/><circle cx="${ex}" cy="${ay}" r="3" style="--d:${(.05 + i * .1).toFixed(2)}s"/>`; }).join('');
  }
  function showPic(index) {
    const unit = units.find(u => u.pics.includes(index)); if (!unit || !focus || focus.pic === index) return;
    unit.top = index; root.classList.remove('is-settled');
    if (unit === focus.unit) { focus.pic = index; $('[data-lt-tint]').style.backgroundImage = `url("${url(index)}/thumbnail")`; schedule(); setTimeout(() => { if (focus?.unit === unit && focus.pic === index) gather(); }, 220); }
    else openFocus(unit, focus.before);
  }
  // ---- a picture asked for from another screen opens here -------------------------------------
  function showAsked(id) {
    if (!data || !root) return false; const pic = data.ids.indexOf(id), unit = pic < 0 ? null : units.find(item => item.pics.includes(pic));
    if (!unit) { toast?.(L('그 그림은 책상에 없어요 · 파일이 없어졌거나 폴더 등록이 풀렸어요', 'That picture is not on the table · its file is gone or its folder was unregistered')); door?.closed?.(); return true; }
    if (focus?.pic === pic) return true; if (landing) descend(); if (focus) closeFocus(false); closeShed(); if (picking) setPicking(false);
    const box = { x: unit.x, y: unit.y, w: unit.w, h: H }, before = fitCamera(box, Math.min(vw, vh) * .3); Object.assign(cam, before); unit.top = pic; openFocus(unit, { ...before }).then?.(() => {}); if (focus) focus.asked = true; return true;
  }
  if (door) { door.open = id => { if (!showAsked(id)) door.want = id; }; door.close = () => { if (focus?.asked) { focus.asked = false; closeFocus(true); } }; }
  // ---- picking many: pictures are picked where they lie, and what is picked waits in a tray ------
  const chosen = new Set(), PICK_MAX = 500; let picking = false, chosenUnits = [], marquee = null, compareBox = null;
  // Pictures of shoots spread while picking, and the last shoot spread (the tray offers to pick all of it).
  const spread = new Set(); let lastSpread = [];
  // Lays the table out again with the same camera: the picture at the anchor stays where it is on screen, the rest glide.
  function regroup(anchor) {
    if (!data || !units.length) return;
    const before = new Map(); for (const unit of units) for (const i of unit.pics) before.set(i, unit);
    const was = anchor === undefined ? null : before.get(anchor), wasX = was?.x, wasY = was?.y;
    units = shoots(); layout();
    const now = was ? units.find(unit => unit.pics.includes(anchor)) : null, dx = now ? now.x - wasX : 0, dy = now ? now.y - wasY : 0;
    if (now) { cam.x -= dx * cam.k; cam.y -= dy * cam.k; }
    for (const unit of units) { const old = before.get(unit.top); unit.px = (old ? old.x : unit.x) + dx; unit.py = (old ? old.y : unit.y) + dy; }
    anim = { t0: performance.now(), ms: 650 }; hover = null; snap = null; if (query) light(); keepInView(); schedule();
  }
  function spreadShoot(unit) {
    const ids = unit.pics.map(i => data.ids[i]); for (const id of ids) spread.add(id); lastSpread = ids;
    picking = true; regroup(unit.top); tally();
  }
  const comparison = createGalleryComparison({ getRoot: () => compareBox });
  function tally() {
    chosenUnits = []; if (!data || !root) return; data.at ||= new Map(data.ids.map((id, i) => [id, i]));
    for (const id of [...chosen]) if (!data.at.has(id)) chosen.delete(id);
    for (const unit of units) { let n = 0; if (chosen.size) for (const i of unit.pics) if (chosen.has(data.ids[i])) n++; unit.sel = n; if (n) chosenUnits.push(unit); }
    root.classList.toggle('is-picking', picking); $('[data-lt-pick]')?.classList.toggle('is-on', picking); drawTray(); schedule();
  }
  function choose(indices, on) {
    let full = false; for (const i of indices) { const id = data.ids[i]; if (on === false) chosen.delete(id); else if (chosen.size < PICK_MAX) chosen.add(id); else full = true; }
    if (full) toast?.(L(`한 번에 ${PICK_MAX}장까지 고를 수 있어요`, `Up to ${PICK_MAX} pictures can be picked at once`)); picking = true; tally();
  }
  const toggleUnit = unit => choose(unit.pics, !unit.pics.every(i => chosen.has(data.ids[i])));
  function setPicking(on) {
    picking = on; if (!on) chosen.clear(); closeTrayMenu();
    if (!on && spread.size) { const middle = unitAt(vw / 2, vh / 2); spread.clear(); lastSpread = []; regroup(middle?.top); }
    tally();
  }
  const chosenPics = () => [...chosen].map(id => data.at.get(id)).filter(i => i !== undefined);
  function closeTrayMenu() { const menu = root && $('[data-lt-tray-menu]'); if (!menu?.classList.contains('is-open')) return false; menu.classList.remove('is-open'); return true; }
  function drawTray() {
    const tray = $('[data-lt-tray]'); if (!tray) return; tray.classList.toggle('is-in', picking); if (!picking) return;
    const shoot = lastSpread.map(id => data.at?.get(id)).filter(i => i !== undefined), pics = chosenPics(), n = pics.length, allFav = n > 0 && pics.every(i => data.favoriteSet.has(i)), lit = searching ? units.reduce((sum, unit) => sum + (unit.hit ? unit.pics.length : 0), 0) : 0;
    const button = (name, label, extra = '') => `<button type="button" data-lt-tray-do="${name}"${extra}>${label}</button>`;
    tray.querySelector('[data-lt-tray-row]').innerHTML = `<b>${n ? L(`${number(n)}장 고름`, `${number(n)} picked`) : L('그림을 눌러 고르세요', 'Click pictures to pick them')}</b>${n ? '' : `<small>${L('Shift를 누른 채 끌면 한꺼번에 골라요', 'Hold Shift and drag to pick an area')}</small>`}
      ${lit ? button('lit', L(`비춘 ${number(lit)}장 전부`, `All ${number(lit)} lit`)) : ''}
      ${shoot.length > 1 ? button('shoot', shoot.every(i => chosen.has(data.ids[i])) ? L('이 촬영 빼기', 'Unpick this shoot') : L(`이 촬영 ${shoot.length}장 전부`, `All ${shoot.length} of this shoot`)) : ''}
      ${n ? `<i></i>${button('favorite', allFav ? L('즐겨찾기 빼기', 'Unfavourite') : L('즐겨찾기', 'Favourite'))}${button('shelf', L('컬렉션', 'Collection'))}${n === 2 ? button('compare', L('비교', 'Compare')) : ''}${n <= 20 && openStudio ? button('studio', L('스튜디오로', 'To Studio')) : ''}<i></i>${button('move', L('옮기기…', 'Move…'))}${button('delete', L('지우기…', 'Delete…'), ' class="is-risky"')}<i></i>${button('clear', L('비우기', 'Clear'))}` : ''}
      <button type="button" class="lt-tray-end" data-lt-tray-do="end" title="${L('고르기 끝내기 (Esc)', 'Stop picking (Esc)')}" aria-label="${L('고르기 끝내기', 'Stop picking')}">×</button>`;
  }
  async function trayDo(name, target) {
    const pics = chosenPics(), ids = pics.map(i => data.ids[i]);
    if (name === 'end') { setPicking(false); return; }
    if (name === 'clear') { chosen.clear(); closeTrayMenu(); tally(); return; }
    if (name === 'shoot') { const shoot = lastSpread.map(id => data.at.get(id)).filter(i => i !== undefined); choose(shoot, !shoot.every(i => chosen.has(data.ids[i]))); return; }
    if (name === 'lit') { const add = []; for (const unit of units) if (unit.hit) add.push(...unit.pics); choose(add, true); return; }
    if (!ids.length) return;
    try {
      if (name === 'favorite') {
        const favorite = !pics.every(i => data.favoriteSet.has(i)); await ask('/api/gallery/batch', 'POST', { ids, action: 'favorite', favorite });
        for (const i of pics) favorite ? data.favoriteSet.add(i) : data.favoriteSet.delete(i); tally(); toast?.(favorite ? L(`${number(ids.length)}장을 즐겨찾기에 넣었어요`, `${number(ids.length)} added to favourites`) : L(`${number(ids.length)}장을 즐겨찾기에서 뺐어요`, `${number(ids.length)} removed from favourites`), { kind: 'success' });
      } else if (name === 'shelf') {
        const menu = $('[data-lt-tray-menu]'); if (closeTrayMenu()) return;
        if (!shelves) shelves = (await ask('/api/gallery/collections?mediaType=image')).items || [];
        const column = (title, mode) => `<div><h3>${title}</h3>${shelves.map((item, i) => `<button type="button" data-lt-tray-shelf="${esc(item.id)}" data-mode="${mode}" style="--i:${i}">${esc(item.name)}</button>`).join('') || `<p>${L('아직 컬렉션이 없어요', 'No collections yet')}</p>`}</div>`;
        menu.innerHTML = column(L('넣기', 'Add to'), 'add') + column(L('빼기', 'Remove from'), 'remove') + `<input data-lt-tray-new type="text" maxlength="120" placeholder="${L('+ 새 컬렉션 쓰고 Enter — 고른 그림을 바로 넣어요', '+ new collection, then Enter — the picked pictures go in')}" autocomplete="off" spellcheck="false">`;
        menu.style.left = Math.max(0, target.offsetLeft + target.offsetWidth / 2 - 200) + 'px'; void menu.offsetWidth; menu.classList.add('is-open');
      } else if (name === 'studio') { resume = true; openStudio?.({ imageIds: ids, source: 'gallery' }); }
      else if (name === 'compare') openCompare(pics);
      else if (name === 'move' || name === 'delete') {
        const items = pics.map(i => ({ kind: 'image', id: data.ids[i], assetId: data.ids[i], file: data.files[i], name: data.files[i].replace(/\.[^.]+$/, ''), path: data.folders[data.folder[i]] + ' / ' + data.files[i] }));
        (name === 'move' ? assetMove : assetDelete).open(items);
      }
    } catch (error) { toast?.(error.message, { kind: 'error' }); }
  }
  async function trayShelf(id, mode, name) {
    const ids = chosenPics().map(i => data.ids[i]); closeTrayMenu(); if (!ids.length) return;
    try {
      if (!id) { const made = await ask('/api/gallery/collections', 'POST', { name }); shelves = (await ask('/api/gallery/collections?mediaType=image')).items || []; id = made.id || shelves.find(item => item.name === name)?.id; if (!id) return; }
      await ask('/api/gallery/batch', 'POST', { ids, action: 'collection', collectionId: id, mode }); const title = shelves?.find(item => item.id === id)?.name || name || '';
      toast?.(mode === 'add' ? L(`${number(ids.length)}장을 '${title}'에 넣었어요`, `${number(ids.length)} added to '${title}'`) : L(`${number(ids.length)}장을 '${title}'에서 뺐어요`, `${number(ids.length)} removed from '${title}'`), { kind: 'success' });
    } catch (error) { toast?.(error.message, { kind: 'error' }); }
  }
  function closeCompare() { comparison.dispose(); compareBox?.close(); compareBox?.remove(); compareBox = null; }
  function openCompare([left, right]) {
    closeCompare(); const ratio = data.w[left] > 0 && data.h[left] > 0 ? data.w[left] / data.h[left] : 1, differs = Math.abs(ratio - data.w[right] / data.h[right]) > .01;
    compareBox = document.createElement('dialog'); compareBox.className = 'gallery-comparison'; document.body.append(compareBox);
    compareBox.innerHTML = `<header><div><h2>${L('두 그림 비교', 'Compare two pictures')}</h2><p>${L('가운데 선을 끌어 양쪽을 견줘 보세요', 'Drag the divider to compare the two')}${differs ? ' · ' + L('두 그림의 비율이 달라요', 'the two have different shapes') : ''}</p></div><button type="button" class="button" data-lt-compare-close>${L('닫기', 'Close')}</button></header>
      <div class="gallery-comparison-viewport"><div class="gallery-comparison-stage" data-g-compare-stage data-g-compare-ratio="${ratio}" style="--compare-position:50%">${[right, left].map((i, n) => `<div class="gallery-comparison-layer ${n ? 'is-left' : 'is-right'}"><img src="${url(i)}/file" alt="" draggable="false"></div>`).join('')}<span class="gallery-comparison-label is-left" aria-hidden="true">A</span><span class="gallery-comparison-label is-right" aria-hidden="true">B</span><span class="gallery-comparison-divider" aria-hidden="true"><span>‹ ›</span></span><input type="range" min="0" max="100" step="1" value="50" data-g-compare-position aria-label="${L('가르는 선', 'Divider')}"></div></div>
      <footer class="gallery-comparison-captions">${[left, right].map((i, n) => `<div><b aria-hidden="true">${n ? 'B' : 'A'}</b><span><strong>${esc(data.files[i])}</strong><small>${data.w[i]} × ${data.h[i]}</small></span></div>`).join('')}</footer>`;
    compareBox.addEventListener('cancel', event => { event.preventDefault(); closeCompare(); }); compareBox.addEventListener('click', event => { if (event.target.closest('[data-lt-compare-close]')) closeCompare(); });
    compareBox.showModal(); comparison.sync();
  }
  // ---- folders: where the pictures come from, kept in a drawer at the side of the table ---------
  const recordRemoval = createAssetRecordRemoval({ request: ask, escapeHtml: esc, toast, onApplied: () => { if (shed) { shed.goneAt = 0; readShed(); } } });
  // The table's own chooser stays inside the app: no system window is asked for behind the browser.
  const folderPicker = createFolderPicker({ inApp: true }); let shed = null, shedTimer = 0, shedMark = '';
  const shedBox = () => root && $('[data-lt-shed]');
  const WHY = { 'metadata-unsupported': ['만든 정보를 읽을 수 없는 형식', 'no readable details in this format'], 'thumbnail-input-limit': ['파일이 너무 커서 미리보기를 못 만듦', 'too large for a preview'], 'thumbnail-pixel-limit': ['그림이 너무 커서 미리보기를 못 만듦', 'too many pixels for a preview'], 'thumbnail-output-limit': ['미리보기가 너무 커서 저장하지 않음', 'preview too large to keep'], 'file-unavailable': ['파일이나 폴더를 찾을 수 없음', 'file or folder not found'], 'file-changed': ['읽는 중에 파일이 바뀜 · 다시 읽으면 돼요', 'changed while reading · read again'], 'permission-denied': ['파일을 읽을 권한이 없음', 'no permission to read'] };
  const why = item => L(...(WHY[item.reasonCode] || { metadata: ['만든 정보를 읽지 못함', 'details could not be read'], thumbnails: ['미리보기를 만들지 못함', 'preview could not be made'], search: ['찾기에 올리지 못함', 'could not be added to finding'] }[item.stage] || ['까닭을 알 수 없음', 'reason unknown']));
  const progressOf = source => sourceProgress(source.sharedProgress ? { ...source, progress: source.sharedProgress } : source);
  function shedState(source) {
    const p = progressOf(source);
    if (source.paused || p?.status === 'paused') return { kind: 'paused', text: L('읽기를 멈춰 뒀어요', 'Reading is paused') };
    if (p?.status === 'running') {
      const part = p.phase === 'discovering' ? L(`파일 찾는 중 · ${number(p.discovered)}개`, `Finding files · ${number(p.discovered)}`) : p.total && p.indexed < p.total ? L(`읽는 중 · ${number(p.indexed)} / ${number(p.total)}`, `Reading · ${number(p.indexed)} / ${number(p.total)}`) : L('미리보기와 찾기를 준비하는 중', 'Preparing previews and finding');
      const stage = p.thumbnails?.total ? p.thumbnails : null, ratio = p.phase === 'discovering' ? 0 : p.total && p.indexed < p.total ? p.indexed / p.total : stage ? (stage.completed + stage.failed + stage.skipped) / stage.total : 0;
      return { kind: 'running', text: part, ratio: clamp(ratio, 0, 1) };
    }
    if (source.error || p?.status === 'error') return { kind: 'error', text: source.error || p?.error || L('읽지 못했어요', 'Could not be read') };
    if (source.watchError) return { kind: 'error', text: L('새 파일을 지켜보지 못하고 있어요 · ', 'Not watching for new files · ') + source.watchError };
    if (!source.watchEnabled) return { kind: 'quiet', text: L('새 파일을 지켜보지 않음 · 직접 다시 읽어야 해요', 'Not watching for new files · read again by hand') };
    return { kind: 'ok', text: L('새 파일이 생기면 알아서 올라와요', 'New files come up on their own') };
  }
  function drawShed() {
    const box = shedBox(); if (!box || !shed) return; const list = box.querySelector('[data-lt-shed-list]'), sources = shed.sources;
    if (!sources) { list.innerHTML = `<p class="lt-shed-note">${shed.error ? esc(shed.error) : L('폴더를 읽는 중…', 'Reading folders…')}</p>`; return; }
    box.querySelector('[data-lt-shed-add]').disabled = !!shed.adding;
    const lost = box.querySelector('[data-lt-shed-gone]'); lost.hidden = !shed.gone?.length; if (shed.gone?.length) lost.innerHTML = `<span>${L(`파일이 없어진 그림 ${number(shed.goneTotal)}장의 기록이 남아 있어요. 파일이 돌아오면 태그·메모가 다시 붙지만, 돌아오지 않을 거라면 지워도 돼요.`, `Records remain for ${number(shed.goneTotal)} pictures whose files are gone. If a file returns its tags and notes come back; if it will not, the records can be removed.`)}</span><button type="button" data-lt-shed-gone-do>${L('기록 지우기…', 'Remove records…')}</button>`;
    list.innerHTML = sources.map(source => {
      const state = shedState(source), busy = shed.busy.has(source.id), skipped = shed.skipped.get(source.id) || [], open = shed.open === source.id, asking = shed.asking === source.id, other = Math.max(0, (shed.every?.get(source.id) || 0) - source.count);
      const tool = (name, label, extra = '') => `<button type="button" data-lt-shed-do="${name}" data-id="${esc(source.id)}"${busy ? ' disabled' : ''}${extra}>${label}</button>`;
      return `<article class="lt-src is-${state.kind}${open ? ' is-open' : ''}">
        <button type="button" class="lt-src-head" data-lt-shed-open="${esc(source.id)}" aria-expanded="${open}"><span><b>${esc(source.name)}</b><em>${source.count || !other ? number(source.count) + L('장', '') : L(`영상·소리 ${number(other)}개`, `${number(other)} video or sound`)}</em></span><small title="${esc(source.path)}">${esc(source.path)}</small><i>${esc(state.text)}</i>${state.kind === 'running' ? `<u><s style="width:${(state.ratio * 100).toFixed(1)}%"></s></u>` : ''}</button>
        ${skipped.length ? `<details class="lt-src-skip"><summary>${L(`${number(skipped.length)}개 파일은 다 읽지 못했어요`, `${number(skipped.length)} files were not fully read`)}</summary><ul>${skipped.slice(0, 40).map(item => `<li><b>${esc(item.file || '')}</b><span>${esc(why(item))}</span></li>`).join('')}</ul></details>` : ''}
        <div class="lt-src-tools">${asking ? `<p>${L('등록을 풀까요? 책상에서만 사라지고 원본 파일은 그대로 있어요.', 'Unregister this folder? It only leaves the table; the files stay where they are.')}</p>${tool('remove-yes', L('등록 풀기', 'Unregister'), ' class="is-risky"')}${tool('remove-no', L('그만두기', 'Keep'))}`
          : `${state.kind === 'running' ? tool('pause', L('멈추기', 'Pause')) : state.kind === 'paused' ? tool('resume', L('이어서 읽기', 'Resume')) : tool('scan', L('다시 읽기', 'Read again'))}${tool('watch', source.watchEnabled ? L('지켜보기 끄기', 'Stop watching') : L('지켜보기 켜기', 'Watch for new files'))}${state.kind === 'running' ? '' : tool('remove', L('등록 풀기…', 'Unregister…'), ' class="is-risky"')}`}</div>
      </article>`;
    }).join('') || `<p class="lt-shed-note">${L('아직 등록한 폴더가 없어요. 그림이 든 폴더를 추가하면 책상에 올라와요.', 'No folders yet. Add a folder of pictures and they come up on the table.')}</p>`;
  }
  async function readShed() {
    if (!shed) return; clearTimeout(shedTimer); const mine = shed;
    try {
      const [sources, every, gone, issues] = await Promise.all([ask('/api/gallery/sources?mediaType=image'), ask('/api/gallery/sources').catch(() => null), mine.goneAt && Date.now() - mine.goneAt < 15000 ? null : ask('/api/gallery/images?mediaType=image&availability=missing&limit=200').catch(() => null), mine.issuesAt && Date.now() - mine.issuesAt < 15000 ? null : ask('/api/gallery/preparation/issues?mediaType=image&offset=0&limit=200').catch(() => null)]);
      if (shed !== mine || !root) return;
      if (gone) { mine.goneAt = Date.now(); mine.gone = gone.items || []; mine.goneTotal = gone.total ?? mine.gone.length; }
      if (issues) { mine.issuesAt = Date.now(); mine.skipped = new Map(); for (const item of issues.items || []) { const list = mine.skipped.get(item.sourceId) || []; list.push(item); mine.skipped.set(item.sourceId, list); } }
      if (every) mine.every = new Map((every.items || []).map(item => [item.id, item.count])); mine.sources = (sources.items || []).slice().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)); mine.error = '';
      const running = mine.sources.some(source => shedState(source).kind === 'running'), mark = mine.sources.map(source => source.id + ':' + source.count).join('|');
      // What the folders hold changed and nothing is being read any more: the table is dealt again.
      if (mine.mark !== undefined && mark !== mine.mark) mine.stale = true; mine.mark = mark;
      if (mine.stale && !running && !focus && !picking) { mine.stale = false; shedMark = 'open'; reloadKeeping(); return; }
      if (!mine.shown && !running && !mine.stale) { shed = null; return; }
      if (mine.shown && !shedBox()?.querySelector('details[open]')) drawShed();
      shedTimer = setTimeout(readShed, running ? 1000 : 5000);
    } catch (error) { if (shed !== mine) return; mine.error = error.message; if (mine.shown) drawShed(); shedTimer = setTimeout(readShed, 5000); }
  }
  function openShed() {
    if (!root) return; if (focus) closeFocus(false); closeTrayMenu();
    shed = Object.assign(shed || { busy: new Set(), skipped: new Map(), open: '', asking: '' }, { shown: true }); root.classList.add('is-shed'); drawShed(); readShed();
  }
  function closeShed() { if (!shed?.shown) return false; shed.shown = false; shed.asking = ''; root?.classList.remove('is-shed'); return true; }
  async function addFolder() {
    if (!shed || shed.adding) return; shed.adding = true; drawShed();
    try {
      const chosen = await folderPicker.choose({ title: L('그림이 든 폴더 고르기', 'Choose a folder of pictures') }), path = typeof chosen === 'string' ? chosen : chosen?.path;
      if (path) { const read = await ask('/api/gallery/sources/batch', 'POST', { paths: [path] }), item = read.items?.[0]; if (item?.status === 'error') throw new Error(item.error?.message || item.error || L('폴더를 등록하지 못했어요', 'The folder could not be registered')); shed.stale = true; toast?.(item?.scanStarted === false ? L('등록했지만 읽기를 시작하지 못했어요 · 다시 읽기를 눌러 주세요', 'Registered, but reading did not start · press Read again') : L('폴더를 등록했어요 · 그림을 읽는 중이에요', 'Folder registered · reading its pictures'), { kind: 'success' }); }
    } catch (error) { toast?.(error.message, { kind: 'error' }); }
    if (shed) { shed.adding = false; readShed(); }
  }
  async function shedDo(name, id) {
    if (!shed) return; const source = shed.sources?.find(item => item.id === id); if (!source) return;
    if (name === 'remove') { shed.asking = id; drawShed(); return; }
    if (name === 'remove-no') { shed.asking = ''; drawShed(); return; }
    shed.busy.add(id); drawShed();
    try {
      if (name === 'remove-yes') { await ask('/api/gallery/sources/' + encodeURIComponent(id), 'DELETE', {}); shed.asking = ''; shed.stale = true; }
      else if (name === 'watch') await ask(`/api/gallery/sources/${encodeURIComponent(id)}/watch`, 'POST', { enabled: !source.watchEnabled });
      else { await ask(`/api/gallery/sources/${encodeURIComponent(id)}/${name === 'pause' ? 'pause' : name === 'resume' ? 'resume' : 'scan'}`, 'POST', {}); if (name !== 'pause') shed.issuesAt = 0; }
    } catch (error) { toast?.(error.message, { kind: 'error' }); }
    if (shed) { shed.busy.delete(id); readShed(); }
  }
  // ---- more: where the picture can be sent, and what can be done with its file ---------------
  const fileOps = { onApplied: () => { if (root) freshen(alive); } }, assetDelete = createAssetDelete({ escapeHtml: esc, toast, ...fileOps, onDeleted: asset => {
    // A deleted picture leaves the table at once; the library's new list follows a moment later.
    const id = asset?.id || asset?.assetId; if (!id || !root || !data) return; heldGone.add(id); snap = null;
    if (focus && data.ids[focus.pic] === id) closeFocus(); schedule();
  } }), assetMove = createAssetMove({ escapeHtml: esc, toast, ...fileOps });
  // After a file was moved or deleted the table is dealt again from the library, and you stand where you stood.
  // A deleted picture leaves the table at once; the fresh list follows in place.
  const heldGone = new Set(), gone = index => heldGone.size > 0 && heldGone.has(data?.ids[index]);
  function reloadKeeping() {
    if (!root) return; const target = root.parentElement; unmount(); if (remembered) remembered.loose = true; resume = true; mount(target);
  }
  function moreItems() {
    const d = focus?.detail; if (!d) return null; const m = d.metadata || {}, here = d.availability === 'available', original = d.originalMetadata || m;
    const recorded = !m.workflow && !m.promptGraph && !!(m.positive || m.negative || original.parameters?.length || (d.generationReferences || original.references)?.length);
    const settings = here ? imageGenerationSettings(m.workflow?.extra?.awiw_composer) : null;
    return {
      send: [
        here && openMotion && ['motion', L('동작 따라하기', 'Follow a movement'), L('이 사진 속 인물이 영상의 동작을 따라 하게 합니다', 'Have the person in this picture follow a movement')],
        openStudio && ['studio', L('스튜디오로', 'To Studio'), L('이 그림과 프롬프트를 스튜디오로 가져갑니다', 'Take this picture and its prompt to Studio')],
        settings && openImageSettings && ['settings', L('이 설정 그대로 만들기', 'Make with these settings'), L('만들 때 쓴 설정을 만들기 화면에 그대로 채웁니다', 'Fill Create with the settings this was made with')],
        m.workflow && openWorkflow && ['workflow', L('워크플로 열기', 'Open workflow'), L('그림에 들어 있는 ComfyUI 워크플로를 엽니다', 'Open the ComfyUI workflow stored in the picture')],
        m.promptGraph && openWorkflow && ['graph', L('실행 그래프 열기', 'Open run graph'), L('그림에 들어 있는 ComfyUI 실행 그래프를 엽니다', 'Open the ComfyUI run graph stored in the picture')],
        recorded && openMetadataWorkflow && ['recorded', L('기록으로 워크플로 만들기', 'Workflow from the record'), L('워크플로가 없는 그림이라, 남아 있는 프롬프트와 설정으로 새 워크플로를 짭니다', 'This picture has no workflow, so one is drafted from its prompt and settings')],
      ].filter(Boolean),
      file: [
        here && ['download', L('내려받기', 'Download'), L('원본 파일을 그대로 내려받습니다', 'Download the original file')],
        ['export', L('정보 내보내기', 'Export info'), L('프롬프트·설정·내가 붙인 것을 JSON 파일로 저장합니다', 'Save prompt, settings and your additions as a JSON file')],
        here && ['clean', L('정보 뺀 사본', 'Clean copy'), L('프롬프트와 설정이 들어 있지 않은 사본을 따로 저장합니다. 원본은 그대로예요', 'Save a separate copy without the prompt and settings inside. The original is unchanged')],
        ['pick', chosen.has(d.id) ? L('고른 것에서 빼기', 'Unpick this picture') : L('고르기에 담기', 'Pick this picture'), L('이 그림 한 장을 여러 장 고르기에 담습니다. 한 촬영에서 몇 장만 고를 때 써요', 'Puts this one picture among the picked ones, for picking a few out of a shoot')],
        here && ['move', L('다른 폴더로 옮기기…', 'Move to a folder…'), L('옮길 곳을 고르고 확인한 뒤에 옮깁니다', 'Choose where, review, then move')],
        here && ['delete', L('지우기…', 'Delete…'), L('지울지 확인하고, 기록도 지울지 고른 뒤 휴지통으로 보냅니다', 'Confirm, choose whether the record goes too, then send it to the Recycle Bin'), true],
      ].filter(Boolean),
    };
  }
  function closeMore() { const more = root && $('[data-lt-more]'); if (!more || !more.classList.contains('is-open')) return false; more.classList.remove('is-open'); $('[data-lt-act="more"]')?.classList.remove('is-on'); return true; }
  function toggleMore() {
    if (closeMore()) return; const items = moreItems(), more = $('[data-lt-more]'), button = $('[data-lt-act="more"]'); if (!items) return;
    const column = (title, list, from) => `<div><h3>${title}</h3>${list.map(([name, label, help, risky], i) => `<button type="button" data-lt-do="${name}" title="${esc(help)}"${risky ? ' class="is-risky"' : ''} style="--i:${from + i}">${esc(label)}</button>`).join('') || `<p>${L('보낼 수 있는 곳이 없어요', 'Nowhere to send it')}</p>`}</div>`;
    more.innerHTML = column(L('보내기', 'Send to'), items.send, 0) + column(L('파일', 'File'), items.file, items.send.length);
    more.style.left = Math.max(0, Math.min(button.offsetLeft + button.offsetWidth - 400, focus.box.w + 60 - 400)) + 'px'; void more.offsetWidth; more.classList.add('is-open'); button.classList.add('is-on');
  }
  function save(blob, name) { const link = document.createElement('a'), href = URL.createObjectURL(blob); link.href = href; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(href), 1000); }
  async function doMore(name) {
    const d = focus?.detail; closeMore(); if (!d) return; const m = d.metadata || {}, payload = { assetId: d.id, name: d.file };
    try {
      if (name === 'motion') { resume = true; await openMotion?.({ ...payload, mediaType: 'image', asset: d }); }
      else if (name === 'studio') { resume = true; openStudio?.({ imageIds: [d.id], source: 'gallery', positive: m.positive, negative: m.negative }); }
      else if (name === 'settings') { const settings = imageGenerationSettings(m.workflow?.extra?.awiw_composer); if (settings) await openImageSettings?.({ ...payload, generation: { version: 1, kind: 'image', settings } }); }
      else if (name === 'workflow' || name === 'graph') { resume = true; openWorkflow?.({ name: d.name, workflow: name === 'workflow' ? m.workflow : m.promptGraph, format: name === 'workflow' ? 'comfy-ui' : 'comfy-api', source: { type: 'gallery', id: d.id } }); }
      else if (name === 'recorded') { resume = true; openMetadataWorkflow?.(createMetadataWorkflowDraft(d, { models: [...new Set((d.relations || []).map(relation => relatedModelTarget(relation).local?.id).filter(Boolean))] })); }
      else if (name === 'download') { const link = document.createElement('a'); link.href = d.previewUrl || url(focus.pic) + '/file'; link.download = d.file; link.click(); }
      else if (name === 'export') save(new Blob([JSON.stringify({ image: { id: d.id, file: d.file }, generation: d.metadata, localEdits: { ...d.annotation, ...(focus.mine ? { tags: focus.mine.tags, notes: focus.mine.notes } : {}) } }, null, 2)], { type: 'application/json' }), d.name + '.metadata.json');
      else if (name === 'clean') {
        const image = new Image(); image.src = d.previewUrl || url(focus.pic) + '/file'; await image.decode();
        if (image.naturalWidth * image.naturalHeight > 64000000) throw new Error(L('사본을 만들기에는 그림이 너무 커요', 'This picture is too large for a clean copy'));
        const sheet = document.createElement('canvas'); sheet.width = image.naturalWidth; sheet.height = image.naturalHeight; sheet.getContext('2d').drawImage(image, 0, 0);
        const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[String(d.format).toLowerCase()] || 'image/png', blob = await new Promise(resolve => sheet.toBlob(resolve, mime, .95)); sheet.width = sheet.height = 1;
        if (!blob) throw new Error(L('사본을 만들지 못했어요', 'The copy could not be made'));
        save(blob, d.name + '.clean.' + ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[blob.type] || 'png')); toast?.(L('정보 뺀 사본을 저장했어요', 'Clean copy saved'));
      }
      else if (name === 'pick') { choose([focus.pic], !chosen.has(d.id)); toast?.(chosen.has(d.id) ? L(`고르기에 담았어요 · 지금 ${number(chosen.size)}장`, `Picked · ${number(chosen.size)} now`) : L('고른 것에서 뺐어요', 'Unpicked')); }
      else if (name === 'move') assetMove.open({ ...d, kind: 'image' });
      else if (name === 'delete') assetDelete.open({ ...d, kind: 'image' });
    } catch (error) { toast?.(error.message, { kind: 'error' }); }
  }
  async function act(name) {
    if (!focus) return; if (name === 'more') { toggleMore(); return; } closeMore(); const pic = focus.pic, id = data.ids[pic], payload = { assetId: id, name: data.files[pic] };
    if (name === 'reminique') { openReminique({ id, esc, signal: events.signal }); return; }
    if (name === 'remix') await openPromptReference?.(payload);
    else if (name === 'edit') await openImage?.(payload);
    else if (name === 'video') await openVideo?.(payload);
    else if (name === 'favorite') {
      const next = !data.favoriteSet.has(pic);
      try {
        const response = await fetch(url(pic) + '/favorite', appRequestInit({ favorite: next }));
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error?.message || L('즐겨찾기를 바꾸지 못했어요.', 'The favourite could not be changed.'));
        next ? data.favoriteSet.add(pic) : data.favoriteSet.delete(pic); $('[data-lt-act="favorite"]')?.classList.toggle('is-on', next); schedule();
      } catch (error) { toast?.(error.message, 'error'); }
    }
  }

  // ---- screen -------------------------------------------------------------------------------
  const glyph = { reminique: memoryIcon, remix: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8M20 4v4h-4M20 12a8 8 0 0 1-13.7 5.6L4 16M4 20v-4h4"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4"/>', video: '<path d="M4 6h11v12H4zM15 10l5-3v10l-5-3"/>', favorite: '<path d="m12 4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8Z"/>', detail: '<path d="M5 5h14v14H5zM9 9h6M9 12h6M9 15h3"/>', more: '<path d="M6 12h.01M12 12h.01M18 12h.01"/>' };
  function html() {
    const seg = [['time', L('시간', 'Time')], ['model', L('모델', 'Model')], ['folder', L('폴더', 'Folder')], ['shape', L('모양', 'Shape')]];
    const button = (name, label, primary = false) => `<button type="button" data-lt-act="${name}" aria-label="${esc(label)}"${primary ? ' class="is-primary"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${glyph[name]}</svg><span>${label}</span></button>`;
    return `<section class="library-table" data-lt-root>
      <div class="lt-glow" aria-hidden="true"></div><div class="lt-tint" data-lt-tint aria-hidden="true"></div>
      <canvas class="lt-canvas" data-lt-canvas aria-label="${L('라이브러리의 모든 그림', 'Every picture in the library')}"></canvas>
      <div class="lt-landing" data-lt-landing>
        <div class="lt-wall" data-lt-wall></div>
        <button type="button" class="lt-descend" data-lt-descend>${L('휠을 굴리면 책상으로 내려가요', 'Roll the wheel to step down to the table')}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
      </div>
      <button type="button" class="lt-id" data-lt-home title="${L('맞이하는 화면으로', 'Back to the landing')}">${L('라이브러리 · 이미지', 'Library · Images')}<span><em data-lt-total></em></span></button>
      <p class="lt-loading" data-lt-loading>${L('책상에 그림을 펼치는 중…', 'Laying the pictures out…')}</p>
      <header class="lt-top">
        <div class="lt-lens" role="toolbar" aria-label="${L('책상 정리', 'Arrange the table')}">
          <button type="button" class="lt-home" data-lt-home title="${L('맞이하는 화면으로', 'Back to the landing')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1Z"/></svg></button>
          <div class="lt-seg" data-lt-arrange>${seg.map(([key, label]) => `<button type="button" data-lt-by="${key}"${key === by ? ' class="is-on"' : ''}>${label}</button>`).join('')}</div>
          <span class="lt-lens-label">${L('별로 모으기', 'gathers the table')}</span>
          <label class="lt-find"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input data-lt-q type="search" placeholder="${L('비추기 — 이름, 모델, 프롬프트, #태그, @컬렉션', 'Light up — name, model, prompt, #tag, @collection')}" title="${L('파일 이름·모델·폴더, 프롬프트에 든 말로 찾아요. #을 붙이면 그 태그가 붙은 그림만, @을 붙이면 그 컬렉션에 든 그림만, .png처럼 쓰면 그 형식의 그림만 찾아요', 'Finds by file name, model, folder and words in the prompt. Start with # for a tag only, @ for a collection only, or write .png for that format only')}" autocomplete="off" spellcheck="false"><span data-lt-found></span></label>
          <button type="button" class="lt-fit" data-lt-reminique title="${L('레미니크', 'Reminique')}" aria-label="${L('레미니크', 'Reminique')}"><svg viewBox="0 0 24 24" aria-hidden="true">${memoryIcon}</svg><span>${L('레미니크', 'Reminique')}</span></button>
          <button type="button" class="lt-fit" data-lt-fit><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>${L('전체', 'All')}</button>
          <button type="button" class="lt-fit" data-lt-pick title="${L('여러 장을 골라 한꺼번에 옮기고, 지우고, 컬렉션에 넣어요. Ctrl을 누른 채 그림을 눌러도 돼요', 'Pick many to move, delete or collect at once. Ctrl+click a picture also works')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h10v10H4zM10 9h10v10H10z"/></svg>${L('고르기', 'Pick')}</button>
        </div>
        <button type="button" class="lt-classic lt-folders" data-lt-folders title="${L('그림이 든 폴더를 추가하고, 다시 읽고, 등록을 풀어요', 'Add folders of pictures, read them again, unregister them')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7V5h6l2 2h10v12H3Z"/></svg>${L('폴더 관리', 'Folders')}</button>
      </header>
      <button type="button" class="lt-back" data-lt-back><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>${L('물러나기', 'Step back')}</button>
      <img class="lt-hero" data-lt-hero alt="" draggable="false">
      <svg class="lt-threads" data-lt-threads aria-hidden="true"></svg>
      <div class="lt-acts" data-lt-acts>${button('remix', L('리믹스', 'Remix'), true)}${button('edit', L('편집', 'Edit'))}${button('video', L('영상으로', 'To video'))}${button('reminique', L('레미니크', 'Reminique'))}${button('favorite', L('즐겨찾기', 'Favourite'))}${button('more', L('더 보기', 'More'))}<div class="lt-more" data-lt-more></div></div>
      <div class="lt-about" data-lt-about></div><div class="lt-kin" data-lt-kin></div>
      <aside class="lt-shed" data-lt-shed aria-label="${L('폴더 관리', 'Folders')}"><header><div><h2>${L('그림이 든 폴더', 'Folders of pictures')}</h2><p>${L('등록한 폴더의 그림이 책상에 올라와요. 원본 파일은 건드리지 않아요.', 'Pictures in these folders come up on the table. The files themselves are never touched.')}</p></div><button type="button" data-lt-shed-close aria-label="${L('닫기', 'Close')}">×</button></header><button type="button" class="lt-shed-add" data-lt-shed-add><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>${L('폴더 추가', 'Add a folder')}</button><div class="lt-shed-list" data-lt-shed-list></div><p class="lt-shed-gone" data-lt-shed-gone hidden></p></aside>
      <div class="lt-tray" data-lt-tray><div class="lt-more lt-tray-menu" data-lt-tray-menu></div><div class="lt-tray-row" data-lt-tray-row></div></div>
      <p class="lt-hint"><b>${L('휠', 'Wheel')}</b> ${L('다가가기 · 물러나기', 'closer · back')} <i></i> <b>${L('끌기', 'Drag')}</b> ${L('옮기기', 'move')} <i></i> ${L('충분히 다가가면 그 그림이 열려요', 'walk right up to a picture and it opens')}<span data-lt-progress></span></p>
    </section>`;
  }
  function resize() {
    // The table works in the page's own pixels (large screens zoom the whole page); the canvas is drawn at the screen's real density.
    if (!root) return; const rect = { width: root.clientWidth, height: root.clientHeight }; if (!rect.width || !rect.height) return;
    const first = vw === 1; vw = rect.width; vh = rect.height; dpr = Math.min(2, window.devicePixelRatio || 1) * pageZoom();
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    if (!data) return;
    if (focus) openFocus(focus.unit, focus.before); else if (first) Object.assign(cam, fitCamera()); schedule();
  }
  function settle() {
    clearTimeout(settleTimer); settleTimer = setTimeout(() => {
      if (!root || focus || anim || flying || drag) return; const unit = unitAt(vw / 2, vh / 2);
      if (unit && H * cam.k > vh * .6 && !(searching && !unit.hit)) openFocus(unit, null);
    }, 260);
  }
  function moveSeg() { const seg = $('[data-lt-arrange]'), on = seg?.querySelector('.is-on'); if (on) { seg.style.setProperty('--x', on.offsetLeft + 'px'); seg.style.setProperty('--w', on.offsetWidth + 'px'); } }
  async function pollStatus(token) {
    if (token !== alive) return;
    try {
      const status = await (await fetch('/api/gallery/table/status?mediaType=image', { headers: { Accept: 'application/json' } })).json(); if (token !== alive) return;
      const note = $('[data-lt-progress]'), total = status.tiles.ready + status.tiles.waiting;
      if (note) note.textContent = status.tiles.waiting ? L(` · 멀리서 볼 그림 준비 중 ${Math.floor(status.tiles.ready / Math.max(1, total) * 100)}%`, ` · preparing far pictures ${Math.floor(status.tiles.ready / Math.max(1, total) * 100)}%`) : '';
      if (status.key === tilesKey && status.tiles.version !== sheetVersion) loadSheets(status.tiles.version);
      if (status.tiles.waiting && status.tiles.building) statusTimer = setTimeout(() => pollStatus(token), 5000);
    } catch { statusTimer = setTimeout(() => pollStatus(token), 8000); }
  }
  async function readTable() {
    const response = await fetch('/api/gallery/table?mediaType=image', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error?.message || String(response.status));
    return response.json();
  }
  // The library answers with the list as it was while it makes the new one (a second or more over 40,000 pictures).
  // That list is shown at once; the new one is swapped in where you stand when it is ready.
  function freshen(token, tries = 0) {
    clearTimeout(freshTimer); if (token !== alive || tries > 60) return;
    freshTimer = setTimeout(async () => {
      freshTimer = 0; if (token !== alive) return; freshRun = true;
      try {
        const status = await (await fetch('/api/gallery/table/status?mediaType=image', { headers: { Accept: 'application/json' } })).json(); if (token !== alive) return;
        if (status.stale) return freshen(token, tries + 1);
        if (status.key === tilesKey) return;
        const read = await readTable(); if (token !== alive) return;
        if (read.stale) return freshen(token, tries + 1);
        swapWhenFree(read, token);
      } catch { freshen(token, tries + 1); } finally { freshRun = false; }
    }, tries ? 700 : 250);
  }
  function swapWhenFree(read, token) {
    if (token !== alive) return;
    if (focus || anim || flying || drag) { clearTimeout(freshTimer); freshTimer = setTimeout(() => swapWhenFree(read, token), 500); return; }
    swapIn(read);
  }
  // A new list replaces the old one under the same camera: thumbnails already here move to their pictures' new places.
  function swapIn(read) {
    if (!root || !data) return;
    const before = data.ids, at = new Map(read.ids.map((id, i) => [id, i])), kept = new Map();
    for (const [index, entry] of thumbs) { const next = at.get(before[index]); if (next === undefined) { thumbPixels -= entry.bitmap.width * entry.bitmap.height; entry.bitmap.close(); } else kept.set(next, entry); }
    thumbs.clear(); for (const [index, entry] of kept) thumbs.set(index, entry);
    listMark++; pending.clear(); failed.clear(); wanted = []; loading = 0; snap = null; hover = null;
    data = read; data.favoriteSet = new Set(read.favorite); data.folderTop = read.folders.map(name => name.split(' / ').slice(0, 2).join(' / ')); tilesKey = read.key;
    units = shoots(); layout(); for (const unit of units) { unit.px = unit.x; unit.py = unit.y; }
    farHits = null; farFor = ''; if (query) { light(); seek(() => { light(); schedule(); }); }
    clearTimeout(statusTimer); loadSheets(read.tiles.version); if (read.tiles.waiting) pollStatus(alive);
    if (landing) showLanding(true); else { $('[data-lt-total]').textContent = L(`${number(data.ids.length)}장`, `${number(data.ids.length)} pictures`); keepInView(); }
    tally(); schedule();
  }
  async function load(token) {
    const read = await readTable(); if (token !== alive) return;
    if (read.stale) freshen(token);
    // While the screen is open, a new picture (or one moved or deleted elsewhere) is looked for every few seconds and laid in where you stand.
    clearInterval(watchTimer); watchTimer = setInterval(() => { if (token !== alive) { clearInterval(watchTimer); return; } if (data && !document.hidden && !freshTimer && !freshRun) freshen(token); }, 4000);
    data = read; data.favoriteSet = new Set(read.favorite);
    // Gathered by folder, a pile is a registered folder and its first level: hundreds of dated subfolders would scatter the table.
    data.folderTop = read.folders.map(name => name.split(' / ').slice(0, 2).join(' / ')); tilesKey = read.key; units = shoots(); sheets = [];
    $('[data-lt-loading]').classList.add('is-gone');
    if (!units.length) { islands = []; chosen.clear(); picking = false; showLanding(true); return; }
    layout(); for (const unit of units) { unit.px = unit.x; unit.py = unit.y; }
    loadSheets(read.tiles.version); if (read.tiles.waiting) pollStatus(token);
    // Back from a picture's details you stand where you stood; from anywhere else you arrive on the landing.
    if (resume && remembered && (remembered.count === data.ids.length || remembered.loose) && remembered.by === by) { $('[data-lt-total]').textContent = L(`${number(data.ids.length)}장`, `${number(data.ids.length)} pictures`); Object.assign(cam, remembered.cam); keepInView(); schedule();
      // The picture you were looking at when you left for a model or its details is open again.
      const pic = remembered.pic ? data.ids.indexOf(remembered.pic) : -1, unit = pic < 0 ? null : units.find(item => item.pics.includes(pic)); if (unit) { unit.top = pic; openFocus(unit, { ...remembered.cam }, true); } }
    else showLanding(true);
    resume = false; tally(); if (door?.want) { const id = door.want; door.want = ''; showAsked(id); }
  }
  function mount(target) {
    unmount(); const token = ++alive; target.innerHTML = html(); root = target.querySelector('[data-lt-root]'); canvas = $('[data-lt-canvas]'); ctx = canvas.getContext('2d', { alpha: true });
    events = new AbortController(); const signal = events.signal;
    if (shedMark === 'open') { shedMark = ''; if (shed) { root.classList.toggle('is-shed', !!shed.shown); if (shed.shown) drawShed(); readShed(); } }
    resizeObserver = new ResizeObserver(resize); resizeObserver.observe(root); resize(); moveSeg(); document.fonts?.ready.then(() => { if (token === alive) moveSeg(); });
    canvas.addEventListener('wheel', event => {
      event.preventDefault(); if (!data || anim) return; flight++; flying = false;
      if (event.shiftKey) { cam.x -= event.deltaY || event.deltaX; keepInView(); schedule(); settle(); return; }
      if (focus) { if (event.deltaY > 0) closeFocus(false); else return; }
      if (event.deltaY > 0 && cam.k <= fitCamera().k * 1.02) { showLanding(); return; }
      const rect = canvas.getBoundingClientRect(), z = pageZoom(), px = (event.clientX - rect.left) / z, py = (event.clientY - rect.top) / z;
      const k = clamp(cam.k * Math.exp(-event.deltaY * (event.ctrlKey ? .012 : .0017)), .008, vh * 1.1 / H), ratio = k / cam.k;
      cam.x = px - (px - cam.x) * ratio; cam.y = py - (py - cam.y) * ratio; cam.k = k; keepInView(); schedule(); settle();
    }, { passive: false, signal });
    root.addEventListener('wheel', event => { if (!landing) return; event.preventDefault(); if (data && Math.abs(event.deltaY) > 2) descend(); }, { passive: false, signal });
    root.addEventListener('keydown', event => { if (event.key !== 'Enter' || !event.target.matches('[data-lt-land-q]') || event.isComposing || !data || !query) return; const box = light(); descend(box ? fitCamera(box, 150) : fitCamera()); }, { signal });
    root.addEventListener('pointerover', event => {
      const door = landing && event.target.closest('.lt-word [data-lt-door]'); if (!door || door.contains(event.relatedTarget) || query) return;
      clearTimeout(previewTimer); previewTimer = setTimeout(() => { if (!landing || query) return; const item = doors[Number(door.dataset.ltDoor)]; wallHold = Date.now() + 6000; say(L(`${item.title} · ${number(item.count)}장`, `${item.title} · ${number(item.count)}`)); deal(item.all); }, 160);
    }, { signal });
    root.addEventListener('pointerout', event => {
      const door = landing && event.target.closest('.lt-word [data-lt-door]'); if (!door || door.contains(event.relatedTarget) || query) return;
      clearTimeout(previewTimer); previewTimer = setTimeout(() => { if (!landing || query) return; say(); deal(usualPool()); }, 420);
    }, { signal });
    $('[data-lt-kin]').addEventListener('scroll', threads, { passive: true, signal });
    // Focusing a field low in the panel must not scroll the table itself out of place.
    root.addEventListener('scroll', () => { if (root.scrollTop || root.scrollLeft) root.scrollTo(0, 0); }, { signal });
    $('[data-lt-kin]').addEventListener('keydown', event => {
      const field = event.target; if (event.key === 'Escape') { event.stopPropagation(); field.blur?.(); return; } if (event.key !== 'Enter' || event.isComposing) return;
      if (field.matches('[data-lt-tag-in]')) {
        event.preventDefault(); const tag = field.value.normalize('NFKC').trim(); if (!tag) return; field.value = '';
        changeMine(mine => { if (mine.tags.some(item => item.toLowerCase() === tag.toLowerCase())) return false; if (mine.tags.length >= 50) { toast?.(L('태그는 50개까지 붙일 수 있어요', 'A picture takes up to 50 tags')); return false; } mine.tags.push(tag); }, saveTags, '[data-lt-tag-in]');
      } else if (field.matches('[data-lt-shelf-in]')) {
        event.preventDefault(); const name = field.value.trim(); if (!name) return; field.value = '';
        changeMine(() => {}, async mine => { const made = await send('/api/gallery/collections', { name }), list = (await (await fetch('/api/gallery/collections?mediaType=image', { headers: { Accept: 'application/json' } })).json()).items || []; shelves = list; const id = made.id || made.collection?.id || list.find(item => item.name === name)?.id; if (id) { mine.collections.add(id); await saveShelves(mine); } if (focus?.mine === mine) { renderMine('[data-lt-shelf-in]'); placeKin(); } }, '[data-lt-shelf-in]');
      } else if (field.matches('[data-lt-note]') && !event.shiftKey) { event.preventDefault(); field.blur(); }
    }, { signal });
    $('[data-lt-tray]').addEventListener('keydown', event => { if (event.key !== 'Enter' || event.isComposing || !event.target.matches('[data-lt-tray-new]')) return; event.preventDefault(); const name = event.target.value.trim(); if (name) trayShelf('', 'add', name); }, { signal });
    $('[data-lt-kin]').addEventListener('input', event => { if (event.target.matches('[data-lt-note]')) { event.target.style.height = 'auto'; event.target.style.height = event.target.scrollHeight + 'px'; } }, { signal });
    $('[data-lt-kin]').addEventListener('focusout', event => {
      if (!event.target.matches('[data-lt-note]')) return; const notes = event.target.value, mine = focus?.mine; if (!mine || notes === mine.notes) return;
      const id = mine.id; mine.notes = notes; send(`/api/gallery/images/${encodeURIComponent(id)}/annotation`, { notes }).then(() => toast?.(L('메모를 저장했어요', 'Note saved')), error => toast?.(L('저장하지 못했어요: ', 'Could not save: ') + error.message, { kind: 'error' }));
    }, { signal });
    root.addEventListener('error', event => { if (event.target.matches?.('.lt-disc img')) event.target.remove(); }, { capture: true, signal });
    canvas.addEventListener('pointerdown', event => { closeShed(); if (event.button || !data) return; drag = { x: event.clientX, y: event.clientY, cx: cam.x, cy: cam.y, moved: false, area: event.shiftKey && !focus && !landing }; try { canvas.setPointerCapture(event.pointerId); } catch { /* a synthetic pointer */ } }, { signal });
    canvas.addEventListener('pointermove', event => {
      const rect = canvas.getBoundingClientRect(), z = pageZoom();
      if (!drag) { const next = focus || flying ? null : unitAt((event.clientX - rect.left) / z, (event.clientY - rect.top) / z); if (next !== hover) { hover = next; canvas.style.cursor = next ? 'pointer' : ''; schedule(); } return; }
      const dx = (event.clientX - drag.x) / z, dy = (event.clientY - drag.y) / z; if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      if (focus) return; drag.moved = true;
      if (drag.area) { marquee = { x0: (drag.x - rect.left) / z, y0: (drag.y - rect.top) / z, x1: (event.clientX - rect.left) / z, y1: (event.clientY - rect.top) / z }; schedule(); return; }
      flight++; flying = false; root.classList.add('is-dragging'); cam.x = drag.cx + dx; cam.y = drag.cy + dy; keepInView(); schedule();
    }, { signal });
    const release = event => {
      const was = drag; drag = null; root?.classList.remove('is-dragging'); if (!was || !root) return;
      if (was.area && was.moved && marquee) {
        const x0 = (Math.min(marquee.x0, marquee.x1) - cam.x) / cam.k, x1 = (Math.max(marquee.x0, marquee.x1) - cam.x) / cam.k, y0 = (Math.min(marquee.y0, marquee.y1) - cam.y) / cam.k, y1 = (Math.max(marquee.y0, marquee.y1) - cam.y) / cam.k, add = [];
        for (const unit of units) if (unit.x < x1 && unit.x + unit.w > x0 && unit.y < y1 && unit.y + H > y0 && !(searching && !unit.hit)) add.push(...unit.pics);
        marquee = null; choose(add, true); return;
      }
      marquee = null; if (was.moved) { settle(); return; }
      const rect = canvas.getBoundingClientRect(), z = pageZoom(), unit = unitAt((event.clientX - rect.left) / z, (event.clientY - rect.top) / z);
      if (!unit) { if (focus) closeFocus(true); return; }
      if (!focus && (picking || event.ctrlKey || event.metaKey || event.shiftKey)) { if (!(searching && !unit.hit)) { if (unit.pics.length > 1) spreadShoot(unit); else toggleUnit(unit); } return; }
      if (focus?.unit === unit || (searching && !unit.hit)) return;
      openFocus(unit, focus ? focus.before : { ...cam });
    };
    canvas.addEventListener('pointerup', release, { signal }); canvas.addEventListener('pointercancel', () => { drag = null; marquee = null; root?.classList.remove('is-dragging'); }, { signal });
    canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; schedule(); } }, { signal });
    root.addEventListener('click', event => {
      if (event.target.closest('[data-lt-reminique]')) { openReminique({ esc, signal }); return; }
      const target = event.target.closest('[data-lt-by],[data-lt-fit],[data-lt-back],[data-lt-act],[data-lt-pic],[data-lt-home],[data-lt-door],[data-lt-land-pic],[data-lt-descend],[data-lt-create],[data-lt-model],[data-lt-say],[data-lt-untag],[data-lt-shelf],[data-lt-do],[data-lt-find],[data-lt-unlink],[data-lt-match],[data-lt-check],[data-lt-resolve],[data-lt-tagfind],[data-lt-shelffind],[data-lt-pick],[data-lt-tray-do],[data-lt-tray-shelf],[data-lt-folders],[data-lt-shed-close],[data-lt-shed-add],[data-lt-shed-do],[data-lt-shed-open],[data-lt-shed-gone-do]');
      if (!event.target.closest('[data-lt-tray-menu],[data-lt-tray-do="shelf"]')) closeTrayMenu();
      if (!event.target.closest('[data-lt-more],[data-lt-act="more"]')) closeMore();
      if (!target) { if (landing && data && event.target.closest('.lt-word')) $('[data-lt-land-q]')?.focus(); else if (landing && data && event.target.closest('[data-lt-landing]')) descend(); return; }
      if (target.matches('[data-lt-folders]')) { shed?.shown ? closeShed() : openShed(); return; }
      if (target.matches('[data-lt-shed-close]')) { closeShed(); return; }
      if (target.matches('[data-lt-check]')) { if (focus?.detail) { focus.checking = !focus.checking; drawModels(focus.detail); placeKin(); if (focus.checking) nameLookup.start(); else nameLookup.stop(); } return; }
      if (target.matches('[data-lt-shed-add]')) { addFolder(); return; }
      if (target.matches('[data-lt-shed-gone-do]')) { recordRemoval.open((shed?.gone || []).map(item => ({ id: item.id, file: item.file, name: item.file, path: item.path || item.relativePath || item.folder || '', availability: 'missing' }))); return; }
      if (target.dataset.ltShedDo) { shedDo(target.dataset.ltShedDo, target.dataset.id); return; }
      if (target.dataset.ltShedOpen) { shed.open = shed.open === target.dataset.ltShedOpen ? '' : target.dataset.ltShedOpen; shed.asking = ''; drawShed(); return; }
      if (!data) return;
      if (target.matches('[data-lt-create]')) { openCreate?.(); return; }
      if (target.dataset.ltModel) { resume = true; openModel?.(target.dataset.ltModel); return; }
      if (target.dataset.ltDo) { doMore(target.dataset.ltDo); return; }
      if (target.matches('[data-lt-pick]')) { if (focus) closeFocus(false); setPicking(!picking); return; }
      if (target.dataset.ltTrayDo) { trayDo(target.dataset.ltTrayDo, target); return; }
      if (target.dataset.ltTrayShelf) { trayShelf(target.dataset.ltTrayShelf, target.dataset.mode); return; }
      if (target.dataset.ltTagfind || target.dataset.ltShelffind) {
        const main = $('[data-lt-q]'); query = target.dataset.ltTagfind ? '#' + target.dataset.ltTagfind : '@' + target.dataset.ltShelffind; main.value = query; closeFocus(false); light(); schedule();
        seek(() => { const found = light(); schedule(); if (found) fly(fitCamera(found, 150), 900); else toast?.(L('거기에 든 그림을 찾지 못했어요', 'No picture was found there')); }); return;
      }
      if (target.dataset.ltFind) { modelSearch.open(target.dataset.ltFind); return; }
      if (target.dataset.ltUnlink) { unlinkModel(target.dataset.ltUnlink); return; }
      if (target.dataset.ltMatch) { answerMatch(target.dataset.key, target.dataset.ltMatch, target.dataset.model); return; }
      if (target.matches('[data-lt-resolve]')) { resolveModels(target); return; }
      if (target.dataset.ltUntag) { const tag = target.dataset.ltUntag; changeMine(mine => { mine.tags = mine.tags.filter(item => item !== tag); }, saveTags); return; }
      if (target.dataset.ltShelf) { const id = target.dataset.ltShelf; changeMine(mine => { mine.collections.has(id) ? mine.collections.delete(id) : mine.collections.add(id); }, saveShelves); return; }
      if (target.dataset.ltSay) {
        const about = $('[data-lt-about]');
        if (target.dataset.ltSay === 'edit') { rewrite(); return; }
        if (target.dataset.ltSay === 'cancel') { about.classList.remove('is-rewriting'); about.querySelector('[data-lt-rewrite]').hidden = true; placeKin(focus?.text ? (about.classList.contains('is-full') ? 366 : 306) : Math.max(276, about.offsetHeight + 120)); return; }
        if (target.dataset.ltSay === 'save' || target.dataset.ltSay === 'original') { saveRewrite(target.dataset.ltSay === 'original'); return; }
        const text = focus?.text; if (!text) return;
        if (target.dataset.ltSay === 'copy') { navigator.clipboard.writeText(text).then(() => toast?.(L('프롬프트를 복사했어요', 'Prompt copied')), () => toast?.(L('복사하지 못했어요', 'Could not copy'))); return; }
        const full = about.classList.toggle('is-full'), h1 = about.querySelector('h1'), said = text.split(/\s+/); target.textContent = full ? L('줄여 보기', 'Show less') : L('전체 보기', 'Show all');
        placeKin(full ? 366 : 306); if (full) h1.textContent = text; else h1.innerHTML = said.slice(0, 30).map(word => `<span>${esc(word)}&nbsp;</span>`).join('') + (said.length > 30 ? '<span>…</span>' : '');
        return;
      }
      if (target.matches('[data-lt-home]')) { showLanding(); return; }
      if (target.matches('[data-lt-descend]')) { descend(); return; }
      if (target.dataset.ltDoor) { throughDoor(doors[Number(target.dataset.ltDoor)]); return; }
      if (target.matches('[data-lt-land-pic]')) { const unit = target.unit; if (!unit) return; const k = .9, before = { k, x: vw / 2 - (unit.x + unit.w / 2) * k, y: vh / 2 - (unit.y + H / 2) * k }; Object.assign(cam, before); descend(); openFocus(unit, before); return; }
      if (target.dataset.ltBy) { if (target.dataset.ltBy === by || !units.length) return; if (focus) closeFocus(false); for (const item of $('[data-lt-arrange]').children) item.classList.toggle('is-on', item === target); moveSeg(); arrange(target.dataset.ltBy); }
      else if (target.matches('[data-lt-fit]')) { if (focus) closeFocus(false); fly(fitCamera(), 900); }

      else if (target.matches('[data-lt-back]')) closeFocus(true);
      else if (target.dataset.ltAct) act(target.dataset.ltAct);
      else if (target.dataset.ltPic) showPic(Number(target.dataset.ltPic));
    }, { signal });
    root.addEventListener('input', event => {
      if (event.target.matches('[data-lt-land-q]') && data) { const value = event.target.value; clearTimeout(findTimer); clearTimeout(previewTimer); findTimer = setTimeout(() => { if (root && landing) wallFind(value); }, 240); return; }
      if (!event.target.matches('[data-lt-q]') || !data) return; query = event.target.value; if (focus) closeFocus(false);
      const box = light(); schedule(); clearTimeout(findTimer); findTimer = setTimeout(() => { if (root) fly(box ? fitCamera(box, 150) : fitCamera(), 900); }, 280);
      seek(() => { const found = light(); schedule(); if (found && !focus) fly(fitCamera(found, 150), 900); });
    }, { signal });
    document.addEventListener('keydown', event => { if (event.key !== 'Escape' || !root || document.querySelector('dialog[open]')) return; if (shed?.shown) { event.preventDefault(); closeShed(); } else if (focus) { event.preventDefault(); if (!closeMore()) closeFocus(true); } else if (picking && !landing && !event.target.matches?.('input,textarea')) { event.preventDefault(); if (!closeTrayMenu()) setPicking(false); } }, { signal });
    load(token).catch(error => { if (token !== alive) return; const note = $('[data-lt-loading]'); if (note) { note.classList.remove('is-gone'); note.textContent = L('그림을 읽지 못했어요: ', 'The pictures could not be read: ') + error.message; } });
  }
  function unmount() {
    heldGone.clear();
    closeCompare(); clearTimeout(shedTimer); folderPicker.cancel(); if (shedMark !== 'open') shed = null;
    if (root && data && units.length && !landing) remembered = { cam: focus?.before ? { ...focus.before } : { ...cam }, by, count: data.ids.length, pic: focus ? data.ids[focus.pic] : null };
    landing = false; clearInterval(wallTimer); clearTimeout(previewTimer);
    alive++; flight++; events?.abort(); events = null; resizeObserver?.disconnect(); resizeObserver = null;
    cancelAnimationFrame(raf); raf = 0; clearTimeout(statusTimer); clearTimeout(freshTimer); clearInterval(watchTimer); freshRun = false; spread.clear(); lastSpread = []; clearTimeout(findTimer); clearTimeout(settleTimer);
    for (const entry of thumbs.values()) entry.bitmap.close(); thumbs.clear(); pending.clear(); failed.clear(); thumbPixels = 0; wanted = []; loading = 0;
    sheets = []; snap = null; data = null; units = []; islands = []; focus = null; hover = null; drag = null; anim = null; flying = false; query = ''; searching = false; vw = vh = 1;
    if (root) root.remove(); root = canvas = ctx = null;
  }
  return { mount, unmount };
}
