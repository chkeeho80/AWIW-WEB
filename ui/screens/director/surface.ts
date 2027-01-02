// Where things are: the endless board's view (moved and zoomed), each card's box, and where what floats over it stands.
import type { Card, Size } from '../../data/director-types.ts';

export type Point = [number, number];
export type Box = { x: number; y: number; w: number; h: number };
/** The name line above a sound or text card: a wire leaves from the middle of what is under it. */
const HEAD = 26, GAP = 28;
/** Farther out than this share of the whole canvas in sight, the other canvases come into sight too. */
const FAR = .5;
/** Kept free at the top for the canvas's own line, and at the edges. */
const TOP = 58, EDGE = 12, SIDES = 184;
export const hold = (value: number, low: number, high: number) => Math.max(low, Math.min(Math.max(low, high), value));

export const around = (boxes: Box[]) => ({
  left: Math.min(...boxes.map(box => box.x)), top: Math.min(...boxes.map(box => box.y)),
  right: Math.max(...boxes.map(box => box.x + box.w)), bottom: Math.max(...boxes.map(box => box.y + box.h)),
});
/** A curve from one point to another: where it begins, the two points it leans to, where it ends. */
export type Bend = [Point, Point, Point, Point];
export const bend = (a: Point, b: Point): Bend => {
  const out = b[0] < a[0] + 40 ? Math.max(90, Math.abs(b[0] - a[0]) / 2) : Math.max(40, (b[0] - a[0]) / 2);
  return [a, [a[0] + out, a[1]], [b[0] - out, b[1]], b];
};
export const outOf = (box: Box): Point => [box.x + box.w, box.y + HEAD + (box.h - HEAD) / 2];
export const into = (box: Box): Point => [box.x, box.y + HEAD + (box.h - HEAD) / 2];

/** How far apart the ground's points are: twice as far, and again, once they would run together into grey. */
export const pointsApart = (k: number) => 24 * k * 2 ** Math.max(0, Math.ceil(Math.log2(14 / (24 * k))));
export type View = { x: number; y: number; k: number };
/** All of these boxes in sight in a room, with `aside` pixels at the left left free. */
export function viewOf(boxes: Box[], { width, height }: { width: number; height: number }, aside = 0): View {
  const { left, top, right, bottom } = around(boxes), k = hold(Math.min((width - aside - SIDES) / (right - left), (height - 220) / (bottom - top)), .1, 1);
  return { x: aside + (width - aside - (right - left) * k) / 2 - left * k, y: Math.max(70, (height - (bottom - top) * k) / 2) - top * k, k };
}

