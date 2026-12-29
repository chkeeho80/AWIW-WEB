// One canvas as it is drawn among the others: its cards where they stand, the lines between them with light running along, and its
// result a little larger than the rest.
import type { FarBoard, SketchCard } from '../../data/director-types.ts';
import { farMedia } from '../../data/director-board.ts';
import { ROUND } from './far-pictures.ts';
import type { FarPictures } from './far-pictures.ts';
import type { Slot } from './far-rows.ts';
import { around, bend, hold } from './surface.ts';
import type { Box } from './surface.ts';

type Pen = CanvasRenderingContext2D;
type Seen = Box & { card: SketchCard };
type Line = { from: Seen; to: Seen; deep: number; phase: number };
/** Where it is drawn: its corner, how large, how clearly, the time that light runs on, and how much of it there is. */
type Place = { x: number; y: number; k: number; clear: number; u: number; dots: number; time: number; light: number; making: string };
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (low: number, high: number, value: number) => { const t = hold((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t); };
const SHAPES: Record<string, number> = { song: .62, voice: .62, sound: .62, text: .8, person: 1.25 };
const seen = (card: SketchCard): Seen => ({ card, x: card.x, y: card.y, w: card.w, h: card.w * (card.size ? card.size[1] / card.size[0] : SHAPES[card.kind] || .5625) });
/** How much larger its result stands while nobody points at it. */
const AT_REST = .42;

export class Far {
  row!: FarBoard;
  cards: Seen[] = [];
  #lines: Line[] = [];
  #hero?: Seen;
  bx = 0; by = 0; bw = 1; bh = 1;
  /** Where it is now and where it goes; `shown`: 1 when it is there, 0 when it has been put away. */
  x = 0; y = 0; scale = .1; shown = 0; clear = 1; lit = 0;
  slot: Slot | null = null;
  /** The moment it was pointed at, and its film, which plays while it is. */
  since = 0;
  film?: HTMLVideoElement;

  constructor(row: FarBoard) { this.read(row); }
  read(row: FarBoard) {
    this.row = row; this.cards = row.sketch.cards.map(seen);
    const by = new Map(this.cards.map(card => [card.card.id, card])), into = new Map<string, string[]>(), deep = new Map<string, number>();
    for (const [from, to] of row.sketch.wires) into.set(to, [...into.get(to) || [], from]);
    const depth = (id: string): number => { if (!deep.has(id)) { deep.set(id, 0); deep.set(id, Math.max(0, ...(into.get(id) || []).map(from => depth(from) + 1))); } return deep.get(id)!; };
    this.#lines = row.sketch.wires.map(([from, to], at) => ({ from: by.get(from)!, to: by.get(to)!, deep: depth(from), phase: at * .37 % 1 }));
    this.#hero = by.get(row.sketch.hero || '');
    if (this.cards.length) { const { left, top, right, bottom } = around(this.cards); this.bx = left; this.by = top; this.bw = right - left; this.bh = bottom - top; }
  }
  settle({ x, y, scale }: Slot) { this.x = x; this.y = y; this.scale = scale; }

  play() {
    const file = this.#hero?.card.shows?.media === 'video' && farMedia(this.row, this.#hero.card)?.file; if (!file) return;
    const film = this.film = document.createElement('video'); film.muted = film.loop = film.playsInline = true; film.src = file; void film.play().catch(() => {});
  }
  quiet() { this.film?.pause(); this.film?.removeAttribute('src'); this.film?.load(); this.film = undefined; }

  draw(pen: Pen, pictures: FarPictures, { x, y, k, clear, u, dots, time, light: glow, making }: Place, larger: number) {
    const left = (at: number) => x + (at - this.bx) * k, top = (at: number) => y + (at - this.by) * k, thin = hold(k * 4.2, .7, 2), { lit, row } = this;
    const resting = this.slot?.scale || k, faceOf = ({ card, w, h }: Seen, wide = w * k, rest = w * resting) => pictures.of(row, card, h / w, wide * dots, rest * dots);
    pen.lineCap = 'round';
    for (const { from, to, deep, phase } of this.#lines) {
      const [a, b, c, d] = bend([from.x + from.w, from.y + from.h / 2], [to.x, to.y + to.h / 2]).map(([px, py]) => [left(px), top(py)]), long = Math.hypot(d[0] - a[0], d[1] - a[1]) * 1.15 + 10;
      const line = () => { pen.beginPath(); pen.moveTo(a[0], a[1]); pen.bezierCurveTo(b[0], b[1], c[0], c[1], d[0], d[1]); pen.stroke(); };
      pen.strokeStyle = faceOf(from).lit; pen.lineWidth = thin; pen.globalAlpha = clear * (.2 + .25 * lit); line(); if (glow < .02) continue;
      // Light goes by now and then; on the one pointed at, from what it began with to its result, over and over.
      const wave = this.since ? (time - this.since - .28 * deep) % 3.2 : -1, bright = lit > .3 && wave >= 0, t = bright ? wave / .75 : (time * .13 + phase) % 1.6; if (t > 1.15) continue;
      const light = Math.min(70 * u, long * .35); pen.globalCompositeOperation = 'lighter'; pen.setLineDash([light, long * 3]); pen.lineDashOffset = light - t * (long + light);
      pen.globalAlpha = clear * glow * (lit > .3 ? .95 : .55); pen.lineWidth = thin * (1.3 + .5 * lit); line(); pen.setLineDash([]); pen.globalCompositeOperation = 'source-over';
    }
    const hero = larger > .01 ? this.#hero : undefined;
    for (const card of this.cards) {
      if (card === hero) continue;
      const at = [left(card.x), top(card.y), card.w * k, card.h * k] as const;
      pen.globalAlpha = clear; pen.drawImage(faceOf(card).picture, ...at);
      if (card.card.id === row.doing) { const edge = 3 * u; pen.globalAlpha = clear * (.3 + .3 * Math.sin(time * 3)); pen.strokeStyle = making; pen.lineWidth = 2 * u; pen.beginPath(); pen.roundRect(at[0] - edge, at[1] - edge, at[2] + 2 * edge, at[3] + 2 * edge, 8 * u); pen.stroke(); }
    }
    if (hero && this.slot) {
      const { slot } = this, own = hero.w * k, wide = Math.max(own, Math.min(340 * u, slot.w * .62, Math.max(170 * u, slot.h * .66) * hero.w / hero.h)), w = mix(own, wide, larger), h = w * hero.h / hero.w, middle = left(hero.x + hero.w / 2) - w / 2;
      const px = mix(middle, hold(middle, x - 20 * u, x + Math.max(slot.w, this.bw * k) + 40 * u - w), larger), py = top(hero.y + hero.h / 2) - h / 2, { film } = this;
      pen.save(); pen.globalAlpha = clear; pen.shadowColor = 'black'; pen.shadowBlur = 30 * u * larger; pen.drawImage(faceOf(hero, w, w).picture, px, py, w, h); pen.restore();
      if (film && film.readyState > 1) { pen.save(); pen.globalAlpha = clear * lit; pen.beginPath(); pen.roundRect(px, py, w, h, w * ROUND); pen.clip(); pen.drawImage(film, px, py, w, h); pen.restore(); }
    }
    pen.globalAlpha = 1;
  }
  /** How much larger its result stands, `z` being how near one is (1 before all of them). */
  larger(z: number) { return Math.max(this.lit, AT_REST) * (1 - smooth(1, 2, z)); }
}
