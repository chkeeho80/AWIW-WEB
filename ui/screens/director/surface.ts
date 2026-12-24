// Where things are: the endless board's view (moved and zoomed), each card's box, and where what floats over it stands.
import type { Card, Size } from '../../data/director-types.ts';

export type Point = [number, number];
export type Box = { x: number; y: number; w: number; h: number };
/** The name line above a sound or text card: a wire leaves from the middle of what is under it. */
const HEAD = 26, GAP = 28;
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

export class Surface {
  view = { x: 80, y: 80, k: 1 };
  width = 0; height = 0;
  /** How much of the bottom a panel covers (the sound timeline, or a joining card's edit panel). */
  under = 0;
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
  /** The nearest empty place at or below a wanted spot. */
  freeSpot(x: number, y: number, w: number, h: number): Point {
    const boxes = [...this.boxes().values()];
    for (let tries = 0; tries < 200; tries += 1) {
      const hit = boxes.find(box => x < box.x + box.w + GAP && x + w + GAP > box.x && y < box.y + box.h + GAP && y + h + GAP > box.y);
      if (!hit) break;
      y = hit.y + hit.h + GAP;
    }
    return [Math.round(x), Math.round(y)];
  }
  centre(): Point { return this.toCanvas([this.width / 2 - 180, this.height / 2 - 160]); }

  look(x: number, y: number, k = this.view.k) { this.view = { x, y, k }; this.#moved(); }
  zoomAt(factor: number, [x, y]: Point = [this.width / 2, this.height / 2]) {
    const k = hold(this.view.k * factor, .1, 3), grow = k / this.view.k;
    this.look(x - (x - this.view.x) * grow, y - (y - this.view.y) * grow, k);
  }
  /** All of the cards (or these) in sight, with `aside` pixels at the left left free. */
  fit(ids?: string[], aside = 0) {
    const boxes = [...this.boxes(ids).values()];
    if (!boxes.length) return ids ? undefined : this.look(80, 80, 1);
    const { left, top, right, bottom } = around(boxes), { width, height } = this;
    const k = hold(Math.min((width - aside - SIDES) / (right - left), (height - 220) / (bottom - top)), .1, 1);
    this.look(aside + (width - aside - (right - left) * k) / 2 - left * k, Math.max(70, (height - (bottom - top) * k) / 2) - top * k, k);
  }
  /** One card with room around it, clear of the menu at the left and the stages at the top. */
  show(id: string) {
    const [box] = this.boxes([id]).values();
    if (!box) return;
    const nav = 190, k = hold(Math.min((this.width - nav - 80) / (box.w + 120), (this.height - 250) / (box.h + 120)), .1, 1);
    this.look(nav + 30 - (box.x - 60) * k, 175 - (box.y - 60) * k, k);
  }
  /** A stage's cards in the middle of what the bar above leaves. */
  showStage(ids: string[]) {
    const boxes = [...this.boxes(ids).values()];
    if (!boxes.length) return;
    const { left, top, right, bottom } = around(boxes), k = hold(Math.min((this.width - 120) / (right - left), (this.height - 200) / (bottom - top)), .2, 1);
    this.look(this.width / 2 - (left + right) / 2 * k, 70 + (this.height - 70) / 2 - (top + bottom) / 2 * k, k);
  }
  /** Cards out of sight are brought into the middle. */
  reveal(ids: string[]) {
    const boxes = [...this.boxes(ids).values()];
    if (!boxes.length) return;
    const { left, top, right, bottom } = around(boxes), [a, b] = this.toScreen(left, top), [c, d] = this.toScreen(right, bottom), { width, height } = this;
    if (a >= EDGE && b >= TOP && c <= width - EDGE && d <= height - EDGE) return;
    this.look(width / 2 - (left + right) / 2 * this.view.k, height / 2 - (top + bottom) / 2 * this.view.k);
  }
  /** Moves the board up just enough for a card and what hangs under it (`below` pixels) to be seen whole. */
  makeRoom(id: string, below: number, height = this.height) {
    const [box] = this.boxes([id]).values();
    if (!box) return;
    const top = this.toScreen(box.x, box.y)[1], bottom = this.toScreen(box.x, box.y + box.h)[1], short = bottom + below - height;
    if (short > 0) this.look(this.view.x, this.view.y - Math.min(short, Math.max(0, top - TOP - 52)));
  }

  /** The room over the board that is not covered by a panel at the bottom. */
  get free() { return this.height - this.under; }
  keepInside(x: number, y: number, [w, h]: Size): Point { return [hold(x, EDGE, this.width - w - EDGE), hold(y, TOP, this.free - h - EDGE)]; }
  /**
   * A floating box belongs under its cards. With no room there it stands beside them (right, else left), so it does not cover
   * what they show; only when it fits nowhere does it cover part of them.
   */
  dock(boxes: Box[], size: Size): Point {
    const { left, top, right, bottom } = around(boxes), [x, y] = this.toScreen(left, bottom), [far, high] = this.toScreen(right, top), [w, h] = size;
    if (y + 14 + h <= this.free - EDGE) return [hold(x, EDGE, this.width - w - EDGE), Math.max(TOP, y + 14)];
    if (far + 14 + w <= this.width - EDGE) return [far + 14, hold(high, TOP, this.free - h - EDGE)];
    if (x - 14 - w >= EDGE) return [x - 14 - w, hold(high, TOP, this.free - h - EDGE)];
    return this.keepInside(x, y + 14, size);
  }
}
