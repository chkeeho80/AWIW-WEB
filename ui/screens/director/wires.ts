// The lines between cards.
import { svg } from 'lit';
import type { Desk } from './desk.ts';
import { curve, into, outOf } from './surface.ts';
import type { Box, Point } from './surface.ts';

/** A line being drawn from a card's edge to the pointer. */
export type Drawing = { from: string; side: 'in' | 'out'; at: Point };

/** A cut hangs from its own stretch of the song, down to whatever stands highest in its column. */
function fromSong(desk: Desk, fromId: string, toId: string, boxes: Map<string, Box>) {
  const { view } = desk, card = view.card(fromId)!, song = desk.songOf(card), box = boxes.get(fromId)!, target = boxes.get(toId)!, cuts = song ? view.cutsOf(card) : [], index = cuts.findIndex(cut => cut.id === toId);
  if (!song || index < 0) return '';
  const at = cuts[index].at!, until = cuts[index + 1]?.at ?? song.seconds;
  const top = [...boxes.entries()].filter(([id, row]) => id !== fromId && Math.abs(row.x - target.x) < 4 && row.y >= box.y + box.h && row.y <= target.y).reduce((best, [, row]) => row.y < best.y ? row : best, target);
  const [x, y, a, b] = [box.x + (at + until) / 2 / song.seconds * box.w, box.y + box.h, top.x + Math.min(top.w / 2, 60), top.y];
  return `M${x} ${y}C${x} ${y + 34},${a} ${b - 34},${a} ${b}`;
}
/** A card right under the one it is made from is joined to it straight down. */
const straight = (a: Box, b: Box) => Math.abs(a.x - b.x) < 4 && a.y + a.h <= b.y && b.y - (a.y + a.h) < 160 ? `M${a.x + a.w / 2} ${a.y + a.h}L${b.x + b.w / 2} ${b.y}` : '';

export function wireLines(desk: Desk, drawing: Drawing | null) {
  const { picked, surface } = desk, boxes = surface.boxes(), wires = desk.board!.wires, fan = new Map<string, number>();
  for (const wire of wires) fan.set(wire.from, (fan.get(wire.from) || 0) + 1);
  const lines = wires.map(wire => {
    const a = boxes.get(wire.from), b = boxes.get(wire.to);
    if (!a || !b) return '';
    const hot = wire.id === desk.wire || picked.has(wire.from) || picked.has(wire.to), down = fromSong(desk, wire.from, wire.to, boxes) || straight(a, b), d = down || curve(outOf(a), into(b));
    // What goes into many cards would cover the board with lines: those stay faint until one of their ends is picked.
    return svg`<path class="wire-hit" data-wire=${wire.id} d=${d}/><path class="wire ${hot ? 'hot' : ''} ${wire.id === desk.wire ? 'picked' : ''} ${!hot && !down && fan.get(wire.from)! >= 4 ? 'faint' : ''}" d=${d}/>`;
  });
  return [...lines, joinOrder(desk, boxes), drawing ? drawn(boxes.get(drawing.from), drawing) : ''];
}
const drawn = (box: Box | undefined, { side, at }: Drawing) => box ? svg`<path class="wire drawing" d=${side === 'out' ? curve(outOf(box), at) : curve(at, into(box))}/>` : '';

/** A picked joining card shows the order it joins its videos in, by each video. */
function joinOrder(desk: Desk, boxes: Map<string, Box>) {
  const { view, surface } = desk, joining = desk.pickedCards.filter(card => card.kind === 'video' && card.mode === 'join' && !Number.isFinite(card.at));
  if (joining.length !== 1) return '';
  const size = surface.unzoom, r = 11 * size;
  return view.inputs(joining[0]).filter(card => card.kind === 'video' && boxes.has(card.id) && view.live(card) && desk.media(card)).map((card, index) => {
    const [x, y] = outOf(boxes.get(card.id)!);
    return svg`<g class="order" transform="translate(${x + r + 4} ${y - r - 4})"><circle r=${r}/><text transform="scale(${size})" dy="4.2">${index + 1}</text></g>`;
  });
}
