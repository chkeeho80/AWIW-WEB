// Talking with the AI about the board: the box opened beside cards or at a spot, its requests, and the person's answers to them —
// approving a stage, asking for a change, choosing between looks, going on where it stopped.
import type { Ask, Card, Group } from '../../data/director-types.ts';
import type { Who } from '../../data/director-board.ts';
import type { Desk } from './desk.ts';
import type { Point } from './surface.ts';
import { clock } from './rules.ts';
import { tr } from './words.ts';

type Preset = { name: string; menu: string; note: string; ask: string; lengths: [number, string][]; seconds: number; ratio: string };
/** A way of working the AI is handed with the first request made in the box. */
export const PRESETS: Record<string, Preset> = {
  drama: { name: 'presetDrama', menu: 'presetDramaMenu', note: 'presetDramaNote', ask: 'aiAskDrama', lengths: [[30, 'shortsLength30'], [60, 'shortsLength60'], [90, 'dramaLength90']], seconds: 60, ratio: '9:16' },
};
/** How wide the box is: what was laid out at its spot is fitted beside it. */
export const TALK_WIDTH = 400;
type Box = { cardIds: string[]; at: Point | null; text: string; preset: string; options: { seconds: number; ratio: string }; group?: Group };
type SendOptions = { use?: string[]; symptoms?: string[]; chosen?: boolean };
/** Where the work stands once the AI has stopped: what it waits for before it goes on. */
export type Rest = { item: Ask; kind: 'approve' | 'voice' | 'ask' | 'go' };

const ASKED = /[?？]\s*$|말씀해 주세요|골라 주세요|알려 주세요|정해 주세요|들어 보시고|확인해 주세요|tell me|let me know|choose|which one/i;
const BUSY = ['thinking', 'checking', 'making', 'looking'];
export const isBusy = (item: Ask) => BUSY.includes(item.status);
export const lookLetter = (card: Card) => (/([A-Z])\s*$/i.exec(card.title)?.[1] || '?').toUpperCase();

