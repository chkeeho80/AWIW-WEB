// The address bar: which page is asked for, and which item of a library is open in it. An open item is part of the
// address, so the browser's Back and a reload do what the buttons do. Nothing else is stored here.
import { currentAddress } from './routes.ts';

type Kind = 'model' | 'image' | 'video' | 'audio';
export type Item = { type: Kind; id: string };
export type Asked = { base: string; item: Item | null; params: URLSearchParams };
/** again: draw the page afresh even when it is the one on show. keep: with the work that is open in it. */
export type Way = { again?: boolean; keep?: boolean };

const LIBRARIES: Record<string, Kind> = { 'assets/models': 'model', 'assets/images': 'image', 'assets/videos': 'video', 'assets/music': 'audio' };
const libraryOf = (kind: Kind) => Object.keys(LIBRARIES).find(base => LIBRARIES[base] === kind)!;

function readAddress(hash = location.hash): Asked {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const base = path || 'assets/models', params = new URLSearchParams(query), id = params.get('asset'), type = LIBRARIES[base];
  return { base, item: type && id ? { type, id } : null, params };
}

/** Where an open item was come to from: how many items deep, and the address below them all. */
type Trail = { depth: number; root: string };
const trail = (): Trail | null => history.state?.awiwAsset ?? null;

export class Address {
  #seen = '';
  #closing = '';
  #apply: (asked: Asked, way: Way) => void;
  constructor(apply: (asked: Asked, way: Way) => void) { this.#apply = apply; }

  /** Goes to a page; one that is already on show is drawn afresh. */
  go = (section: string, leaf = '') => {
    const route = currentAddress(leaf ? `${section}/${leaf}` : section);
    if (location.hash === '#' + route) this.follow({ again: true }); else location.hash = route;
  };
  /** Opens an item in its library. */
  show(item: Item) { this.#push(item); this.#tell(); }
  /** The library itself opened another item, or closed the one that was open. */
  changed = (item: Item | null, { replace = false } = {}) => {
    if (item) this.#push(item); else if (replace) this.#toLibrary(); else this.#close();
  };
  /** The address changed: Back, Forward, a link, or a page drawn afresh. */
  follow(way: Way = {}) {
    if (this.#closing) {
      if (location.hash !== this.#closing) history.replaceState({ ...history.state, awiwAsset: null }, '', this.#closing);
      this.#closing = '';
    }
    if (this.#seen !== location.hash || way.again) this.#tell(way);
  }

  #tell(way: Way = {}) {
    const now = '#' + currentAddress(location.hash);
    if (now !== location.hash) history.replaceState(history.state, '', now);
    this.#seen = location.hash;
    this.#apply(readAddress(), way);
  }
  #push({ type, id }: Item) {
    const hash = `#${libraryOf(type)}?${new URLSearchParams({ asset: id })}`;
    if (location.hash === hash) return;
    const { base, item } = readAddress(), before = item ? trail() : null;
    const next: Trail = { depth: (before?.depth || 0) + 1, root: before?.root || (item ? '#' + base : location.hash || '#' + base) };
    history.pushState({ ...history.state, awiwAsset: next }, '', hash);
    this.#seen = location.hash;
  }
  #close() {
    if (!readAddress().item) return;
    const from = trail();
    if (from && from.depth > 0) { this.#closing = from.root; history.go(-from.depth); } else this.#toLibrary();
  }
  #toLibrary() {
    this.#closing = '';
    history.replaceState({ ...history.state, awiwAsset: null }, '', '#' + readAddress().base);
    this.#tell();
  }
}
