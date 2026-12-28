// Where cards stand that something other than the hand puts on a canvas: an AI, or a step. A canvas grows to the side as
// well as down, about as wide as a screen; what is made from a card stands to its right, and tries of one thing together.
import { chosenTake } from './canvas-direct.mjs';
import { kindOf } from '../shared/canvas-direct.js';

const ASIDE = 120, GAP = 44, ROOM = 480, WIDE = 1.7;
/** How tall a card stands: as what it shows, or as what it is to be (the screen's own shapes, ui/screens/director/direct.ts). */
const heightOf = (board, card) => Math.round(card.w * shapeAt(board, card)) + 26;
function shapeAt(board, card, depth = 0) {
  const kind = kindOf(card), size = card.size || chosenTake(board, card.id)?.size || board.results?.[card.id]?.size || board.files?.[card.fileId]?.size; if (size) return size[1] / size[0];
  if (kind === 'song') return .74; if (card.kind === 'audio') return .46; if (kind === 'person') return 1.5;
  const { settings = {} } = card, into = board.wires.filter(wire => wire.to === card.id && ['base', 'start', 'from', 'clip'].includes(wire.role)), first = !settings.resize && depth < 8 && board.nodes.find(row => row.id === (into.find(wire => wire.role !== 'ref') || into[0])?.from);
  return first ? shapeAt(board, first, depth + 1) : (settings.height || 9) / (settings.width || 16);
}
const right = box => box.x + box.w, foot = box => box.y + box.h;
const boundsOf = boxes => { const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y)); return { x, y, w: Math.max(...boxes.map(right)) - x, h: Math.max(...boxes.map(foot)) - y }; };
const free = (boxes, x, y, { w, h }, gap) => !boxes.some(box => x < right(box) + gap && x + w + gap > box.x && y < foot(box) + gap && y + h + gap > box.y);

/** Beside what it is made from: the nearest free place to the right of it or below that, not behind a card of something else. */
function beside(boxes, sources, box, isTry) {
  const from = boundsOf(sources), at = { x: right(from) + ASIDE, y: from.y }, near = boxes.filter(one => right(one) + GAP >= at.x - 1 && foot(one) + GAP >= at.y && one.x < at.x + 4000 && one.y < at.y + 6000), spots = [];
  for (const x of new Set([at.x, ...near.map(one => right(one) + GAP), ...near.map(one => one.x)])) for (const y of new Set([at.y, ...near.map(one => foot(one) + GAP), ...near.map(one => one.y)])) if (x >= at.x && y >= at.y) spots.push({ x, y, cost: x - at.x + (y - at.y) * 1.4 });
  const between = ({ x, y }) => near.filter(one => !isTry(one) && one.x < x && y < foot(one) && y + box.h > one.y).length;
  for (const spot of spots) spot.cost += between(spot) * 800;
  return spots.sort((a, b) => a.cost - b.cost).find(spot => free(boxes, spot.x, spot.y, box, GAP)) || { x: at.x, y: Math.max(at.y, ...boxes.map(foot)) + GAP };
}
/** Beside or under the families that are there, wherever the whole stays nearest to the shape of a screen. Room is left
 *  beside a family something is made in: it goes on to the right. */
function packed(all, families, box, at) {
  if (!families.length) { let { x, y } = at; while (!free(all, x, y, box, GAP)) y = Math.min(...all.filter(one => !free([one], x, y, box, GAP)).map(foot)) + GAP; return { x, y }; }
  const whole = boundsOf(families), next = one => right(one) + (one.growing ? ROOM : GAP), spots = [...families, whole].flatMap(one => [{ x: next(one), y: one.y }, { x: one.x, y: foot(one) + GAP }]);
  const wide = ({ x }) => Math.max(right(whole), x + box.w) - whole.x, high = ({ y }) => WIDE * (Math.max(foot(whole), y + box.h) - whole.y);
  const open = ({ x, y }) => free(all, x, y, box, GAP) && free(families, x, y, box, GAP) && !families.some(one => one.growing && one.x < x && x < next(one) && y < foot(one) && y + box.h > one.y);
  return spots.filter(open).sort((a, b) => Math.max(wide(a), high(a)) - Math.max(wide(b), high(b)) || wide(a) + high(a) - wide(b) - high(b) || a.y - b.y || a.x - b.x)[0] || { x: whole.x, y: Math.max(...all.map(foot)) + GAP };
}

