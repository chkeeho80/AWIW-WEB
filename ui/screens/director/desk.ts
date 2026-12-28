// The desk: the open board, what is picked, what is open beside it, and everything a person can do to the cards.
// The pieces of the screen draw it and call it; what is saved and asked of the server goes through ui/data/director-board.ts.
import { DirectorAi } from '../../data/director-ai.ts';
import { DirectorBoards, shownBy, takesFile } from '../../data/director-board.ts';
import { isAbort } from '../../data/live.ts';
import type { Card, Group, Kind, Role, Settings, Shown, Size, Take, View, Wire } from '../../data/director-types.ts';
import type { Recall, SavedFile } from '../../data/director-board.ts';
import { changeRole, REDRAWER, videoSize, wireRole } from '../../../shared/canvas-direct.js';
import { FarPictures } from './far-pictures.ts';
import { DIRECT_KINDS, plannedSize, say, startingCard, valuesOf } from './direct.ts';
import type { DirectKind } from './direct.ts';
import { isSong } from '../../../shared/canvas-short.js';
import { CANVAS_RECIPE_SETS, canvasRecipe } from '../../../shared/canvas-recipes.js';
import { BoardView, WIDTH } from './rules.ts';
import type { Drawing } from './wires.ts';
import { SongDeck } from './song-deck.ts';
import { Strands } from './strands.ts';
import { Surface } from './surface.ts';
import type { Point } from './surface.ts';
import { Talk, TALK_WIDTH } from './talk.ts';
import { said, tr } from './words.ts';

type Side = 'in' | 'out';
/** The card (and which side of it) something new is wired to. */
export type From = { id: string; side: Side };
type AddMenu = { screen: Point; at: Point | null; from: From | null };
type Picking = { what: 'library' | 'character'; from: From | null; at: Point | null };
type AddOptions = { from?: From | null; file?: SavedFile | null; props?: Partial<Card>; keep?: boolean; make?: DirectKind };
type Toast = (text: string, options?: { kind?: 'error' }) => void;
type RecallHooks = {
  board: () => unknown; selected: () => Card | null; checkpoint: () => void; touch: () => void; paint: () => void;
  request: (path: string, body?: unknown, headers?: Record<string, string>) => Promise<unknown>;
};
export type DeskOptions = { toast: Toast; storage?: Storage | null; fetcher?: typeof fetch; pollMs?: number; iconPath?: (name: string) => string; recallFor?: (hooks: RecallHooks) => Recall;
  /** Opens Create › Character with a new character beginning on this face. */
  growPerson?: (face: { assetId: string; name: string }) => Promise<unknown> };

type Recipe = { kind: Kind; prompt: string; label: { en: string; ko: string }; ratio?: string };
const uid = () => crypto.randomUUID();
const fileName = (file: SavedFile) => (file.name || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 80);

export class Desk {
  readonly boards: DirectorBoards;
  readonly ai: DirectorAi;
  readonly talk: Talk;
  readonly songs: SongDeck;
  readonly surface: Surface;
  readonly strands = new Strands();
  /** The small pictures of the canvases seen from far away. */
  readonly pictures = new FarPictures();
  readonly toast: Toast;
  readonly storage: Storage | null;
  picked = new Set<string>();
  wire = '';
  menu: AddMenu | null = null;
  /** The other canvases are in sight around this one; `arriving`: one of them is being gone into, and stands under them already. */
  boardsOpen = false;
  arriving = false;
  picking: Picking | null = null;
  /** The card that is opened over the board. */
  opened = '';
  /** The frames of a short's plan are on the way to their cards. */
  laying = false;
  /** A video on a song is seen as its cards for now, not on the song. */
  asCards = false;
  /** What happens with the one file being brought in, once its card is there. */
  #wanted: { kind: Kind; then: (card: Card) => void } | null = null;
  /** The joining card whose film plays over the cards of its cuts. */
  playing = '';
  /** Wires an AI has laid that its hand has not drawn yet, and the one it is drawing (ai-hand.ts). */
  readonly unjoined = new Set<string>();
  pulling: Drawing | null = null;
  /** A press is moving cards, the board or a wire: what floats waits. */
  dragging = false;
  /** What to bring into view once the cards have been measured. */
  toFit: { ids?: string[] } | null = null;
  /** Where files chosen from the computer land, while they are being chosen. */
  uploadTo: { at: Point; from: From | null } | null = null;
  readonly #followers = new Set<() => void>();
  readonly #movers = new Set<() => void>();
  #view: BoardView | null = null;
  #opening = false;

