// The desk: the open board, what is picked, what is open beside it, and everything a person can do to the cards.
// The pieces of the screen draw it and call it; what is saved and asked of the server goes through ui/data/director-board.ts.
import { DirectorAi } from '../../data/director-ai.ts';
import { angleUrl, assetUrl, DirectorBoards, fileUrl, opaque, shownBy, takesFile } from '../../data/director-board.ts';
import { isAbort } from '../../data/live.ts';
import type { Card, Group, Kind, Role, Settings, Shown, Size, Take, Wire } from '../../data/director-types.ts';
import type { Recall, SavedFile } from '../../data/director-board.ts';
import { changeRole, wireRole } from '../../../shared/canvas-direct.js';
import { DIRECT_KINDS, plannedSize, startingCard, valuesOf } from './direct.ts';
import type { DirectKind } from './direct.ts';
import { isSong } from '../../../shared/canvas-short.js';
import { CANVAS_RECIPE_SETS, canvasRecipe } from '../../../shared/canvas-recipes.js';
import { BoardView, nearestRatio, RATIOS, WIDTH } from './rules.ts';
import { FilmClock } from './sound-rules.ts';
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
/** What is seen large and close: the faces to choose from, reference views, the turned faces, or earlier takes of one card. */
export type Look = { what: 'faces' | 'views' | 'angles' | 'takes'; card: string; at: string };
type Picking = { what: 'library' | 'character'; from: From | null; at: Point | null };
type Peek = { shown: Shown; label: string; ratio: number; near: DOMRect };
type AddOptions = { from?: From | null; file?: SavedFile | null; props?: Partial<Card>; keep?: boolean; make?: DirectKind };
type Toast = (text: string, options?: { kind?: 'error' }) => void;
type RecallHooks = {
  board: () => unknown; selected: () => Card | null; checkpoint: () => void; touch: () => void; paint: () => void;
  request: (path: string, body?: unknown, headers?: Record<string, string>) => Promise<unknown>;
};
export type DeskOptions = { toast: Toast; storage?: Storage | null; fetcher?: typeof fetch; pollMs?: number; iconPath?: (name: string) => string; recallFor?: (hooks: RecallHooks) => Recall;
  /** Opens Create › Character with a new character beginning on this face. */
  growPerson?: (face: { assetId: string; name: string }) => Promise<unknown> };

type Recipe = { kind: Kind; prompt: string; label: { en: string; ko: string }; ratio?: string; recipeId?: string };
const recipeProps = ({ label, prompt, ratio, recipeId }: Recipe): Partial<Card> => ({ title: said(label), prompt, ...(ratio ? { ratio } : {}), ...(recipeId ? { recipeId } : {}) });
const uid = () => crypto.randomUUID();
const TAKES_KEY = 'awiw.director.canvas.takes.';
const ASIDE = /^\s*\((?:보류|set aside)\)\s*/i;
const nameOf = (file: SavedFile) => (file.name || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 80);

export class Desk {
  readonly boards: DirectorBoards;
  readonly ai: DirectorAi;
  readonly talk: Talk;
  readonly songs: SongDeck;
  readonly surface: Surface;
  readonly strands = new Strands();
  readonly toast: Toast;
  readonly storage: Storage | null;
  picked = new Set<string>();
  wire = '';
  menu: AddMenu | null = null;
  boardsOpen = false;
  picking: Picking | null = null;
  look: Look | null = null;
  /** The card seen on the whole screen. */
  large = '';
  /** The video card a frame strip is open under: the frame it is held on, its frame rate once read, and the piece marked. */
  strip: { id: string; frame?: number; fps?: number; from?: number; to?: number } | null = null;
  trimming = '';
  /** The card made by hand that is opened over the board. */
  opened = '';
  soundOpen = false;
  film = false;
  /** The frames of a short's plan are on the way to their cards. */
  laying = false;
  /** A video on a song is seen as its cards for now, not on the song. */
  asCards = false;
  /** What happens with the one file being brought in, once its card is there. */
  #wanted: { kind: Kind; then: (card: Card) => void } | null = null;
  /** The joining card whose film plays over the cards of its cuts. */
  playing = '';
  /** How long the videos seen here really are, by their key. */
  readonly lengths = new Map<string, number>();
  /** A press is moving cards, the board or a wire: what floats waits. */
  dragging = false;
  /** What the pointer rests on, shown large beside it. */
  peek: Peek | null = null;
  /** Which card's earlier takes are opened on the card itself. */
  readonly takesOpen = new Set<string>();
  /** What to bring into view once the cards have been measured. */
  toFit: { ids?: string[] } | null = null;
  /** A stage's dot that is opened into its buttons. */
  stage = '';
  /** A card just put down to be written in: the cursor goes to its words, onto a recipe's first [blank], once they are there. */
  blank = '';
  unused: { cards: number; files: number } | null = null;
  /** Where files chosen from the computer land, while they are being chosen. */
  uploadTo: { at: Point; from: From | null } | null = null;
  readonly #followers = new Set<() => void>();
  readonly #movers = new Set<() => void>();
  readonly #arranged = new Set<string>();
  #view: BoardView | null = null;
  #armed = '';
  #armTimer?: ReturnType<typeof setTimeout>;
  #unusedTimer?: ReturnType<typeof setTimeout>;
  #heightsAt = 0;
  #heightsTimer?: ReturnType<typeof setTimeout>;
  #enlarging = false;

