// The wall's motion, done on the drawn tiles (the old screen's way: layout/startHover/paintBig): rows placed
// by transform (a tile new to the wall appears where it belongs, tiles already there glide), the samples of the tile under
// the mouse turning every 1.1 s on two crossing pictures, and the big picture growing out of its tile (FLIP) and going back
// into it in .46 s. The screen draws the tiles and the big picture's contents; this moves them.
import type { SearchVersion } from '../../data/civitai-types.ts';
import { bigBox, cover, layoutRows, pad, ratioOf, rowHeight, type Place } from './view.ts';

const setBox = (node: HTMLElement, box: Place) => {
  node.style.width = box.w + 'px'; node.style.height = box.h + 'px'; node.style.transform = `translate(${box.x}px,${box.y}px)`;
};
/** The page's zoom (the app scales the whole page at 4K): boxes measured on screen are divided by it. */
const zoomOf = (node: Element) => (node as Element & { currentCSSZoom?: number }).currentCSSZoom || 1;

export class Wall {
  #hoverTimer: ReturnType<typeof setInterval> | undefined;
  #hoverTile: HTMLElement | null = null;
  #bigTimer: ReturnType<typeof setTimeout> | undefined;
  private root: ShadowRoot;
  private host: HTMLElement;
  private find: (id: string) => SearchVersion | undefined;
  /** Called once the big picture has gone back into its tile (the screen then forgets what it showed). */
  private closed: () => void;
  constructor(root: ShadowRoot, host: HTMLElement, find: (id: string) => SearchVersion | undefined, closed: () => void) {
    this.root = root; this.host = host; this.find = find; this.closed = closed;
  }

  #q = <T extends HTMLElement>(selector: string) => this.root.querySelector<T>(selector);
  /** The left edge clears the floating side menu (its right edge + 10 px), as the other screens do. */
  left() {
    const sv = this.#q('.sv'), dock = this.host.ownerDocument.querySelector('#sidebar .sidebar-dock'), z = sv ? zoomOf(sv) : 1;
    const p = pad(sv?.clientWidth || 1920);
    if (!sv || !dock) return p;
    const a = dock.getBoundingClientRect(), b = sv.getBoundingClientRect();
    return Math.max(p, a.width ? Math.ceil((a.right - b.left) / z + 10) : 0);
  }

  layout(open: boolean) {
    const wall = this.#q('.sv-wall'), inner = this.#q('.sv-inner'), sv = this.#q('.sv');
    if (!wall || !inner || !sv) return;
    const tiles = [...inner.querySelectorAll<HTMLElement>('.sv-tile')], left = this.left(), width = wall.clientWidth - left - pad(sv.clientWidth);
    if (width <= 0) return;
    const { places, height } = layoutRows(tiles.map(node => Number(node.dataset.r) || .72), width, left, rowHeight(wall.clientHeight));
    const fresh: HTMLElement[] = [];
    tiles.forEach((node, index) => {
      if (!node.dataset.placed) { node.dataset.placed = '1'; node.style.transition = 'none'; fresh.push(node); }
      const place = places[index];
      node.style.width = place.w + 'px'; node.style.height = place.h + 54 + 'px'; node.style.transform = `translate(${place.x}px,${place.y}px)`;
    });
    if (fresh.length) { void inner.offsetWidth; for (const node of fresh) node.style.transition = ''; }
    inner.style.height = tiles.length ? height + 140 + 'px' : '';
    sv.style.setProperty('--sv-left', left + 'px'); sv.style.setProperty('--sv-top', wall.offsetTop + 'px');
    this.placeBig(open);
  }

  // The big picture.
  #bigBox(version: SearchVersion, mediaIndex: number) {
    const sv = this.#q('.sv')!, wall = this.#q('.sv-wall')!, images = version.images || [];
    return bigBox({ width: sv.clientWidth, height: sv.clientHeight }, wall.offsetTop + 6, this.left(), ratioOf(images[mediaIndex] || images[0]));
  }
  #tileBox() {
    const sv = this.#q('.sv'), node = this.#q('.sv-tile.is-sel .sv-ph');
    if (!sv || !node) return null;
    const a = node.getBoundingClientRect(), b = sv.getBoundingClientRect(), z = zoomOf(sv);
    return { x: (a.left - b.left) / z, y: (a.top - b.top) / z, w: a.width / z, h: a.height / z };
  }
  #shown: { version: SearchVersion; mediaIndex: number } | null = null;
  placeBig(open: boolean) { const big = this.#q('.sv-big'); if (big && !big.hidden && open && this.#shown) setBox(big, this.#bigBox(this.#shown.version, this.#shown.mediaIndex)); }
  /** Opens, follows or closes the big picture; `fresh` is true when it just opened (it then grows from the tile). */
  paintBig(shown: { version: SearchVersion; mediaIndex: number } | null) {
    const big = this.#q('.sv-big');
    if (!big) return;
    clearTimeout(this.#bigTimer);
    if (!shown) {
      this.#shown = null;
      if (big.hidden) return;
      const back = this.#tileBox();
      big.classList.add('is-leaving');
      if (back) setBox(big, back);
      this.#bigTimer = setTimeout(() => { big.hidden = true; big.classList.remove('is-leaving'); this.closed(); }, back ? 460 : 200);
      return;
    }
    this.#shown = shown;
    const fresh = big.hidden;
    big.classList.remove('is-leaving');
    if (fresh) { const from = this.#tileBox(); big.hidden = false; if (from) { big.style.transition = 'none'; setBox(big, from); void big.offsetWidth; big.style.transition = ''; } }
    setBox(big, this.#bigBox(shown.version, shown.mediaIndex));
  }

  // The samples under the mouse.
  #swap(node: HTMLElement, url: string) {
    const layers = [...node.querySelectorAll<HTMLImageElement>('.sv-ph>img')];
    if (layers.length < 2) return;
    const shown = layers.find(layer => layer.classList.contains('on')) || layers[0], next = layers.find(layer => layer !== shown)!;
    if (shown.getAttribute('src') === url) return;
    next.onload = () => { next.classList.add('on'); shown.classList.remove('on'); };
    next.src = url;
  }
  get hovered() { return this.#hoverTile; }
  stopHover() {
    clearInterval(this.#hoverTimer); this.#hoverTimer = undefined;
    const tile = this.#hoverTile;
    if (tile?.isConnected) {
      const first = this.find(tile.dataset.value || '')?.images?.find(image => cover(image));
      if (first) this.#swap(tile, cover(first)!);
      tile.querySelector('.sv-bars')?.remove();
    }
    this.#hoverTile = null;
  }
  startHover(node: HTMLElement | null, open: boolean) {
    this.stopHover();
    if (!node || open) return;
    this.#hoverTile = node;
    const covers = (this.find(node.dataset.value || '')?.images || []).map(cover).filter((url): url is string => Boolean(url)).slice(0, 6);
    if (covers.length < 2) return;
    const bars = node.ownerDocument.createElement('span');
    bars.className = 'sv-bars';
    for (const index of covers.keys()) bars.append(Object.assign(node.ownerDocument.createElement('i'), { className: index ? '' : 'on' }));
    node.querySelector('.sv-ph')!.append(bars);
    let at = 0;
    this.#hoverTimer = setInterval(() => {
      at = (at + 1) % covers.length; this.#swap(node, covers[at]);
      [...bars.children].forEach((bar, index) => bar.classList.toggle('on', index === at));
    }, 1100);
  }

  stop() { this.stopHover(); clearTimeout(this.#bigTimer); }
}
