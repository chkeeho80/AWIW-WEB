// Talking with the AI about the board: the box opened beside cards or at a spot, and its requests.
import type { Ask } from '../../data/director-types.ts';
import type { Who } from '../../data/director-board.ts';
import type { Desk } from './desk.ts';
import type { Point } from './surface.ts';
import { tr } from './words.ts';

/** How wide the box is: what was laid out at its spot is fitted beside it. */
export const TALK_WIDTH = 400;
type Box = { cardIds: string[]; at: Point | null; text: string };
const BUSY = ['thinking', 'checking', 'making', 'looking'];
export const isBusy = (item: Ask) => BUSY.includes(item.status);

export class Talk {
  box: Box | null = null;
  /** The words of a short just asked for, until its request stands among the others. */
  starting = '';
  startingPreset: 'shorts' | 'mv' = 'shorts';
  readonly #desk: Desk;
  constructor(desk: Desk) { this.#desk = desk; }

  get #boards() { return this.#desk.boards; }
  get #view() { return this.#desk.view; }
  /** The AI chosen in the box, or else the one that did this board's last request. */
  get #who(): Who { return this.#desk.ai.who() || this.#boards.lastWho(); }

  open(cardIds: string[], at: Point | null = null) {
    const desk = this.#desk;
    this.box = { cardIds: this.#view.cards(cardIds).map(card => card.id), at, text: '' };
    desk.menu = null; desk.boardsOpen = false; desk.paint();
    void desk.ai.load().then(() => desk.paint());
  }
  close() { this.box = null; }
  reset() { this.box = null; this.starting = ''; }
  /** The requests this box is about: those of its cards, or (with none) those asked of the whole board. */
  turns() {
    const box = this.box, { items, running } = this.#boards.asks;
    if (!box) return [];
    const mine = new Set(box.cardIds), about = (item: Ask) => mine.size ? [...item.cardIds, ...item.added || [], ...item.made || []].some(id => mine.has(id)) : !item.cardIds.length;
    return [...items.filter(about).slice(-4), ...running.filter(about)];
  }
  async send(words = this.box?.text || '', use?: string[]) {
    await this.#desk.ai.load();
    const box = this.box, text = words.trim(), who = this.#desk.ai.who();
    if (!box || !text || !who) return;
    const cardIds = this.#view.cards(box.cardIds).map(card => card.id);
    await this.#boards.ask({ text, cardIds, ...who, ...(use ? { use } : {}), ...(box.at && !cardIds.length ? { at: { x: Math.round(box.at[0]), y: Math.round(box.at[1]) } } : {}) });
    if (box.text === words) box.text = '';
    this.#desk.paint();
  }
  /** Said somewhere other than in the box: it opens there and the words go at once. */
  async askNow(words: string, at: Point | null) { this.open([], at); await this.send(words); }
  /** Something asked from elsewhere on the screen: of these cards, or of the whole board. */
  async ask(text: string, cardIds: string[] = []) { await this.#desk.ai.load(); await this.#tell(text, this.#who, { cardIds }); }
  /** A short asked for, or a music video: the AI writes its stories or its songs, and the screen shows them. */
  async startShort(text: string, preset: 'shorts' | 'mv', options: object) {
    this.starting = text; this.startingPreset = preset; this.#desk.paint();
    try { await this.#desk.ai.load(); await this.#tell(text, this.#desk.ai.who() || { provider: 'claude' }, { preset, options }); } finally { this.starting = ''; this.#desk.paint(); }
  }
  async #tell(text: string, who: Who = this.#who, more: object = {}) { await this.#boards.ask({ text, cardIds: [], ...who, ...more }); }

  // --- what a request did ---------------------------------------------------
  freshOf(item: Ask) { return this.#view.cards(new Set([...item.added || [], ...item.made || []])).map(card => card.id); }
  showFresh(item: Ask) { const ids = this.freshOf(item); this.#desk.pick(ids); this.#desk.surface.reveal(ids); }
  /** Puts back what a request changed on cards that are still there. */
  restore(item: Ask) {
    this.#desk.edit(() => {
      for (const { id, was = {} } of item.changed || []) {
        const card = this.#view.card(id) as Record<string, unknown> | undefined;
        if (card) for (const [key, value] of Object.entries(was)) if (value === null) delete card[key]; else card[key] = value;
      }
    });
  }
  /** Takes a library picture the AI offered. */
  async use(assetId: string) { await this.send(tr('aiUseText'), [assetId]); }
}
