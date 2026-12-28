// ComfyUI › Custom nodes (awiw-comfy-nodes): the names of the packs at the left, and at the right, in one large sentence,
// what the pointed one does, how it is and what can be done with it. What is broken speaks first. The one field finds in
// the packs here and shows what could be installed in the same place; a workflow file dropped anywhere shows which packs
// it lacks. No nodes are drawn here (the user, 2026-12-28).
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { getLocale } from '../../../shared/i18n.js';
import { checkUpdates, nodeChanges, purgeNode, searchRegistry } from '../../data/comfy-management.ts';
import { isCoreCare } from '../../data/comfy-core.ts';
import { changeNodes, closeCare, inKorean, lookAtWorkflow, nodeBoardOf, nodeCareOf, packVersions, searchCause, stopSearch } from '../../data/comfy-node-board.ts';
import type { BoardPack, NodeBoard, NodeCare, NodeVersions, RegistryNode, SourceReceipt, WorkflowLook } from '../../data/comfy-types.ts';
import { failureOf, isAbort, type Reading } from '../../data/live.ts';
import { base } from '../../parts/base.ts';
import { nodePackWindow } from '../comfy-workspace/windows/node-pack.ts';
import { handWorkflow } from '../comfy-workspace/handoff.ts';
import { nodeStyles } from './board-styles.ts';
import { say } from './board-text.ts';
import { ago, cameIn, findMine, findNew, flowName, isHit, isIdle, isUsed, isWorkflow, jo, type Line, needOf, needsKorean, type Only, overall, plainText, registryQuery, shortName, usedFlows, workflowInPng } from './board-view.ts';
import { bright, type Doing, press, speech, toldNew, toldPack, toldTwins, type View, wordsOf } from './told.ts';
import { findKind, draftSource, receiptValid, registryResults } from './view.ts';
import './env-picker.ts';
import './source.ts';
import type { NodesContext } from './index.ts';

type Found = { query: string; state: 'searching' | 'failed' | 'complete'; rows: RegistryNode[]; why: string };
type Dropped = { name: string; workflow: object; look: WorkflowLook | null };
type Source = { nodeId: string; loading: boolean; receipt: SourceReceipt | null; error: string };
/** One name at the left: a pack of mine, one of the Registry, or one a dropped workflow lacks. */
type Row = { id: string; name: string; pack?: BoardPack; found?: RegistryNode; inside?: string[]; lack?: WorkflowLook['packs'][number] };
const NARROWEST = .76, LARGEST = 1.8, CHECK_AFTER = 12 * 3_600_000, WORDS_AT_ONCE = 8, DONE_STAYS = 2600;
const ALL = 'all';

export class ComfyNodes extends LitElement {
  static properties = {
    context: { attribute: false }, board: { state: true }, care: { state: true }, coreMoving: { state: true }, failure: { state: true }, sending: { state: true }, size: { state: true },
    at: { state: true }, view: { state: true }, versions: { state: true }, twin: { state: true }, only: { state: true }, holding: { state: true }, query: { state: true }, found: { state: true }, dropped: { state: true },
    sure: { state: true }, removedOpen: { state: true }, checking: { state: true }, done: { state: true }, words: { state: true }, source: { state: true }, packOpen: { state: true },
  };
  declare context: NodesContext;
  declare board: Reading<NodeBoard>;
  declare care: NodeCare | null;
  declare coreMoving: boolean;
  declare failure: string;
  /** The change just pressed, until the server has taken it. */
  declare sending: string[] | null;
  /** The screen's room in its own units, how large one unit is drawn, and where its left line is (clear of the side menu). */
  declare size: { w: number; h: number; k: number; left: number };
  /** Whom the words at the right are about; '' while nobody was pointed at yet: the first with a fault, else all. */
  declare at: string;
  declare view: View;
  declare versions: NodeVersions | null;
  declare twin: number | null;
  /** Which names stand out: while the pointer is on a line at the right, or held by a press. */
  declare only: Only | '';
  declare holding: boolean;
  declare query: string;
  declare found: Found | null;
  declare dropped: Dropped | null;
  /** The press that asks once more before it is done ("off:<pack>"). */
  declare sure: string;
  declare removedOpen: boolean;
  declare checking: boolean;
  /** What has just come to a good end, said for a moment. */
  declare done: { id: string; text: string } | null;
  /** The makers' words in Korean, by their own text. */
  declare words: Record<string, string>;
  declare source: Source | null;
  declare packOpen: boolean;

  static styles = [base, nodeStyles];

  private leave = new AbortController();
  private stops: (() => void)[] = [];
  private seen = new ResizeObserver(() => this.measureRoom());
  private asking: AbortController | null = null;
  private typing = 0;
  private asked = false;
  private wordsAsked = new Set<string>();
  private wordsSoon = 0;
  private wordsOut = false;
  private pointer = { x: 0, y: 0, soon: 0 };
  private doneSoon = 0;
  /** Ids of an install that ended well, until the packs read anew show what came in. */
  private coming: string[] = [];