/** Finds a place for these cards on the board and puts them there. `at`: where the first of them goes; `near`: a card one was asked to stand by. */
export function placeCards(board, ids, { at = null, near = new Map() } = {}) {
  const moving = new Set(ids), cards = board.nodes.filter(card => moving.has(card.id)), films = new Set(board.nodes.filter(card => kindOf(card) === 'join').map(card => card.id));
  const boxOf = (card, x = card.x, y = card.y) => ({ id: card.id, x, y, w: card.w, h: heightOf(board, card) }), all = board.nodes.filter(card => !moving.has(card.id)).map(card => boxOf(card)), corner = at || { x: 0, y: 0 };
  const into = card => [...board.wires.filter(wire => wire.to === card.id).map(wire => wire.from), ...near.has(card.id) ? [near.get(card.id)] : []];
  // What hangs together stands together. (A film takes from everything: it holds nothing together and is put down last.)
  const family = new Map(board.nodes.map(card => [card.id, new Set([card.id])])), join = (a, b) => { const one = family.get(a), two = family.get(b); if (!one || !two || one === two) return; for (const id of two) { one.add(id); family.set(id, one); } };
  for (const card of board.nodes) if (!films.has(card.id)) for (const id of into(card)) if (!films.has(id)) join(id, card.id);
  for (const { nodeIds } of board.groups || []) nodeIds.filter(id => !films.has(id)).forEach((id, _, [first]) => join(first, id));
  /** The families that stand already, each as one box. (Where a place was given, only those put down now count.) */
  const settled = new Set(), families = () => [...new Set(family.values())].flatMap(members => { const mine = all.filter(box => members.has(box.id) && (!at || settled.has(box.id))); return mine.length ? [{ ...boundsOf(mine), growing: mine.length > 1 && !films.has(mine[0].id) }] : []; });
  const put = (boxes, card, spot) => { const box = boxOf(card, spot.x, spot.y); boxes.push(box); return box; };
  /** One family on `boxes`, each card after what it is made from. */
  const lay = (members, boxes, first) => {
    const left = new Set(members), has = id => boxes.find(box => box.id === id), laid = [];
    const go = card => {
      if (!left.has(card)) return; const from = into(card), waits = from.some(id => [...left].some(one => one.id === id)); if (waits) return; left.delete(card);
      const sources = from.map(has).filter(Boolean), isTry = box => { const other = board.nodes.find(one => one.id === box.id), mine = into(other || {}); return mine.length > 0 && mine.some(id => from.includes(id)); };
      laid.push(put(boxes, card, sources.length ? beside(boxes, sources, boxOf(card), isTry) : first(boxOf(card), laid)));
      for (const next of members) if (into(next).includes(card.id)) go(next);
    };
    while (left.size) { const was = left.size; for (const card of members) go(card); if (left.size === was) break; }
    return laid;
  };
  const settle = box => { const card = board.nodes.find(one => one.id === box.id); [card.x, card.y] = [Math.round(box.x), Math.round(box.y)]; card.placed = [card.x, card.y]; settled.add(card.id); };
  for (const members of new Set(family.values())) {
    const own = cards.filter(card => members.has(card.id) && !films.has(card.id)); if (!own.length) continue; let boxes;
    if (own.some(card => into(card).some(id => all.some(box => box.id === id)))) boxes = lay(own, all, box => packed(all, families(), box, corner));
    else {
      const local = [], laid = lay(own, local, (box, before) => before.length ? beside(local, [{ x: -ASIDE, y: 0, w: 0, h: 0 }], box, one => !into(own.find(card => card.id === one.id)).length) : { x: 0, y: 0 }), whole = boundsOf(laid), spot = packed(all, families(), whole, corner);
      boxes = laid.map(box => ({ ...box, x: box.x - whole.x + spot.x, y: box.y - whole.y + spot.y })); all.push(...boxes);
    }
    boxes.forEach(settle);
  }
  for (const card of cards.filter(one => films.has(one.id))) { const sources = all.filter(box => into(card).includes(box.id)), box = boxOf(card), spot = sources.length ? beside(all, sources, box, () => true) : packed(all, families(), box, corner); settle(put(all, card, spot)); }
}
/** Whether a card still stands where it was put, not moved by hand. */
export const untouched = card => Array.isArray(card.placed) && card.placed[0] === card.x && card.placed[1] === card.y;
