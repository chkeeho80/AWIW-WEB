// The colours a card's picture gives its lines: one strand for each of 26 rows of the picture, its liveliest colour, lifted until
// it shows on the dark board. A sound has the music's colour; what shows nothing yet has a plain one.
import type { Card } from '../../data/director-types.ts';
import { kindOf } from '../../../shared/canvas-direct.js';
import type { Desk } from './desk.ts';
import { pictureStrands, plainStrands } from '../../parts/strand-colours.ts';

export const STRANDS = 26;
const WIDE = 48;
type Media = HTMLImageElement | HTMLVideoElement;
export const between = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const lively = (colour: string) => { const rgb = colour.match(/\d+/g)!.map(Number); return Math.max(...rgb) - Math.min(...rgb); };

const read = (picture: ImageBitmap) => { const rows = pictureStrands(picture, STRANDS, WIDE); picture.close(); return rows; };
const shades = (name: string) => plainStrands(getComputedStyle(document.documentElement).getPropertyValue(name).trim(), STRANDS);

/** What a line shows of its source: every strand, and the liveliest of the top, the middle and the bottom. */
export type Colours = { rows: string[]; three: string[]; lit: string };
/** The same of a picture that is on no card. */
export const coloursIn = (picture: CanvasImageSource) => colours(pictureStrands(picture, STRANDS, WIDE));
const colours = (rows: string[]): Colours => {
  const third = STRANDS / 3, three = [0, 1, 2].map(part => rows.slice(Math.floor(part * third), Math.floor((part + 1) * third)).reduce((best, row) => lively(row) > lively(best) ? row : best));
  return { rows, three, lit: three.reduce((best, row) => lively(row) > lively(best) ? row : best) };
};

export class Strands {
  readonly #kept = new Map<string, Colours>();
  readonly #followers = new Set<() => void>();
  readonly #waiting = new Map<string, Media>();
  #reading = false;
  #telling = 0;
  #plain?: Colours;
  readonly #sounds = new Map<string, Colours>();
  /** Hears that a picture's colours became known; the returned function stops it. */
  follow(heard: () => void) { this.#followers.add(heard); return () => void this.#followers.delete(heard); }
  /** Notes a picture (or a video's frame) that has just been drawn on a card, to be read when there is time. */
  learn(key: string, media: Media) {
    if (this.#kept.has(key)) return;
    this.#waiting.set(key, media); this.#next();
  }
  /** One at a time: reading takes some 15 ms, and a hundred cards can come back at once. */
  #next() { if (!this.#reading && this.#waiting.size) { this.#reading = true; requestIdleCallback(() => void this.#read(), { timeout: 400 }); } }
  async #read() {
    const [key, media] = this.#waiting.entries().next().value!;
    this.#waiting.delete(key);
    // A card put away meanwhile is noted again when it is back. A picture that cannot be read keeps the plain colour.
    if (media.isConnected) try {
      this.#kept.set(key, colours(read(await createImageBitmap(media, { resizeWidth: WIDE, resizeHeight: STRANDS, resizeQuality: 'medium' }))));
      this.#telling ||= requestAnimationFrame(() => { this.#telling = 0; for (const heard of this.#followers) heard(); });
    } catch { /* plain */ }
    this.#reading = false; this.#next();
  }
  of(desk: Desk, card: Card): Colours {
    if (card.kind === 'audio') { const kind = desk.board?.direct ? kindOf(card) : 'song', kept = this.#sounds.get(kind) || colours(shades('--canvas-' + kind)); this.#sounds.set(kind, kept); return kept; }
    return this.#kept.get(desk.media(card)?.key || '') || (this.#plain ||= colours(shades('--canvas-thread')));
  }
  /** The strands a card is woven from: its sources' from top to bottom, at most `most` of them. Words give none. */
  into(desk: Desk, card: Card, most = 104) {
    const { view } = desk, sources = view.inputs(card).filter(row => row.kind !== 'text' && view.live(row)).sort((a, b) => a.y - b.y), rows = sources.flatMap(row => this.of(desk, row).rows);
    const step = Math.max(1, rows.length / most);
    return Array.from({ length: Math.floor(rows.length / step) }, (_, at) => rows[Math.floor(at * step)]);
  }
}
