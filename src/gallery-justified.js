// (2026-12-08) Images and Videos lay their cards out in justified rows: every picture keeps its own shape, a row is
// filled to the list's width and the last row keeps the chosen height. Where a day starts (in date order), its name stands
// above its first picture, so short days share a row.
//
// The cards' own markup never changes for this: the server-rendered list is patched card by card while it polls, and an
// inline position would make every card look changed. Positions live in one style sheet keyed by the card's id
// ([data-g-card]), and the day names live in one preserved layer (.gallery-days) next to the grid. `translate` (not
// `transform`) places a card, so the detail's glide animations, which use transform, still compose with it.

export const ROW_HEIGHT_MIN = 120;
export const ROW_HEIGHT_MAX = 400;
export const ROW_HEIGHT_DEFAULT = 230;
const GAP = 8;
const BAND = 34;

export const clampRowHeight = value => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(ROW_HEIGHT_MAX, Math.max(ROW_HEIGHT_MIN, n)) : ROW_HEIGHT_DEFAULT;
};
export const cardRatio = (width, height) => {
  const w = Number(width), h = Number(height);
  return w > 0 && h > 0 ? Math.min(2.4, Math.max(0.45, w / h)) : 1;
};

// Rows for a list of shapes: [{index, x, y, width, height}] plus where each day's name stands.
export function justifiedLayout(cards, {width, rowHeight, days = false, gap = GAP, band = BAND}) {
  const placed = [], labels = [];
  if (!(width > 0)) return {placed, labels, height: 0};
  let y = 0, start = 0, sum = 0;
  const place = (from, to, height) => {
    const starts = [];
    if (days) for (let k = from; k < to; k += 1) if (k === 0 || cards[k].day !== cards[k - 1].day) starts.push(k);
    if (starts.length) y += band;
    let x = 0;
    const xs = [];
    for (let k = from; k < to; k += 1) {
      const w = cards[k].ratio * height;
      xs[k] = x;
      placed.push({index: k, x, y, width: w, height});
      x += w + gap;
    }
    starts.forEach((k, j) => {
      const end = j + 1 < starts.length ? xs[starts[j + 1]] - gap : x - gap;
      labels.push({index: k, day: cards[k].day, x: xs[k], y: y - band, width: Math.max(56, end - xs[k])});
    });
    y += height + gap;
  };
  for (let k = 0; k < cards.length; k += 1) {
    sum += cards[k].ratio;
    const n = k - start + 1;
    if (sum * rowHeight + (n - 1) * gap >= width) { place(start, k + 1, (width - (n - 1) * gap) / sum); start = k + 1; sum = 0; }
  }
  if (start < cards.length) place(start, cards.length, rowHeight);
  return {placed, labels, height: Math.max(0, y - gap)};
}

const px = value => Math.round(value * 100) / 100 + 'px';
const escapeSelector = value => (globalThis.CSS?.escape ? globalThis.CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&'));

// options(): {days, complete, selecting, selectDay} read from the page's state, since the grid's own attributes are not
// patched while the list polls.
export function createJustifiedGrid({key = 'gallery', label = () => '', count = () => '', options = () => ({})} = {}) {
  let rowHeight = ROW_HEIGHT_DEFAULT, sheet = null, observed = null, observer = null, root = null, glideTimer = 0, lastText = '';
  try { const stored = globalThis.localStorage?.getItem('awiw.gallery.row-height.' + key); if (stored) rowHeight = clampRowHeight(stored); } catch { /* the default stays */ }

  function styleSheet(doc) {
    if (sheet?.isConnected) return sheet;
    sheet = doc.createElement('style');
    sheet.dataset.galleryJustified = key;
    doc.head?.append(sheet);
    return sheet;
  }
  function parts() {
    const browser = root?.querySelector('.gallery-browser');
    if (!browser || browser.dataset.galleryDocked === 'true') return null;
    const grid = browser.querySelector('.gallery-main .gallery-grid.justified');
    if (!grid) return null;
    return {browser, grid, days: grid.parentElement?.querySelector(':scope>.gallery-days'), scroller: grid.closest('.asset-library-scroll')};
  }
  function observe(scroller) {
    if (observed === scroller || typeof ResizeObserver !== 'function') return;
    observer?.disconnect();
    observed = scroller;
    let width = scroller.clientWidth;
    observer = new ResizeObserver(() => { if (scroller.clientWidth !== width) { width = scroller.clientWidth; sync({glide: true}); } });
    observer.observe(scroller);
  }
  function sync({glide = false} = {}) {
    const found = parts();
    if (!found) return;
    const {grid, days, scroller} = found, doc = grid.ownerDocument;
    if (scroller) observe(scroller);
    const width = grid.clientWidth;
    if (!(width > 0)) return;
    const nodes = [...grid.children].filter(node => node.dataset?.gCard);
    const cards = nodes.map(node => ({id: node.dataset.gCard, ratio: Number(node.dataset.ratio) || 1, day: node.dataset.day || '', node}));
    const opt = options() || {}, withDays = Boolean(opt.days);
    const layout = justifiedLayout(cards, {width, rowHeight, days: withDays});
    const base = '.gallery-browser:not([data-gallery-docked=true]) .gallery-grid.justified';
    const rules = [`${base}{height:${px(layout.height)}}`];
    for (const spot of layout.placed) rules.push(`${base}>[data-g-card="${escapeSelector(cards[spot.index].id)}"]{translate:${px(spot.x)} ${px(spot.y)};width:${px(spot.width)};height:${px(spot.height)}}`);
    const text = rules.join('\n');
    if (glide) {
      grid.dataset.glide = '';
      clearTimeout(glideTimer);
      glideTimer = setTimeout(() => { delete grid.dataset.glide; }, 520);
    }
    if (text !== lastText) { styleSheet(doc).textContent = text; lastText = text; }
    if (days) {
      const complete = Boolean(opt.complete), last = layout.labels.at(-1)?.day;
      const markup = withDays ? layout.labels.map(spot => {
        const node = cards[spot.index].node, total = complete || spot.day !== last ? count(spot.day, cards) : '';
        const picked = opt.selecting && opt.dayPicked?.(spot.day);
        return `<div class="gallery-day"${opt.selecting ? ' data-selecting' : ''} style="translate:${px(spot.x)} ${px(spot.y)};width:${px(spot.width)}">${opt.selecting ? `<button type="button" class="gallery-day-pick" data-g-action="select-day" data-value="${spot.day}" aria-pressed="${Boolean(picked)}" aria-label="${opt.selectDay || 'Pick this day'}" title="${opt.selectDay || 'Pick this day'}"></button>` : ''}<b>${label(node)}</b>${total ? `<span>${total}</span>` : ''}</div>`;
      }).join('') : '';
      if (days.innerHTML !== markup) days.innerHTML = markup;
      days.style.height = px(layout.height);
      days.style.left = px(grid.offsetLeft);
      days.style.top = px(grid.offsetTop);
    }
  }
  return {
    get rowHeight() { return rowHeight; },
    setRowHeight(value) {
      rowHeight = clampRowHeight(value);
      try { globalThis.localStorage?.setItem('awiw.gallery.row-height.' + key, String(rowHeight)); } catch { /* kept for this visit */ }
      sync({glide: true});
    },
    mount(node) { root = node; },
    sync,
    dispose() { observer?.disconnect(); observer = null; observed = null; clearTimeout(glideTimer); sheet?.remove(); sheet = null; lastText = ''; root = null; },
  };
}
