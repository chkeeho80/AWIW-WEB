// Where the films of My channel stand: the resting row with one film open, the bars by views, the films not uploaded yet,
// and one film beside its words. Sizes only: no document here. All lengths are the stage's own px, from its left edge.

/** What one film takes: where it starts, how wide and tall it stands, and how tall its whole picture is. */
export type Box = { x: number; w: number; h: number; picture: number; bottom: number };
type Size = { width: number; height: number };
/** Under the films: months or names, and the line with the channel's name. */
export const FLOOR = 78;
/** Beyond this many films the row is a window onto them. */
export const WINDOW = 14;
export const DOOR = 74;
const GAP = 3, TALL = 9 / 16;
export const shapeOf = ({ width, height }: { width: number | null; height: number | null }) => width && height ? Math.min(3, Math.max(.3, width / height)) : TALL;

export type Rest = { from: number; count: number; x: number[]; w: number[]; h: number; bottom: number };
/** The resting row: a window of films, one of them open in its own shape, the rest as strips sharing what is left. The open film
 *  always stands under the pointer, so nothing is pushed away from the hand and the row never leaves the page. */
export function restRow({ shapes, open, from, pointer, stage }: { shapes: readonly number[]; open: number; from: number; pointer: number | null; stage: Size }): Rest {
  const H = stage.height - FLOOR, T = stage.width - DOOR - GAP, n = shapes.length, count = Math.min(n, WINDOW), shape = shapes[open] ?? TALL;
  let start = Math.max(0, Math.min(from, n - count));
  start = Math.min(open, Math.max(start, open - count + 1));
  // A strip of the next films is left showing where there are more.
  const left = start > 0 ? 26 : 0, right = start + count < n ? 40 : 0, room = T - left - right;
  const w = Math.min(H * shape, room - (count - 1) * (T * .035 + GAP), T), h = w / shape;
  const strip = count > 1 ? Math.min((room - w) / (count - 1) - GAP, n < 5 ? H * .3 : Infinity) : 0;
  const before = open - start, after = count - 1 - before, all = w + (count - 1) * (strip + GAP);
  let x = left + before * (strip + GAP);
  // It gives way only as far as the strips beside it stay wide enough to be seen; the last one covers what is left showing of the next.
  const least = Math.min(strip, 8) + GAP;
  if (pointer !== null) x = Math.max(before ? left + before * least : 0, Math.min(after ? left + all - w - after * least : T - w, Math.max(pointer - w + 12, Math.min(pointer - 12, x))));
  const wide = before ? (x - left) / before - GAP : strip, narrow = after ? (left + all - x - w) / after - GAP : strip;
  const row: Rest = { from: start, count, x: [], w: [], h, bottom: FLOOR + (H - h) / 2 };
  for (let index = 0; index < n; index++) {
    row.x.push(DOOR + GAP + (index < open ? x - (open - index) * (wide + GAP) : index > open ? x + w + GAP + (index - open - 1) * (narrow + GAP) : x));
    row.w.push(index < open ? wide : index > open ? narrow : w);
  }
  return row;
}
/** The film of the resting row at `x`; -1 for none. */
export const filmAt = ({ x, w }: Rest, at: number) => x.findIndex((start, index) => at >= start && at < start + w[index]! + GAP);

/** The films as bars, the most seen first. */
export function viewBars({ shapes, views, stage }: { shapes: readonly number[]; views: readonly number[]; stage: Size }) {
  const T = stage.width - 34, H = stage.height - FLOOR, gap = 18, w = Math.max(T * .055, Math.min(T * .14, (T - gap * (views.length - 1)) / views.length)), most = Math.max(1, ...views);
  const order = views.map((_, index) => index).sort((a, b) => views[b]! - views[a]!), boxes: Box[] = [];
  order.forEach((film, place) => {
    const h = Math.max(3, views[film]! / most * (H - 70));
    boxes[film] = { x: place * (w + gap), w, h, picture: Math.max(h, w / shapes[film]!, shapes[film]! > 1 ? H * .62 : H), bottom: FLOOR };
  });
  return { boxes, length: views.length * (w + gap) - gap };
}

/** Films not on the channel yet, whole and side by side; more than fit run on to the right. */
export function newRow({ shapes, stage }: { shapes: readonly number[]; stage: Size }) {
  const H = stage.height - FLOOR, all = shapes.reduce((sum, shape) => sum + shape, 0), h = Math.min(H, Math.max(H * .6, (stage.width - GAP * (shapes.length - 1)) / (all || 1)));
  let x = 0;
  const boxes = shapes.map(shape => { const box = { x, w: h * shape, h, picture: h, bottom: FLOOR + (H - h) / 2 }; x += box.w + GAP; return box; });
  return { boxes, length: x - GAP };
}

/** One film large on the left, its words beside it, and the others small and whole along the bottom. `open` is -1 for a film that is
 *  not on the channel yet. `slots` are the places of the names (wider than a tall picture). */
export function filmPage({ shapes, open, shape, stage }: { shapes: readonly number[]; open: number; shape: number; stage: Size }) {
  const H = stage.height - FLOOR, T = stage.width, n = shapes.length, gap = Math.max(8, T * .0085), room = T - 34 - gap * (n - 1), least = Math.max(64, T * .055);
  let small = Math.min(132, H * .15);
  const need = () => shapes.reduce((sum, each) => sum + Math.max(least, small * each), 0);
  if (n <= 16) while (need() > room && small > 40) small -= 2;
  const top = FLOOR + small + Math.max(24, H * .035), high = stage.height - top, h = shape > 1 ? Math.min(high, T * .56 / shape) : high, w = h * shape;
  let x = 0;
  const slots = shapes.map(each => { const slot = { x, w: Math.max(least, small * each) }; x += slot.w + gap; return slot; });
  return { large: { x: 0, w, h, picture: h, bottom: top + (high - h) / 2 }, words: { left: w, bottom: top }, slots, gap, length: x - gap,
    boxes: shapes.map((each, index): Box => index === open ? { x: 0, w, h, picture: h, bottom: top + (high - h) / 2 } : { x: slots[index]!.x, w: small * each, h: small, picture: small, bottom: FLOOR }) };
}
