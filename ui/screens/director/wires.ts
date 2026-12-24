// Where the lines between cards run, and what of them is pressed. (What is seen of them is drawn by threads.ts.)
import { svg } from 'lit';
import type { Card } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import type { Colours } from './strands.ts';
import { bend, into, outOf } from './surface.ts';
import type { Bend, Box, Point } from './surface.ts';

/** A line being drawn from a card's edge to the pointer, and the card it would go into (or come from) if let go here. */
export type Drawing = { from: string; side: 'in' | 'out'; at: Point; near?: string };
/** One line: its curve; and where its strands spread to at both ends when it opens (across the line: down a card's side, or along its top). */
export type Thread = {
  id: string; from: string; to: string; run: Bend; down: boolean; faint: boolean; hot: boolean; picked: boolean; colours: Colours;
  start: Point; end: Point; startWide: number; endWide: number; among: number;
};

/** A cut hangs from its own stretch of the song, down to whatever stands highest in its column. */
function fromSong(desk: Desk, fromId: string, toId: string, boxes: Map<string, Box>) {
  const { view } = desk, card = view.card(fromId)!, song = desk.songOf(card), box = boxes.get(fromId)!, target = boxes.get(toId)!, cuts = song ? view.cutsOf(card) : [], index = cuts.findIndex(cut => cut.id === toId);
  if (!song || index < 0) return null;
  const at = cuts[index].at!, until = cuts[index + 1]?.at ?? song.seconds;
  const top = [...boxes.entries()].filter(([id, row]) => id !== fromId && Math.abs(row.x - target.x) < 4 && row.y >= box.y + box.h && row.y <= target.y).reduce((best, [, row]) => row.y < best.y ? row : best, target);
  const [x, y, a, b] = [box.x + (at + until) / 2 / song.seconds * box.w, box.y + box.h, top.x + Math.min(top.w / 2, 60), top.y];
  return { run: [[x, y], [x, y + 34], [a, b - 34], [a, b]] as Bend, end: [top.x + top.w / 2, b] as Point, startWide: (until - at) / song.seconds * box.w, endWide: top.w };
}
/** A card right under the one it is made from is joined to it straight down. */
function straight(a: Box, b: Box) {
  const gap = b.y - (a.y + a.h);
  if (Math.abs(a.x - b.x) >= 4 || gap < 0 || gap >= 160) return null;
  const x = a.x + a.w / 2, y = a.y + a.h, to = b.x + b.w / 2;
  return { run: [[x, y], [x, y + gap / 3], [to, y + gap * 2 / 3], [to, b.y]] as Bend, end: [to, b.y] as Point, startWide: a.w, endWide: b.w };
}
/** What a cut of a short is made of stands under it: its line goes up into the cut from below. */
function upward(a: Box, b: Box, slot: number, among: number, fan: number, turn: number) {
  if (a.y < b.y + b.h) return null;
  const x = a.x + a.w * (turn + 1) / (fan + 1), to = b.x + b.w * (slot + 1) / (among + 1), middle = (a.y + b.y + b.h) / 2;
  return { run: [[x, a.y], [x, middle], [to, middle], [to, b.y + b.h]] as Bend, end: [to, b.y + b.h] as Point, startWide: a.w / fan, endWide: b.w / among };
}
/** The part of a card its picture fills: strands leave from it and arrive at it. */
function pictureOf(desk: Desk, card: Card, box: Box) {
  // (A card made by hand is all picture, down to the line with its name.)
  if (desk.board!.direct) return { y: box.y, h: box.w * desk.shape(card) };
  const shows = ['image', 'video'].includes(card.kind) || card.kind === 'character' && !card.casting;
  return shows ? { y: box.y + 6, h: Math.min(box.h, (box.w - 12) * desk.shape(card)) } : box;
}

