import { getLocale } from './i18n.js';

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

export function createLibraryTable({ escapeHtml, toast, openImage, openVideo, openPromptReference, openDetail, openClassic }) {
  let root = null, canvas = null, ctx = null, events = null, raf = 0, alive = 0, statusTimer = 0, findTimer = 0, settleTimer = 0, resizeObserver = null;
  let data = null, units = [], islands = [], world = { w: 1, h: 1 }, by = 'time', query = '', searching = false;
  const ISLAND_GAP = 230, ROW_GAP = 330;
  let vw = 1, vh = 1, dpr = 1, frame = 0, anim = null, flight = 0, flying = false, hover = null, focus = null, drag = null;
  const cam = { x: 0, y: 0, k: 1 }; let remembered = null;
  let sheets = [], sheetVersion = -1, tilesKey = '', snap = null, layoutMark = 0, sheetMark = 0;
  const thumbs = new Map(), pending = new Map(), failed = new Map(); let thumbPixels = 0, wanted = [], loading = 0;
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
    const made = []; let current = null;
    for (let i = 0; i < data.ids.length; i++) {
      const last = current?.pics[current.pics.length - 1];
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
  function light() {
    const q = query.trim().toLocaleLowerCase(); searching = Boolean(q); let box = null;
    for (const unit of units) {
      unit.hit = !q || unit.pics.some(i => (data.files[i] + ' ' + data.models[data.model[i]] + ' ' + data.folders[data.folder[i]]).toLocaleLowerCase().includes(q));
      if (q && unit.hit) box = box ? { x0: Math.min(box.x0, unit.x), y0: Math.min(box.y0, unit.y), x1: Math.max(box.x1, unit.x + unit.w), y1: Math.max(box.y1, unit.y + H) } : { x0: unit.x, y0: unit.y, x1: unit.x + unit.w, y1: unit.y + H };
    }
    const count = $('[data-lt-found]'); if (count) count.textContent = q ? L(`${number(units.reduce((n, u) => n + (u.hit ? u.pics.length : 0), 0))}장 비춤`, `${number(units.reduce((n, u) => n + (u.hit ? u.pics.length : 0), 0))} lit`) : '';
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
      const token = alive; loading++; pending.set(index, true);
      fetch(url(index) + '/thumbnail').then(response => { if (!response.ok) throw new Error(String(response.status)); return response.blob(); })
        .then(blob => createImageBitmap(blob, want.full ? undefined : { resizeHeight: 168, resizeQuality: 'medium' }))
        .then(bitmap => {
          if (token !== alive) { bitmap.close(); return; }
          const old = thumbs.get(index); if (old) { thumbPixels -= old.bitmap.width * old.bitmap.height; old.bitmap.close(); }
          thumbs.set(index, { bitmap, full: Boolean(want.full), used: frame }); thumbPixels += bitmap.width * bitmap.height;
          if (thumbPixels > THUMB_BUDGET) { for (const [key, entry] of [...thumbs].sort((a, b) => a[1].used - b[1].used)) { if (thumbPixels <= THUMB_BUDGET * .8 || entry.used >= frame - 2) break; thumbPixels -= entry.bitmap.width * entry.bitmap.height; entry.bitmap.close(); thumbs.delete(key); } }
          schedule();
        }).catch(() => { failed.set(index, performance.now() + 6000); })
        .finally(() => { if (token !== alive) return; pending.delete(index); loading--; pump(); });
    }
  }

  // ---- drawing -----------------------------------------------------------------------------
  function drawUnit(unit, x, y, k, want) {
    const sx = x * k + cam.x, sy = y * k + cam.y, sw = unit.w * k, sh = H * k;
    if (sx > vw || sy > vh || sx + sw < 0 || sy + sh < 0) return;
    const isFocus = focus?.unit === unit, alpha = focus ? (isFocus ? 1 : .09) : searching && !unit.hit ? .06 : 1, index = unit.top;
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
    if (dim) ctx.globalAlpha = focus ? .09 : .06;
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
      const index = unit.top, sheet = sheets[(index / cells) | 0], cell = index % cells; pen.globalAlpha = searching && !unit.hit ? .06 : 1;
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

  // ---- a picture you have walked up to ----------------------------------------------------
  function heroBox(unit) {
    const k = Math.min((vh - 230) / H, vw * .4 / unit.w), w = unit.w * k, h = H * k;
    return { x: Math.max(64, vw * .25 - w / 2), y: Math.max(96, (vh - h) / 2 - 16), w, h, k };
  }
  async function openFocus(unit, before) {
    const box = heroBox(unit), target = { k: box.k, x: box.x - unit.x * box.k, y: box.y - unit.y * box.k };
    focus = { unit, pic: unit.top, before: focus?.before || before, box }; hover = null;
    root.classList.add('is-focused'); root.classList.remove('is-settled'); $('[data-lt-threads]').innerHTML = ''; $('[data-lt-hero]').classList.remove('is-in');
    $('[data-lt-tint]').style.backgroundImage = `url("${url(unit.top)}/thumbnail")`;
    const far = Math.abs(Math.log(target.k / cam.k)) + Math.hypot(target.x - cam.x, target.y - cam.y) / 900;
    const arrived = await fly(target, clamp(520 + far * 170, 620, 1250));
    if (!arrived || focus?.unit !== unit) return;
    gather();
  }
  function closeFocus(goBack = true) {
    const was = focus; if (!was) return; focus = null;
    root.classList.remove('is-focused', 'is-settled'); $('[data-lt-threads]').innerHTML = ''; $('[data-lt-hero]').classList.remove('is-in');
    if (goBack) { const unit = was.unit, k = cam.k * .42; fly(was.before && was.before.k < cam.k * .8 ? was.before : { k, x: vw / 2 - (unit.x + unit.w / 2) * k, y: vh / 2 - (unit.y + H / 2) * k }, 760, false); } else schedule();
  }
  function gather() {
    const { unit, box } = focus, pic = focus.pic, left = box.x + box.w + 96, when = new Date(data.t[pic] * 1000), token = focus;
    const hero = $('[data-lt-hero]'); Object.assign(hero.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
    hero.onload = () => { if (focus === token && focus.pic === pic) hero.classList.add('is-in'); }; hero.classList.remove('is-in'); hero.src = url(pic) + '/file';
    const acts = $('[data-lt-acts]'); acts.style.left = box.x + 'px'; acts.style.top = box.y + box.h + 18 + 'px';
    acts.querySelector('[data-lt-act="favorite"]').classList.toggle('is-on', data.favoriteSet.has(pic));
    const about = $('[data-lt-about]'); about.style.left = left + 'px'; about.style.width = Math.max(260, vw - left - 60) + 'px';
    const words = data.files[pic].replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim().split(/\s+/).slice(0, 14);
    const day = getLocale() === 'ko' ? `${when.getFullYear()}년 ${when.getMonth() + 1}월 ${when.getDate()}일` : `${MONTHS[when.getMonth()]} ${when.getDate()}, ${when.getFullYear()}`;
    about.innerHTML = `<div class="lt-file">${esc(data.folders[data.folder[pic]])} · ${esc(data.files[pic])}<b data-lt-prompt-mark hidden> · ${L('프롬프트', 'Prompt')}</b></div>
      <div class="lt-facts"><span><b>${L('크기', 'Size')}</b>${data.w[pic]} × ${data.h[pic]}</span><span><b>${L('만든 날', 'Made')}</b>${esc(day)}</span></div>
      <h1>${words.map((word, i) => `<span style="transition-delay:${(.1 + i * .04).toFixed(2)}s">${esc(word)}&nbsp;</span>`).join('')}</h1>`;
    const image = (index, h, cls = '', count = 0) => `<button class="lt-pic ${cls}" data-lt-pic="${index}" style="--kh:${h}px"><img src="${url(index)}/thumbnail" alt="" loading="lazy" style="aspect-ratio:${data.w[index] || 1}/${data.h[index] || 1}">${count > 1 ? `<small>${count}</small>` : ''}</button>`;
    const others = (test, limit) => { const found = []; for (const other of units) { if (other !== unit && test(other.pics[0])) { found.push(other); if (found.length >= limit) break; } } return found; };
    const dayKey = when.toDateString(), sameModel = data.models[data.model[pic]] ? others(i => data.model[i] === data.model[pic], 7) : [], sameDay = others(i => new Date(data.t[i] * 1000).toDateString() === dayKey, 7);
    const rows = [];
    if (unit.pics.length > 1) rows.push({ h: 104, html: `<h2><em>${L('같은 촬영', 'Same shoot')}</em> · ${L(unit.pics.length + '장', unit.pics.length + ' pictures')}</h2><div class="lt-row">${unit.pics.slice(0, 12).map(i => image(i, 104, i === pic ? 'is-now' : '')).join('')}</div>` });
    rows.push({ h: 54, html: `<h2><em>${L('만든 재료', 'Made with')}</em></h2><div class="lt-models" data-lt-models><div class="lt-model"><div class="lt-disc">${esc(modelName(pic).replace(/[^A-Za-z0-9가-힣]/g, '').slice(0, 2).toUpperCase() || '?')}</div><div><b>${esc(modelName(pic))}</b><span>${data.models[data.model[pic]] ? '' : L('이 그림에는 만든 기록이 없어요', 'This picture has no generation record')}</span></div></div></div>` });
    if (sameModel.length) rows.push({ h: 84, html: `<h2><em>${L('같은 모델', 'Same model')}</em>${L('로 만든 다른 촬영 — 누르면 그 자리로 가요', ' — other shoots; click to fly there')}</h2><div class="lt-row">${sameModel.map(o => image(o.top, 84, o.pics.length > 1 ? 'is-roll' : '', o.pics.length)).join('')}</div>` });
    if (sameDay.length) rows.push({ h: 84, html: `<h2><em>${L('같은 날', 'Same day')}</em> · ${esc(day)}</h2><div class="lt-row">${sameDay.map(o => image(o.top, 84, o.pics.length > 1 ? 'is-roll' : '', o.pics.length)).join('')}</div>` });
    const top = 276, need = rows.reduce((n, r) => n + r.h + 30, 0), space = clamp((vh - top - 50 - need) / Math.max(1, rows.length - 1), 20, 50), kin = $('[data-lt-kin]');
    Object.assign(kin.style, { left: left + 'px', top: top + 'px', width: Math.max(260, vw - left - 40) + 'px' }); kin.style.setProperty('--space', space + 'px');
    kin.innerHTML = rows.map((r, i) => `<section style="--d:${(.1 + i * .1).toFixed(2)}s">${r.html}</section>`).join('');
    threads(); requestAnimationFrame(() => requestAnimationFrame(() => { if (focus === token) root.classList.add('is-settled'); }));
    fetch(url(pic), { headers: { Accept: 'application/json' } }).then(response => response.ok ? response.json() : null).then(detail => {
      if (!detail || focus !== token || focus.pic !== pic) return;
      const text = String(detail.annotation?.positive || detail.metadata?.positive || '').trim(), links = (detail.relations || []).filter(r => r.reference?.name);
      if (text) { const said = text.split(/\s+/), h1 = about.querySelector('h1'); h1.classList.add('is-said'); h1.title = text; h1.innerHTML = said.slice(0, 30).map((word, i) => `<span style="transition-delay:${(i * .02).toFixed(2)}s">${esc(word)}&nbsp;</span>`).join('') + (said.length > 30 ? '<span>…</span>' : ''); about.querySelector('[data-lt-prompt-mark]').hidden = false; }
      if (typeof detail.favorite === 'boolean') { detail.favorite ? data.favoriteSet.add(pic) : data.favoriteSet.delete(pic); acts.querySelector('[data-lt-act="favorite"]').classList.toggle('is-on', detail.favorite); }
      const spot = kin.querySelector('[data-lt-models]');
      if (spot && links.length) { const kinds = { diffusion: L('모델', 'Model'), checkpoint: L('모델', 'Model'), lora: 'LoRA', vae: 'VAE', text_encoder: L('글 읽는 모델', 'Text encoder'), clip: L('글 읽는 모델', 'Text encoder') };
        spot.innerHTML = links.slice(0, 3).map(r => { const poster = r.remote?.images?.find(x => x.posterUrl)?.posterUrl, name = r.remote?.name || r.reference.name.split(/[\\/]/).pop().replace(/\.safetensors$/, ''); return `<div class="lt-model"><div class="lt-disc"${poster ? ` style="background:url('${esc(poster)}') center/cover"` : ''}>${poster ? '' : esc(name.slice(0, 2).toUpperCase())}</div><div><b>${esc(name)}</b><span>${esc(kinds[r.reference.kind] || r.reference.kind || '')}${r.candidates?.length ? L(' · 내 라이브러리에 있음', ' · in my library') : ''}</span></div></div>`; }).join(''); threads(); }
    }).catch(() => {});
  }
  function threads() {
    if (!focus) return; const box = focus.box, kin = $('[data-lt-kin]'), top = parseFloat(kin.style.top), sx = box.x + box.w, sy = box.y + box.h / 2, ex = parseFloat(kin.style.left) - 16;
    $('[data-lt-threads]').innerHTML = [...kin.children].map((section, i) => { const ay = top + section.offsetTop + 7, mx = sx + (ex - sx) * .5; return `<path d="M${sx} ${sy} C${mx} ${sy} ${mx} ${ay} ${ex} ${ay}" style="--len:${(Math.hypot(ex - sx, ay - sy) * 1.25).toFixed(0)};--d:${(.05 + i * .1).toFixed(2)}s"/><circle cx="${ex}" cy="${ay}" r="3" style="--d:${(.05 + i * .1).toFixed(2)}s"/>`; }).join('');
  }
  function showPic(index) {
    const unit = units.find(u => u.pics.includes(index)); if (!unit || !focus || focus.pic === index) return;
    unit.top = index; root.classList.remove('is-settled');
    if (unit === focus.unit) { focus.pic = index; $('[data-lt-tint]').style.backgroundImage = `url("${url(index)}/thumbnail")`; schedule(); setTimeout(() => { if (focus?.unit === unit && focus.pic === index) gather(); }, 220); }
    else openFocus(unit, focus.before);
  }
  async function act(name) {
    if (!focus) return; const pic = focus.pic, id = data.ids[pic], payload = { assetId: id, name: data.files[pic] };
    if (name === 'remix') await openPromptReference?.(payload);
    else if (name === 'edit') await openImage?.(payload);
    else if (name === 'video') await openVideo?.(payload);
    else if (name === 'detail') openDetail?.(id);
    else if (name === 'favorite') {
      const next = !data.favoriteSet.has(pic);
      try {
        const response = await fetch(url(pic) + '/favorite', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ favorite: next }) });
        if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error?.message || L('즐겨찾기를 바꾸지 못했어요.', 'The favourite could not be changed.'));
        next ? data.favoriteSet.add(pic) : data.favoriteSet.delete(pic); $('[data-lt-act="favorite"]')?.classList.toggle('is-on', next); schedule();
      } catch (error) { toast?.(error.message, 'error'); }
    }
  }

  // ---- screen -------------------------------------------------------------------------------
  const glyph = { remix: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8M20 4v4h-4M20 12a8 8 0 0 1-13.7 5.6L4 16M4 20v-4h4"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4"/>', video: '<path d="M4 6h11v12H4zM15 10l5-3v10l-5-3"/>', favorite: '<path d="m12 4 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8Z"/>', detail: '<path d="M5 5h14v14H5zM9 9h6M9 12h6M9 15h3"/>' };
  function html() {
    const seg = [['time', L('시간', 'Time')], ['model', L('모델', 'Model')], ['folder', L('폴더', 'Folder')], ['shape', L('모양', 'Shape')]];
    const button = (name, label, primary = false) => `<button type="button" data-lt-act="${name}"${primary ? ' class="is-primary"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${glyph[name]}</svg>${label}</button>`;
    return `<section class="library-table" data-lt-root>
      <div class="lt-glow" aria-hidden="true"></div><div class="lt-tint" data-lt-tint aria-hidden="true"></div>
      <canvas class="lt-canvas" data-lt-canvas aria-label="${L('라이브러리의 모든 그림', 'Every picture in the library')}"></canvas>
      <p class="lt-loading" data-lt-loading>${L('책상에 그림을 펼치는 중…', 'Laying the pictures out…')}</p>
      <header class="lt-top">
        <div class="lt-lens" role="toolbar" aria-label="${L('책상 정리', 'Arrange the table')}">
          <div class="lt-seg" data-lt-arrange>${seg.map(([key, label]) => `<button type="button" data-lt-by="${key}"${key === by ? ' class="is-on"' : ''}>${label}</button>`).join('')}</div>
          <span class="lt-lens-label">${L('별로 모으기', 'gathers the table')}</span>
          <label class="lt-find"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input data-lt-q type="search" placeholder="${L('비추기 — 이름, 모델, 폴더', 'Light up — name, model, folder')}" autocomplete="off" spellcheck="false"><span data-lt-found></span></label>
          <button type="button" class="lt-fit" data-lt-fit><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>${L('전체', 'All')}</button>
        </div>
        <button type="button" class="lt-classic" data-lt-classic title="${L('폴더·컬렉션·태그·여러 장 고르기는 정리 화면에서 해요', 'Folders, collections, tags and picking many: the tidy screen')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>${L('정리 화면', 'Tidy screen')}</button>
      </header>
      <button type="button" class="lt-back" data-lt-back><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>${L('물러나기', 'Step back')}</button>
      <img class="lt-hero" data-lt-hero alt="" draggable="false">
      <svg class="lt-threads" data-lt-threads aria-hidden="true"></svg>
      <div class="lt-acts" data-lt-acts>${button('remix', L('리믹스', 'Remix'), true)}${button('edit', L('편집', 'Edit'))}${button('video', L('영상으로', 'To video'))}${button('favorite', L('즐겨찾기', 'Favourite'))}${button('detail', L('자세히', 'Details'))}</div>
      <div class="lt-about" data-lt-about></div><div class="lt-kin" data-lt-kin></div>
      <p class="lt-hint"><b>${L('휠', 'Wheel')}</b> ${L('다가가기 · 물러나기', 'closer · back')} <i></i> <b>${L('끌기', 'Drag')}</b> ${L('옮기기', 'move')} <i></i> ${L('충분히 다가가면 그 그림이 열려요', 'walk right up to a picture and it opens')}<span data-lt-progress></span></p>
    </section>`;
  }
  function resize() {
    if (!root) return; const rect = root.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    const first = vw === 1; vw = rect.width; vh = rect.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    if (!data) return;
    if (focus) openFocus(focus.unit, focus.before); else if (first) Object.assign(cam, fitCamera()); schedule();
  }
  function settle() {
    clearTimeout(settleTimer); settleTimer = setTimeout(() => {
      if (!root || focus || anim || flying || drag) return; const unit = unitAt(vw / 2, vh / 2);
      // Standing in the empty space between piles with nothing in sight: walk to the nearest picture.
      const x0 = -cam.x / cam.k, y0 = -cam.y / cam.k, x1 = (vw - cam.x) / cam.k, y1 = (vh - cam.y) / cam.k, mx = (x0 + x1) / 2, my = (y0 + y1) / 2; let near = null, best = Infinity, seen = false;
      for (const other of units) {
        if (other.x < x1 && other.x + other.w > x0 && other.y < y1 && other.y + H > y0) { seen = true; break; }
        const d = Math.hypot(other.x + other.w / 2 - mx, other.y + H / 2 - my); if (d < best) { best = d; near = other; }
      }
      if (!seen && near) { const k = Math.min(cam.k, vh * .32 / H); fly({ k, x: vw / 2 - (near.x + near.w / 2) * k, y: vh / 2 - (near.y + H / 2) * k }, 700, false); return; }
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
  async function load(token) {
    const response = await fetch('/api/gallery/table?mediaType=image', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error?.message || String(response.status));
    const read = await response.json(); if (token !== alive) return;
    data = read; data.favoriteSet = new Set(read.favorite);
    // Gathered by folder, a pile is a registered folder and its first level: hundreds of dated subfolders would scatter the table.
    data.folderTop = read.folders.map(name => name.split(' / ').slice(0, 2).join(' / ')); tilesKey = read.key; units = shoots(); sheets = [];
    $('[data-lt-loading]').classList.add('is-gone');
    if (!units.length) { const empty = $('[data-lt-loading]'); empty.classList.remove('is-gone'); empty.innerHTML = `${L('아직 책상에 올릴 그림이 없어요.', 'There are no pictures to lay out yet.')} <button type="button" data-lt-classic>${L('정리 화면에서 폴더 등록하기', 'Register a folder on the tidy screen')}</button>`; return; }
    layout(); for (const unit of units) { unit.px = unit.x; unit.py = unit.y; }
    loadSheets(read.tiles.version); if (read.tiles.waiting) pollStatus(token);
    // Coming back (from a picture's details, from another screen) you stand where you stood.
    if (remembered && remembered.count === data.ids.length && remembered.by === by) { Object.assign(cam, remembered.cam); keepInView(); schedule(); }
    else { const start = nearCamera(); Object.assign(cam, { k: start.k * .8, x: start.x + vw * .1, y: start.y + vh * .12 }); fly(start, 1100, false); }
  }
  function mount(target) {
    unmount(); const token = ++alive; target.innerHTML = html(); root = target.querySelector('[data-lt-root]'); canvas = $('[data-lt-canvas]'); ctx = canvas.getContext('2d', { alpha: true });
    events = new AbortController(); const signal = events.signal;
    resizeObserver = new ResizeObserver(resize); resizeObserver.observe(root); resize(); moveSeg(); document.fonts?.ready.then(() => { if (token === alive) moveSeg(); });
    canvas.addEventListener('wheel', event => {
      event.preventDefault(); if (!data || anim) return; flight++; flying = false;
      if (event.shiftKey) { cam.x -= event.deltaY || event.deltaX; keepInView(); schedule(); settle(); return; }
      if (focus) { if (event.deltaY > 0) closeFocus(false); else return; }
      const rect = canvas.getBoundingClientRect(), px = event.clientX - rect.left, py = event.clientY - rect.top;
      const k = clamp(cam.k * Math.exp(-event.deltaY * (event.ctrlKey ? .012 : .0017)), .008, vh * 1.1 / H), ratio = k / cam.k;
      cam.x = px - (px - cam.x) * ratio; cam.y = py - (py - cam.y) * ratio; cam.k = k; keepInView(); schedule(); settle();
    }, { passive: false, signal });
    canvas.addEventListener('pointerdown', event => { if (event.button || !data) return; drag = { x: event.clientX, y: event.clientY, cx: cam.x, cy: cam.y, moved: false }; try { canvas.setPointerCapture(event.pointerId); } catch { /* a synthetic pointer */ } }, { signal });
    canvas.addEventListener('pointermove', event => {
      const rect = canvas.getBoundingClientRect();
      if (!drag) { const next = focus || flying ? null : unitAt(event.clientX - rect.left, event.clientY - rect.top); if (next !== hover) { hover = next; canvas.style.cursor = next ? 'pointer' : ''; schedule(); } return; }
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      if (focus) return; drag.moved = true; flight++; flying = false; root.classList.add('is-dragging'); cam.x = drag.cx + dx; cam.y = drag.cy + dy; keepInView(); schedule();
    }, { signal });
    const release = event => {
      const was = drag; drag = null; root?.classList.remove('is-dragging'); if (!was || !root) return;
      if (was.moved) { settle(); return; }
      const rect = canvas.getBoundingClientRect(), unit = unitAt(event.clientX - rect.left, event.clientY - rect.top);
      if (!unit) { if (focus) closeFocus(true); return; }
      if (focus?.unit === unit || (searching && !unit.hit)) return;
      openFocus(unit, focus ? focus.before : { ...cam });
    };
    canvas.addEventListener('pointerup', release, { signal }); canvas.addEventListener('pointercancel', () => { drag = null; root?.classList.remove('is-dragging'); }, { signal });
    canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; schedule(); } }, { signal });
    root.addEventListener('click', event => {
      const target = event.target.closest('[data-lt-by],[data-lt-fit],[data-lt-classic],[data-lt-back],[data-lt-act],[data-lt-pic]'); if (!target || !data && !target.matches('[data-lt-classic]')) return;
      if (target.dataset.ltBy) { if (target.dataset.ltBy === by || !units.length) return; if (focus) closeFocus(false); for (const item of $('[data-lt-arrange]').children) item.classList.toggle('is-on', item === target); moveSeg(); arrange(target.dataset.ltBy); }
      else if (target.matches('[data-lt-fit]')) { if (focus) closeFocus(false); fly(fitCamera(), 900); }
      else if (target.matches('[data-lt-classic]')) openClassic?.();
      else if (target.matches('[data-lt-back]')) closeFocus(true);
      else if (target.dataset.ltAct) act(target.dataset.ltAct);
      else if (target.dataset.ltPic) showPic(Number(target.dataset.ltPic));
    }, { signal });
    root.addEventListener('input', event => {
      if (!event.target.matches('[data-lt-q]') || !data) return; query = event.target.value; if (focus) closeFocus(false);
      const box = light(); schedule(); clearTimeout(findTimer); findTimer = setTimeout(() => { if (root) fly(box ? fitCamera(box, 150) : fitCamera(), 900); }, 280);
    }, { signal });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && focus && root) { event.preventDefault(); closeFocus(true); } }, { signal });
    load(token).catch(error => { if (token !== alive) return; const note = $('[data-lt-loading]'); if (note) { note.classList.remove('is-gone'); note.textContent = L('그림을 읽지 못했어요: ', 'The pictures could not be read: ') + error.message; } });
  }
  function unmount() {
    if (root && data && units.length) remembered = { cam: focus?.before ? { ...focus.before } : { ...cam }, by, count: data.ids.length };
    alive++; flight++; events?.abort(); events = null; resizeObserver?.disconnect(); resizeObserver = null;
    cancelAnimationFrame(raf); raf = 0; clearTimeout(statusTimer); clearTimeout(findTimer); clearTimeout(settleTimer);
    for (const entry of thumbs.values()) entry.bitmap.close(); thumbs.clear(); pending.clear(); failed.clear(); thumbPixels = 0; wanted = []; loading = 0;
    sheets = []; snap = null; data = null; units = []; islands = []; focus = null; hover = null; drag = null; anim = null; flying = false; query = ''; searching = false; vw = vh = 1;
    if (root) root.remove(); root = canvas = ctx = null;
  }
  return { mount, unmount };
}
