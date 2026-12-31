// One Director board and the list of boards: reading, saving, one step back, and every request made for it.
// The layout is saved a moment after it was last touched; results are read again while something is being made.
// The order of saving, merging and leaving is told in ui/screens/director/SCREEN.md ("저장하는 순서").
import { mergeLayout } from './board-merge.ts';
import { NamedChoices } from './model-choices.ts';
import type { ModelChoice, ModelLists } from './model-choices.ts';
import { createLoraSource, forModel } from './create-loras.ts';
import { appRequest } from '../../shared/app-request.js';
import { newComposerEnvironment } from '../../shared/composer-execution-environment.js';
import { selectBoard } from '../../shared/board-selection.js';
import { CHARACTER_VIEWS } from '../../shared/canvas-direct-person.js';
import { isAbort } from './live.ts';
import { readEnvironments } from './comfy-environments.ts';
import { source } from './library-film.ts';
import type { Ask, Board, BoardFile, BoardRow, Card, Facts, FarBoard, JoinWords, Kind, Settings, Shown, SketchCard, Take, Use, View } from './director-types.ts';

const BOARD_KEY = 'awiw.director.canvas.v1', UNSAVED_KEY = 'awiw.director.canvas.unsaved.v1';
const BOARDS = '/api/canvas/boards', TRASH = '/api/canvas/trash', OVERVIEW = '/api/canvas/overview';
const enc = encodeURIComponent;
/** The models read the last time, by environment: a canvas opened again has its cards' names at once. */
const lastModels = new Map<string, ModelLists>();
const opaque = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,160}$/.test(value);
const FILE_TYPES = /^(image\/(png|jpeg|webp)|video\/(mp4|webm)|audio\/(wav|x-wav|wave|mpeg|mp3|flac))$/;
export const takesFile = (file: File) => FILE_TYPES.test(file.type);

type Layout = Pick<Board, 'name' | 'nodes' | 'wires' | 'groups'>;
/** What a window could not save before it went: the layout it had, and the one that was made from. */
type Unsaved = { window: string; board: string; base: Layout; mine: Layout };
const layoutOf = ({ name, nodes, wires, groups }: Layout): Layout => ({ name, nodes, wires, groups });

type Environment = { id: string; name?: string; [key: string]: unknown };
export type Person = { id: string; name: string; wear?: string; pictures: { assetId: string; view: string }[] };
export type SavedFile = BoardFile & { fileId: string };
export type EngineCatalog = { recipes?: { id: string; supportsNegativePrompt?: boolean; defaults?: { sampler?: string; scheduler?: string; fps?: number; steps?: number }; limits?: { frames?: { min: number; max: number; step: number; offset?: number }; steps?: { min: number; max: number } }; samplingProfiles?: { id: string; steps: number; available?: boolean }[] }[]; options?: { loras?: string[]; samplers?: string[]; schedulers?: string[] } };
export type Who = { provider: string; model?: string; reasoning?: string };
type AskBody = Partial<Who> & { text: string; cardIds: string[]; [key: string]: unknown };
type Op = { op: string; [key: string]: unknown };
/** Remembers what the person usually chooses for a new card (the companion's own module, handed in by the shell). */
export type Recall = {
  fresh(card: Card): void; input(event: Event, card: Card): void; chosen(card: Card, values: Partial<Settings>): void; strip(card: Card): Element | undefined;
  cancel(): void; reset(): void; take(): Record<string, string> | undefined;
};
/**
 * What changed: 'board' another board, or this one read again; 'layout' a save came back; 'results' something was made or
 * is being made; 'asks' the AI's requests; 'list' the boards and the bin; 'setup' models, voices and people; 'save' whether saving works.
 */
type Change = 'board' | 'layout' | 'results' | 'asks' | 'list' | 'setup' | 'save';
type Options = {
  storage: Storage | null; fetcher?: typeof fetch; pollMs?: number; fallback: () => string;
  changed: (what: Change, reread: boolean) => void; report: (error: unknown) => void;
  /** A card is being dragged: the board is not swapped under the hand. */
  handsOn: () => boolean;
};