  readonly options: DeskOptions;

  constructor(options: DeskOptions) {
    const { toast, storage = globalThis.localStorage, fetcher, pollMs, recallFor } = this.options = options;
    this.toast = toast; this.storage = storage;
    this.surface = new Surface(() => this.standing, () => this.shift());
    this.ai = new DirectorAi(storage, fetcher);
    this.boards = new DirectorBoards({
      storage, fetcher, pollMs, fallback: () => tr('error'), report: this.report, handsOn: () => this.dragging,
      elsewhere: () => toast(tr('changedElsewhere')), changed: (what, reread) => this.#boardChanged(what === 'board' && !reread, what === 'asks'),
    });
    this.talk = new Talk(this); this.songs = new SongDeck(this);
    this.boards.recall = recallFor?.({
      board: () => this.boards.board, selected: () => this.film || this.dragging ? null : this.only, checkpoint: () => this.boards.checkpoint(),
      touch: () => this.boards.touch(), paint: () => this.paint(), request: (path, body, headers) => this.boards.request(path, body, headers),
    }) || null;
  }

  // --- telling the screen --------------------------------------------------
  /** Hears every change of what is shown; the returned function stops it. */
  follow(heard: () => void) { this.#followers.add(heard); return () => void this.#followers.delete(heard); }
  /** Hears only that the board or its cards moved. */
  followMoves(heard: () => void) { this.#movers.add(heard); return () => void this.#movers.delete(heard); }
  paint() { this.#view = null; for (const heard of this.#followers) heard(); this.shift(); }
  hover(peek: Peek | null) { this.peek = peek; this.shift(); }
  shift() { for (const heard of this.#movers) heard(); }
  report = (error: unknown) => { if (!isAbort(error)) this.toast((error as Error)?.message || tr('error'), { kind: 'error' }); };
  /** Starts something and says when it did not work. */
  go(work: Promise<unknown>) { void work.catch(this.report); }

  // --- the board and its cards ---------------------------------------------
  get board() { return this.boards.board; }
  get view(): BoardView { return this.#view ||= new BoardView(this.board!, id => this.boards.hasVoice(id), kind => tr(kind)); }
  /** The one picked card, when just one is. */
  get only() { return this.picked.size === 1 ? this.view.card([...this.picked][0]) || null : null; }
  get pickedCards() { return this.view.cards(this.picked); }
  media(card: Card): Shown | null { return shownBy(this.board!, card); }
  songOf(card: Card) { return this.view.songOf(card, Boolean(this.media(card))); }
  groupName(group: Group) { return group.name || tr(group.virtual ? 'stagePicturesName' : 'group'); }
  /** Height over width: what it shows, or what it is to be. */
  shape(card: Card) { const [w, h] = card.size || this.media(card)?.size || plannedSize(this, card) || RATIOS[card.ratio || ''] || RATIOS['16:9']; return h / w; }
  /** The pictures a made picture's faces were drawn from. */
  facesFrom(card: Card) {
    const own = this.view.result(card);
    if (own?.status !== 'done') return [];
    return (own.drawnFrom || []).map(row => {
      if (row.look) return { src: opaque(row.lookFile) ? fileUrl(this.board!.id, row.lookFile) : '', label: `${row.name} · ${tr('lookFrom', { t: row.look })}`, angle: undefined };
      // (Results made before the picture itself was noted carry only the name and the angle.)
      const person = this.board!.nodes.find(node => node.kind === 'character' && node.title === row.name), noted = row.file || row.assetId;
      const file = noted ? row.file : row.angle === undefined ? '' : row.angle === 0 ? 'front.jpg' : `${row.angle < 0 ? 'left' : 'right'}-${Math.abs(row.angle)}.jpg`;
      const characterId = noted ? row.characterId : person?.characterId, assetId = row.assetId || person?.pictures?.[0]?.assetId;
      const src = file && characterId ? angleUrl(characterId, file, row.madeAt) : assetId ? assetUrl(assetId, 'thumbnail') : '';
      return { src, label: `${row.name} · ${this.angleName(row.angle || 0)}`, angle: row.angle };
    });
  }
  angleName(angle: number) { return angle === 0 ? tr('faceFront0') : tr('faceAngleFrom', { a: Math.abs(angle), side: tr(angle < 0 ? 'faceLeft' : 'faceRight') }); }

  /** Earlier takes stand on the board only when asked for; a folded group's cards do not. */
  get takesShown() { try { return this.storage?.getItem(TAKES_KEY + this.board?.id) === 'shown'; } catch { return false; } }
  tucked(card: Card) {
    if (this.boards.linked && this.picked.has(card.id)) return false;
    return !this.view.live(card) && this.view.made(card) && !this.takesShown || this.board!.groups.some(group => group.folded && group.nodeIds.includes(card.id));
  }
  get standing() { return this.board ? this.board.nodes.filter(card => !this.tucked(card)) : []; }

  #boardChanged(fresh: boolean, asks: boolean) {
    if (this.board) {
      if (fresh) {
        this.picked = new Set(); this.wire = ''; this.menu = null; this.look = null; this.large = ''; this.opened = ''; this.strip = null; this.trimming = ''; this.stage = ''; this.unused = null; this.laying = this.asCards = false; this.playing = ''; this.#wanted = null;
        this.takesOpen.clear(); this.surface.heights.clear(); this.talk.reset(); this.toFit = {};
      }
      // A canvas with cards and nothing of a film yet is shown by its cards.
      if (this.film && this.board.nodes.length) this.film = this.hasFilm(fresh);
      const known = new Set(this.board.nodes.map(card => card.id));
      this.picked = new Set([...this.picked].filter(id => known.has(id)));
      this.songs.keep(known);
      if (asks) this.talk.asksRead();
    }
    this.paint();
    if (fresh && this.board) this.#arrangeLateSong();
  }
  /** There are cuts to watch, made or on the way (`made`: at least one is there already). */
  hasFilm(made = false) { const { rows } = new FilmClock(this, this.view.soundJoin()); return made ? rows.some(row => row.made) : rows.length > 0; }
  /** A short is being planned here: its cuts stand where the cards will, or are still being written. */
  get planning() { const { board } = this; return Boolean(board && (this.laying || (board.short ? isSong(board.short) ? !this.asCards : !board.short.laid : board.direct && (this.talk.starting || this.boards.asks.running.some(item => ['shorts', 'mv'].includes(item.preset || '')))) )); }
  /** The plan becomes cards: its frames go to where they stand (short.ts), and the canvas is there. */
  async layShort() {
    if (this.laying) return; this.laying = true; this.film = false;
    try { await this.boards.short({ do: 'lay' }); this.toFit = {}; } catch (error) { this.laying = false; throw error; } finally { this.paint(); }
  }
  /** A song never measured, with cuts: laid along the board now, once. */
  #arrangeLateSong() {
    const board = this.board!, late = board.nodes.some(card => card.kind === 'audio' && card.mode === 'music' && this.media(card) && this.view.cutsOf(card).length && !board.songs?.[card.id]?.wave);
    if (!late || this.boards.linked || this.#arranged.has(board.id)) return;
    this.#arranged.add(board.id);
    void this.boards.apply([{ op: 'arrange' }], true).then(() => { this.toFit = {}; this.paint(); }, () => {});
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
    clearTimeout(this.#heightsTimer); clearTimeout(this.#armTimer); clearTimeout(this.#unusedTimer);
    this.songs.stop(); this.boards.stop();
    this.menu = this.picking = this.look = this.strip = null; this.large = this.trimming = ''; this.boardsOpen = this.dragging = false; this.talk.close();
  }
  /** Brings a card (and the one it goes into) into view on the canvas, picked. */
  show(id: string, to = '') {
    const card = this.board && this.view.card(id);
    if (card && this.board!.direct) this.opened = '';
    if (!card || to && !this.view.outputs(card).some(row => row.id === to)) return false;
    this.film = false; this.picked = new Set(to ? [id, to] : [id]); this.toFit = { ids: [...this.picked] }; this.paint();
    return true;
  }

  /** All the cards (or these) in sight, beside the talk box when it is open at a spot. */
  fit(ids?: string[]) { const { box } = this.talk; this.surface.fit(ids, box?.at && !box.cardIds.length ? Math.min(this.surface.width / 2, TALK_WIDTH + 40) : 0); }

  // --- picking -------------------------------------------------------------
  pick(ids: Iterable<string>) { this.picked = new Set(ids); this.wire = ''; this.paint(); }
  pickWire(id: string) { this.picked = new Set(); this.wire = id; this.paint(); }
  togglePick(id: string) { if (!this.picked.delete(id)) this.picked.add(id); this.wire = ''; this.paint(); }
  /** Puts away what is open over the board. */
  clear() { this.menu = null; this.boardsOpen = false; this.picking = null; this.talk.close(); this.pick([]); }
  /** Only a second press within a while does it: the first says so on the button. */
  isArmed(key: string) { return this.#armed === key; }
  arm(key: string) {
    clearTimeout(this.#armTimer);
    const sure = this.#armed === key;
    this.#armed = sure ? '' : key;
    if (!sure) this.#armTimer = setTimeout(() => { this.#armed = ''; this.paint(); }, 8000);
    this.paint();
    return sure;
  }

  // --- changing the layout -------------------------------------------------
  /** One step the person can take back, then saved and drawn. */
  edit(change: () => void) { this.boards.checkpoint(); change(); this.boards.touch(); this.paint(); }
  /** Changes something on a card that is still being typed or chosen: saved, not a step of its own. */
  set(card: Card, values: Partial<Card>) {
    for (const [key, value] of Object.entries(values)) if (value === undefined || value === '' && key !== 'prompt' && key !== 'text' && key !== 'title' && key !== 'lyrics') delete (card as Record<string, unknown>)[key]; else (card as Record<string, unknown>)[key] = value;
    this.boards.touch(); this.paint();
  }
  /** Another shape: what is there keeps its own until it is made again. */
  reshape(card: Card, ratio: string) { this.set(card, { ratio, ...(this.media(card) ? {} : { size: undefined }) }); }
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
    const board = this.board!, source = from ? this.view.card(from.id) : undefined, seen = source && source.kind !== 'text' ? source : undefined;
    const card: Card = { id: uid(), kind, title: file ? nameOf(file) : '', x: Math.round(at[0]), y: Math.round(at[1]), w: WIDTH[kind] };
    if (board.direct) Object.assign(card, file ? { fileId: file.fileId, size: file.size } : props ? {} : startingCard(make || kind as DirectKind));
    else if (kind === 'text') card.text = '';
    else {
      card.prompt = '';
      if (kind === 'audio') Object.assign(card, { lyrics: '', mode: 'voice', seconds: 60 });
      else {
        const size = seen && (seen.size || this.media(seen)?.size);
        card.ratio = size ? nearestRatio(size) : seen?.ratio || board.preset?.options?.ratio || '16:9';
        if (kind === 'video') Object.assign(card, { seconds: 5, start: true });
        if (file?.size) card.size = file.size;
        // (Put down by hand: made as it is asked, with none of the checks and retakes a preset's cards carry.)
        if (kind !== 'character') card.hand = true;
      }
      if (file) card.fileId = file.fileId;
    }
    Object.assign(card, props);
    // (A sound brought in is taken for a song until its card says what it is.)
    if (board.direct && kind === 'audio') card.mode ||= 'music';
    // (It stands clear of what is there, as large as it will be.)
    if (!keep) [card.x, card.y] = this.surface.freeSpot(card.x, card.y, card.w, Math.round(card.w * this.shape(card)) + 26);
    board.nodes.push(card);
    if (!from && !file && !props && !keep) this.boards.recall?.fresh(card);
    this.#view = null;
    if (from && source) { const [a, b] = from.side === 'out' ? [source.id, card.id] : [card.id, source.id]; if (this.view.canWire(a, b)) this.#wire(a, b); }
    if (!file && !props) this.blank = card.id;
    this.menu = null; this.boards.touch(); if (board.direct && !file && !props) this.opened = card.id;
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
  /** A card of one's own to make something on: where the add window was opened, or beside the card it goes with. */
  addDirect(make: DirectKind, by?: { card: Card; side: Side }) { const { kind } = DIRECT_KINDS[make]; return this.add(kind, by ? this.beside(by.card, by.side, kind) : this.placeFor(kind), { from: by ? { id: by.card.id, side: by.side } : this.menu?.from, make }); }
  openMenu(screen: Point, at: Point | null, from: From | null = null) { this.menu = { screen, at, from }; this.boardsOpen = false; this.paint(); }
  /** A card from a recipe: its model, shape and words filled in, the first [blank] ready to type over. */
  addRecipe(id: string) {
    const recipe = canvasRecipe(id) as Recipe;
    const card = this.addHere(recipe.kind, this.board!.direct ? { title: said(recipe.label), ...startingCard(recipe.kind as DirectKind, recipe) } : recipeProps(recipe));
    if (card && this.board!.direct) this.open(card.id);
    else if (card) { this.blank = card.id; this.paint(); }
  }
  /** The recipes' one set, laid out and wired into a video card. */
  addRecipeSet(id: string) {
    const set = CANVAS_RECIPE_SETS.find(row => row.id === id);
    if (!set || this.#full(set.cards.length + 1)) return;
    if (this.board!.direct) return this.#personSet(set);
    const [x, y] = this.menu?.at || this.surface.centre(), w = WIDTH.image, tall = Math.round(w * 4 / 3) + 86, step = w + 120, made = new Map<string, Card>();
    const spots: Record<string, Point> = { face: [x, y], upper: [x + step, y], outfit: [x + step, y + tall + 80], video: [x + step * 2, y + Math.round(tall / 2)] };
    const put = (key: string, kind: Kind, props: Partial<Card>) => { const card = this.add(kind, this.surface.freeSpot(...spots[key], w, tall), { keep: true, props }); if (card) made.set(key, card); };
    this.boards.checkpoint();
    for (const key of set.cards) { const recipe = canvasRecipe(key) as Recipe; put(key, recipe.kind, recipeProps(recipe)); }
    put('video', 'video', { title: said(set.label), prompt: set.video.prompt, seconds: set.video.seconds });
    for (const [a, b] of set.wires) { const from = made.get(a), to = made.get(b); if (from && to && this.view.canWire(from.id, to.id)) this.board!.wires.push({ id: uid(), from: from.id, to: to.id }); }
    const face = made.get('face');
    this.boards.touch(); this.blank = face?.id || ''; this.pick(face ? [face.id] : []);
  }
  /** The same set where cards are made by hand: the person, what they wear, and the video of them. */
  #personSet({ label, video }: (typeof CANVAS_RECIPE_SETS)[number]) {
    const [x, y] = this.menu?.at || this.surface.centre(), step = WIDTH.image + 120, outfit = canvasRecipe('outfit') as Recipe; this.boards.checkpoint();
    const put = (kind: DirectKind, at: Point, by: Parameters<typeof startingCard>[1] = {}, title = '') => this.add(DIRECT_KINDS[kind].kind, this.surface.freeSpot(...at, WIDTH.image, 420), { keep: true, props: { title, ...startingCard(kind, by) } })!;
    const person = put('person', [x, y]), clothes = put('image', [x, y + 480], outfit, said(outfit.label)), film = put('video', [x + step, y + 120], { prompt: video.prompt });
    this.#wire(person.id, film.id); this.#wire(clothes.id, film.id); this.board!.wires.at(-1)!.role = 'ref'; film.title = said(label); this.boards.touch(); this.open(person.id);
  }
  wireUp(from: string[], to: string) {
    if (from.some(id => !this.view.canWire(id, to))) { this.toast(tr('cannotWire'), { kind: 'error' }); return this.paint(); }
    this.edit(() => from.forEach(id => this.#wire(id, to)));
  }
  #wire(from: string, to: string) {
    const wire: Wire = { id: uid(), from, to }, { direct, nodes, wires } = this.board!, card = (id: string) => nodes.find(row => row.id === id)!;
    if (direct) wire.role = wireRole(wire, card(from), card(to), wires) as Role;
    wires.push(wire);
  }
  // --- cards made by hand --------------------------------------------------
  open(id: string) { this.opened = id; if (id) this.picked = new Set([id]); this.paint(); }
  setValues(card: Card, values: Partial<Settings>) { this.set(card, { settings: { ...card.settings, ...values } }); }
  /** What something is for is changed; where only one can be that, the two change places. */
  setRole(wire: Wire, role: Role) { const { wires, nodes } = this.board!; this.edit(() => changeRole(wires, wire, role, (id: string) => nodes.find(row => row.id === id)!)); }
  /** What a sound brought in is: what it goes into takes it as that, and what cannot lets go of it. */
  setSoundKind(card: Card, mode: string) {
    const board = this.board!; this.edit(() => { card.mode = mode; for (const wire of board.wires.filter(row => row.from === card.id)) { const role = wireRole({ id: wire.id }, card, board.nodes.find(row => row.id === wire.to)!, board.wires) as Role | null; if (role) wire.role = role; else board.wires = board.wires.filter(row => row !== wire); } });
  }
  async makeByHand(card: Card, extra: Record<string, unknown> = {}) { if (!this.view.working(card)) await this.boards.make(card.id, extra); }
  /** One of its takes put on a card of its own, wired to the same things. */
  async takeOut(card: Card, take: Take) {
    const board = this.board!, id = uid(), [x, y] = this.surface.freeSpot(card.x, card.y + this.surface.boxOf(card).h + 60, card.w, this.surface.boxOf(card).h), wires = board.wires.filter(wire => wire.to === card.id);
    this.edit(() => { board.nodes.push({ ...structuredClone(card), ...valuesOf(take), id, x, y }); for (const wire of wires) board.wires.push({ ...wire, id: uid(), to: id }); this.boards.copyResult(card.id, id); });
    await this.boards.take(id, take.id);
  }
  unwire(from: string, to: string) { this.edit(() => { this.board!.wires = this.board!.wires.filter(wire => !(wire.from === from && wire.to === to)); }); }
  /** A joining card's clips change places: the order is the order their lines were drawn in. */
  moveClip(join: Card, id: string, step: number) {
    const ids = this.view.inputs(join).filter(card => card.kind === 'video').map(card => card.id), at = ids.indexOf(id), to = at + step;
    if (at < 0 || !ids[to]) return;
    ids.splice(to, 0, ...ids.splice(at, 1)); this.orderClips(join, ids);
  }
  /** These clips' lines into the joining card change places among themselves. */
  orderClips(join: Card, ids: string[]) {
    const { wires } = this.board!, slots = wires.flatMap((wire, at) => wire.to === join.id && ids.includes(wire.from) ? [at] : []), mine = new Map(slots.map(at => [wires[at].from, wires[at]]));
    this.edit(() => slots.forEach((slot, at) => { wires[slot] = mine.get(ids[at])!; }));
  }
  #leaveGroups(gone: Set<string>) { this.board!.groups = this.board!.groups.map(group => ({ ...group, nodeIds: group.nodeIds.filter(id => !gone.has(id)) })).filter(group => group.nodeIds.length); }
  remove() {
    const board = this.board!, gone = this.picked, wire = this.wire;
    if (wire) { this.wire = ''; return this.edit(() => { board.wires = board.wires.filter(row => row.id !== wire); }); }
    if (!gone.size) return;
    this.picked = new Set();
    this.edit(() => { board.nodes = board.nodes.filter(card => !gone.has(card.id)); board.wires = board.wires.filter(row => !gone.has(row.from) && !gone.has(row.to)); this.#leaveGroups(gone); });
  }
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
  /** Set aside by name, as the server does it: the layout keeps such a card in the set-aside group until the mark is taken off. */
  async setAside(on: boolean) {
    const cards = this.pickedCards, mark = /[가-힣]/.test(this.board!.name) ? '(보류) ' : '(set aside) ';
    if (!cards.length) return;
    this.edit(() => { for (const card of cards) card.title = !on ? card.title.replace(ASIDE, '') : ASIDE.test(card.title) ? card.title : (mark + card.title).slice(0, 120); });
    await this.boards.apply([{ op: 'arrange' }]);
    this.toast(tr(on ? 'setAsideDone' : 'bringBackDone', { n: cards.length }));
  }
  isAside(card: Card) { return ASIDE.test(card.title); }
  rename(card: Card, text: string) {
    const take = this.view.takeName(card);
    this.set(card, { title: take ? text ? `${text} · ${take.no}` : card.title : text === tr(card.kind) ? '' : text });
  }
  /** Cards moved in the song are laid out under their new place. */
  async moveInSong(card: Card, at: number | undefined) { this.set(card, { at }); await this.boards.apply([{ op: 'arrange' }]); }
  setLoras(card: Card, loras: Card['loras']) { this.edit(() => { if (loras?.length) card.loras = loras; else delete card.loras; }); }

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
    this.add(kind, this.placeFor(kind, picking), { from: picking.from, file: saved, props: saved && !props.title ? { ...props, title: nameOf(saved) } : props });
  }
  /** What a card really measures is known once it has loaded; the card then takes its shape. */
  sized(card: Card, size: Size) {
    if (!size[0] || !size[1] || card.size?.[0] === size[0] && card.size[1] === size[1]) return;
    card.size = size;
    if (!this.boards.linked) this.boards.touch();
    this.paint();
  }

  // --- making --------------------------------------------------------------
  /** What stops a card from being made, said in words; '' when nothing does. */
  #missing(card: Card) {
    const wired = this.view.inputs(card), count = (kind: Kind) => wired.filter(row => row.kind === kind).length;
    if (card.kind === 'video' && card.mode === 'join') return count('video') ? '' : 'joinEmpty';
    if (card.kind === 'video' && card.mode === 'motion') return count('image') === 1 && count('video') === 1 ? '' : 'motionNeed';
    return card.prompt?.trim() || wired.some(row => row.kind === 'text' && row.text?.trim()) ? '' : 'needWords';
  }
  /** Makes a card; made again, it keeps its place and takes the new one, and what it held stands under it. */
  async make(card: Card, extra: Record<string, unknown> = {}) {
    if (card.kind === 'text' || this.view.working(card)) return;
    const missing = this.#missing(card);
    if (missing) return this.toast(tr(missing), { kind: 'error' });
    let reader = null;
    if (card.kind === 'character') { await this.ai.load(); const who = this.ai.who(); reader = who && { ...who, model: who.model || '', reasoning: 'low' }; }
    const waits = this.view.waitsBefore(card);
    // (Made by hand while an earlier stage waits: the person decides, so it is made — and told which stage still waits.)
    if (waits) this.toast(tr('stageWaitWarn', { name: this.groupName(waits) }));
    const made = await this.boards.make(card.id, { ...(this.view.made(card) && card.kind !== 'character' ? { again: true } : {}), ...(reader ? { ai: reader } : {}), ...extra });
    if (made !== card.id) this.pick([made]);
  }
  /** Several picked videos become one: a joining card to their right, in reading order (rows from the top, each from the left). */
  async join() {
    const rows: Card[][] = [];
    for (const card of this.pickedCards.filter(row => row.kind === 'video' && this.media(row)).sort((a, b) => a.y - b.y)) { const line = rows.find(row => Math.abs(row[0].y - card.y) < 120); if (line) line.push(card); else rows.push([card]); }
    const order = rows.flatMap(line => line.sort((a, b) => a.x - b.x));
    if (order.length < 2) return;
    const last = order.reduce((far, card) => card.x + card.w > far.x + far.w ? card : far), made = this.add('video', this.beside(last, 'out', 'video'), this.board!.direct ? { props: { ...startingCard('join'), title: tr('joinTitle') } } : { props: { mode: 'join', title: tr('joinTitle'), ratio: order[0].ratio || '16:9' } });
    if (!made) return;
    if (this.board!.direct) { for (const card of order) this.#wire(card.id, made.id); this.boards.touch(); return this.open(made.id); }
    for (const card of order) this.board!.wires.push({ id: uid(), from: card.id, to: made.id });
    this.boards.touch(); this.paint();
    await this.make(made);
  }
  /** Lip sync needs a component that is downloaded once: asked for first, prepared in the background, and pressed again when ready. */
  async lipsync(card: Card, sure: (question: string) => boolean) {
    let part = await this.boards.lipsync();
    const preparing = () => this.toast(tr('lipsyncPreparing', { phase: part.phase || '…' }));
    if (!part.ready) {
      if (part.state === 'preparing') return preparing();
      if (!part.canPrepare) return this.toast(tr('lipsyncCannot', { reason: part.reason || '' }), { kind: 'error' });
      if (!sure(tr('lipsyncAsk', { gb: part.downloadGB || 7 }))) return;
      part = await this.boards.lipsync(true);
      if (!part.ready) { preparing(); return this.#watchLipsync(); }
    }
    await this.boards.make(card.id, { lipsync: true });
  }
  #watchLipsync() {
    setTimeout(() => {
      if (!this.boards.open) return;
      void this.boards.lipsync().then(part => part.ready ? this.toast(tr('lipsyncReady')) : part.state === 'failed' ? this.toast(tr('lipsyncFailed', { reason: part.error || '' }), { kind: 'error' }) : this.#watchLipsync(), () => {});
    }, 15000);
  }
  /** A card that only holds a picture taken out takes the sharper one itself; any other gets a card of its own. */
  async enlarge(card: Card) {
    if (this.#enlarging) return;
    this.#enlarging = true; this.toast(tr('largerBusy'));
    try {
      const made = await this.boards.apply([{ op: 'larger', id: card.id, ref: 'l', ...(card.fileId && !this.view.result(card) ? { in: true } : {}) }]);
      if (made.refs?.l) this.pick([made.refs.l]);
      this.toast(tr('largerDone'));
    } finally { this.#enlarging = false; }
  }
  /** Puts an earlier take back in use; what the card held becomes the earlier one. The person chose it, so it counts as passed. */
  async useTake(id: string) { this.look = null; this.paint(); await this.boards.apply([{ op: 'take', id, by: 'person' }]); }
  async pass(id: string) { await this.boards.apply([{ op: 'pass', id }]); }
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

  /** A person a preset cast for this canvas is kept as a character of the app. */
  async growCast(card: Card) { await this.boards.growPerson(card.id); this.toast(tr('castGrown', { name: card.title || '' })); }

  // --- tidying -------------------------------------------------------------
  async showTakes(on: boolean) {
    try { this.storage?.setItem(TAKES_KEY + this.board!.id, on ? 'shown' : 'folded'); } catch { /* folded again next time */ }
    this.paint();
    const preset = this.board!.preset?.id;
    if (on && (!preset || preset === 'shorts' || preset === 'drama')) await this.boards.apply([{ op: 'arrange' }]);
  }
  async clearTakes() {
    if (!this.arm('takes')) return;
    const ids = this.view.earlierTakes().map(card => card.id);
    if (!ids.length) return;
    await this.boards.apply(ids.map(id => ({ op: 'remove', id })));
    this.toast(tr('takesCleared', { count: ids.length }));
  }
  async sweepFiles() {
    if (!this.arm('files')) return;
    const { removed = 0, bytes = 0 } = await this.boards.sweepFiles();
    this.toast(tr('sweepDone', { count: removed, mb: Math.round(bytes / 1e6) }));
  }
  /** The first press only counts what no card uses; the second, within a short while, sends it to the Recycle Bin. */
  async tidy() {
    clearTimeout(this.#unusedTimer);
    if (this.unused) { this.unused = null; this.paint(); return this.toast(tr('tidyDone', await this.boards.clearUnused())); }
    const found = await this.boards.countUnused();
    if (!found.cards && !found.files) return this.toast(tr('tidyNone'));
    this.unused = found; this.#unusedTimer = setTimeout(() => { this.unused = null; this.paint(); }, 20000);
    this.toast(tr('tidyFound', found)); this.paint();
  }
  /**
   * A preset lays its cards out by how tall each stands: the screen tells it, and when a card has grown or shrunk the layout is
   * done again, so no card stands over the one under it. Only the window being looked at does this, and never an outdated one.
   */
  keepHeights() {
    const off = () => this.standing.map(card => ({ card, h: this.surface.heights.get(card.id) || 0 })).filter(({ card, h }) => h >= 40 && Math.abs((card.mh || 0) - h) > 12);
    if (this.film || this.boards.linked || !this.board?.preset?.id || this.dragging || this.boards.outdated || document.visibilityState !== 'visible' || !document.hasFocus() || !off().length) return;
    clearTimeout(this.#heightsTimer);
    this.#heightsTimer = setTimeout(async () => {
      this.#heightsAt = Date.now();
      if (!this.board || this.dragging || await this.boards.checkBuild()) return;
      const rows = off();
      if (!rows.length) return;
      for (const { card, h } of rows) card.mh = Math.round(h);
      this.boards.touch();
      await this.boards.apply([{ op: 'arrange' }], true).catch(() => {});
    }, Math.max(500, 1500 - (Date.now() - this.#heightsAt)));
  }

  // --- the boards ----------------------------------------------------------
  async openBoard(id: string) { this.boardsOpen = false; await this.boards.openBoard(id); }
  async newBoard() {
    this.boardsOpen = false;
    // (An empty film is a new one already.)
    if (this.board?.direct && !this.board.nodes.length && !this.board.short) return this.toast(tr('newBoardHere'));
    if (!this.boards.environments.length) throw new Error(tr('noEnvironment'));
    await this.boards.create(number => tr('boardName', { number }));
  }
  async putAway(id: string) { if (await this.boards.putAway(id)) { this.boardsOpen = false; await this.boards.load({ board: '', card: '' }, number => tr('boardName', { number })); } }
}
