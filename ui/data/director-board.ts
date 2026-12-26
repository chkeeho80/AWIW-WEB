// One Director board and the list of boards: reading, saving, one step back, and every request made for it.
// The layout is saved a moment after it was last touched; results are read again while something is being made.
import { ModelChoices, NamedChoices } from './model-choices.ts';
import type { ChoiceKind, ModelChoice, ModelList } from './model-choices.ts';
import { createLoraSource, forModel } from './create-loras.ts';
import { appRequest } from '../../shared/app-request.js';
import { newComposerEnvironment } from '../../shared/composer-execution-environment.js';
import { selectBoard } from '../../shared/board-selection.js';
import { cleanPlan, isSong } from '../../shared/canvas-short.js';
import { isAbort } from './live.ts';
import { readEnvironments } from './comfy-environments.ts';
import type { AngleSet, Approval, Ask, Board, BoardFile, BoardRow, Card, Facts, Group, Kind, Short, Shown, Song, Step, Take, Use } from './director-types.ts';

const BOARD_KEY = 'awiw.director.canvas.v1';
const BOARDS = '/api/canvas/boards', TRASH = '/api/canvas/trash';
const enc = encodeURIComponent;
/** A character's pictures, the first being the one shown. */
const VIEWS = ['portrait', 'smile', 'talking', 'seated', 'hands', 'front', 'profileLeft', 'profileRight', 'back', 'fullbody', 'fullbodyBack', 'shirtlessFront', 'shirtlessBack', 'swimFront', 'swimBack', 'bodyFront', 'bodyBack', 'left', 'right'];
export const opaque = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,160}$/.test(value);
const FILE_TYPES = /^(image\/(png|jpeg|webp)|video\/(mp4|webm)|audio\/(wav|x-wav|wave|mpeg|mp3|flac))$/;
export const takesFile = (file: File) => FILE_TYPES.test(file.type);

type Environment = { id: string; name?: string; [key: string]: unknown };
export type TrashRow = { key: string; name: string; cards?: number; removedAt?: string };
export type Person = { id: string; name: string; wear?: string; pictures: { assetId: string; view: string }[] };
export type SavedFile = BoardFile & { fileId: string };
export type EngineCatalog = { recipes?: { id: string; supportsNegativePrompt?: boolean; defaults?: { sampler?: string; scheduler?: string; fps?: number; steps?: number }; limits?: { frames?: { min: number; max: number; step: number; offset?: number }; steps?: { min: number; max: number } }; samplingProfiles?: { id: string; steps: number; available?: boolean }[] }[]; options?: { loras?: string[]; samplers?: string[]; schedulers?: string[] } };
export type Who = { provider: string; model?: string; reasoning?: string };
type AskBody = Partial<Who> & { text: string; cardIds: string[]; [key: string]: unknown };
type Op = { op: string; [key: string]: unknown };
type MotionLook = { loading?: boolean; failed?: boolean; people?: number; badges?: string[] };
/** Remembers what the person usually chooses for a new card (the companion's own module, handed in by the shell). */
export type Recall = {
  fresh(card: Card): void; input(event: Event, card: Card): void; change(event: Event): void; render(...args: unknown[]): void;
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
  /** The board was changed in another window while this one had unsaved changes. */
  elsewhere: () => void;
  /** A card is being dragged: the board is not swapped under the hand. */
  handsOn: () => boolean;
};

export const assetUrl = (id: string, part: 'file' | 'thumbnail' = 'file') => `/api/gallery/images/${enc(id)}/${part}`;
const outputUrl = (environmentId: string, promptId: string, index?: number) => `/api/comfy/environments/${enc(environmentId)}/output?promptId=${enc(promptId)}&index=${Number(index) || 0}`;
export const fileUrl = (boardId: string, fileId: string) => `${BOARDS}/${enc(boardId)}/files/${enc(fileId)}`;
const outputThumb = (boardId: string, promptId: string, index?: number) => `${BOARDS}/${enc(boardId)}/outputs/${enc(promptId)}/${Number(index) || 0}/thumbnail`;
export const angleUrl = (characterId: string, file: string, madeAt?: string) => `/api/canvas/angles/${enc(characterId)}/${enc(file)}?v=${enc(madeAt || '')}`;
export const voiceUrl = (characterId: string) => '/api/canvas/voices/' + enc(characterId);
export const coverUrl = (row: BoardRow) => row.cover?.promptId ? outputThumb(row.id, row.cover.promptId, row.cover.index) : '';
export const filmUrl = (row: BoardRow) => row.film?.fileId ? fileUrl(row.id, row.film.fileId) : '';