export const assetUrl = (id: string, part: 'file' | 'thumbnail' = 'file') => `/api/gallery/images/${enc(id)}/${part}`;
const outputUrl = (environmentId: string, promptId: string, index?: number) => `/api/comfy/environments/${enc(environmentId)}/output?promptId=${enc(promptId)}&index=${Number(index) || 0}`;
/** One moment of the video a card shows, or a part of it; `key` is what makes it another picture. */
export const momentUrl = (boardId: string, cardId: string, key: string, view?: View) => `${BOARDS}/${enc(boardId)}/moments/${enc(cardId)}?${new URLSearchParams({ of: key, ...(view?.at === undefined ? {} : { at: String(view.at) }), ...(view?.box ? { box: view.box.join(',') } : {}) })}`;
export const fileUrl = (boardId: string, fileId: string) => `${BOARDS}/${enc(boardId)}/files/${enc(fileId)}`;
const outputThumb = (boardId: string, promptId: string, index?: number) => `${BOARDS}/${enc(boardId)}/outputs/${enc(promptId)}/${Number(index) || 0}/thumbnail`;
export const voiceUrl = (characterId: string) => '/api/canvas/voices/' + enc(characterId);

/** A video or a sound whole, as it is kept. */
export const fileBytes = async (url: string) => (await fetch(url)).arrayBuffer();

/** What a card shows: what it made, a file put into it, or something from the library. */
export function shownBy(board: Board, card: Card): Shown | null {
  if (card.kind === 'text') return null;
  if (card.kind === 'character' && card.characterId) {
    const face = card.pictures?.[0]?.assetId;
    return face ? { kind: 'image', url: assetUrl(face), thumb: assetUrl(face, 'thumbnail'), key: face } : null;
  }
  const own = board.results?.[card.id], file = card.fileId ? board.files?.[card.fileId] : undefined;
  if (own?.status === 'done' && opaque(own.fileId)) return { kind: own.kind || card.kind, url: fileUrl(board.id, own.fileId), thumb: fileUrl(board.id, own.fileId) + '/thumbnail', key: own.fileId };
  if (own?.status === 'done' && opaque(own.promptId)) return { kind: own.kind || card.kind, url: outputUrl(board.environmentId, own.promptId, own.index), thumb: outputThumb(board.id, own.promptId, own.index), key: own.promptId + ':' + own.index };
  const take = shownTake(board, card.id);
  if (take) return takeShown(board, take);
  if (file) return { kind: file.mime.startsWith('video/') ? 'video' : file.mime.startsWith('audio/') ? 'audio' : 'image', url: fileUrl(board.id, card.fileId!), thumb: fileUrl(board.id, card.fileId!) + '/thumbnail', key: card.fileId!, size: file.size };
  return opaque(card.assetId) ? { kind: card.kind, url: assetUrl(card.assetId), thumb: assetUrl(card.assetId, 'thumbnail'), key: card.assetId } : null;
}
/** What a card shows when its canvas is seen from far away: a small picture, and all of it. */
export const farMedia = (board: FarBoard, { shows }: SketchCard) => shows ? source(shows as Parameters<typeof source>[0], board.id, board.environmentId) : null;
/** The take a card stands on. */
export const shownTake = (board: Board, id: string) => board.takes?.[id]?.find(take => take.id === board.shown?.[id]);
export const takeShown = (board: Board, take: Take): Shown => ({ kind: take.kind, ...(take.fileId ? { url: fileUrl(board.id, take.fileId), thumb: fileUrl(board.id, take.fileId) + '/thumbnail', key: take.fileId } : { url: outputUrl(board.environmentId, take.promptId, take.index), thumb: outputThumb(board.id, take.promptId, take.index), key: take.promptId + ':' + take.index }), ...(take.size ? { size: take.size } : {}) });

export class DirectorBoards {
  boards: BoardRow[] = [];
  /** The files of canvases that could not be read. */
  unread: string[] = [];
  /** Every canvas and those in the trash, as they are seen from far away. */
  far: { items: FarBoard[]; trash: FarBoard[]; unread?: string[] } | null = null;
  board: Board | null = null;
  environments: Environment[] = [];
  /** What a card can be made with, by kind (backend/model-choices.mjs). */
  models: ModelLists = {};
  /** What a voice card can choose: the speech models with their LoRAs, and the voices kept under a name. */
  speech: Record<'models' | 'loras' | 'kept', { id: string; name: string }[]> = { models: [], loras: [], kept: [] };
  asks: { items: Ask[]; running: Ask[]; known: boolean } = { items: [], running: [], known: false };
  loading = true;
  error = '';
  /** A board that is not being saved says so for as long as it is true. */
  saveError = '';
  /** Opened from a link to one card: only looked at, so sizes and heights are not written. */
  linked = false;
  recall: Recall | null = null;
  /** This window still runs the app as it was before an update: it draws cards a little differently, so it asks to be opened again. */
  outdated = false;