  constructor() {
    super();
    this.board = { data: null, error: null }; this.care = null; this.coreMoving = false; this.failure = ''; this.sending = null; this.size = { w: 0, h: 0, k: 1, left: 84 }; this.at = ''; this.view = ''; this.versions = null; this.twin = null; this.only = ''; this.holding = false;
    this.query = ''; this.found = null; this.dropped = null; this.sure = ''; this.removedOpen = false; this.checking = false; this.done = null; this.words = {}; this.source = null; this.packOpen = false;
  }
  private get where() { return this.context.environment()?.id ?? ''; }
  private get data() { return this.board.data; }
  private get running() { return Boolean(this.care && !this.care.finishedAt); }
  private get hunting() { return this.running && this.care?.action === 'search'; }
  private get held() { return this.running || this.coreMoving || Boolean(this.sending); }

  connectedCallback() {
    super.connectedCallback();
    if (this.leave.signal.aborted) this.leave = new AbortController();
    const id = this.where; if (!id) return;
    this.stops = [
      nodeBoardOf(id).subscribe(value => { this.board = value; if (value.data) { this.welcome(value.data); void this.askVersions(value.data); } }),
      nodeCareOf(id).subscribe(({ data }) => {
        // A change of ComfyUI itself is told by Launcher; here it only holds the buttons until it ends.
        const next = data?.care ?? null, core = isCoreCare(next) && !next.finishedAt;
        if (this.coreMoving && !core) nodeBoardOf(id).nudge();
        this.coreMoving = core;
        const before = this.care; this.care = isCoreCare(next) ? null : next;
        if (before && !before.finishedAt && this.care?.finishedAt) { this.ended(this.care); nodeBoardOf(id).nudge(); if (this.dropped) void this.lookAgain(); }
      }),
    ];
    nodeBoardOf(id).refresh();
    this.seen.observe(this);
    document.addEventListener('keydown', this.onKey); this.addEventListener('dragover', this.onOver); this.addEventListener('drop', this.onDrop);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = []; this.leave.abort(); this.asking?.abort(); this.seen.disconnect();
    for (const timer of [this.typing, this.wordsSoon, this.pointer.soon, this.doneSoon]) clearTimeout(timer);
    document.removeEventListener('keydown', this.onKey); this.removeEventListener('dragover', this.onOver); this.removeEventListener('drop', this.onDrop);
  }
  private measureRoom() {
    const width = this.clientWidth, height = this.clientHeight; if (!width || !height) return;
    const k = Math.max(NARROWEST, Math.min(LARGEST, width / 1920, height / 1000)), w = width / k, h = height / k, left = (height < 860 ? 96 : 84) / k;
    if (Math.abs(this.size.w - w) > .5 || Math.abs(this.size.h - h) > .5) this.size = { w, h, k, left };
  }