export function threadsOf(desk: Desk): Thread[] {
  const { picked, surface, view } = desk, boxes = surface.boxes(), wires = desk.board!.wires.filter(wire => boxes.has(wire.from) && boxes.has(wire.to)), fan = new Map<string, number>(), feeds = new Map<string, string[]>();
  for (const wire of wires) { fan.set(wire.from, (fan.get(wire.from) || 0) + 1); const list = feeds.get(wire.to); if (list) list.push(wire.from); else feeds.set(wire.to, [wire.from]); }
  for (const list of feeds.values()) list.sort((a, b) => boxes.get(a)!.y - boxes.get(b)!.y);
  const { short } = desk.board!, planned = new Set(Object.values(short?.cards || {})), goes = new Map<string, string[]>();
  if (short) for (const wire of wires) if (planned.has(wire.from) && planned.has(wire.to)) goes.set(wire.from, [...goes.get(wire.from) || [], wire.to].sort((p, q) => boxes.get(p)!.x - boxes.get(q)!.x));
  return wires.map(wire => {
    const a = boxes.get(wire.from)!, b = boxes.get(wire.to)!, from = view.card(wire.from)!, hot = wire.id === desk.wire || picked.has(wire.from) || picked.has(wire.to), feed = feeds.get(wire.to)!, among = feed.length, slot = feed.indexOf(wire.from);
    const own = { id: wire.id, from: wire.from, to: wire.to, hot, picked: wire.id === desk.wire, colours: desk.strands.of(desk, from), among };
    const down = fromSong(desk, wire.from, wire.to, boxes) || straight(a, b), up = down ? null : goes.has(wire.from) && planned.has(wire.to) ? upward(a, b, feed.filter(id => goes.has(id)).sort((p, q) => boxes.get(p)!.x - boxes.get(q)!.x).indexOf(wire.from), feed.length, goes.get(wire.from)!.length, goes.get(wire.from)!.indexOf(wire.to)) : null;
    if (up) return { ...own, ...up, down: true, faint: false, start: up.run[0] };
    if (down) return { ...own, ...down, down: true, faint: false, start: down.run[0] };
    // What goes into one card comes in side by side, from the top in the order it stands on the board.
    const pictureA = pictureOf(desk, from, a), pictureB = pictureOf(desk, view.card(wire.to)!, b), [x, y] = into(b), step = Math.min(14, pictureB.h * .6 / among);
    // What goes into many cards would cover the board with lines: those stay faint until one of their ends is picked.
    return { ...own, run: bend(outOf(a), [x, y + (slot - (among - 1) / 2) * step]), down: false, faint: !hot && fan.get(wire.from)! >= 4, start: [a.x + a.w, pictureA.y + pictureA.h / 2], end: [x, pictureB.y + pictureB.h * (slot + .5) / among], startWide: pictureA.h, endWide: pictureB.h / among };
  });
}
/** The line in the hand: thin, until it is near a card it can be joined to. */
export function drawnThread(desk: Desk, { from, side, at, near }: Drawing): Thread | null {
  const { view, surface } = desk, out = side === 'out', boxes = surface.boxes(near ? [from, near] : [from]), own = boxes.get(from), other = near && boxes.get(near), source = view.card(out ? from : near);
  if (!own) return null;
  const start = out ? outOf(own) : other ? outOf(other) : at, end = !out ? into(own) : other ? into(other) : at, tall = (id: string | undefined, box: Box | undefined | '') => id && box ? pictureOf(desk, view.card(id)!, box).h : 6;
  return { id: 'drawn', from: out ? from : near || '', to: out ? near || '' : from, run: bend(start, end), down: false, faint: false, hot: true, picked: false, colours: desk.strands.of(desk, source || view.card(from)!), start, end, startWide: out ? tall(from, own) : tall(near, other), endWide: out ? tall(near, other) : tall(from, own), among: 1 };
}

const said = ([a, b, c, d]: Bend) => `M${a[0]} ${a[1]}C${b[0]} ${b[1]},${c[0]} ${c[1]},${d[0]} ${d[1]}`;
/** The lines as they are pressed, wider than they look; and the numbers on a picked join's videos. */
export const wireLines = (desk: Desk, threads: Thread[]) => [...threads.map(({ id, run }) => svg`<path class="wire-hit" data-wire=${id} d=${said(run)}/>`), joinOrder(desk)];

/** A picked joining card shows the order it joins its videos in, by each video. */
function joinOrder(desk: Desk) {
  const { view, surface } = desk, joining = desk.pickedCards.filter(card => card.kind === 'video' && card.mode === 'join' && !Number.isFinite(card.at));
  if (joining.length !== 1) return '';
  const size = surface.unzoom, r = 11 * size, boxes = surface.boxes();
  return view.inputs(joining[0]).filter(card => card.kind === 'video' && boxes.has(card.id) && view.live(card) && desk.media(card)).map((card, index) => {
    const [x, y] = outOf(boxes.get(card.id)!);
    return svg`<g class="order" transform="translate(${x + r + 4} ${y - r - 4})"><circle r=${r}/><text transform="scale(${size})" dy="4.2">${index + 1}</text></g>`;
  });
}