/** A video or a sound whole, as it is kept. */
export const fileBytes = async (url: string) => (await fetch(url)).arrayBuffer();

/** What a card shows: what it made, a file put into it, or something from the library. */
export function shownBy(board: Board, card: Card): Shown | null {
  if (card.kind === 'text') return null;
  if (card.kind === 'character' && (card.characterId || !board.direct)) {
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
/** What a card made by hand shows: the take it stands on. */
export const shownTake = (board: Board, id: string) => board.takes?.[id]?.find(take => take.id === board.shown?.[id]);
export const takeShown = (board: Board, take: Take): Shown => ({ kind: take.kind, ...(take.fileId ? { url: fileUrl(board.id, take.fileId), thumb: fileUrl(board.id, take.fileId) + '/thumbnail', key: take.fileId } : { url: outputUrl(board.environmentId, take.promptId, take.index), thumb: outputThumb(board.id, take.promptId, take.index), key: take.promptId + ':' + take.index }), ...(take.size ? { size: take.size } : {}) });
export const stepUrl = (board: Board, step: Step) => step.fileId ? fileUrl(board.id, step.fileId) : step.assetId ? assetUrl(step.assetId) : step.promptId ? outputUrl(board.environmentId, step.promptId, step.index) : '';

export class DirectorBoards {
  boards: BoardRow[] = [];
  trash: TrashRow[] = [];
  board: Board | null = null;
  environments: Environment[] = [];
  /** What a card can be made with, by kind (backend/model-choices.mjs). */
  models: Partial<Record<ChoiceKind, ModelList>> = {};
  voices: { id: string; label: string }[] = [];
  /** What a voice card made by hand can choose: the speech models with their LoRAs, and the voices kept under a name. */
  speech: Record<'models' | 'loras' | 'kept', { id: string; name: string }[]> = { models: [], loras: [], kept: [] };
  asks: { items: Ask[]; running: Ask[]; known: boolean } = { items: [], running: [], known: false };
  loading = true;
  error = '';
  /** A board that is not being saved says so for as long as it is true. */
  saveError = '';
  /** Opened from a link to one card: only looked at, so sizes and heights are not written. */
  linked = false;
  recall: Recall | null = null;
  /** This window still runs the app as it was before an update: it draws cards a little differently, so it keeps no heights. */
  outdated = false;

  readonly #options: Options;
  #controller: AbortController | null = null;
  #dirty = false;
  #modelsAt = 0;
  /** The plan of a short was changed here and is not saved yet. */
  #planned = false;
  #planTimer: ReturnType<typeof setTimeout> | undefined;
  #saveTimer: ReturnType<typeof setTimeout> | undefined;
  #saving: Promise<void> | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #history: string[] = [];
  #undoTo?: number;
  #copies: Record<string, string> = {};
  #asksSeen = '';
  #beat = 0;
  #round = 0;
  #buildAt = 0;
  readonly #catalogs = new Map<string, Promise<EngineCatalog>>();
  readonly #angles = new Map<string, AngleSet | null>();
  readonly #ownVoices = new Map<string, boolean>();
  #castHere?: Set<string>;
  readonly #motionLooks = new Map<string, MotionLook>();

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
  /** Leaving: what is unsaved is sent first, and only then are the requests let go. */
  stop() {
    const ending = this.#controller, last = (this.#dirty || this.#planned) && this.board ? this.flush().catch(() => {}) : Promise.resolve();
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
    this.boards = boards.value.items || [];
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
  async readList() { this.boards = (await this.request(BOARDS)).items || []; this.#changed('list'); }
  async readTrash() { this.trash = (await this.request(TRASH)).items || []; this.#changed('list'); return this.trash; }
  async openBoard(id: string, linked = false) {
    await this.flush();
    this.#show(await this.request(`${BOARDS}/${enc(id)}`), linked);
  }
  async create(newName: (count: number) => string) {
    await this.flush();
    const binding = newComposerEnvironment(this.environments);
    const board: Board = await this.request(BOARDS, { name: newName(this.boards.length + 1), environmentId: binding.environmentId, direct: true, ...(binding.executionBinding ? { executionBinding: binding.executionBinding } : {}) });
    this.boards.unshift({ id: board.id, name: board.name, environmentId: board.environmentId, cards: 0 });
    this.#show(board, false);
  }
  #show(board: Board, linked: boolean) {
    if (!this.open) return;
    this.recall?.reset();
    this.linked = linked; this.board = board; this.#dirty = this.#planned = false; this.saveError = ''; this.#copies = {}; this.#history = []; this.#undoTo = undefined; this.#asksSeen = '';
    this.asks = { items: board.asks || [], running: [], known: false };
    try { selectBoard(board.id); } catch { /* the first board opens next time */ }
    this.#changed('board');
    this.#schedule(); void this.readAsks().catch(() => {}); void this.readModels(board);
  }
  rename(name: string) {
    if (!this.board) return;
    this.board.name = name.slice(0, 120) || this.board.name;
    const row = this.boards.find(item => item.id === this.board!.id);
    if (row) row.name = this.board.name;
    this.touch(); this.#changed('list');
  }
  /** Into the bin, from where it can be brought back. Returns whether it was the open one. */
  async putAway(id: string) {
    const mine = id === this.board?.id;
    if (mine) await this.flush();
    await this.request(`${BOARDS}/${enc(id)}/remove`, {});
    this.boards = this.boards.filter(row => row.id !== id);
    if (mine) { try { this.#options.storage?.removeItem(BOARD_KEY); } catch { /* it is not in the list any more */ } this.board = null; }
    await this.readTrash();
    return mine;
  }
  async bringBack(key: string) { this.trash = (await this.request(TRASH, { restore: key })).items || []; await this.readList(); }
  /** What deleting for good would take. */
  async countPurge(key: string): Promise<{ files: number; left: number; own: number }> { return (await this.request(TRASH, { purge: key })).found || { files: 0, left: 0, own: 0 }; }
  async purge(key: string) { this.trash = (await this.request(TRASH, { purge: key, confirm: true })).items || []; this.#changed('list'); }

  // --- saving --------------------------------------------------------------
  /** The person changed the layout: saved a moment later. */
  touch() {
    this.linked = false; this.#dirty = true;
    clearTimeout(this.#saveTimer); this.#saveTimer = setTimeout(() => void this.flush().catch(this.#options.report), 700);
  }
  async flush(): Promise<void> {
    // (The cards first: a plan may be made of one that was just put down.)
    await this.#saveBoard(); if (this.#planned) await this.#savePlan();
  }
  async #saveBoard(): Promise<void> {
    clearTimeout(this.#saveTimer);
    if (this.#saving) await this.#saving.catch(() => {});
    const board = this.board;
    if (!board || !this.#dirty) return;
    this.#dirty = false;
    const copies = this.#copies; this.#copies = {};
    const { name, nodes, wires, groups, layoutRevision } = board;
    const headers = this.recall?.take(), undoTo = this.#undoTo;
    this.#undoTo = undefined;
    this.#saving = this.request(this.#base(board), { name, nodes, wires, groups, layoutRevision, copies },
      undoTo === undefined ? headers : { ...headers, 'X-AWIW-Canvas-Undo': String(undoTo) }).then(data => {
      if (this.board?.id === board.id) { this.#absorb(data); this.board.layoutRevision = data.layoutRevision; }
      if (this.saveError) { this.saveError = ''; this.#changed('save'); }
    }, async error => {
      if (error?.code === 'canvas_changed_elsewhere') { this.#options.elsewhere(); return this.reread(); }
      if (this.board === board && undoTo !== undefined) this.#rememberUndo(undoTo);
      this.#dirty = true; this.#copies = { ...copies, ...this.#copies };
      if (!isAbort(error)) { this.saveError = error?.message || this.#options.fallback(); this.#changed('save'); }
      throw error;
    }).finally(() => { this.#saving = null; });
    await this.#saving;
    this.#changed('layout');
  }
  #absorb(data: Partial<Board>) {
    if (!this.board || data.id && data.id !== this.board.id) return;
    for (const key of ['results', 'state', 'files', 'revision', 'takes', 'shown'] as const) if (data[key] !== undefined) Object.assign(this.board, { [key]: data[key] });
    if (data.short && !this.#planned) {
      // (A plan still being written in keeps the words exactly as they are typed.)
      const { short: now } = this.board, plan = (short: Short) => JSON.stringify(cleanPlan(short, this.board!.nodes.map(card => card.id)));
      this.board.short = now && !data.short.laid && plan(now) === plan(data.short) ? { ...data.short, title: now.title, story: now.story, materials: now.materials, cuts: now.cuts } : data.short;
    }
  }
  /** The board as the server has it now: changed in another window, or by something other than this screen. */
  async reread() {
    const id = this.board!.id, data: Board = await this.request(`${BOARDS}/${enc(id)}`);
    if (!this.#is(id)) return;
    this.recall?.reset();
    this.board = data; this.asks.items = data.asks || []; this.#dirty = false; this.#copies = {}; this.#history = []; this.#undoTo = undefined;
    this.#changed('board', true);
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

  // --- a short -------------------------------------------------------------
  /** The person changed the plan: saved a moment later. */
  touchPlan() { this.#planned = true; clearTimeout(this.#planTimer); this.#planTimer = setTimeout(() => void this.flush().catch(this.#options.report), 600); }
  async #savePlan() {
    clearTimeout(this.#planTimer);
    const board = this.board; if (!board?.short || !this.#planned) return;
    this.#planned = false;
    const { title, story, limit, materials, cuts } = board.short;
    try { await this.request(this.#base(board) + '/short', { do: 'set', plan: { title, story, ...(isSong(board.short) ? {} : { limit }), materials, cuts } }); }
    catch (error) { if (this.board === board && !isAbort(error)) this.#planned = true; throw error; }
  }
  /** Chooses the story of a short, lays its cards out, makes them, stops, or answers a choice. */
  async short(body: { do: 'set' | 'pick' | 'others' | 'back' | 'song' | 'sing' | 'span' | 'lay' | 'make' | 'stop' | 'choose' | 'other'; story?: number; again?: boolean; nodeId?: string; takeId?: string; whole?: boolean; make?: boolean; text?: string; ratio?: string } & Partial<Who>) {
    await this.flush(); this.#take(await this.request(this.#base() + '/short', body), true);
    if (['pick', 'others', 'span'].includes(body.do)) await this.readAsks();
  }

  // --- changing it through the server --------------------------------------
  /** Does these steps on the saved board and shows it as it is afterwards. */
  async apply(ops: Op[], quiet = false): Promise<{ refs?: Record<string, string> }> {
    await this.flush();
    const done = await this.request(this.#base() + '/apply', { ops, ...(quiet ? { quiet: true } : {}) });
    await this.reread();
    return done;
  }
  /** Makes a card. Made again, it keeps its place and takes the new one; what it held stands under it. */
  async make(id: string, extra: Record<string, unknown> = {}) {
    this.#dirty = true; await this.flush();
    const data = await this.request(this.#base() + '/run', { nodeId: id, ...extra });
    this.#take(data);
    return (data.madeCardId as string | undefined) || id;
  }
  async #cast(nodeId: string, answer: object) {
    this.#dirty = true; await this.flush();
    this.#take(await this.request(this.#base() + '/cast', { nodeId, ...answer }), true);
  }
  chooseFace(nodeId: string, assetId: string) { this.#castHere = undefined; return this.#cast(nodeId, { assetId }); }
  /** A person cast for this canvas becomes a character of the app. */
  async growPerson(nodeId: string) { await this.#cast(nodeId, { grow: true }); this.#castHere = undefined; }
  answerView(nodeId: string, assetId: string | null) { return this.#cast(nodeId, assetId ? { approve: assetId } : { discard: true }); }
  /** A reply that carries the whole layout: the server put cards down itself. */
  #take(data: Board, soon = false) {
    if (!this.#is(data.id)) return;
    const { nodes, wires, groups, layoutRevision } = data;
    Object.assign(this.board!, { nodes, wires, groups, layoutRevision });
    this.#absorb(data); this.#history = []; this.#undoTo = undefined;
    this.#changed('results'); this.#schedule(soon);
  }
  /** The stretch of a take that is used; null: all of it. */
  async use(nodeId: string, takeId: string, use: Use | null) { await this.flush(); this.#absorb(await this.request(this.#base() + '/take', { nodeId, takeId, use })); this.#changed('results'); }
  /** The body that goes with the face a person card shows; null: the face alone. */
  async build(nodeId: string, takeId: string, build: string | null) { await this.flush(); this.#absorb(await this.request(this.#base() + '/take', { nodeId, takeId, build })); this.#changed('results'); }
  /** When each line of the song or the words a card holds is heard. */
  async times(nodeId: string) { await this.flush(); this.#absorb(await this.request(this.#base() + '/times', { nodeId })); this.#changed('results'); }
  /** Shows another take of a card made by hand, or takes one out of it. */
  async take(nodeId: string, takeId: string, remove = false) { await this.flush(); this.#absorb(await this.request(this.#base() + '/take', { nodeId, takeId, ...(remove ? { remove } : {}) })); this.#changed('results'); }
  async stopMaking(id: string) { this.#absorb(await this.request(this.#base() + '/stop', { nodeId: id })); this.#changed('results'); }
  async approve(group: Group, on: boolean) {
    await this.flush();
    const made: { approved?: Approval } = await this.request(this.#base() + '/approve', { groupId: group.id, ...(on ? {} : { approve: false }), ...(group.virtual && on ? { nodeIds: group.nodeIds } : {}) });
    const board = this.board!;
    if (group.virtual) { board.stages = { ...board.stages }; if (on) board.stages.pictures = made.approved; else delete board.stages.pictures; }
    else if (made.approved) group.approved = made.approved; else delete group.approved;
    this.#changed('layout');
  }
  async setLine(nodeId: string, index: number, from: number, to: number) {
    const data: { song?: Song } = await this.request(this.#base() + '/line', { nodeId, index, from, to });
    if (data?.song && this.board?.songs) { this.board.songs[nodeId] = data.song; this.#changed('layout'); }
  }
  async keepInLibrary(nodeId: string, on: boolean): Promise<{ already?: boolean }> {
    await this.flush();
    const data = await this.request(this.#base() + '/keep', { nodeId, ...(on ? {} : { keep: false }) });
    await this.reread();
    return data;
  }
  async assetOf(nodeId: string): Promise<{ assetId?: string; kind?: Kind }> { await this.flush(); return this.request(this.#base() + '/asset', { nodeId }); }
  /** Unused cards and files: counted first, sent to the Recycle Bin when confirmed. */
  async countUnused(): Promise<{ cards: number; files: number }> { await this.flush(); return { cards: 0, files: 0, ...(await this.request(this.#base() + '/clear', {})).found }; }
  async clearUnused(): Promise<{ cards: number; files: number }> {
    await this.flush();
    const { cleared } = await this.request(this.#base() + '/clear', { confirm: true });
    await this.reread();
    return { cards: 0, files: 0, ...cleared };
  }
  async sweepFiles(): Promise<{ removed?: number; bytes?: number }> { await this.flush(); const done = await this.request(this.#base() + '/sweep', {}); await this.reread(); return done; }
  /** The frame rate and frame count of these cards' videos, read from the files. */
  async clipFacts(ids: string[]): Promise<Record<string, Facts>> { return (await this.request(this.#base() + '/clips', { ids })).items || {}; }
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
  lipsync(prepare = false): Promise<{ ready?: boolean; state?: string; phase?: string; canPrepare?: boolean; reason?: string; error?: string; downloadGB?: number }> {
    return this.request('/api/canvas/lipsync', prepare ? { prepare: true } : undefined);
  }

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
  /** The AI of this board's last request, for when none was chosen in this window. */
  lastWho(): Who {
    const last = [...this.asks.running, ...this.asks.items].filter(row => row.provider).at(-1);
    return { provider: last?.provider || 'claude', ...(last?.model ? { model: last.model } : {}), ...(last?.reasoning ? { reasoning: last.reasoning } : {}) };
  }

  // While something is being made the board is asked about often; otherwise rarely.
  #schedule(soon = false) {
    clearTimeout(this.#timer);
    if (!this.open || !this.board) return;
    const pollMs = this.#options.pollMs || 1500, busy = this.board.state?.active || this.board.state?.queued?.length || this.board.state?.short || this.asks.running.length;
    this.#timer = setTimeout(() => void this.#poll().catch(() => {}).then(() => this.#schedule()), soon ? 400 : busy ? pollMs : pollMs * 4);
  }
  async #poll() {
    const id = this.board!.id, stands = () => JSON.stringify([this.board!.results, this.board!.state, this.board!.shown, this.board!.short]), before = stands(), data = await this.request(this.#base() + '/state');
    if (!this.#is(id)) return;
    this.#absorb(data);
    const asks = JSON.stringify(data.asks || null);
    if (asks !== this.#asksSeen || this.asks.running.length && ++this.#beat % 4 === 0) { this.#asksSeen = asks; void this.readAsks().catch(() => {}); }
    if (stands() !== before) this.#changed('results');
    // Opened while ComfyUI was off or starting: what it can make with is asked again until it answers.
    if (!this.models.image && Date.now() - this.#modelsAt > 15000) void this.readModels();
    // Changed somewhere else while this screen had nothing unsaved: show it as it is now.
    const { short, songs, layoutRevision } = this.board!, timed = Boolean(short?.span && short.song && !songs?.[short.song]);
    if ((timed || Number.isInteger(data.layoutRevision) && data.layoutRevision !== layoutRevision) && !this.unsettled && !this.#options.handsOn()) await this.reread();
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
      const pictures = VIEWS.flatMap(view => { const picture = row?.references?.[view]; return picture?.approved === true && opaque(picture.assetId) ? [{ assetId: picture.assetId, view }] : []; });
      return opaque(row?.id) && pictures.length ? [{ id: row.id, name: row.name || '', pictures, ...(typeof row.wear === 'string' && row.wear ? { wear: row.wear } : {}) }] : [];
    });
  }
  async #loadVoices() {
    try {
      const [data, kept] = await Promise.all([this.request('/api/voice/catalog'), this.request('/api/voice/voices')]), row = (item: { id: string; label?: string; name?: string }) => ({ id: item.id, name: item.label || item.name || item.id });
      this.speech = { models: (data.ttsModels || []).map(row), loras: (data.tts?.loras || []).map(row), kept: ((kept.items || []) as { id: string; name: string; referenceText?: string }[]).map((voice, _, all) => ({ id: voice.id, name: all.some(other => other.id !== voice.id && other.name === voice.name) && voice.referenceText ? `${voice.name} · “${voice.referenceText.slice(0, 12).replace(/[\s.,]+$/, '')}…”` : voice.name })) };
      this.voices = (data.voicePresets || []).filter((row: { ready?: boolean; id?: string }) => row.ready && opaque(row.id)).map((row: { id: string; label?: string; name?: string; title?: string }) => ({ id: row.id, label: row.label || row.name || row.title || row.id }));
      this.#changed('setup');
    } catch { /* a voice card then offers only the default voice */ }
  }
  get signal() { return this.#controller!.signal; }
  get modelChoices() { return new (this.board?.direct ? NamedChoices : ModelChoices)(this.#options.fetcher); }
  async readModels(board = this.board!) {
    this.#modelsAt = Date.now();
    await Promise.all((['image', 'edit', 'video', 'music'] as const).map(async kind => {
      const list = await this.modelChoices.list(board.environmentId, kind).catch(() => null);
      if (list && this.#is(board.id)) { this.models = { ...this.models, [kind]: list }; this.#changed('setup'); }
    }));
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
  /** A character's angle set (their face from one side to the other): asked once per character. */
  anglesOf(characterId?: string) {
    if (!characterId) return null;
    if (!this.#angles.has(characterId)) {
      this.#angles.set(characterId, null);
      void this.request('/api/canvas/angles/' + enc(characterId)).then((set: AngleSet) => { if (set?.pictures?.length) { this.#angles.set(characterId, set); this.#changed('setup'); } }, () => {});
    }
    return this.#angles.get(characterId) || null;
  }
  /** Whether a person was cast for a canvas alone and is not a character of the app yet: asked once. */
  castHere(characterId?: string) {
    if (!this.#castHere) {
      this.#castHere = new Set();
      void this.request('/api/character-studio/collection').then((data: { state?: { items?: { id: string; canvasId?: string }[] } }) => {
        this.#castHere = new Set((data.state?.items || []).filter(row => row.canvasId).map(row => row.id)); if (this.#castHere.size) this.#changed('setup');
      }, () => { this.#castHere = undefined; });
    }
    return Boolean(characterId && this.#castHere?.has(characterId));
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
  async keepVoice(characterId: string, nodeId: string, text: string) {
    await this.request(this.#base() + '/own', { characterId, voice: { nodeId, text } });
    this.#ownVoices.delete(characterId);
  }
  /** How many people move in the video a motion card follows: looked at once for each video, before the card is made. */
  severalMove(video: Card, key: string) {
    if (!this.#motionLooks.has(key)) {
      this.#motionLooks.set(key, { loading: true });
      void this.request(this.#base() + '/source', { nodeId: video.id })
        .then(found => this.request(`/api/comfy/environments/${enc(found.environmentId)}/motion/look-reference`, { referenceSourceId: found.sourceId }))
        .then((look: MotionLook) => { this.#motionLooks.set(key, look); this.#changed('setup'); }, () => this.#motionLooks.set(key, { failed: true }));
    }
    const look = this.#motionLooks.get(key)!;
    return Number(look.people) > 1 || (look.badges || []).includes('group');
  }
}