  /* ---------- whom the words are about ---------- */
  private point(id: string) {
    if (this.hunting || id === this.at && this.twin === null) return;
    this.at = id; this.view = ''; this.versions = null; this.sure = '';
    if (this.twin !== null) { this.twin = null; this.only = ''; this.holding = false; }
  }
  /** On the way to the words at the right, a name that is only crossed is not meant. */
  private onMove = (event: PointerEvent) => {
    const { pointer } = this, dx = event.clientX - pointer.x, dy = event.clientY - pointer.y; pointer.x = event.clientX; pointer.y = event.clientY; clearTimeout(pointer.soon);
    const row = (event.target as Element).closest<HTMLElement>('.row[data-id]'), id = row?.dataset.id; if (!id || this.holding && !row.classList.contains('hit') && id !== ALL) return;
    if (dx > 3 && dx > Math.abs(dy) * 1.3) pointer.soon = window.setTimeout(() => this.point(id), 190); else this.point(id);
  };
  private onKey = (event: KeyboardEvent) => {
    if (this.source || this.packOpen) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && !event.composedPath().some(part => (part as Element).matches?.('awiw-comfy-env-picker, pre, .right'))) {
      const names = [...this.renderRoot.querySelectorAll<HTMLElement>('.row[data-id]')], next = names[Math.max(0, Math.min(names.length - 1, names.findIndex(row => row.classList.contains('at')) + step))];
      if (next) { event.preventDefault(); this.point(next.dataset.id!); next.scrollIntoView({ block: 'nearest' }); }
    }
    if (event.key !== 'Escape') return;
    if (this.view || this.twin !== null || this.holding) this.plain(); else if (this.removedOpen) this.removedOpen = false; else if (this.query) this.type(''); else if (this.dropped) this.leaveDropped();
  };
  private plain() { this.view = ''; this.versions = null; this.twin = null; this.only = ''; this.holding = false; this.sure = ''; }

  /* ---------- doing ---------- */
  /** Runs one request; a failure is said at the bottom, and nothing is said after the screen was left. */
  private async run(work: (signal: AbortSignal) => Promise<unknown>) {
    const { signal } = this.leave; this.failure = '';
    try { await work(signal); } catch (error) { if (!signal.aborted && !isAbort(error)) this.failure = failureOf(error).message; }
  }
  private async change(action: string, items: object[], ids: string[]) {
    if (this.held) return;
    this.sending = ids; this.sure = '';
    await this.run(() => changeNodes(this.where, action, items));
    this.sending = null;
  }
  /** Turning off or taking out what is in use asks once more on the same button. */
  private certain(action: 'off' | 'remove', pack: BoardPack) {
    const key = `${action}:${pack.id}`;
    if (!isUsed(pack) || this.sure === key || needOf(pack, this.data!, Date.now()) === 'found') return true;
    this.sure = key; return false;
  }
  private sureWords(action: 'off' | 'remove', pack: BoardPack) {
    if (this.sure !== `${action}:${pack.id}`) return say(`do.${action}`);
    const end = action === 'off' ? 'Off' : 'Remove', name = pack.own ? this.feature(pack.own) : flowName(this.data, usedFlows(pack)[0], this.feature);
    return say((pack.own ? 'own' : 'used') + end, { feature: name, flow: name, i: jo(name, '이', '가') });
  }
  private feature = (id: string) => say(`feature.${id}`);
  /** What is being done to this one now, as a sentence. */
  private step(id: string) {
    if (this.sending?.includes(id)) return say('step.checking');
    const { care } = this; if (!this.running || !care?.ids?.includes(id) || this.hunting) return '';
    if (care.step !== 'changing') return say(`step.${care.step}`);
    return care.ids[care.at ?? 0] !== id ? say('step.wait') : say('changing.' + (['git', 'folder'].includes(care.action) ? 'install' : care.action));
  }
  /** A change came to its end: what went well is said where it was pressed, what did not is said before everything else. */
  private ended(care: NodeCare) {
    const well = care.started !== false && !care.error && care.results.every(row => row.ok), ids = care.ids ?? [];
    if (!well) { this.at = ALL; this.plain(); return; }
    if (care.action === 'search') { this.at = ''; return; }
    if (['install', 'git', 'folder'].includes(care.action)) { if (!this.dropped) this.coming = ids; return; }
    if (['parts', 'update', 'version'].includes(care.action) && ids.includes(this.at)) this.tell(this.at, care.action);
  }
  private tell(id: string, action: string) {
    this.view = ''; this.versions = null; this.done = { id, text: say(`done.${action}`) }; clearTimeout(this.doneSoon); this.doneSoon = window.setTimeout(() => { this.done = null; }, DONE_STAYS);
  }
  /** The pack that was just installed is shown among mine. */
  private welcome(board: NodeBoard) {
    const pack = this.coming.length ? cameIn(board.packs, this.coming) : undefined; if (!pack) return;
    this.coming = []; this.type(''); this.point(pack.id); this.tell(pack.id, 'install');
  }
  private get doing(): Doing { return {
    act: (action, pack) => {
      if ((action === 'off' || action === 'remove') && !this.certain(action, pack)) return;
      const back = pack.back && { id: pack.id, ...(pack.back.version ? { version: pack.back.version } : { revision: pack.back.revision }) };
      // What the words were about stays: with nothing pointed at yet, the first with a fault would give way to the next.
      if (this.twin === null) this.at = pack.id; if (action === 'remove') this.at = ALL;
      if (action !== 'back' || back) void this.change(action === 'back' ? 'version' : action, [action === 'back' ? back! : { id: pack.id }], [pack.id]);
    },
    version: (pack, item) => { this.at = pack.id; void this.change('version', [{ id: pack.id, ...(item.revision ? { revision: item.revision } : { version: item.version }) }], [pack.id]); },
    show: view => {
      const pack = this.data?.packs.find(item => item.id === this.subject()); this.at = pack?.id ?? this.at; this.view = view; this.versions = null; if (view !== 'versions' || !pack) return;
      void this.run(async signal => { try { const value = await packVersions(this.where, pack.id, signal); if (this.at === pack.id) this.versions = value; } catch (error) { this.view = ''; throw error; } });
    },
    hunt: flow => this.saying('hunt', flow), source: pack => { void this.openSource(pack.id); }, own: () => { this.packOpen = true; },
    label: (action, pack) => this.sureWords(action, pack), sure: (action, pack) => this.sure === `${action}:${pack.id}`, held: this.held, flow: id => flowName(this.data, id, this.feature),
  }; }
  private async askVersions(board: NodeBoard) {
    if (this.asked || !board.packs.length || board.state === 'none') return;
    this.asked = true;
    if (board.checkedAt && Date.now() - Date.parse(board.checkedAt) < CHECK_AFTER) return;
    await this.check(true);
  }
  /** Looks whether newer versions are out; nothing is installed by it. The first look is made by itself and stays quiet when it fails. */
  private async check(quiet = false) {
    if (this.checking || this.held) return;
    this.checking = true;
    await this.run(async () => { await checkUpdates(this.where); nodeBoardOf(this.where).nudge(); });
    if (quiet) this.failure = ''; this.checking = false;
  }
  private saying(does: string, arg = '') {
    const { data } = this; if (!data) return;
    if (does === 'hunt') void this.run(() => searchCause(this.where, arg || undefined));
    if (does === 'stop') void this.run(() => stopSearch(this.where));
    if (does === 'close') void this.run(() => closeCare(this.where));
    if (does === 'launcher') this.context.navigate('comfy', 'launcher');
    if (does === 'twins') { this.twin = 0; this.only = 'twin'; this.holding = true; }
    if (does === 'idle') { this.at = ALL; this.only = 'idle'; this.holding = true; }
    if (does === 'updateAll') { const ids = data.packs.filter(pack => needOf(pack, data, Date.now()) === 'update').map(pack => pack.id); void this.change('update', ids.map(id => ({ id })), ids); }
  }
  private async openSource(nodeId: string) {
    this.source = { nodeId, loading: true, receipt: null, error: '' };
    try {
      const receipt = await nodeChanges(this.where, nodeId, this.leave.signal);
      this.source = { nodeId, loading: false, receipt: receiptValid(receipt, nodeId) ? receipt : null, error: receiptValid(receipt, nodeId) ? '' : say('retry') };
    } catch (error) { if (!isAbort(error)) this.source = { nodeId, loading: false, receipt: null, error: failureOf(error).message }; }
  }

  /* ---------- finding and installing ---------- */
  private type(text: string) {
    this.query = text; this.at = ''; this.plain(); this.removedOpen = false; clearTimeout(this.typing); this.asking?.abort(); this.found = null;
    const query = text.trim(); if (findKind(query) !== 'name' || registryQuery(query).length < 2) return;
    this.found = { query, state: 'searching', rows: [], why: '' };
    this.typing = window.setTimeout(() => void this.ask(query), 350);
  }
  private async ask(query: string) {
    const asking = this.asking = new AbortController();
    try { const rows = registryResults(await searchRegistry(this.where, registryQuery(query), asking.signal)); if (!asking.signal.aborted) this.found = { query, state: 'complete', rows, why: '' }; }
    catch (error) { if (!asking.signal.aborted && !isAbort(error)) this.found = { query, state: 'failed', rows: [], why: failureOf(error).message }; }
  }
  private async chooseFolder() {
    const path = await this.context.chooseFolder({ initialPath: '', title: say('folderTitle'), signal: this.leave.signal });
    if (path && !this.leave.signal.aborted) this.type(path);
  }

  /* ---------- a dropped workflow ---------- */
  private onOver = (event: DragEvent) => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); event.stopPropagation(); } };
  private onDrop = (event: DragEvent) => { const file = event.dataTransfer?.files[0]; if (!file) return; event.preventDefault(); event.stopPropagation(); void this.take(file); };
  private async take(file: File) {
    await this.run(async () => {
      let workflow: unknown = null;
      if (file.size < 64 * 1024 ** 2) { const bytes = new Uint8Array(await file.arrayBuffer()); try { workflow = workflowInPng(bytes) ?? JSON.parse(new TextDecoder().decode(bytes)); } catch { /* said below */ } }
      if (!isWorkflow(workflow)) throw new Error(say('notWorkflow'));
      this.type(''); this.dropped = { name: file.name.replace(/\.[^.]+$/, '') || say('untitled'), workflow, look: null }; this.at = ALL;
      await this.lookAgain();
    });
  }
  private async lookAgain() {
    const { dropped } = this; if (!dropped) return;
    const look = await lookAtWorkflow(this.where, dropped.workflow, this.leave.signal).catch(error => { if (this.dropped === dropped) this.dropped = null; throw error; });
    if (this.dropped === dropped) this.dropped = { ...dropped, look };
  }
  private leaveDropped() { this.dropped = null; this.at = ''; }
  private installAll(packs: WorkflowLook['packs']) {
    // Registry packs in one go; what only a repository is named for goes the Git way after them.
    const registry = packs.filter(pack => pack.nodeId), rest = packs.filter(pack => !pack.nodeId);
    const group = registry.length ? registry : rest; if (!group.length) return;
    void this.change(registry.length ? 'install' : 'git', group.map(pack => pack.nodeId ? { nodeId: pack.nodeId } : { repository: pack.repository }), group.map(pack => pack.nodeId ?? pack.repository ?? ''));
  }
  private openInCanvas() { if (this.dropped) { const where = handWorkflow({ name: this.dropped.name, workflow: this.dropped.workflow, environmentId: this.where }, this.context.toast); if (where) this.context.navigate('comfy', where); } }

  /* ---------- the makers' words in Korean ---------- */
  /** Asked for once a text: what stands here first, then what the pointer rests on among those that can be installed. */
  private koreanSoon(rows: readonly Row[], row: Row | undefined) {
    if (getLocale() !== 'ko' || this.wordsOut || !this.data) return;
    const open = (texts: string[]) => [...new Set(texts)].filter(text => needsKorean(text) && !this.wordsAsked.has(text)).slice(0, WORDS_AT_ONCE), mine = open(this.data.packs.map(wordsOf));
    const next = mine.length || !row?.found ? mine : needsKorean(plainText(row.found.description)) && !this.wordsAsked.has(plainText(row.found.description)) ? open(rows.slice(rows.indexOf(row)).map(item => plainText(item.found?.description))) : [];
    clearTimeout(this.wordsSoon); if (!next.length) return;
    this.wordsSoon = window.setTimeout(async () => {
      this.wordsOut = true; for (const text of next) this.wordsAsked.add(text);
      // Without them the maker's own words stay; that is no fault to speak of.
      try { this.words = { ...this.words, ...(await inKorean(this.where, next.map(text => text.slice(0, 2000)), this.leave.signal)).words }; } catch { /* the original stands */ }
      this.wordsOut = false; if (this.isConnected) this.requestUpdate();
    }, 500);
  }
  private korean(text: string) { return this.words[text.slice(0, 2000)]; }

  /* ---------- drawing ---------- */
  private rows(data: NodeBoard): Row[] {
    const query = this.query.trim(), of = (pack: BoardPack): Row => ({ id: pack.id, name: shortName(pack), pack }), first = (pack: BoardPack) => ['broken', 'found', 'stop'].indexOf(needOf(pack, data, Date.now())) + 1 || (data.packs.length > 14 && pack.update && pack.state !== 'off' ? 8 : 9);
    if (query && findKind(query) === 'name') return [...findMine(data.packs, query).map(({ pack, nodes }) => ({ ...of(pack), inside: nodes })), ...(this.found ? findNew(this.found.rows, data.packs, query).slice(0, 60) : []).map(found => ({ id: 'new:' + found.id, name: shortName({ name: found.name || found.id }), found }))];
    if (query) return [];
    if (this.dropped) { const { look } = this.dropped; return look ? [...look.packs.map(lack => ({ id: 'lack:' + (lack.nodeId ?? lack.repository), name: shortName(lack), lack })), ...data.packs.filter(pack => look.off.includes(pack.id)).map(of)] : []; }
    // While a cause is looked for, those still suspected stand first: among many the others would push them out of sight.
    const left = this.hunting && data.packs.length > 32 ? this.care!.left : undefined, order = (pack: BoardPack) => left ? Number(!left.includes(pack.key)) : first(pack);
    return [...data.packs].sort((a, b) => order(a) - order(b)).map(of);
  }
  /** The one spoken of: as pointed at; else the first that was found, or the first with a fault. */
  private subject(rows: readonly Row[] = this.data ? this.rows(this.data) : []) {
    if (this.hunting || this.coreMoving && !this.at) return ALL;
    if (this.at === ALL || rows.some(row => row.id === this.at)) return this.at;
    if (this.query.trim()) return rows[0]?.id ?? ALL;
    const first = this.dropped || !this.data ? undefined : rows[0]?.pack; return first && ['broken', 'found', 'stop'].includes(needOf(first, this.data!, Date.now())) ? first.id : ALL;
  }
  private row(row: Row, at: number, data: NodeBoard, subject: string) {
    const { pack } = row, need = pack ? needOf(pack, data, Date.now()) : '', bad = ['broken', 'stop', 'found'].includes(need), hit = this.hunting ? !this.care!.left || this.care!.left.includes(pack!.key) : Boolean(pack && isHit(pack, this.only, data, this.twin ?? 0));
    const tag = this.step(row.found?.id ?? row.lack?.nodeId ?? row.lack?.repository ?? row.id) ? html`<i class="busy"></i>` : bad ? html`<small class="bad">${say(need === 'found' ? 'tag.found' : need === 'stop' ? 'tag.stop' : 'tag.broken')}</small>` : need === 'update' ? html`<small class="new">${pack!.update!.version || say('tag.new')}</small>` : pack?.state === 'off' ? html`<small>${say('tag.off')}</small>` : row.found?.downloads ? html`<small>${this.many(row.found.downloads)}</small>` : nothing;
    return html`<button type="button" class="bare row ${subject === row.id && this.twin === null ? 'at' : ''} ${pack?.state === 'off' ? 'off' : ''} ${bad ? 'no' : ''} ${hit ? 'hit' : ''}" data-id=${row.id} aria-current=${String(subject === row.id)} style=${`--n:${Math.min(at, 32)}`} title=${row.name} @click=${() => this.point(row.id)}><span>${row.name}</span>${tag}</button>`;
  }
  private left(data: NodeBoard, rows: Row[], subject: string) {
    const query = this.query.trim(), kind = findKind(query), mine = rows.filter(row => !row.found), others = rows.filter(row => row.found), { found } = this, zero = !data.packs.length && !this.dropped;
    const count = rows.length, size = query ? 'mid' : count > 14 ? 'many' : count > 9 ? 'mid' : '', all = !query && !this.removedOpen && count > 1 && !this.hunting, draw = (list: Row[], from: number) => repeat(list, row => row.id, (row, at) => this.row(row, at + from, data, subject));
    const names = this.removedOpen ? this.removed(data)
      : query ? html`${kind === 'name' && mine.length ? html`<h5>${say('mine')}</h5>${draw(mine, 0)}` : nothing}
          ${found ? html`<h5 role="status">${found.state === 'searching' ? say('searching') : found.state === 'failed' ? say('searchFailed', { why: found.why }) : others.length ? say('others') : mine.length ? '' : say('othersNone')}</h5>${draw(others, mine.length)}` : nothing}
          <h5 class="end">${say('elsewhere')} ${press(say('folder'), () => void this.chooseFolder())}</h5>`
      : draw(rows, 1);
    return html`<div class="left ${size === 'many' || this.removedOpen ? '' : 'few'}" style=${`left:${this.size.left}px`} @pointermove=${this.onMove}>
      ${this.hunting || data.state === 'none' ? nothing : html`<input class="q" type="search" spellcheck="false" autocomplete="off" placeholder=${say(zero ? 'findFirst' : 'find')} aria-label=${say('find')} .value=${live(this.query)} @input=${(event: Event) => this.type((event.target as HTMLInputElement).value)}>`}
      ${all ? html`<button type="button" class="bare row all ${size} ${subject === ALL && this.twin === null ? 'at' : ''}" data-id=${ALL} @click=${() => this.point(ALL)}><span>${say('all', { count })}</span></button>` : nothing}
      <div class="names ${this.removedOpen ? '' : size} ${this.only || this.hunting ? 'pick' : ''}" style=${size === 'many' && count <= 32 && !this.removedOpen ? `grid-auto-flow:column;grid-template-rows:repeat(${Math.ceil(count / 2)},auto)` : ''}>${names}</div></div>`;
  }
  /** What was taken out: put back, or gone for good after a second press. */
  private removed(data: NodeBoard) {
    return html`<h5>${say('removedTitle')} ${press(say('close'), () => { this.removedOpen = false; })}</h5>${data.removed.map(row => { const step = this.step(row.jobId); return html`<div class="was"><b title=${row.name}>${row.name}</b><small>${this.ago(row.at)}</small>
      ${step ? html`<i class="busy"></i>` : html`${press(say('do.restore'), () => void this.change('restore', [{ jobId: row.jobId, name: row.name }], [row.jobId]), { off: this.held })}${press(say(this.sure === row.jobId ? 'purgeSure' : 'purge'), () => this.purge(row.jobId), { off: this.held, sure: this.sure === row.jobId })}`}</div>`; })}`;
  }
  private purge(jobId: string) {
    if (this.sure !== jobId) { this.sure = jobId; return; }
    this.sure = ''; void this.run(async () => { await purgeNode(this.where, jobId); nodeBoardOf(this.where).nudge(); this.context.toast(say('purged'), { kind: 'success' }); });
  }
  private ago(value: string | null | undefined) { const words = ago(value, Date.now()); return words ? say(words.key, words.values) : ''; }

  private many(count: number) { return new Intl.NumberFormat(getLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(count); }

  private line(line: Line) {
    const { act } = line;
    return html`<p class=${line.tone} @pointerenter=${() => { if (line.only && !this.holding) this.only = line.only; }} @pointerleave=${() => { if (!this.holding) this.only = ''; }}>${bright(say(line.key, line.values), line.values?.count ?? '')} ${act ? press(say(act.key), () => this.saying(act.does, act.arg), { off: this.held }) : nothing}</p>`;
  }
  /** Said of all of them together. */
  private everyone(data: NodeBoard) {
    if (this.only === 'idle' && this.holding) {
      const idle = data.packs.filter(pack => isIdle(pack, data)), back = () => this.plain();
      if (idle.length) return speech({ id: 'idle', text: say('idleHead', { count: idle.length }), body: html`<div class="facts"><p>${say('idleHelp')}</p></div>`, acts: [press(say('idleOff'), () => { this.plain(); void this.change('off', idle.map(pack => ({ id: pack.id })), idle.map(pack => pack.id)); }, { lead: true, off: this.held }), press(say('idleBack'), back)] });
    }
    const { head, lines, count } = overall(data, this.care, { now: Date.now(), core: this.coreMoving, korean: getLocale() === 'ko', feature: this.feature }), { act } = head;
    return speech({ id: ALL, count, text: say(head.key, head.values), tone: head.tone, body: html`${lines.length ? html`<div class="facts">${lines.map(line => this.line(line))}</div>` : nothing}`,
      acts: act ? [press(say(act.key), () => this.saying(act.does, act.arg), { lead: act.lead, off: this.held && !['stop', 'launcher'].includes(act.does) })] : [] });
  }
  /** Said of a dropped workflow: what it lacks, all of it or the one pointed at. */
  private lacking(data: NodeBoard, row: Row | undefined) {
    const { look, name } = this.dropped!, step = row?.lack ? this.step(row.lack.nodeId ?? row.lack.repository ?? '') : ''; if (!look) return speech({ id: 'lack', text: say('looking') });
    if (row?.lack && !step) return speech({ id: row.id, text: say('lackUses', { name, node: row.lack.types[0] }), body: html`<div class="facts"><p>${row.name}</p></div>`, acts: [press(say('lackOne'), () => this.installAll([row.lack!]), { lead: true, off: this.held, title: say('installRuns') })] });
    const off = data.packs.filter(pack => look.off.includes(pack.id)), count = look.packs.length + off.length, close = press(say('close'), () => this.leaveDropped()), failed = this.care?.finishedAt && this.care.results.some(item => !item.ok) ? overall(data, this.care, { now: Date.now(), korean: getLocale() === 'ko', feature: this.feature }).head : null;
    if (!look.missing.length && !off.length) return speech({ id: 'lack', text: say('whole', { name }), tone: 'good', acts: [press(say('open'), () => this.openInCanvas(), { lead: true }), close] });
    return speech({ id: 'lack', text: say(count ? 'lack' : 'lackNone', { name, count }), tone: 'bad', acts: this.held ? [] : [look.packs.length ? press(say(look.packs.length > 1 ? 'lackAll' : 'lackOne'), () => this.installAll(look.packs), { lead: true, title: say('installRuns') }) : nothing, off.length ? press(say('do.on'), () => void this.change('on', off.map(pack => ({ id: pack.id })), off.map(pack => pack.id)), { lead: !look.packs.length }) : nothing, close],
      body: html`<div class="facts">${failed ? this.line(failed) : nothing}${this.running || this.sending ? html`<p class="good">${step || say(this.sending ? 'step.checking' : this.care!.step === 'changing' ? 'changing.' + (this.care!.action === 'git' ? 'install' : this.care!.action) : 'step.' + this.care!.step)}</p>` : nothing}
        ${off.length ? html`<p>${say('lackOff', { names: off.map(shortName).join(', ') })}</p>` : nothing}<p>${look.unknown.length ? say('lackUnknown', { names: look.unknown.slice(0, 4).join(', ') }) : say('lackKnown')}</p></div>` });
  }
  private right(data: NodeBoard, rows: Row[], subject: string): unknown {
    const query = this.query.trim(), kind = findKind(query), row = rows.find(item => item.id === subject), { doing } = this;
    if (this.twin !== null && data.overlaps[this.twin]) return toldTwins(data, { twin: this.twin, korean: getLocale() === 'ko', step: id => this.step(id) }, { ...doing, next: () => { this.twin = (this.twin! + 1) % data.overlaps.length; }, close: () => this.plain() });
    if (kind === 'git' || kind === 'local') {
      const source = draftSource(kind, query), step = this.step(source), git = kind === 'git';
      return speech({ id: kind, text: step || say(git ? 'fromGit' : 'fromFolder'), tone: step ? 'good' : '', body: html`<div class="facts"><p><b>${source}</b></p><p>${say('installRuns')}</p></div>`, acts: step ? [] : [press(say('do.install'), () => void this.change(git ? 'git' : 'folder', [git ? { repository: source } : { source }], [source]), { lead: true, off: this.held })] });
    }
    if (row?.found) { const { found } = row; return toldNew(found, { now: Date.now(), korean: this.korean(plainText(found.description)), original: this.view === 'original', step: this.step(found.id), times: found.downloads ? this.many(found.downloads) : '' }, { held: this.held, install: () => { this.at = row.id; void this.change('install', [{ nodeId: found.id }], [found.id]); }, original: () => { this.at = row.id; this.view = this.view ? '' : 'original'; } }); }
    if (row?.pack) return toldPack(row.pack, { need: needOf(row.pack, data, Date.now()), view: this.view, versions: this.versions, step: this.step(row.id), done: this.done?.id === row.id ? this.done.text : '', now: Date.now(), korean: this.korean(wordsOf(row.pack)), found: row.inside ?? [], workflows: data.flows.length > 0, caught: data.found?.flow ?? '' }, doing);
    if (this.dropped && !query) return this.lacking(data, row);
    if (query && !rows.length) return speech({ id: 'none', text: this.found?.state === 'searching' ? say('searching') : '' });
    return this.everyone(data);
  }

  protected updated() {
    const { data } = this; if (!data) return;
    const rows = this.rows(data), row = rows.find(item => item.id === this.subject(rows)); this.koreanSoon(rows, row);
    const names = this.renderRoot.querySelector<HTMLElement>('.names'); names?.classList.toggle('long', names.scrollHeight > names.clientHeight + 4);
    // The light stands where the pointed name is.
    const name = this.renderRoot.querySelector<HTMLElement>('.row.at'), stage = this.renderRoot.querySelector<HTMLElement>('.stage'); if (!stage) return;
    const top = name ? (name.getBoundingClientRect().top - stage.getBoundingClientRect().top) / (stage.getBoundingClientRect().height / this.size.h || 1) : this.size.h * .4;
    stage.style.setProperty('--light', `${Math.round(top)}px`); stage.classList.toggle('wrong', Boolean(this.renderRoot.querySelector('.told h1.bad')) || this.hunting);
  }
  render() {
    const { data } = this, { w, h, k, left } = this.size, environments = this.context.environments(); if (!w) return nothing;
    const stage = (inside: TemplateResult) => html`<div class="stage" style=${`width:${w}px;height:${h}px;zoom:${k};--left:${left}px;--right:${left + 620 + (w < 1750 ? 70 : 150)}px`}><i class="glow"></i><i class="glow amber"></i><i class="glow low"></i>
      <header><awiw-comfy-env-picker .items=${environments} .current=${this.context.environment()} .pick=${(id: string) => this.context.select(id)}></awiw-comfy-env-picker>${press(say('workspace') + ' ↗', () => this.context.navigate('comfy', 'workspace'))}</header>${inside}</div>`;
    if (!data) return stage(html`<div class="right">${this.board.error ? speech({ id: 'error', text: this.board.error.message, tone: 'bad', acts: [press(say('retry'), () => nodeBoardOf(this.where).nudge(), { lead: true })] }) : speech({ id: 'reading', body: html`<p class="note wait" role="status">${say('reading')}</p>` })}</div>`);
    const rows = this.rows(data), subject = this.subject(rows);
    return stage(html`${this.left(data, rows, subject)}<div class="right" aria-live="polite">${this.right(data, rows, subject)}</div>
      <footer>${data.packs.length ? html`<span>${this.checking ? say('checking') : data.checkedAt ? say('checked', { ago: this.ago(data.checkedAt) }) : ''} ${this.checking ? nothing : press(say('check'), () => void this.check(), { off: this.held })}</span>` : nothing}
        ${data.removed.length ? press(say('removed', { count: data.removed.length }), () => { this.removedOpen = !this.removedOpen; this.sure = ''; }) : nothing}
        ${data.packs.length || data.removed.length ? html`<a href="#activity/all?domain=comfy&scope=comfy-nodes">${say('history')}</a>` : nothing}
        ${data.state === 'none' ? nothing : html`<span class="drop">${say('drop')} <label>${say('pick')}<input type="file" accept=".json,.png,application/json,image/png" @change=${(event: Event) => { const input = event.target as HTMLInputElement, file = input.files?.[0]; input.value = ''; if (file) void this.take(file); }}></label></span>`}</footer>
      ${this.failure ? html`<p class="alert" role="alert"><button type="button" class="bare" @click=${() => { this.failure = ''; }}>${this.failure}</button></p>` : nothing}
      ${this.source ? this.sourceWindow(this.source, data) : nothing}
      ${this.packOpen ? nodePackWindow(this.where, this.context, () => { this.packOpen = false; }) : nothing}`);
  }
  private sourceWindow(source: Source, data: NodeBoard) {
    const pack = data.packs.find(item => item.id === source.nodeId), close = () => { this.source = null; };
    return html`<awiw-comfy-source .nodeId=${source.nodeId} name=${pack?.name ?? source.nodeId} .receipt=${source.receipt} ?loading=${source.loading} error=${source.error}
      @source-close=${close} @source-refresh=${() => this.openSource(source.nodeId)}></awiw-comfy-source>`;
  }
}
customElements.define('awiw-comfy-nodes', ComfyNodes);