export class Talk {
  box: Box | null = null;
  /** The videos chosen as their characters' voices in this visit: character → card. */
  voiceKept: Record<string, string> = {};
  voicePicking = '';
  /** The words of a short just asked for, until its request stands among the others. */
  starting = '';
  startingPreset: 'shorts' | 'mv' = 'shorts';
  readonly #desk: Desk;
  /** The preset request whose cards are brought into view as soon as they are there. */
  #laying = '';
  constructor(desk: Desk) { this.#desk = desk; }

  get #boards() { return this.#desk.boards; }
  get #view() { return this.#desk.view; }
  /** The AI chosen in the box, or else the one that did this board's last request. */
  get #who(): Who { return this.#desk.ai.who() || this.#boards.lastWho(); }

  open(cardIds: string[], at: Point | null = null, preset = '') {
    const desk = this.#desk, way = PRESETS[preset];
    this.box = { cardIds: this.#view.cards(cardIds).map(card => card.id), at, text: '', preset, options: { seconds: way?.seconds || 60, ratio: way?.ratio || '16:9' } };
    desk.menu = null; desk.boardsOpen = false; desk.paint();
    void desk.ai.load().then(() => desk.paint());
  }
  close() { this.box = null; }
  reset() { this.box = null; this.starting = ''; this.#laying = ''; }
  /** The requests this box is about: those of its cards, or (with none) those asked of the whole board. */
  turns() {
    const box = this.box, { items, running } = this.#boards.asks;
    if (!box) return [];
    const mine = new Set(box.cardIds), about = (item: Ask) => mine.size ? [...item.cardIds, ...item.added || [], ...item.made || []].some(id => mine.has(id)) : !item.cardIds.length;
    return [...items.filter(about).slice(-4), ...running.filter(about)];
  }
  asksRead() {
    if (!this.#laying || this.#boards.asks.running.some(item => item.id === this.#laying && ['thinking', 'checking'].includes(item.status))) return;
    this.#laying = '';
    const show = () => { this.#desk.toFit = {}; this.#desk.paint(); };
    if (this.#boards.unsettled) show(); else void this.#boards.reread().catch(() => {}).then(show);
  }
  async send(words = this.box?.text || '', { use, symptoms, chosen }: SendOptions = {}) {
    await this.#desk.ai.load();
    const box = this.box, text = words.trim(), who = this.#desk.ai.who();
    if (!box || !text || !who) return;
    const typed = words === box.text, group = box.group, cardIds = this.#view.cards(box.cardIds).map(card => card.id);
    const ask = await this.#boards.ask({
      text, cardIds, ...who, ...(use ? { use } : {}), ...(symptoms?.length ? { symptoms } : {}), ...(chosen ? { chosen: true } : {}),
      ...(box.at && !cardIds.length ? { at: { x: Math.round(box.at[0]), y: Math.round(box.at[1]) } } : {}),
      ...(box.preset && typed ? { preset: box.preset, options: box.options } : {}), ...(group ? this.#aboutGroup(group) : {}),
    });
    // The preset goes with the first request; the box then goes on as an ordinary one.
    if (typed) { if (box.preset) { box.preset = ''; this.#laying = ask.id; } if (box.text === words) box.text = ''; }
    this.#desk.paint();
  }
  /** Said somewhere other than in the box: it opens there and the words go at once. */
  async askNow(words: string, at: Point | null) { this.open([], at); await this.send(words); }
  async #askAbout(card: Card, words: string, options?: SendOptions) { this.open([card.id]); await this.send(words, options); }
  #aboutGroup(group: Group) { return { group: group.id, ...(group.virtual ? { nodeIds: group.nodeIds, groupName: this.#desk.groupName(group) } : {}) }; }
  /** Something asked from elsewhere on the screen: of these cards, or of the whole board. */
  async ask(text: string, cardIds: string[] = []) { await this.#desk.ai.load(); await this.#tell(text, this.#who, { cardIds }); }
  /** A short asked for, or a music video: the AI writes its stories or its songs, and the screen shows them. */
  async startShort(text: string, preset: 'shorts' | 'mv', options: object) {
    this.starting = text; this.startingPreset = preset; this.#desk.paint();
    try { await this.#desk.ai.load(); await this.#tell(text, this.#desk.ai.who() || { provider: 'claude' }, { preset, options }); } finally { this.starting = ''; this.#desk.paint(); }
  }
  async #tell(text: string, who: Who = this.#who, more: object = {}) { await this.#boards.ask({ text, cardIds: [], ...who, ...more }); }

  // --- where the work stands ------------------------------------------------
  paused(): Rest | null {
    const { asks, board } = this.#boards;
    if (!board || asks.running.length || board.state?.active || board.state?.queued?.length) return null;
    const now = this.#view.currentStep(), item = [...asks.items].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    if (!now || !item || !['done', 'stopped', 'failed'].includes(item.status)) return null;
    const waits = ['direction', 'pictures'].includes(now.key) && now.group && !(now.group.approved && !now.group.approved.changed);
    return { item, kind: waits ? 'approve' : now.key === 'voices' ? 'voice' : item.stuck?.length || ASKED.test((item.say || '').trim()) ? 'ask' : 'go' };
  }
  /** The looks a place is offered in ("… · 안 A / B"): while more than one stands made and not set aside, the person has not chosen. */
  looks() {
    const { board, asks } = this.#boards, view = this.#view;
    if (board?.preset?.id !== 'shorts' || asks.running.length) return [];
    const rows = board.nodes.filter(card => card.kind === 'image' && /·\s*(?:안|look)\s*[A-Z]\s*$/i.test(card.title) && !this.#desk.isAside(card) && view.made(card) && view.live(card));
    return rows.length > 1 ? rows : [];
  }
  stuck() { return this.#view.stuck(this.#boards.asks.items, this.#boards.asks.running); }

  #by({ provider, model, reasoning }: Ask): Who { return { provider: provider || 'claude', ...(model ? { model } : {}), ...(reasoning ? { reasoning } : {}) }; }
  async goOn(item: Ask) { await this.#tell(tr(this.paused()?.kind === 'ask' ? 'continueAskChoose' : 'continueAsk'), this.#by(item)); }
  async answer(item: Ask, text: string) { await this.#tell(text, this.#by(item)); }
  async chooseLook(card: Card) { this.#desk.large = ''; await this.#tell(tr('lookChooseAsk', { t: card.title }), this.#boards.lastWho()); }
  async tryAnother(card: Card, how: string) { await this.#askAbout(card, tr('stuckAnotherAsk', { t: card.title || '?', how }), { chosen: true }); }
  async redoCard(card: Card) { await this.#askAbout(card, tr('stuckRedoAsk', { t: card.title || '?' })); }

  // --- the stages -----------------------------------------------------------
  async approve(group: Group) {
    this.#desk.stage = ''; this.#desk.large = '';
    await this.#boards.approve(group, true);
    await this.#tell(tr('approveAsk', { name: this.#desk.groupName(group) }));
  }
  /** The stage waits again; nothing made is touched. */
  async unapprove(group: Group) { this.#desk.stage = ''; await this.#boards.approve(group, false); }
  revise(group: Group) { this.#desk.stage = ''; this.open(group.nodeIds); this.box!.group = group; this.#desk.paint(); }
  /** Making the whole group again asks for a second press. */
  async redo(group: Group) {
    this.#desk.stage = '';
    if (this.#desk.arm('redo:' + group.id)) await this.#tell(tr('redoAsk', { name: this.#desk.groupName(group) }), this.#who, this.#aboutGroup(group));
  }
  /** A voice candidate chosen: the character keeps that voice, and a preset's work goes on. */
  async keepVoice(card: Card, who = this.#view.voiceCandidate(card)) {
    const desk = this.#desk;
    if (!who?.characterId || this.voicePicking) return;
    this.voicePicking = card.id; desk.paint();
    const line = (/["“”'‘’]([^"“”'‘’]{2,200})["“”'‘’]/.exec(card.prompt || '') || [])[1] || '';
    try { await this.#boards.keepVoice(who.characterId, card.id, line); this.voiceKept[who.characterId] = card.id; } finally { this.voicePicking = ''; desk.paint(); }
    if (['drama', 'shorts'].includes(this.#boards.board?.preset?.id || '')) await this.#tell(tr('voiceChosenAsk', { name: this.#view.titleOf(who), card: this.#view.titleOf(card) }));
  }
  /** What is wrong with a card, picked from a list. On a joined video, the cut that plays where it was stopped is the one to fix. */
  async fix(card: Card, symptoms: string[], time?: number) {
    let target = card, where = '';
    if (card.mode === 'join' && !Number.isFinite(card.at) && time !== undefined) {
      const song = this.#view.inputs(card).find(row => this.#desk.songOf(row)), cuts = song ? this.#view.cutsOf(song) : [];
      if (cuts.length) { target = cuts.filter(cut => cut.at! <= cuts[0].at! + time + .05).at(-1) || cuts[0]; where = ' ' + tr('fixWhere', { at: clock(time), cut: this.#view.titleOf(target) }); }
    }
    await this.#askAbout(target, tr('fixAsk', { list: symptoms.map(key => tr('fix_' + key)).join(', ') }) + where, { symptoms });
  }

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
  async use(assetId: string) { await this.send(tr('aiUseText'), { use: [assetId] }); }
}
