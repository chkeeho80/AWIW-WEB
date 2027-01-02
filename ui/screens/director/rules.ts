// What the board says about itself, worked out from its cards, wires, groups and results. Nothing here draws or asks the server.
// A BoardView is made anew whenever the board changed, so what it looks up by id is looked up once.
import { goesIn } from './direct.ts';
import { shownTake } from '../../data/director-board.ts';
import type { Board, Card, Kind, Result } from '../../data/director-types.ts';

export const WIDTH: Record<Kind, number> = { text: 300, image: 360, video: 360, audio: 300, character: 240 };
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
export class BoardView {
  readonly board: Board;
  readonly #cards: Map<string, Card>;
  readonly #into = new Map<string, Card[]>();
  readonly #from = new Map<string, Card[]>();
  readonly #kindName: (kind: Kind) => string;

  constructor(board: Board, kindName: (kind: Kind) => string) {
    this.board = board; this.#kindName = kindName;
    this.#cards = new Map(board.nodes.map(card => [card.id, card]));
    const put = (map: Map<string, Card[]>, key: string, card?: Card) => { if (card) { const list = map.get(key); if (list) list.push(card); else map.set(key, [card]); } };
    for (const wire of board.wires) { put(this.#into, wire.to, this.#cards.get(wire.from)); put(this.#from, wire.from, this.#cards.get(wire.to)); }
  }

  card(id?: string | null) { return id ? this.#cards.get(id) : undefined; }
  cards(ids: Iterable<string>) { return [...ids].map(id => this.#cards.get(id)).filter(card => card !== undefined); }
  result(card?: Card | null): Result | undefined { return card ? this.board.results?.[card.id] : undefined; }
  made(card?: Card | null) { return this.result(card)?.status === 'done'; }
  working(card?: Card | null) { return ['queued', 'running'].includes(this.result(card)?.status || ''); }
  /** About how many seconds one like it takes: the middle one of those this board has made, else what is usual here. */
  usualSeconds(card: Card) {
    const took = this.board.nodes.filter(row => row.kind === card.kind && (row.mode === 'join') === (card.mode === 'join')).map(row => shownTake(this.board, row.id)?.larger ? 0 : this.result(row)?.took || 0).filter(Boolean).sort((a, b) => a - b);
    return took[took.length >> 1] || (card.kind === 'video' && card.mode !== 'join' ? 240 : 45);
  }
  inputs(card: Card) { return this.#into.get(card.id) || []; }
  outputs(card: Card) { return this.#from.get(card.id) || []; }
  titleOf(card: Card) { return card.title || this.#kindName(card.kind); }
  /** A card that only holds something (a file, a library item, a character) is not made. */
  holds(card: Card) { return card.kind === 'character' && Boolean(card.characterId) || Boolean(card.fileId || card.assetId) && !this.result(card); }

  canWire(fromId: string, toId: string) {
    const from = this.card(fromId), to = this.card(toId);
    if (!from || !to || from === to || !goesIn(this.board, from, to) || this.holds(to) || this.inputs(to).includes(from)) return false;
    const seen = new Set<string>(), open = [toId];
    for (const id of open) { if (id === fromId) return false; if (seen.has(id)) continue; seen.add(id); for (const next of this.#from.get(id) || []) open.push(next.id); }
    return true;
  }
}
