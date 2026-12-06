// Living navigation tiles: every workspace link carries a small tile
// in which that workspace's own work moves (Home's galaxy turns, Director's
// film runs, ComfyUI's wire carries a signal). Only the current page and the
// link under the pointer or keyboard move; the rest rest on a still frame.

// At rest every tile is the same quiet grey, so the sidebar reads as one.
// A tile blooms into its own colour while it moves: under the pointer, and
// on the current page, so at most one or two colours show at a time.
const TONES = {
  dark: { tile: '#1d1d22', rest: '#7d7d86' },
  light: { tile: '#e7e7ed', rest: '#7a7a84' },
};
const PALETTES = {
  home:      { dark: ['#161c44', '#dfe4ff', '#c7f36b'], light: ['#e3e6ff', '#3c3f9a', '#3c3f9a'] },
  assets:    { dark: ['#2a1e44', '#cecbf6', '#cecbf6'], light: ['#eeedfe', '#534ab7', '#534ab7'] },
  composer:  { dark: ['#3b2a0c', '#ffd27a', '#ffd27a'], light: ['#faeeda', '#854f0b', '#854f0b'] },
  edit:      { dark: ['#0e2f29', '#5dcaa5', '#c7f36b'], light: ['#e1f5ee', '#0f6e56', '#0f6e56'] },
  director:  { dark: ['#3a1322', '#ed93b1', '#ed93b1'], light: ['#fbeaf0', '#993556', '#993556'] },
  civitai:   { dark: ['#0f2849', '#85b7eb', '#85b7eb'], light: ['#e6f1fb', '#185fa5', '#185fa5'] },
  comfy:     { dark: ['#262a33', '#b8bdca', '#c7f36b'], light: ['#e6e7ec', '#4a4d57', '#3b6d11'] },
  synavique: { dark: ['#2c1040', '#cecbf6', '#cecbf6'], light: ['#f1e9fb', '#6a3fb0', '#6a3fb0'] },
  records:   { dark: ['#22281a', '#c9de8a', '#c7f36b'], light: ['#eef4dc', '#4f6b1c', '#4f6b1c'] },
  settings:  { dark: ['#25262d', '#c4c4cc', '#c4c4cc'], light: ['#e6e6ea', '#4a4a52', '#4a4a52'] },
};
const CARDS = { dark: ['#f0997b', '#7f77dd', '#5dcaa5'], light: ['#d85a30', '#7f77dd', '#1d9e75'] };
const TILE_IDS = Object.keys(PALETTES);
const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
const mix = (from, to, amount) => { const a = rgb(from), b = rgb(to); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * amount)).join(',')})`; };

export const navTileIds = Object.freeze(TILE_IDS.slice());
export function navTile(id) {
  return TILE_IDS.includes(id) ? `<span class="nav-tile" data-tile="${id}" aria-hidden="true"><canvas></canvas></span>` : '';
}

// Every drawing works in a 30-unit square; ink is the tile's own colour and
// accent the app's highlight colour.
const DRAW = {
  home(x, t, ink, accent) {
    for (let i = 0; i < 24; i++) {
      const r = 3 + (i * 37 % 10), a = i * 2.4 + t * (1.4 - r * .07);
      x.globalAlpha = .45 + (i % 3) * .25; x.fillStyle = i % 5 ? ink : accent;
      x.fillRect(15 + Math.cos(a) * r - .8, 15 + Math.sin(a) * r * .55 - .8, 1.7, 1.7);
    }
  },
  assets(x, t, ink, accent, cards) {
    [.55, .8, 1].forEach((alpha, i) => {
      x.save(); x.translate(15, 23); x.rotate((i - 1) * .36 * (.8 + .4 * Math.sin(t * 2)));
      x.globalAlpha = alpha; x.fillStyle = cards[i]; roundRect(x, -4.8, -15, 9.6, 12.5, 1.6); x.fill(); x.restore();
    });
  },
  composer(x, t, ink) {
    const s = 1 + .16 * Math.sin(t * 4);
    x.fillStyle = ink; x.beginPath();
    for (let i = 0; i < 8; i++) { const r = (i % 2 ? 2.3 : 8.5) * s, a = i * Math.PI / 4 - Math.PI / 2; x.lineTo(15 + Math.cos(a) * r, 15 + Math.sin(a) * r); }
    x.fill();
    for (let i = 0; i < 4; i++) {
      const p = (t * .8 + i / 4) % 1, a = i * 1.57 + .78;
      x.globalAlpha = 1 - p; x.fillRect(15 + Math.cos(a) * (6 + p * 8), 15 + Math.sin(a) * (6 + p * 8), 1.6, 1.6);
    }
  },
  edit(x, t, ink, accent) {
    [[7, 9, 15], [9, 14, 12], [6, 19, 16]].forEach(([left, y, width]) => { x.fillStyle = ink; x.globalAlpha = .9; roundRect(x, left, y, width, 3, 1.2); x.fill(); });
    x.globalAlpha = 1; x.fillStyle = accent; x.fillRect(5 + ((t * 7) % 20), 5.5, 1.3, 19);
  },
  director(x, t, ink) {
    const o = (t * 8) % 6; x.fillStyle = ink; x.globalAlpha = .85;
    for (let i = -1; i < 7; i++) { x.fillRect(i * 6 - o + 2, 5.5, 3, 2); x.fillRect(i * 6 - o + 2, 22.5, 3, 2); }
    x.globalAlpha = 1; x.strokeStyle = ink; x.lineWidth = 1.3; roundRect(x, 6.5, 10, 17, 10, 1.5); x.stroke();
    x.globalAlpha = .3 + .25 * Math.sin(t * 3); x.fillStyle = ink; x.fillRect(8, 11.5, 14, 7);
  },
  civitai(x, t, ink) {
    x.strokeStyle = ink; x.lineWidth = 1.7; x.beginPath();
    for (let i = 0; i <= 6; i++) { const a = i * Math.PI / 3 + t * .8; x.lineTo(15 + Math.cos(a) * 8.5, 15 + Math.sin(a) * 8.5); }
    x.stroke(); x.fillStyle = ink; x.beginPath(); x.arc(15, 15, 2.2 + Math.sin(t * 3) * .8, 0, 7); x.fill();
  },
  comfy(x, t, ink, accent) {
    const nodes = [[7.5, 9], [7.5, 21], [22.5, 15]];
    const curve = (a, b) => [a, [a[0] + 8, a[1]], [b[0] - 8, b[1]], b];
    x.strokeStyle = ink; x.globalAlpha = .55; x.lineWidth = 1.1;
    [[0, 2], [1, 2]].forEach(([a, b]) => { const [p0, p1, p2, p3] = curve(nodes[a], nodes[b]); x.beginPath(); x.moveTo(...p0); x.bezierCurveTo(...p1, ...p2, ...p3); x.stroke(); });
    x.globalAlpha = 1; x.fillStyle = ink; nodes.forEach(([a, b]) => { roundRect(x, a - 3, b - 3, 6, 6, 1.4); x.fill(); });
    const p = (t * .9) % 1, q = (p % .5) * 2, [p0, p1, p2, p3] = curve(nodes[p < .5 ? 0 : 1], nodes[2]), u = 1 - q;
    const at = k => u * u * u * p0[k] + 3 * u * u * q * p1[k] + 3 * u * q * q * p2[k] + q * q * q * p3[k];
    x.fillStyle = accent; x.beginPath(); x.arc(at(0), at(1), 2, 0, 7); x.fill();
  },
  synavique(x, t, ink) {
    x.strokeStyle = ink; x.lineWidth = 1.5; x.lineCap = 'round'; x.beginPath();
    for (let i = 5; i <= 25; i++) { const y = 15 + Math.sin(i * .62 + t * 4) * 5 * Math.sin((i - 5) / 20 * Math.PI); i > 5 ? x.lineTo(i, y) : x.moveTo(i, y); }
    x.stroke();
  },
  records(x, t, ink, accent) {
    x.strokeStyle = ink; x.lineWidth = 1.5; x.beginPath(); x.arc(15, 15, 8.5, 0, 7); x.stroke();
    x.lineCap = 'round'; x.beginPath(); x.moveTo(15, 15); x.lineTo(15 + Math.cos(t * .5 - 1.57) * 4.5, 15 + Math.sin(t * .5 - 1.57) * 4.5); x.stroke();
    x.strokeStyle = accent; x.lineWidth = 1.1; x.beginPath(); x.moveTo(15, 15); x.lineTo(15 + Math.cos(t * 3 - 1.57) * 6.5, 15 + Math.sin(t * 3 - 1.57) * 6.5); x.stroke();
  },
  settings(x, t, ink) {
    x.save(); x.translate(15, 15); x.rotate(t * .9); x.fillStyle = ink;
    for (let i = 0; i < 8; i++) { x.rotate(Math.PI / 4); x.fillRect(-1.6, -10, 3.2, 4); }
    x.beginPath(); x.arc(0, 0, 7, 0, 7); x.fill(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(0, 0, 3, 0, 7); x.fill(); x.restore();
  },
};

function roundRect(x, left, top, width, height, radius) {
  x.beginPath(); x.moveTo(left + radius, top); x.arcTo(left + width, top, left + width, top + height, radius);
  x.arcTo(left + width, top + height, left, top + height, radius); x.arcTo(left, top + height, left, top, radius); x.arcTo(left, top, left + width, top, radius); x.closePath();
}

export function createNavTiles({ root = document, win = window } = {}) {
  const doc = root.ownerDocument || root, html = doc.documentElement;
  const clocks = new Map(), blooms = new Map();
  let frame = 0, last = 0, theme = 'dark', stillDrawn = new WeakSet();
  const reduced = () => html.dataset.motion === 'reduced' || (html.dataset.motion !== 'full' && win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  function readTheme() {
    theme = html.dataset.theme === 'dark' ? 'dark' : 'light';
    stillDrawn = new WeakSet();
  }
  function draw(tile, time, bloom) {
    const canvas = tile.firstElementChild, id = tile.dataset.tile, tones = TONES[theme], palette = PALETTES[id]?.[theme], drawing = DRAW[id];
    if (!canvas || !palette || !drawing) return;
    const size = tile.clientWidth, ratio = win.devicePixelRatio || 1, pixels = Math.round(size * ratio);
    if (!size) return;
    if (canvas.width !== pixels) { canvas.width = pixels; canvas.height = pixels; }
    const x = canvas.getContext('2d'); if (!x) return;
    const ease = bloom * bloom * (3 - 2 * bloom), ink = mix(tones.rest, palette[1], ease);
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    x.fillStyle = mix(tones.tile, palette[0], ease); x.fillRect(0, 0, pixels, pixels);
    x.setTransform(pixels / 30, 0, 0, pixels / 30, 0, 0);
    drawing(x, time, ink, mix(tones.rest, palette[2], ease), CARDS[theme].map(card => mix(tones.rest, card, ease)));
  }
  function live(tile) {
    const item = tile.closest('.nav-item');
    return !!item && (item.getAttribute('aria-current') === 'page' || item.matches(':hover,:focus-visible'));
  }
  function tick(now) {
    frame = 0;
    const step = last ? Math.min(.05, (now - last) / 1000) : 0; last = now;
    const still = reduced(); let moving = false;
    for (const tile of root.querySelectorAll('.nav-tile')) {
      const id = tile.dataset.tile, key = tile.closest('[data-category]')?.dataset.category || id;
      if (!clocks.has(key)) clocks.set(key, (key.length * 1.7) % 3);
      const on = live(tile), was = blooms.get(key) ?? (on ? 1 : 0);
      const bloom = still ? (on ? 1 : 0) : Math.max(0, Math.min(1, was + (on ? step : -step) / .32));
      blooms.set(key, bloom);
      if ((on && !still) || (bloom > 0 && bloom < 1)) {
        if (on && !still) clocks.set(key, clocks.get(key) + step);
        draw(tile, clocks.get(key), bloom); stillDrawn.delete(tile); moving = true;
      } else if (!stillDrawn.has(tile)) { draw(tile, clocks.get(key), bloom); stillDrawn.add(tile); }
    }
    if (moving && !doc.hidden) frame = win.requestAnimationFrame(tick);
    else last = 0;
  }
  function wake() { if (!frame) frame = win.requestAnimationFrame(tick); }
  readTheme();
  // Links are rebuilt on every navigation, so any change below the sidebar
  // simply wakes the loop; it settles again once no tile is live.
  const sidebar = root.querySelector?.('#sidebar') || root;
  new win.MutationObserver(wake).observe(sidebar, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] });
  new win.MutationObserver(() => { readTheme(); wake(); }).observe(html, { attributes: true, attributeFilter: ['data-theme', 'data-motion'] });
  for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) sidebar.addEventListener(type, wake, { passive: true });
  doc.addEventListener('visibilitychange', wake);
  win.addEventListener('resize', () => { stillDrawn = new WeakSet(); wake(); }, { passive: true });
  wake();
  return { refresh() { readTheme(); wake(); } };
}