  readonly #options: Options;
  #controller: AbortController | null = null;
  #dirty = false;
  #modelsAt = 0;
  #saveTimer: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<void> | null = null;
  /** How often a save came through: what was read before the last one is older than what stands here. */
  #saves = 0;
  readonly #window = crypto.randomUUID();
  #kept = false;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #history: string[] = [];
  #undoTo?: number;
  #copies: Record<string, string> = {};
  /** The layout as this window and the server last agreed on it. */
  #agreed = '';
  #asksSeen = '';
  #beat = 0;
  #round = 0;
  #buildAt = 0;
  readonly #catalogs = new Map<string, Promise<EngineCatalog>>();
  readonly #ownVoices = new Map<string, boolean>();

  constructor(options: Options) { this.#options = options; }

  get open() { return this.#controller !== null; }
  get dirty() { return this.#dirty; }
  get canUndo() { return this.#history.length > 0; }
  /** Unsaved, or being saved now. */
  get unsettled() { return this.#dirty || this.#saving !== null; }

  request(path: string, body?: unknown, headers?: Record<string, string>) {
    return appRequest(path, { body, headers: body === undefined ? undefined : headers, signal: this.#controller?.signal, fetcher: this.#options.fetcher, fallback: this.#options.fallback() });
  }
  #base(board = this.board!) { return `${BOARDS}/${enc(board.id)}`; }
  #is(id: string) { return this.open && this.board?.id === id; }
  #changed(what: Change, reread = false) { if (this.open) this.#options.changed(what, reread); }

  start() { this.#controller = new AbortController(); }
  /** Leaving: what is unsaved is sent first (or kept in this browser), and only then are the requests let go. */
  stop() {
    const ending = this.#controller, last = this.unsettled ? this.flush().catch(() => void this.keepUnsaved()) : Promise.resolve();
    clearTimeout(this.#timer); this.#round += 1; this.recall?.cancel();
    void last.finally(() => ending?.abort());
    this.#controller = null;
  }

  // --- the boards ----------------------------------------------------------
  /** Reads what the page needs and opens the board of the link, the one open last, the first, or a new one. */
  async load(link: { board: string; card: string }, newName: (count: number) => string): Promise<'linked' | 'gone' | 'opened' | 'left'> {
    const own = ++this.#round;
    this.loading = true; this.error = ''; this.#changed('list');
    const [boards, environments] = await Promise.allSettled([this.request(BOARDS), readEnvironments(this.#controller?.signal)]);
    if (own !== this.#round) return 'left';
    this.loading = false;
    if (environments.status === 'fulfilled') this.environments = environments.value.items;
    void this.#loadVoices();
    if (boards.status === 'rejected') { this.error = (boards.reason as Error)?.message || this.#options.fallback(); this.#changed('list'); return 'left'; }
    this.boards = boards.value.items || []; this.unread = boards.value.unread || [];
    const linked = this.boards.find(row => row.id === link.board);
    if (link.card && !linked) return 'gone';
    if (linked && link.card) { await this.openBoard(linked.id, true); return own === this.#round && this.#is(linked.id) ? 'linked' : 'left'; }
    let kept = '';
    try { kept = this.#options.storage?.getItem(BOARD_KEY) || ''; } catch { /* the first one then */ }
    const first = linked || this.boards.find(row => row.id === kept) || this.boards[0];
    if (first) await this.openBoard(first.id); else await this.create(newName);
    this.#changed('list');
    return own === this.#round ? 'opened' : 'left';
  }
  async readFar() { await this.flush(); const far = await this.request(OVERVIEW); this.far = far; this.boards = [...far.items]; this.#changed('list'); }
  /** `after`: it is read at once, and shown once this is over. */
  async openBoard(id: string, linked = false, after?: Promise<unknown>) {
    await this.flush();
    const [board] = await Promise.all([this.request(`${BOARDS}/${enc(id)}`), after]);
    // (Something may have been written while it was read.)
    await this.flush(); this.#show(board, linked);
  }
  async create(newName: (count: number) => string) {
    await this.flush();
    const binding = newComposerEnvironment(this.environments);
    const board: Board = await this.request(BOARDS, { name: newName(this.boards.length + 1), environmentId: binding.environmentId, ...(binding.executionBinding ? { executionBinding: binding.executionBinding } : {}) });
    this.boards.unshift({ id: board.id, name: board.name, environmentId: board.environmentId, cards: 0 });
    await this.flush(); this.#show(board, false);
  }
  #show(board: Board, linked: boolean) {
    if (!this.open) return;
    this.recall?.reset();
    this.linked = linked; this.board = board; this.#agree(board); this.#dirty = false; this.saveError = ''; this.#putUnsaved(); this.#copies = {}; this.#history = []; this.#undoTo = undefined; this.#asksSeen = '';
    this.asks = { items: board.asks || [], running: [], known: false };
    try { selectBoard(board.id); } catch { /* the first board opens next time */ }
    this.#changed('board');
    this.#schedule(); void this.readAsks().catch(() => {}); void this.readModels(board);
  }
  /** A new name for any canvas; one that is not open is saved with its cards as they stand. */
  async rename(id: string, name: string) {
    const row = this.boards.find(item => item.id === id), next = name.trim().slice(0, 120); if (!row || !next || next === row.name) return;
    row.name = next;
    if (this.board?.id === id) { this.board.name = next; this.touch(); return this.#changed('list'); }
    this.#changed('list'); const { nodes, wires, groups, layoutRevision }: Board = await this.request(`${BOARDS}/${enc(id)}`);
    await this.request(`${BOARDS}/${enc(id)}`, { name: next, nodes, wires, groups, layoutRevision });
  }
  /** Into the bin, from where it can be brought back. (Another one is opened first when it is the open one.) */
  async putAway(id: string) { await this.request(`${BOARDS}/${enc(id)}/remove`, {}); await this.readFar(); }
  async bringBack(key: string) { await this.request(TRASH, { restore: key }); if (this.board?.trashed) await this.reread(); await this.readFar(); }
  /** What deleting for good would take. */
  async countPurge(key: string): Promise<{ files: number; left: number; own: number }> { return (await this.request(TRASH, { purge: key })).found || { files: 0, left: 0, own: 0 }; }
  async purge(key: string) { await this.request(TRASH, { purge: key, confirm: true }); await this.readFar(); }

  // --- saving --------------------------------------------------------------
  /** The person changed the layout: saved a moment later. */
  touch() {
    this.linked = false; this.#dirty = true;
    clearTimeout(this.#saveTimer); this.#saveTimer = setTimeout(() => void this.flush().catch(this.#options.report), 700);
  }
  /** Done once what stands here is on the server. */
  async flush(): Promise<void> {
    clearTimeout(this.#saveTimer);
    if (this.#saving) { await this.#saving.catch(() => {}); return this.flush(); }
    if (!this.board || !this.#dirty) return;
    this.#saving = this.#send(this.board.id).finally(() => { this.#saving = null; });
    await this.#saving;
    this.#changed('layout');
  }
  async #send(id: string): Promise<void> {
    const headers = this.recall?.take();
    for (let tries = 1; ; tries += 1) {
      const board = this.board!, layout = layoutOf(board), sent = JSON.stringify(layout), copies = this.#copies, undoTo = this.#undoTo;
      this.#dirty = false; this.#copies = {}; this.#undoTo = undefined;
      try {
        const data: Board = await this.request(this.#base(board), { ...layout, layoutRevision: board.layoutRevision, copies }, undoTo === undefined ? headers : { ...headers, 'X-AWIW-Canvas-Undo': String(undoTo) });
        this.#absorb(data); this.board!.layoutRevision = data.layoutRevision; this.board!.trashed = data.trashed; this.#agreed = sent; this.#saves += 1; this.#dropUnsaved();
        if (this.saveError) { this.saveError = ''; this.#changed('save'); }
        return;
      } catch (caught) {
        let error = caught as Error & { code?: string; status?: number };
        this.#dirty = true; this.#copies = { ...copies, ...this.#copies };
        // Changed somewhere else since it was read here: what was changed here is put on that, and sent again at once.
        if (error.code === 'canvas_changed_elsewhere' && tries < 6) try { this.#stand(await this.#read(id)); continue; } catch (unread) { error = unread as typeof error; }
        if (undoTo !== undefined) this.#rememberUndo(undoTo);
        if (isAbort(error)) throw error;
        this.saveError = error.message || this.#options.fallback(); this.#changed('save');
        // Deleted for good somewhere else: there is nothing to save it to.
        if (error.status === 404) { this.#dirty = false; return; }
        if (this.open && !(Number(error.status) < 500)) this.#saveTimer = setTimeout(() => void this.flush().catch(() => {}), 5000);
        throw error;
      }
    }
  }

  // What could not be saved before the page went is kept in this browser and put on the canvas when it is opened next.
  #unsaved(): Unsaved[] { try { return JSON.parse(this.#options.storage?.getItem(UNSAVED_KEY) || '[]'); } catch { return []; } }
  /** Whether nothing is lost when the page goes now. */
  keepUnsaved(): boolean {
    if (!this.board || !this.unsettled) return true;
    const mine: Unsaved = { window: this.#window, board: this.board.id, base: JSON.parse(this.#agreed), mine: layoutOf(this.board) };
    try { this.#options.storage!.setItem(UNSAVED_KEY, JSON.stringify([...this.#unsaved().filter(row => row.window !== this.#window), mine])); return this.#kept = true; } catch { return false; }
  }
  #leaveUnsaved(rows: Unsaved[]) { try { if (rows.length) this.#options.storage?.setItem(UNSAVED_KEY, JSON.stringify(rows)); else this.#options.storage?.removeItem(UNSAVED_KEY); } catch { /* it is only put on once more */ } }
  #dropUnsaved() { if (this.#kept) { this.#kept = false; this.#leaveUnsaved(this.#unsaved().filter(row => row.window !== this.#window)); } }
  /** (Where the canvas was changed since, it stays as it is now.) */
  #putUnsaved() {
    const all = this.#unsaved(), here = all.filter(row => row.board === this.board!.id); if (!here.length) return;
    for (const { base, mine } of here) Object.assign(this.board!, layoutOf(mergeLayout(base, this.board!, mine)));
    this.#leaveUnsaved(all.filter(row => !here.includes(row))); this.touch();
  }
  #absorb(data: Partial<Board>) {
    if (!this.board || data.id && data.id !== this.board.id) return;
    for (const key of ['results', 'state', 'files', 'revision', 'takes', 'shown', 'songs'] as const) if (data[key] !== undefined) Object.assign(this.board, { [key]: data[key] });
  }
  #agree({ name, nodes, wires, groups }: Board) { this.#agreed = JSON.stringify({ name, nodes, wires, groups }); }
  /** The server's layout, with what was changed here and not saved yet (or is on its way) put on it. */
  #joined(data: Board): Board {
    const mine = this.unsettled && this.board?.id === data.id ? mergeLayout(JSON.parse(this.#agreed), this.board, data) : null;
    this.#agree(data);
    if (this.#dirty) this.touch();
    return mine || data;
  }
  /** As the server has it, in the trash too. */
  #read(id: string): Promise<Board> { return this.request(`${BOARDS}/${enc(id)}?trash=1`); }
  #stand(data: Board) {
    if (this.board?.id !== data.id) return;
    this.recall?.reset();
    this.board = this.#joined(data); this.asks.items = data.asks || []; if (!this.unsettled) this.#copies = {}; this.#history = []; this.#undoTo = undefined;
    this.#changed('board', true);
  }
  /** The board as the server has it now: changed in another window, or by something other than this screen. */
  async reread() {
    const id = this.board!.id;
    for (;;) {
      await this.#saving?.catch(() => {});
      const saves = this.#saves, data = await this.#read(id);
      if (!this.#is(id)) return;
      // (Saved while it was read: read before that, it would take back what was just written.)
      if (!this.#saving && saves === this.#saves) return this.#stand(data);
    }
  }
  /** One step back for what was just moved, added, wired or removed (never for what was made). */
  checkpoint() {
    const { nodes, wires, groups, layoutRevision } = this.board!;
    this.#history.push(JSON.stringify({ nodes, wires, groups, layoutRevision }));
    if (this.#history.length > 60) this.#history.shift();
  }
  #rememberUndo(revision: number) {
    this.#undoTo = Math.min(this.#undoTo ?? revision, revision);
  }
  undo() {
    const last = this.#history.pop();
    if (!last || !this.board) return false;
    this.recall?.reset();
    const { nodes, wires, groups, layoutRevision } = JSON.parse(last) as Board;
    this.#rememberUndo(layoutRevision);
    Object.assign(this.board, { nodes, wires, groups });
    this.touch();
    return true;
  }
  /** A copied card shows the same picture or video: what the first one made is kept as the copy's own. */
  copyResult(fromId: string, toId: string) {
    const own = this.board!.results[fromId];
    if (own?.status !== 'done' && !this.board!.takes?.[fromId]) return;
    if (own?.status === 'done') this.board!.results[toId] = structuredClone(own);
    if (this.board!.takes?.[fromId]) { this.board!.takes[toId] = structuredClone(this.board!.takes[fromId]); this.board!.shown![toId] = this.board!.shown![fromId]; }
    this.#copies[toId] = fromId;
  }

  // --- changing it through the server --------------------------------------
  /** Does these steps on the saved board and shows it as it is afterwards. */
  async apply(ops: Op[], quiet = false): Promise<{ refs?: Record<string, string> }> {
    await this.flush();
    const done = await this.request(this.#base() + '/apply', { ops, ...(quiet ? { quiet: true } : {}) });
    await this.reread();
    return done;
  }
  /** Makes a card. Made again, it gets another take. */
  async make(id: string, extra: Record<string, unknown> = {}) {
    this.#dirty = true; await this.flush();
    const data = await this.request(this.#base() + '/run', { nodeId: id, ...extra });
    this.#take(data);
  }
  /** A reply that carries the whole layout: the server put cards down itself. */
  #take(data: Board, soon = false) {
    if (!this.#is(data.id)) return;
    // (A layout from before the last save is not laid over what was written since.)
    if (data.layoutRevision >= this.board!.layoutRevision) { const { nodes, wires, groups, layoutRevision } = this.#joined(data); Object.assign(this.board!, { nodes, wires, groups, layoutRevision }); }
    this.#absorb(data); this.#history = []; this.#undoTo = undefined;
    this.#changed('results'); this.#schedule(soon);
  }
  /** The stretch of a take that is used; null: all of it. */
  async use(nodeId: string, takeId: string, use: Use | null) { await this.flush(); this.#absorb(await this.request(this.#base() + '/take', { nodeId, takeId, use })); this.#changed('results'); }
  /** The body that goes with the face a person card shows; null: the face alone. */
  async build(nodeId: string, takeId: string, build: string | null) { await this.flush(); this.#absorb(await this.request(this.#base() + '/take', { nodeId, takeId, build })); this.#changed('results'); }
  /** When each line of the song or the words a card holds is heard. */
  async times(nodeId: string) { await this.flush(); this.#absorb(await this.request(this.#base() + '/times', { nodeId })); this.#changed('results'); }
  /** Shows another take of a card, or takes one out of it. */
  async take(nodeId: string, takeId: string, remove = false) { await this.flush(); this.#absorb(await this.request(this.#base() + '/take', { nodeId, takeId, ...(remove ? { remove } : {}) })); this.#changed('results'); }
  async stopMaking(id: string) { this.#absorb(await this.request(this.#base() + '/stop', { nodeId: id })); this.#changed('results'); }
  async keepInLibrary(nodeId: string, on: boolean): Promise<{ already?: boolean }> {
    await this.flush();
    const data = await this.request(this.#base() + '/keep', { nodeId, ...(on ? {} : { keep: false }) });
    await this.reread();
    return data;
  }
  async assetOf(nodeId: string): Promise<{ assetId?: string; kind?: Kind }> { await this.flush(); return this.request(this.#base() + '/asset', { nodeId }); }
  /** What a canvas has that nothing uses any more: counted, and sent to the Recycle Bin when confirmed. Returns how many. */
  async unused(id: string, clear = false): Promise<number> {
    await this.flush();
    const done = await this.request(`${BOARDS}/${enc(id)}/clear`, clear ? { confirm: true } : {}), { files = 0, own = 0 } = (clear ? done.cleared : done.found) || {};
    if (clear && this.#is(id)) await this.reread();
    return files + own;
  }
  /** The frame rate and frame count of these cards' videos, read from the files. */
  async clipFacts(ids: string[]): Promise<Record<string, Facts>> { return (await this.request(this.#base() + '/clips', { ids })).items || {}; }
  async filmWords(nodeId: string): Promise<JoinWords | null> { await this.flush(); return (await this.request(this.#base() + '/film-words', { nodeId })).words; }
  async addFile(file: File): Promise<SavedFile> {
    await this.flush();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file);
    });
    return this.#keepFile(await this.request(this.#base() + '/files', { dataUrl, name: file.name }));
  }
  /** A file only another board keeps is copied onto this one. */
  async copyFile(boardId: string, fileId: string): Promise<SavedFile> { await this.flush(); return this.#keepFile(await this.request(this.#base() + '/files', { from: { boardId, fileId } })); }
  #keepFile(saved: SavedFile) { const { fileId, mime, name, size } = saved; this.board!.files[fileId] = { mime, name, size }; return saved; }
  // --- the AI's requests ---------------------------------------------------
  async readAsks() {
    const id = this.board!.id, data = await this.request(this.#base() + '/asks');
    if (!this.#is(id)) return;
    this.asks = { items: data.items || [], running: data.running || [], known: true };
    this.#changed('asks');
  }
  /** Hands words to the AI. The board is saved first, so the AI reads what is on the screen. */
  async ask(body: AskBody) {
    await this.flush();
    const { ask }: { ask: Ask } = await this.request(this.#base() + '/ask', body);
    this.asks.running.push(ask); this.#changed('asks'); this.#schedule(true);
    return ask;
  }
  async answerAsk(askId: string, go: boolean) { await this.request(this.#base() + (go ? '/ask-go' : '/ask-stop'), { askId }); this.#schedule(true); }
  /** An AI that has gone quiet: another one takes the request over, or the person waits on. */
  async handAsk(askId: string, provider: string) { await this.request(this.#base() + '/ask-hand', { askId, provider }); await this.readAsks(); }
  async waitAsk(askId: string) { await this.request(this.#base() + '/ask-wait', { askId }); await this.readAsks(); }
  /** The AI of this board's last request, for when none was chosen in this window. */
  lastWho(): Who {
    const last = [...this.asks.running, ...this.asks.items].filter(row => row.provider).at(-1);
    return { provider: last?.provider || 'claude', ...(last?.model ? { model: last.model } : {}), ...(last?.reasoning ? { reasoning: last.reasoning } : {}) };
  }

  // While something is being made the board is asked about often; otherwise rarely.
  #schedule(soon = false) {
    clearTimeout(this.#timer);
    if (!this.open || !this.board) return;
    const pollMs = this.#options.pollMs || 1500, busy = this.board.state?.active || this.board.state?.queued?.length || this.asks.running.length;
    this.#timer = setTimeout(() => void this.#poll().catch(() => {}).then(() => this.#schedule()), soon ? 400 : busy ? pollMs : pollMs * 4);
  }
  async #poll() {
    const id = this.board!.id, stands = () => JSON.stringify([this.board!.results, this.board!.state, this.board!.shown]), before = stands();
    // (Put in the trash somewhere else: read again, it says so.)
    const data = await this.request(this.#base() + '/state').catch(async (error: { status?: number }) => { if (error.status === 404 && this.#is(id) && !this.board!.trashed) await this.reread(); throw error; });
    if (!this.#is(id)) return;
    this.#absorb(data);
    const asks = JSON.stringify(data.asks || null);
    if (asks !== this.#asksSeen || this.asks.running.length && ++this.#beat % 4 === 0) { this.#asksSeen = asks; void this.readAsks().catch(() => {}); }
    if (stands() !== before) this.#changed('results');
    // Opened while ComfyUI was off or starting: what it can make with is asked again until it answers.
    if (!this.models.image && Date.now() - this.#modelsAt > 15000) void this.readModels();
    // Changed somewhere else while this screen had nothing unsaved: show it as it is now.
    const { layoutRevision, trashed } = this.board!;
    if (Number.isInteger(data.layoutRevision) && (trashed || data.layoutRevision !== layoutRevision) && !this.unsettled && !this.#options.handsOn()) {
      // (Which cards an AI at work has put there is known before they are seen: its hand draws them, ai-hand.ts.)
      if (this.asks.running.length) await this.readAsks();
      if (this.#is(id)) await this.reread();
    }
  }

  /** Whether this window runs an older build than the server hands out now: it knows itself from the build's list of files. */
  async checkBuild() {
    if (this.outdated || Date.now() - this.#buildAt < 30000) return this.outdated;
    this.#buildAt = Date.now();
    const mine = /\/public\/app\/chunks\/[^/?#]+\.js/.exec(import.meta.url)?.[0];
    if (!mine) return false;
    try { const list = await (await (this.#options.fetcher || fetch)('/public/app/manifest.json', { cache: 'no-store' })).text(); this.outdated = list.includes('/app/chunks/') && !list.includes(mine); } catch { return false; }
    if (this.outdated) this.#changed('save');
    return this.outdated;
  }

  // --- models, voices, people ----------------------------------------------
  /** The characters that can be brought in: those with a picture the person approved. */
  async people(): Promise<Person[]> {
    type Row = { id?: string; canvasId?: string; deletedAt?: string; name?: string; wear?: unknown; references?: Record<string, { approved?: boolean; assetId?: string } | null> };
    const data = await this.request('/api/character-studio/collection'), rows: (Row | null)[] = data.state?.items || data.collection?.state?.items || [];
    return rows.flatMap(row => {
      if (row?.deletedAt || row?.canvasId && row.canvasId !== this.board?.id) return [];
      const pictures = CHARACTER_VIEWS.flatMap(view => { const picture = row?.references?.[view]; return picture?.approved === true && opaque(picture.assetId) ? [{ assetId: picture.assetId, view }] : []; });
      return opaque(row?.id) && pictures.length ? [{ id: row.id, name: row.name || '', pictures, ...(typeof row.wear === 'string' && row.wear ? { wear: row.wear } : {}) }] : [];
    });
  }
  async #loadVoices() {
    try {
      const [data, kept] = await Promise.all([this.request('/api/voice/catalog'), this.request('/api/voice/voices')]), row = (item: { id: string; label?: string; name?: string }) => ({ id: item.id, name: item.label || item.name || item.id });
      this.speech = { models: (data.ttsModels || []).map(row), loras: (data.tts?.loras || []).map(row), kept: ((kept.items || []) as { id: string; name: string; referenceText?: string }[]).map((voice, _, all) => ({ id: voice.id, name: all.some(other => other.id !== voice.id && other.name === voice.name) && voice.referenceText ? `${voice.name} · “${voice.referenceText.slice(0, 12).replace(/[\s.,]+$/, '')}…”` : voice.name })) };
      this.#changed('setup');
    } catch { /* a voice card then offers only the default voice */ }
  }
  get signal() { return this.#controller!.signal; }
  get modelChoices() { return new NamedChoices(this.#options.fetcher); }
  async readModels(board = this.board!) {
    this.#modelsAt = Date.now();
    // Those read the last time stand here at once, and the ones of now take their place.
    const known = lastModels.get(board.environmentId);
    if (known && !this.models.image) { this.models = known; this.#changed('setup'); }
    const lists = await this.modelChoices.all(board.environmentId).catch(() => null);
    if (!lists) return;
    lastModels.set(board.environmentId, { ...lastModels.get(board.environmentId), ...lists });
    if (this.#is(board.id)) { this.models = { ...this.models, ...lists }; this.#changed('setup'); }
  }
  /** What the LoRA picker asks of the library: a model's family (a chosen model's is known), its LoRAs, and putting one on this computer's engine. */
  loraSource(models: () => string[], owner: () => object, model?: ModelChoice | null) {
    return forModel(createLoraSource(owner, () => this.board?.environmentId || '', models, this.signal, this.#options.fetcher), model);
  }
  /** This computer's LoRA files for a kind of card. */
  loraFiles(kind: 'image' | 'video') { return this.catalog(kind).then(catalog => catalog.options?.loras || []); }
  /** What this computer's engine offers for a kind of card: its ways of making, samplers, LoRA files. */
  catalog(kind: 'image' | 'video') {
    const { environmentId } = this.board!, key = environmentId + kind;
    if (!this.#catalogs.has(key)) {
      const found: Promise<EngineCatalog> = this.request(`/api/comfy/environments/${enc(environmentId)}/${kind}/catalog`);
      found.catch(() => this.#catalogs.delete(key)); this.#catalogs.set(key, found);
    }
    return this.#catalogs.get(key)!;
  }
  /** Whether a character has a voice of their own: asked once per character. */
  hasVoice(characterId?: string) {
    if (!characterId) return false;
    if (!this.#ownVoices.has(characterId)) {
      this.#ownVoices.set(characterId, false);
      void (this.#options.fetcher || fetch)(voiceUrl(characterId), { method: 'HEAD' }).then(reply => { if (reply.ok) { this.#ownVoices.set(characterId, true); this.#changed('setup'); } }, () => {});
    }
    return this.#ownVoices.get(characterId)!;
  }
}