export class Surface {
  view: View = { x: 80, y: 80, k: 1 };
  width = 0; height = 0;
  readonly heights = new Map<string, number>();
  readonly #shown: () => Card[];
  readonly #moved: () => void;
  /** `shown`: the cards standing on the board now; `moved`: the view changed. */
  constructor(shown: () => Card[], moved: () => void) { this.#shown = shown; this.#moved = moved; }

  get unzoom() { return Math.min(3, 1 / (this.view.k || 1)); }
  toCanvas([x, y]: Point): Point { return [(x - this.view.x) / this.view.k, (y - this.view.y) / this.view.k]; }
  toScreen(x: number, y: number): Point { return [x * this.view.k + this.view.x, y * this.view.k + this.view.y]; }
  boxOf(card: Card): Box { return { x: card.x, y: card.y, w: card.w, h: this.heights.get(card.id) || 200 }; }
  /** A small picture (some 400 points wide) is enough for it: it is drawn no larger, or is well off the screen. */
  small(card: Card) {
    const { x, y, w, h } = this.boxOf(card), { k } = this.view, [left, top] = this.toScreen(x, y), { width, height } = this;
    return w * k * devicePixelRatio <= 400 || left > width * 1.5 || top > height * 1.5 || left + w * k < -width / 2 || top + h * k < -height / 2;
  }
  /** Every standing card's box, or those of these cards. */
  boxes(ids?: Iterable<string>) {
    const wanted = ids && new Set(ids), found = new Map<string, Box>();
    for (const card of this.#shown()) if (!wanted || wanted.has(card.id)) found.set(card.id, this.boxOf(card));
    return found;
  }
  /** The first empty place from a wanted spot on: below it or, with room `aside`, in rows from left to right. */
  freeSpot(x: number, y: number, w: number, h: number, aside = 0): Point {
    const boxes = [...this.boxes().values()], left = x; let foot = Infinity;
    for (let tries = 0; tries < 200; tries += 1) {
      const hit = boxes.find(box => x < box.x + box.w + GAP && x + w + GAP > box.x && y < box.y + box.h + GAP && y + h + GAP > box.y);
      if (!hit) break;
      foot = Math.min(foot, hit.y + hit.h); const next = hit.x + hit.w + GAP;
      if (next + w <= left + aside) x = next; else { x = left; y = foot + GAP; foot = Infinity; }
    }
    return [Math.round(x), Math.round(y)];
  }
  centre(): Point { return this.toCanvas([this.width / 2 - 180, this.height / 2 - 160]); }

  look(x: number, y: number, k = this.view.k) { this.view = { x, y, k }; this.#moved(); }
  zoomAt(factor: number, [x, y]: Point = [this.width / 2, this.height / 2]) {
    const k = hold(this.view.k * factor, Math.min(.1, (this.whole()?.k || 1) * FAR), 3), grow = k / this.view.k;
    this.look(x - (x - this.view.x) * grow, y - (y - this.view.y) * grow, k);
  }
  fit(ids?: string[], aside = 0) {
    const whole = this.whole(ids, aside);
    if (whole) this.look(whole.x, whole.y, whole.k); else if (!ids) this.look(80, 80, 1);
  }
  /** The view with all of the cards (or these) in sight; null when there are none. */
  whole(ids?: string[], aside = 0): View | null { const boxes = [...this.boxes(ids).values()]; return boxes.length ? viewOf(boxes, this, aside) : null; }
  /** The canvas is not seen whole, or not in the middle. */
  astray(aside = 0) { const { view } = this, whole = this.whole(undefined, aside); return Boolean(whole && this.width && (Math.abs(view.k / whole.k - 1) > .04 || Math.hypot(view.x - whole.x, view.y - whole.y) > 40)); }
  /** So far out that the other canvases come into sight. */
  get far() { const whole = this.whole(); return Boolean(whole && this.view.k <= whole.k * FAR * 1.001); }
  /** Cards out of sight are brought into the middle. */
  reveal(ids: string[]) {
    const boxes = [...this.boxes(ids).values()];
    if (!boxes.length) return;
    const { left, top, right, bottom } = around(boxes), [a, b] = this.toScreen(left, top), [c, d] = this.toScreen(right, bottom), { width, height } = this;
    if (a >= EDGE && b >= TOP && c <= width - EDGE && d <= height - EDGE) return;
    this.look(width / 2 - (left + right) / 2 * this.view.k, height / 2 - (top + bottom) / 2 * this.view.k);
  }
  keepInside(x: number, y: number, [w, h]: Size): Point { return [hold(x, EDGE, this.width - w - EDGE), hold(y, TOP, this.height - h - EDGE)]; }
  /**
   * A floating box belongs under its cards. With no room there it stands beside them (right, else left), so it does not cover
   * what they show; only when it fits nowhere does it cover part of them.
   */
  dock(boxes: Box[], size: Size): Point {
    const { left, top, right, bottom } = around(boxes), [x, y] = this.toScreen(left, bottom), [far, high] = this.toScreen(right, top), [w, h] = size;
    if (y + 14 + h <= this.height - EDGE) return [hold(x, EDGE, this.width - w - EDGE), Math.max(TOP, y + 14)];
    if (far + 14 + w <= this.width - EDGE) return [far + 14, hold(high, TOP, this.height - h - EDGE)];
    if (x - 14 - w >= EDGE) return [x - 14 - w, hold(high, TOP, this.height - h - EDGE)];
    return this.keepInside(x, y + 14, size);
  }
}
