// Where the canvases stand beside each other, seen from far away: in rows, the first the tallest, each as large as its cards allow.
import type { Box } from './surface.ts';

/** All in the units of a page 1920 wide; `u` is one of them here. */
type Room = { left: number; right: number; u: number };
type Sized = { bw: number; bh: number };
export type Slot = Box & { scale: number };
const TOP = 140, GAP = 92, UNDER = 122, TALL = [330, 240, 190], NARROW = 230, LARGEST = .42;

/** Each canvas's place, and where the last row ends. */
export function rowsOf(boards: Sized[], { left, right, u }: Room): { slots: Slot[]; end: number } {
  const room = right - left, gap = GAP * u, slots: Slot[] = [];
  const sized = ({ bw, bh }: Sized, tall: number) => { const scale = Math.min(tall / bh, room * .46 / bw, LARGEST * u); return { scale, w: Math.max(bw * scale, NARROW * u), h: bh * scale }; };
  const wide = (row: Sized[], tall: number) => row.reduce((sum, board) => sum + sized(board, tall).w, gap * (row.length - 1));
  let y = TOP * u;
  for (let at = 0, line = 0; at < boards.length; line += 1) {
    let tall = TALL[Math.min(line, TALL.length - 1)] * u, count = 1;
    while (at + count < boards.length && wide(boards.slice(at, at + count + 1), tall) <= room) count += 1;
    const row = boards.slice(at, at + count), more = at + count < boards.length;
    // A row that is not the last grows until it is full, and what is left over goes between.
    if (more) for (const most = tall * 1.35; tall + 4 * u < most && wide(row, tall + 4 * u) <= room;) tall += 4 * u;
    const between = gap + (more && count > 1 ? Math.max(0, room - wide(row, tall)) / (count - 1) : 0), got = row.map(board => sized(board, tall)), deep = Math.max(...got.map(({ h }) => h));
    let x = left;
    for (const { scale, w, h } of got) { slots.push({ x, y: y + deep - h, w, h, scale }); x += w + between; }
    y += deep + UNDER * u; at += count;
  }
  return { slots, end: y };
}
