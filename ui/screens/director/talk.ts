// Talking with the AI about the board: the box opened beside cards or at a spot, and its requests.
import type { Ask } from '../../data/director-types.ts';
import type { Who } from '../../data/director-board.ts';
import type { Desk } from './desk.ts';
import type { Point } from './surface.ts';
import { tr } from './words.ts';

/** How wide the box is: what was laid out at its spot is fitted beside it. */
export const TALK_WIDTH = 400;
type Box = { cardIds: string[]; at: Point | null; text: string };
/** The requests whose answers were not read yet, kept so that one that comes while the canvas is closed is there when it is open again. */
const UNREAD = 'awiw.director.canvas.unread.v1', KEPT = 40;
const BUSY = ['thinking', 'checking', 'making', 'looking'];
export const isBusy = (item: Ask) => BUSY.includes(item.status);

const spotOf = ([x, y]: Point) => ({ x: Math.round(x), y: Math.round(y) });
export class Talk {
  box: Box | null = null;
  /** The words of a short just asked for, until its request stands among the others. */
  starting = '';
  startingPreset: 'shorts' | 'mv' = 'shorts';
  readonly #desk: Desk;
  readonly #unread: Set<string>;
  constructor(desk: Desk) { this.#desk = desk; let kept: unknown; try { kept = JSON.parse(desk.storage?.getItem(UNREAD) || '[]'); } catch { /* none */ } this.#unread = new Set(Array.isArray(kept) ? kept : []); }

  get #boards() { return this.#desk.boards; }
  get #view() { return this.#desk.view; }
  /** The AI chosen in the box, or else the one that did this board's last request. */
  get #who(): Who { return this.#desk.ai.who() || this.#boards.lastWho(); }

  open(cardIds: string[], at: Point | null = null, text = '') {
    const desk = this.#desk;
    this.box = { cardIds: this.#view.cards(cardIds).map(card => card.id), at, text };
    desk.menu = null; desk.paint();
    void desk.ai.load().then(() => desk.paint());
  }
  close() { this.box = null; }
  reset() { this.box = null; this.starting = ''; }
  /** The requests a hand is on the board for (ai-hand.ts): those at work, and the last one after that until its answer was read. */
  hands(): Ask[] {
    const { items, running } = this.#boards.asks, now = running.filter(row => !row.preset);
    // (What was said before is in the box of the next request; on the board only the last answer stands.)
    const over = items.filter(row => this.#unread.has(row.id)), old = now.length ? over : over.slice(0, -1);
    if (old.length || now.some(row => !this.#unread.has(row.id))) { for (const row of old) this.#unread.delete(row.id); for (const row of now) this.#unread.add(row.id); this.#keep(); }
    return [...this.#unread].flatMap(id => running.find(row => row.id === id) || items.find(row => row.id === id) || []);
  }
  /** Its answer was read: the hand goes. */
  heard(item: Ask) { this.#unread.delete(item.id); this.#keep(); this.#desk.paint(); }
  #keep() { try { this.#desk.storage?.setItem(UNREAD, JSON.stringify([...this.#unread].slice(-KEPT))); } catch { /* for this visit */ } }
  /** The requests this box is about: those of its cards, or (with none) those asked of the whole board. */
  turns() {
    const box = this.box, { items, running } = this.#boards.asks;
    if (!box) return [];
    const mine = new Set(box.cardIds), about = (item: Ask) => mine.size ? [...item.cardIds, ...item.added || [], ...item.made || []].some(id => mine.has(id)) : !item.cardIds.length;
    return [...items.filter(about).slice(-4), ...running.filter(about)];
  }
  async send(words = this.box?.text || '') {
    await this.#desk.ai.load();
    const box = this.box, text = words.trim(), who = this.#desk.ai.who();
    if (!box || !text || !who) return;
    const cardIds = this.#view.cards(box.cardIds).map(card => card.id);
    await this.#boards.ask({ text, cardIds, ...who, ...(box.at && !cardIds.length ? { at: spotOf(box.at) } : {}) });
    if (this.box === box) this.close();
    this.#desk.paint();
  }
  /** Said on the board itself: a hand is there with it. (The box opens only when it could not be handed over.) */
  async askNow(words: string, at: Point) {
    const desk = this.#desk, text = words.trim(); desk.menu = null; desk.paint();
    await desk.ai.load(); const who = desk.ai.who();
    if (!who) return this.open([], at, text);
    try { await this.#tell(text, who, { at: spotOf(at) }); } catch (error) { this.open([], at, text); throw error; }
    desk.paint();
  }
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
  /** Whether all it did can be put back. */
  canRestore(item: Ask) { return !item.lasting && [...item.added || [], ...(item.changed || []).map(row => row.id)].some(id => this.#view.card(id)); }
  /** Puts back what a request changed on cards that are still there, and takes away those it put down. */
  restore(item: Ask) {
    this.#desk.edit(() => {
      this.#desk.drop(new Set(item.added));
      for (const { id, was = {} } of item.changed || []) {
        const card = this.#view.card(id) as Record<string, unknown> | undefined;
        if (card) for (const [key, value] of Object.entries(was)) if (value === null) delete card[key]; else card[key] = value;
      }
    });
  }
  /** Takes a library picture the AI offered. */
  async take({ cardIds, spot }: Ask, assetId: string) { await this.#desk.ai.load(); await this.#tell(tr('aiUseText'), this.#who, { cardIds: this.#view.cards(cardIds).map(card => card.id), use: [assetId], ...(spot && !cardIds.length ? { at: spot } : {}) }); }
}
