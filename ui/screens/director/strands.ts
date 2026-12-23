// The colours a card's picture gives its lines: one strand for each of 26 rows of the picture, its liveliest colour, lifted until
// it shows on the dark board. A sound has the music's colour; what shows nothing yet has a plain one.
import type { Card } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';

export const STRANDS = 26;
const WIDE = 48, BRIGHT = 205;
type Rgb = [number, number, number];
type Media = HTMLImageElement | HTMLVideoElement;
export const between = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const said = (rgb: Rgb) => `rgb(${rgb.map(value => between(Math.round(value), 40, 255)).join(' ')})`;
const lively = (colour: string) => { const rgb = colour.match(/\d+/g)!.map(Number); return Math.max(...rgb) - Math.min(...rgb); };

function read(picture: ImageBitmap) {
  const canvas = document.createElement('canvas'); canvas.width = WIDE; canvas.height = STRANDS;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(picture, 0, 0); picture.close();
  const { data } = pen.getImageData(0, 0, WIDE, STRANDS);
  return Array.from({ length: STRANDS }, (_, row) => {
    const sum: Rgb = [0, 0, 0]; let all = 0;
    for (let x = 0; x < WIDE; x += 1) {
      const at = (row * WIDE + x) * 4, rgb = [data[at], data[at + 1], data[at + 2]], weight = ((Math.max(...rgb) - Math.min(...rgb)) / 255) ** 2 + .0015;
      rgb.forEach((value, part) => { sum[part] += value * weight; }); all += weight;
    }
    const own = sum.map(value => value / all) as Rgb, mean = (own[0] + own[1] + own[2]) / 3, lift = Math.max(1, BRIGHT / Math.max(...own, 1));
    return said(own.map(value => (mean + (value - mean) * 1.25) * lift) as Rgb);
  });
}
/** One colour of the design values as strands of slightly different light. */
function shades(name: string) {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(name).trim(), rgb = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16));
  return Array.from({ length: STRANDS }, (_, row) => said(rgb.map(value => value + (255 - value) * (row % 5) * .07) as Rgb));
}

/** What a line shows of its source: every strand, and the liveliest of the top, the middle and the bottom. */
export type Colours = { rows: string[]; three: string[]; lit: string };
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
  #plain?: Colours; #song?: Colours;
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
    if (card.kind === 'audio') return this.#song ||= colours(shades('--canvas-music'));
    return this.#kept.get(desk.media(card)?.key || '') || (this.#plain ||= colours(shades('--canvas-thread')));
  }
  /** The strands a card is woven from: its sources' from top to bottom, at most `most` of them. Words give none. */
  into(desk: Desk, card: Card, most = 104) {
    const { view } = desk, sources = view.inputs(card).filter(row => row.kind !== 'text' && view.live(row)).sort((a, b) => a.y - b.y), rows = sources.flatMap(row => this.of(desk, row).rows);
    const step = Math.max(1, rows.length / most);
    return Array.from({ length: Math.floor(rows.length / step) }, (_, at) => rows[Math.floor(at * step)]);
  }
}
