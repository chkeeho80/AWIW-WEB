// A canvas as it is seen from far away, among the others: where its cards stand, the small picture each shows, the lines between
// them, and the one result it is known by. Read from the canvas itself, so the whole list is told in one answer.
import { kindOf } from '../shared/canvas-direct.js';
import { chosenTake } from './canvas-direct.mjs';
import { canvasMedia, ID } from './canvas-layout.mjs';
import { isObject as plain } from './plain-values.mjs';

const known = size => Array.isArray(size) && size[0] > 0 && size[1] > 0 ? size : null;
const at = ({ assetId, fileId, promptId, index }) => assetId ? { assetId } : fileId ? { fileId } : { promptId, index };
/** What a short is planned as, before it has cards: its cuts, or the stories to choose from, side by side. */
const plannedRows = ({ cuts = [], stories = [] }) => [cuts, stories, [{}]].find(rows => rows.length).slice(0, 12).map((row, index) => ({ id: `plan-${index}`, kind: 'text', x: index * 380, y: 0, w: 340, size: [4, 5] }));

export function sketchOf(board) {
  const tucked = new Set((board.groups || []).filter(group => group.folded).flatMap(group => group.nodeIds));
  const cards = board.nodes.filter(node => !tucked.has(node.id)).map(node => {
    const face = node.kind === 'character' ? node.pictures?.find(row => ID.test(row?.assetId || '')) : null, item = canvasMedia(board, node) || face && { kind: 'image', assetId: face.assetId }, { settings } = node;
    const size = known(node.size) || known(item?.size) || known(chosenTake(board, node.id)?.size) || known([settings?.width, settings?.height]);
    return { id: node.id, kind: kindOf(node), x: node.x, y: node.y, w: node.w, ...(size ? { size } : {}), ...(item && item.kind !== 'audio' ? { shows: { media: item.kind, ...at(item) } } : {}) };
  });
  const there = new Set(cards.map(card => card.id)), feeds = new Set(board.wires.filter(wire => board.nodes.some(node => node.id === wire.to && kindOf(node) === 'join')).map(wire => wire.from));
  // Known by its finished film (a join that goes into no other), else by the video made last, else by a picture, else by a person.
  const shown = cards.filter(card => card.shows), made = card => String(chosenTake(board, card.id)?.at || ''), last = rows => rows.reduce((best, card) => !best || made(card) >= made(best) ? card : best, null);
  const hero = last(shown.filter(card => card.kind === 'join' && !feeds.has(card.id))) || last(shown.filter(card => card.shows.media === 'video')) || last(shown.filter(card => card.kind === 'image')) || shown[0];
  return { cards: cards.length || !plain(board.short) ? cards : plannedRows(board.short), wires: board.wires.filter(wire => there.has(wire.from) && there.has(wire.to)).map(wire => [wire.from, wire.to]), hero: hero?.id || null };
}