  readonly options: DeskOptions;

  constructor(options: DeskOptions) {
    const { toast, storage = globalThis.localStorage, fetcher, pollMs, recallFor } = this.options = options;
    this.toast = toast; this.storage = storage;
    this.surface = new Surface(() => this.standing, () => this.shift());
    this.ai = new DirectorAi(storage, fetcher);
    this.boards = new DirectorBoards({
      storage, fetcher, pollMs, fallback: () => tr('error'), report: this.report, handsOn: () => this.dragging,
      elsewhere: () => toast(tr('changedElsewhere')), changed: (what, reread) => this.#boardChanged(what === 'board' && !reread),
    });
    this.talk = new Talk(this); this.songs = new SongDeck(this);
    this.boards.recall = recallFor?.({
      board: () => this.boards.board, selected: () => this.dragging ? null : this.only, checkpoint: () => this.boards.checkpoint(),
      touch: () => this.boards.touch(), paint: () => this.paint(), request: (path, body, headers) => this.boards.request(path, body, headers),
    }) || null;
  }

  // --- telling the screen --------------------------------------------------
  /** Hears every change of what is shown; the returned function stops it. */
  follow(heard: () => void) { this.#followers.add(heard); return () => void this.#followers.delete(heard); }
  /** Hears only that the board or its cards moved. */
  followMoves(heard: () => void) { this.#movers.add(heard); return () => void this.#movers.delete(heard); }
  paint() { this.#view = null; for (const heard of this.#followers) heard(); this.shift(); }
  shift() { for (const heard of this.#movers) heard(); }
  report = (error: unknown) => { if (!isAbort(error)) this.toast((error as Error)?.message || tr('error'), { kind: 'error' }); };
  /** Starts something and says when it did not work. */
  go(work: Promise<unknown>) { void work.catch(this.report); }

  // --- the board and its cards ---------------------------------------------
  get board() { return this.boards.board; }
  get view(): BoardView { return this.#view ||= new BoardView(this.board!, kind => tr(kind)); }
  /** The one picked card, when just one is. */
  get only() { return this.picked.size === 1 ? this.view.card([...this.picked][0]) || null : null; }
  get pickedCards() { return this.view.cards(this.picked); }
  media(card: Card): Shown | null { return shownBy(this.board!, card); }
  groupName(group: Group) { return group.name || tr('group'); }
  /** Height over width: what it shows, or what it is to be. */
  shape(card: Card) { const [w, h] = card.size || this.media(card)?.size || plannedSize(this, card) || [16, 9]; return h / w; }
  /** A folded group's cards do not stand on the board. */
  tucked(card: Card) { return this.board!.groups.some(group => group.folded && group.nodeIds.includes(card.id)); }
  get standing() { return this.board ? this.board.nodes.filter(card => !this.tucked(card)) : []; }

  #boardChanged(fresh: boolean) {
    if (this.board) {
      if (fresh) {
        this.picked = new Set(); this.wire = ''; this.menu = null; this.opened = ''; this.laying = this.asCards = false; this.playing = ''; this.#wanted = null;
        this.surface.heights.clear(); this.talk.reset(); this.toFit = {};
      }
      const known = new Set(this.board.nodes.map(card => card.id));
      this.picked = new Set([...this.picked].filter(id => known.has(id)));
      this.songs.keep(known);
    }
    this.paint();
  }
  /** A short is being planned here: its cuts stand where the cards will, or are still being written. */
  get planning() { const { board } = this; return Boolean(board && (this.laying || (board.short ? isSong(board.short) ? !this.asCards : !board.short.laid : this.talk.starting || this.boards.asks.running.some(item => ['shorts', 'mv'].includes(item.preset || ''))))); }
  /** The plan becomes cards: its frames go to where they stand (short.ts), and the canvas is there. */
  async layShort() {
    if (this.laying) return; this.laying = true;
    try { await this.boards.short({ do: 'lay' }); this.toFit = {}; } catch (error) { this.laying = false; throw error; } finally { this.paint(); }
  }
  async start(link: URLSearchParams) {
    this.boards.start();
    void this.boards.checkBuild();
    const card = link.get('card') || '', to = link.get('to') || '';
    const opened = await this.boards.load({ board: link.get('board') || '', card }, number => tr('boardName', { number }));
    if (opened === 'gone') this.toast(tr('referenceGone'), { kind: 'error' });
    if (opened === 'linked' && !this.show(card, to)) this.toast(tr('referenceGone'));
  }
  stop() {
    this.songs.stop(); this.boards.stop();
    this.menu = this.picking = null; this.boardsOpen = this.arriving = this.dragging = false; this.talk.close();
  }
  /** Brings a card (and the one it goes into) into view on the canvas, picked. */
  show(id: string, to = '') {
    const card = this.board && this.view.card(id);
    if (card) this.opened = '';
    if (!card || to && !this.view.outputs(card).some(row => row.id === to)) return false;
    this.picked = new Set(to ? [id, to] : [id]); this.toFit = { ids: [...this.picked] }; this.paint();
    return true;
  }

  /** All the cards (or these) in sight, beside the talk box when it is open at a spot. */
  fit(ids?: string[]) { this.surface.fit(ids, this.#aside); }
  get astray() { return this.surface.astray(this.#aside); }
  get #aside() { const { box } = this.talk; return box?.at && !box.cardIds.length ? Math.min(this.surface.width / 2, TALK_WIDTH + 40) : 0; }

  // --- picking -------------------------------------------------------------
  pick(ids: Iterable<string>) { this.picked = new Set(ids); this.wire = ''; this.paint(); }
  pickWire(id: string) { this.picked = new Set(); this.wire = id; this.paint(); }
  togglePick(id: string) { if (!this.picked.delete(id)) this.picked.add(id); this.wire = ''; this.paint(); }
  /** Puts away what is open over the board. */
  clear() { this.menu = null; this.picking = null; this.talk.close(); this.pick([]); }

  // --- changing the layout -------------------------------------------------
  /** One step the person can take back, then saved and drawn. */
  edit(change: () => void) { this.boards.checkpoint(); change(); this.boards.touch(); this.paint(); }
  /** Changes something on a card that is still being typed or chosen: saved, not a step of its own. */
  set(card: Card, values: Partial<Card>) {
    for (const [key, value] of Object.entries(values)) if (value === undefined || value === '' && key !== 'text' && key !== 'title') delete (card as Record<string, unknown>)[key]; else (card as Record<string, unknown>)[key] = value;
    this.boards.touch(); this.paint();
  }
  undo() { if (this.boards.undo()) { this.picked = new Set([...this.picked].filter(id => this.board!.nodes.some(card => card.id === id))); this.wire = ''; this.paint(); } }
  #full(more = 1) {
    const limit = this.board?.limits?.cards;
    if (!limit || this.board!.nodes.length + more <= limit) return false;
    this.toast(tr('canvasFull', { limit: limit.toLocaleString() }), { kind: 'error' });
    return true;
  }
  add(kind: Kind, at: Point, { from = null, file = null, props, keep = false, make }: AddOptions = {}) {
    if (this.#full()) return null;
    if (!keep) this.boards.checkpoint();
    const board = this.board!, source = from ? this.view.card(from.id) : undefined;
    const card: Card = { id: uid(), kind, title: file ? fileName(file) : '', x: Math.round(at[0]), y: Math.round(at[1]), w: WIDTH[kind] };
    Object.assign(card, file ? { fileId: file.fileId, size: file.size } : props ? {} : startingCard(make || kind as DirectKind));
    Object.assign(card, props);
    // (A sound brought in is taken for a song until its card says what it is.)
    if (kind === 'audio') card.mode ||= 'music';
    // (It stands clear of what is there, as large as it will be.)
    if (!keep) [card.x, card.y] = this.surface.freeSpot(card.x, card.y, card.w, Math.round(card.w * this.shape(card)) + 26);
    board.nodes.push(card);
    if (!from && !file && !props && !keep) this.boards.recall?.fresh(card);
    this.#view = null;
    if (from && source) { const [a, b] = from.side === 'out' ? [source.id, card.id] : [card.id, source.id]; if (this.view.canWire(a, b)) this.#wire(a, b); }
    this.menu = null; this.boards.touch(); if (!file && !props) this.opened = card.id;
    this.pick([card.id]);
    if (this.#wanted && (file || props?.assetId)) { const { kind: one, then } = this.#wanted; this.#wanted = null; if (one === kind) this.go(Promise.resolve().then(() => then(card))); }
    return card;
  }
  /** Where a card made from another lands: to its right (or left when it feeds it), in the first empty place. */
  beside(card: Card, side: Side, kind: Kind): Point {
    const box = this.surface.boxOf(card), w = WIDTH[kind];
    return this.surface.freeSpot(side === 'out' ? box.x + box.w + 120 : box.x - w - 120, box.y, w, kind === 'text' ? 160 : w * .6 + 26);
  }
  /** Where the add window puts something: the spot it was opened at, beside the card it was opened from, or the middle. */
  placeFor(kind: Kind, menu: Pick<AddMenu, 'at' | 'from'> | null = this.menu): Point {
    const source = menu?.from ? this.view.card(menu.from.id) : undefined;
    return menu?.at || (source ? this.beside(source, menu!.from!.side, kind) : this.surface.freeSpot(...this.surface.centre(), WIDTH[kind], WIDTH[kind] * .6 + 26));
  }
  addHere(kind: Kind, props?: Partial<Card>) { return this.add(kind, this.placeFor(kind), { from: this.menu?.from, props }); }
  addNext(card: Card, kind: Kind) { return this.add(kind, this.beside(card, 'out', kind), { from: { id: card.id, side: 'out' } }); }
  /** A card to make something on: where the add window was opened, or beside the card it goes with. */
  addDirect(make: DirectKind, by?: { card: Card; side: Side }) { const { kind } = DIRECT_KINDS[make]; return this.add(kind, by ? this.beside(by.card, by.side, kind) : this.placeFor(kind), { from: by ? { id: by.card.id, side: by.side } : this.menu?.from, make }); }
  openMenu(screen: Point, at: Point | null, from: From | null = null) { this.menu = { screen, at, from }; this.paint(); }
  /** A card from a recipe: its shape and words filled in. */
  addRecipe(id: string) {
    const recipe = canvasRecipe(id) as Recipe, card = this.addHere(recipe.kind, { title: said(recipe.label), ...startingCard(recipe.kind as DirectKind, recipe) });
    if (card) this.open(card.id);
  }
  /** The recipes' one set: the person, what they wear, and the video of them. */
  addRecipeSet(id: string) {
    const set = CANVAS_RECIPE_SETS.find(row => row.id === id);
    if (!set || this.#full(3)) return;
    const { label, video } = set, [x, y] = this.menu?.at || this.surface.centre(), step = WIDTH.image + 120, outfit = canvasRecipe('outfit') as Recipe; this.boards.checkpoint();
    const put = (kind: DirectKind, at: Point, by: Parameters<typeof startingCard>[1] = {}, title = '') => this.add(DIRECT_KINDS[kind].kind, this.surface.freeSpot(...at, WIDTH.image, 420), { keep: true, props: { title, ...startingCard(kind, by) } })!;
    const person = put('person', [x, y]), clothes = put('image', [x, y + 480], outfit, said(outfit.label)), film = put('video', [x + step, y + 120], { prompt: video.prompt });
    this.#wire(person.id, film.id); this.#wire(clothes.id, film.id); this.board!.wires.at(-1)!.role = 'ref'; film.title = said(label); this.boards.touch(); this.open(person.id);
  }
  wireUp(from: string[], to: string) {
    if (from.some(id => !this.view.canWire(id, to))) { this.toast(tr('cannotWire'), { kind: 'error' }); return this.paint(); }
    this.edit(() => from.forEach(id => this.#wire(id, to)));
  }
  #wire(from: string, to: string) {
    const wire: Wire = { id: uid(), from, to }, { nodes, wires } = this.board!, card = (id: string) => nodes.find(row => row.id === id)!;
    wire.role = wireRole(wire, card(from), card(to), wires) as Role;
    wires.push(wire);
  }
  // --- an opened card ------------------------------------------------------
  open(id: string) { if (id && this.view.card(id)?.kind === 'text') return this.pick([id]); this.opened = id; if (id) this.picked = new Set([id]); this.paint(); }
  /** The person puts something in a card. (The companion hears it, and may offer what they usually choose: `strip` in open-side.ts.) */
  setValues(card: Card, values: Partial<Settings>) { this.boards.recall?.chosen(card, values); this.set(card, { settings: { ...card.settings, ...values } }); }
  /** What something is for is changed; where only one can be that, the two change places. */
  setRole(wire: Wire, role: Role) { const { wires, nodes } = this.board!; this.edit(() => changeRole(wires, wire, role, (id: string) => nodes.find(row => row.id === id)!)); }
  /** What a sound brought in is: what it goes into takes it as that, and what cannot lets go of it. */
  setSoundKind(card: Card, mode: string) {
    const board = this.board!; this.edit(() => { card.mode = mode; for (const wire of board.wires.filter(row => row.from === card.id)) { const role = wireRole({ id: wire.id }, card, board.nodes.find(row => row.id === wire.to)!, board.wires) as Role | null; if (role) wire.role = role; else board.wires = board.wires.filter(row => row !== wire); } });
  }
  async makeByHand(card: Card, extra: Record<string, unknown> = {}) { if (!this.view.working(card)) await this.boards.make(card.id, extra); }
  /** A new video that goes on from this moment of a video. Come closer to a part of it, a picture card between them draws that part sharp first. */
  goOn(card: Card, view: View, shape: number) {
    if (this.#full(view.box ? 2 : 1)) return;
    if (!view.box) { const next = this.#shaped('video', card, shape, view); this.open(next.id); return; }
    const picture = this.#closer(card, view, shape), next = this.#shaped('video', picture, shape, null, { keep: true }); this.open(next.id); return this.makeByHand(picture);
  }
  /** A part of a moment as a picture of its own, drawn sharp. */
  takePart(card: Card, view: View, shape: number) { if (this.#full()) return; const picture = this.#closer(card, view, shape); this.open(picture.id); return this.makeByHand(picture); }
  #closer(card: Card, view: View, shape: number) { return this.#shaped('image', card, shape, view, { prompt: say('closerWords'), values: { editEngine: REDRAWER }, props: { title: say('closerTitle'), care: [] } }); }
  /** A card made from another, of this shape from the start, clear of what is there. */
  #shaped(kind: 'image' | 'video', from: Card, shape: number, view: View | null, { prompt, values, props, keep }: { prompt?: string; values?: Settings; props?: Partial<Card>; keep?: boolean } = {}) {
    const [width, height] = videoSize([shape, 1], 1344), start = startingCard(kind, { prompt }), w = WIDTH[kind], spot = this.surface.freeSpot(...this.beside(from, 'out', kind), w, Math.round(w * height / width) + 26);
    const made = this.add(kind, spot, { from: { id: from.id, side: 'out' }, props: { ...start, ...props, settings: { ...start.settings, ...values, width, height } as Settings }, keep })!;
    if (view && (view.at !== undefined || view.box)) { this.board!.wires.find(wire => wire.from === from.id && wire.to === made.id)!.view = view; this.boards.touch(); }
    return made;
  }
  /** One of its takes put on a card of its own, wired to the same things. */
  async takeOut(card: Card, take: Take) {
    const board = this.board!, id = uid(), [x, y] = this.surface.freeSpot(card.x, card.y + this.surface.boxOf(card).h + 60, card.w, this.surface.boxOf(card).h), wires = board.wires.filter(wire => wire.to === card.id);
    this.edit(() => { board.nodes.push({ ...structuredClone(card), ...valuesOf(take), id, x, y }); for (const wire of wires) board.wires.push({ ...wire, id: uid(), to: id }); this.boards.copyResult(card.id, id); });
    await this.boards.take(id, take.id);
  }
  unwire(from: string, to: string) { this.edit(() => { this.board!.wires = this.board!.wires.filter(wire => !(wire.from === from && wire.to === to)); }); }
  #leaveGroups(gone: Set<string>) { this.board!.groups = this.board!.groups.map(group => ({ ...group, nodeIds: group.nodeIds.filter(id => !gone.has(id)) })).filter(group => group.nodeIds.length); }
  remove() {
    const board = this.board!, gone = this.picked, wire = this.wire;
    if (wire) { this.wire = ''; return this.edit(() => { board.wires = board.wires.filter(row => row.id !== wire); }); }
    if (!gone.size) return;
    this.picked = new Set();
    this.edit(() => this.drop(gone));
  }
  /** Cards go, and with them their wires and their places in groups. (Only inside `edit`.) */
  drop(gone: Set<string>) { const board = this.board!; board.nodes = board.nodes.filter(card => !gone.has(card.id)); board.wires = board.wires.filter(row => !gone.has(row.from) && !gone.has(row.to)); this.#leaveGroups(gone); }
  duplicate() {
    const cards = this.pickedCards, board = this.board!;
    if (!cards.length || this.#full(cards.length)) return;
    const boxes = cards.map(card => this.surface.boxOf(card)), shift = Math.max(...boxes.map(box => box.y + box.h)) - Math.min(...boxes.map(box => box.y)) + 60, ids = new Map(cards.map(card => [card.id, uid()]));
    this.picked = new Set(ids.values());
    this.edit(() => {
      for (const card of cards) { const id = ids.get(card.id)!; board.nodes.push({ ...structuredClone(card), id, y: card.y + shift }); this.boards.copyResult(card.id, id); }
      for (const wire of [...board.wires]) { const to = ids.get(wire.to); if (to) board.wires.push({ ...wire, id: uid(), from: ids.get(wire.from) || wire.from, to }); }
    });
  }
  group() {
    const nodeIds = this.pickedCards.map(card => card.id);
    if (nodeIds.length > 1) this.edit(() => { this.#leaveGroups(new Set(nodeIds)); this.board!.groups.push({ id: uid(), name: '', nodeIds }); });
  }
  ungroup(id: string) { this.edit(() => { this.board!.groups = this.board!.groups.filter(group => group.id !== id); }); }
  fold(group: Group) { this.edit(() => { if (group.folded) delete group.folded; else group.folded = true; }); }
  // --- files and the library -----------------------------------------------
  async addFiles(files: Iterable<File>, at: Point, from: From | null = null) {
    let [x, y] = at;
    for (const file of [...files].slice(0, 12)) {
      if (!takesFile(file)) { this.toast(tr('fileKind'), { kind: 'error' }); continue; }
      try {
        const saved = await this.boards.addFile(file), card = this.add(saved.mime.startsWith('video/') ? 'video' : saved.mime.startsWith('audio/') ? 'audio' : 'image', [x, y], { from, file: saved });
        if (!card) break;
        x += card.w + 40;
      } catch (error) { this.report(error); }
    }
  }
  /** Brings one sound or video for the plan that is open: from the library, or from the computer. */
  bringOne(kind: Kind, then: (card: Card) => void, files = false) { this.#wanted = { kind, then }; if (files) this.chooseFiles([0, 0]); else this.pickFrom('library'); }
  /** Nothing was brought after all. */
  forget() { this.#wanted = null; }
  /** The song a music video is cut to, one the person brought. */
  async takeSong(card: Card, more: { text?: string; ratio?: string } = {}) { card.mode = 'music'; this.boards.touch(); await this.ai.load(); await this.boards.short({ do: 'song', nodeId: card.id, ...(this.ai.who() || { provider: 'claude' }), ...more }); }
  /** Asks the person for files; the screen opens the window for them. */
  chooseFiles(at: Point, from: From | null = null) { this.uploadTo = { at, from }; this.menu = null; this.paint(); }
  pickFrom(what: Picking['what']) { this.picking = { what, from: this.menu?.from || null, at: this.menu?.at || null }; this.menu = null; this.paint(); }
  /** Something chosen in the library or among the characters: put down as a card holding it. */
  async bring(kind: Kind, props: Partial<Card>, file?: { boardId: string; fileId: string }) {
    const picking = this.picking;
    if (!picking) return;
    this.picking = null; this.paint();
    const saved = file && await this.boards.copyFile(file.boardId, file.fileId);
    this.add(kind, this.placeFor(kind, picking), { from: picking.from, file: saved, props: saved && !props.title ? { ...props, title: fileName(saved) } : props });
  }
  /** What a card really measures is known once it has loaded; the card then takes its shape. */
  sized(card: Card, size: Size) {
    if (!size[0] || !size[1] || card.size?.[0] === size[0] && card.size[1] === size[1]) return;
    card.size = size;
    if (!this.boards.linked) this.boards.touch();
    this.paint();
  }

  // --- making --------------------------------------------------------------
  /** Several picked videos become one: a joining card to their right, in reading order (rows from the top, each from the left). */
  join() {
    const rows: Card[][] = [];
    for (const card of this.pickedCards.filter(row => row.kind === 'video' && this.media(row)).sort((a, b) => a.y - b.y)) { const line = rows.find(row => Math.abs(row[0].y - card.y) < 120); if (line) line.push(card); else rows.push([card]); }
    const order = rows.flatMap(line => line.sort((a, b) => a.x - b.x));
    if (order.length < 2) return;
    const last = order.reduce((far, card) => card.x + card.w > far.x + far.w ? card : far), made = this.add('video', this.beside(last, 'out', 'video'), { props: { ...startingCard('join'), title: tr('joinTitle') } });
    if (!made) return;
    for (const card of order) this.#wire(card.id, made.id);
    this.boards.touch(); this.open(made.id);
  }
  async keepInLibrary(card: Card, on: boolean) { const done = await this.boards.keepInLibrary(card.id, on); this.toast(tr(!on ? 'unkeptToast' : done.already ? 'keptAlready' : 'keptToast')); }
  async openInLibrary(card: Card) {
    const { assetId, kind } = await this.boards.assetOf(card.id);
    if (!assetId) return this.toast(tr('assetNotListed'));
    location.hash = `#assets/${kind === 'image' ? 'images' : kind === 'video' ? 'videos' : 'music'}?asset=${encodeURIComponent(assetId)}`;
  }

  /** The person's face goes on to Create › Character, to be made a character of the app. */
  async growPerson(card: Card) {
    const { assetId } = await this.boards.assetOf(card.id); if (!assetId) return this.toast(tr('assetNotListed'));
    await this.options.growPerson?.({ assetId, name: card.title });
  }

  // --- the boards ----------------------------------------------------------
  /** Has the other canvases, and the pictures of this one as they are seen from there, ready. */
  async seeBoards() { await this.boards.readFar(); await this.pictures.hold(this.boards.far!.items.find(row => row.id === this.board?.id)); }
  /** Steps back until the other canvases are in sight (boards.ts). */
  async openBoards() {
    if (this.boardsOpen || this.#opening || !this.boards.open) return;
    this.#opening = true;
    try { await this.seeBoards(); } finally { this.#opening = false; }
    if (!this.boards.open) return;
    this.menu = this.picking = null; this.opened = this.playing = ''; this.picked = new Set(); this.wire = ''; this.boardsOpen = true; this.arriving = false; this.paint();
  }
  closeBoards() { this.boardsOpen = this.arriving = false; this.paint(); }
  async newBoard() {
    // (An empty film is a new one already.)
    if (this.board && !this.board.nodes.length && !this.board.short) return this.toast(tr('newBoardHere'));
    if (!this.boards.environments.length) throw new Error(tr('noEnvironment'));
    await this.boards.create(number => tr('boardName', { number }));
  }
  /** Into the trash; when it is the open one, the one changed last of the others is opened first, or a new one. */
  async putAway(id: string) {
    const { boards } = this, next = boards.boards.filter(row => row.id !== id).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))[0];
    if (id === this.board?.id) await (next ? boards.openBoard(next.id) : boards.create(number => tr('boardName', { number })));
    await boards.putAway(id);
  }
}
