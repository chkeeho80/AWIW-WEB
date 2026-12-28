// Where each pack stands on the custom nodes screen: the fewer there are, the larger they are written, so that the page is
// always filled. The one pointed at opens where it stands and the others of its column make room. Numbers only, no document.
//
// A closed line r of n covers [r·T/n, (r+1)·T/n]. Opened by E it covers [r·h, (r+1)·h + E] with h = (T - E)/n, which always
// holds the closed one: what was under the pointer stays under it, and going up or down the column never skips or flickers.
export const LINE = 1.34;
type Shape = { kind: 'few' | 'mid' | 'many'; size: string; columns: number; lines: number; gap: number; each: number };
/** `pair`: the same node in several packs, side by side and all open. */
export function shapeOf(count: number, pair = false): Shape {
  const columns = pair ? Math.min(3, Math.max(1, count)) : count < 10 ? 1 : count < 37 ? 2 : 3, lines = Math.max(1, Math.ceil(count / columns)), kind = pair || columns === 1 ? 'few' : columns === 2 ? 'mid' : 'many';
  const size = pair ? 's3' : kind === 'few' ? count < 3 ? 's1' : count < 6 ? 's2' : count < 8 ? 's3' : 's4' : kind === 'mid' ? lines < 13 ? 's5' : 's6' : 's7';
  return { kind, size, columns, lines, gap: kind === 'many' ? 46 : 70, each: kind === 'few' ? 164 : 62 };
}
export type Wall = Shape & { width: number; total: number; top: number };
/** The shape in a room; what does not fit even at its narrowest (25 a line) is scrolled. */
export function wallIn(shape: Shape, room: { w: number; h: number }): Wall {
  const total = Math.max(Math.min(room.h, Math.max(shape.lines * shape.each, 460)), shape.lines * 25);
  return { ...shape, width: (room.w - shape.gap * (shape.columns - 1)) / shape.columns, total, top: Math.max(0, (room.h - total) * .42) };
}
/** The one that is open, by its place in the list, and how much more room than a line it takes. */
export type Opened = { at: number; extra: number } | null;
export function placeOf(wall: Wall, at: number, opened: Opened) {
  const column = Math.floor(at / wall.lines), line = at % wall.lines, here = opened && Math.floor(opened.at / wall.lines) === column ? opened : null, extra = here?.extra ?? 0, high = (wall.total - extra) / wall.lines;
  return { x: column * (wall.width + wall.gap), y: wall.top + line * high + (here && at > here.at ? extra : 0), high, tall: here?.at === at ? high + extra : high };
}
/** Which one is at a point of the wall; -1 beside them. */
export function under(wall: Wall, count: number, opened: Opened, x: number, y: number) {
  const column = Math.floor((x + 20) / (wall.width + wall.gap)); if (x < -20 || column >= wall.columns) return -1;
  for (let at = column * wall.lines; at < Math.min(count, (column + 1) * wall.lines); at++) { const place = placeOf(wall, at, opened); if (y >= place.y && y < place.y + place.tall) return at; }
  return -1;
}
