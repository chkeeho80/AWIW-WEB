// ComfyUI › Custom nodes (awiw-comfy-nodes): every pack with what it does, written as large as the room allows (wall.ts).
// The one pointed at opens where it stands and says how it is and what can be done; what is broken stands first and is
// open by itself. The one field finds in the packs here and shows what could be installed in the same place; a workflow
// file dropped anywhere shows which packs it lacks. No nodes are drawn here (the user, 2026-12-28).
import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { getLocale } from '../../../shared/i18n.js';
import { checkUpdates, nodeChanges, purgeNode, searchRegistry } from '../../data/comfy-management.ts';
import { isCoreCare } from '../../data/comfy-core.ts';
import { changeNodes, closeCare, inKorean, lookAtWorkflow, nodeBoardOf, nodeCareOf, packVersions, searchCause, stopSearch } from '../../data/comfy-node-board.ts';
import { nodePackOf } from '../../data/comfy-node-pack.ts';
import type { BoardPack, NodeBoard, NodeCare, NodeVersions, RegistryNode, SourceReceipt, WorkflowLook } from '../../data/comfy-types.ts';
import { failureOf, isAbort, type Reading } from '../../data/live.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { nodePackWindow } from '../comfy-workspace/windows/node-pack.ts';
import { handWorkflow } from '../comfy-workspace/handoff.ts';
import { nodeStyles } from './board-styles.ts';
import { say } from './board-text.ts';
import { ago, cameIn, findMine, findNew, flowName, huntWords, isHit, isIdle, isLong, isUsed, isWorkflow, jo, type Line, needOf, needsKorean, type Only, overall, plainText, registryQuery, shortName, twinWords, usedFlows, workflowInPng } from './board-view.ts';
import { type Doing, press, type Told, toldGone, toldLack, toldNew, toldPack, toldPlace, toldTwin, type View, wordsOf } from './told.ts';
import { findKind, draftSource, receiptValid, registryResults } from './view.ts';
import { LINE, type Opened, placeOf, shapeOf, under, type Wall, wallIn } from './wall.ts';
import './env-picker.ts';
import './source.ts';
import type { NodesContext } from './index.ts';

type Found = { query: string; state: 'searching' | 'failed' | 'complete'; rows: RegistryNode[]; why: string };
type Lack = WorkflowLook['packs'][number];
/** `lacked` stays when they have been installed, so that they are still seen. */
type Dropped = { name: string; workflow: object; look: WorkflowLook | null; lacked: Lack[] };
type Source = { nodeId: string; loading: boolean; receipt: SourceReceipt | null; error: string };
/** One on the wall: a pack of mine, one of the Registry, one a dropped workflow lacks, one that was removed, or an address. */
type Row = { id: string; name: string; pack?: BoardPack; found?: RegistryNode; inside?: string[]; lack?: Lack; gone?: NodeBoard['removed'][number]; place?: 'git' | 'local' };
const NARROWEST = .76, LARGEST = 1.8, CHECK_AFTER = 12 * 3_600_000, WORDS_AT_ONCE = 8, DONE_STAYS = 2600, LEAVES_AFTER = 350;
const lackId = (lack: Lack) => lack.nodeId ?? lack.repository ?? '';

export class ComfyNodes extends LitElement {
  static properties = {
    context: { attribute: false }, board: { state: true }, care: { state: true }, coreMoving: { state: true }, failure: { state: true }, sending: { state: true }, size: { state: true },
    at: { state: true }, view: { state: true }, versions: { state: true }, twin: { state: true }, only: { state: true }, query: { state: true }, found: { state: true }, dropped: { state: true },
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
  /** The one that is open; '' while none is pointed at: then the first with a fault is, or none. */
  declare at: string;
  declare view: View;
  declare versions: NodeVersions | null;
  declare twin: number | null;
  /** What the wall is narrowed to. */
  declare only: Only | '';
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
  private leaving = 0;
  /** Opened by a key or by what just happened, not by the pointer: it stays until the pointer goes to one. */
  private kept = false;
  private laid: { wall: Wall; ids: string[]; opened: Opened } | null = null;
  private standing = new Map<string, HTMLElement>();
  private doneSoon = 0;
  /** Ids of an install that ended well, until the packs read anew show what came in. */
  private coming: string[] = [];

  constructor() {
    super();
    this.board = { data: null, error: null }; this.care = null; this.coreMoving = false; this.failure = ''; this.sending = null; this.size = { w: 0, h: 0, k: 1, left: 84 }; this.at = ''; this.view = ''; this.versions = null; this.twin = null; this.only = '';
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
    document.addEventListener('keydown', this.onKey); this.addEventListener('pointermove', this.onMove); this.addEventListener('pointerleave', this.onAway); this.addEventListener('dragover', this.onOver); this.addEventListener('drop', this.onDrop);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = []; this.leave.abort(); this.asking?.abort(); this.seen.disconnect();
    for (const timer of [this.typing, this.wordsSoon, this.leaving, this.doneSoon]) clearTimeout(timer);
    document.removeEventListener('keydown', this.onKey); this.removeEventListener('pointermove', this.onMove); this.removeEventListener('pointerleave', this.onAway); this.removeEventListener('dragover', this.onOver); this.removeEventListener('drop', this.onDrop);
  }
  private measureRoom() {
    const width = this.clientWidth, height = this.clientHeight; if (!width || !height) return;
    const k = Math.max(NARROWEST, Math.min(LARGEST, width / 1920, height / 1000)), w = width / k, h = height / k, left = (height < 860 ? 96 : 84) / k;
    if (Math.abs(this.size.w - w) > .5 || Math.abs(this.size.h - h) > .5) this.size = { w, h, k, left };
  }

  /* ---------- which one is open ---------- */
  private get page() { return ['kids', 'versions', 'output'].includes(this.view); }
  private point(id: string, kept = false) {
    clearTimeout(this.leaving); this.leaving = 0; this.kept = kept; if (this.hunting || this.twin !== null || id === this.at) return;
    this.at = id; this.view = ''; this.versions = null; this.sure = '';
  }
  /** Known by where each one stands, not by what lies under the pointer: they move while the pointer rests. */
  private onMove = (event: PointerEvent) => {
    const { laid } = this, wall = this.renderRoot.querySelector('.packs'); if (!laid || !wall || this.page || this.source || this.packOpen || event.pointerType === 'touch') return;
    if (event.composedPath().some(part => (part as Element).matches?.('awiw-comfy-env-picker'))) return;
    const box = wall.getBoundingClientRect(), k = box.height / this.high || 1, y = (event.clientY - box.top) / k, at = y < 0 || y > this.high ? -1 : under(laid.wall, laid.ids.length, laid.opened, (event.clientX - box.left) / k - 8, y + wall.scrollTop);
    if (at >= 0) this.point(laid.ids[at]); else this.onAway();
  };
  private onAway = () => { if (this.at && !this.kept && !this.page && !this.leaving) this.leaving = window.setTimeout(() => { this.leaving = 0; this.at = ''; this.view = ''; this.sure = ''; }, LEAVES_AFTER); };
  private onKey = (event: KeyboardEvent) => {
    if (this.source || this.packOpen) return;
    const { laid } = this, typing = event.composedPath().some(part => (part as Element).matches?.('.q')), lines = laid?.wall.lines ?? 1, step = { ArrowDown: 1, ArrowUp: -1, ...(typing ? {} : { ArrowRight: lines, ArrowLeft: -lines }) }[event.key];
    if (step && laid?.ids.length && !this.page && !event.composedPath().some(part => (part as Element).matches?.('awiw-comfy-env-picker'))) {
      event.preventDefault(); const from = laid.ids.indexOf(this.subject()); this.point(laid.ids[Math.max(0, Math.min(laid.ids.length - 1, from < 0 ? 0 : from + step))], true);
    }
    if (event.key !== 'Escape') return;
    if (this.view) { this.view = ''; this.versions = null; } else if (this.at && !typing) { this.at = ''; this.kept = false; } else if (this.twin !== null || this.only) this.plain(); else if (this.removedOpen) this.removedOpen = false; else if (this.query) this.type(''); else if (this.dropped) this.leaveDropped();
  };
  private plain() { this.at = ''; this.view = ''; this.versions = null; this.twin = null; this.only = ''; this.sure = ''; this.kept = false; }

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
    if (care.action === 'update') nodePackOf(this.where).nudge(); // the workspace says it when AWIW's own nodes have a newer version
    if (!well || care.action === 'search') { this.plain(); return; }
    if (['install', 'git', 'folder'].includes(care.action)) { if (!this.dropped) this.coming = ids; return; }
    if (['parts', 'update', 'version'].includes(care.action) && ids.includes(this.at)) this.tell(this.at, care.action);
  }
  private tell(id: string, action: string) {
    this.view = ''; this.versions = null; this.done = { id, text: say(`done.${action}`) }; clearTimeout(this.doneSoon); this.doneSoon = window.setTimeout(() => { this.done = null; }, DONE_STAYS);
  }
  /** The pack that was just installed is shown among mine. */
  private welcome(board: NodeBoard) {
    const pack = this.coming.length ? cameIn(board.packs, this.coming) : undefined; if (!pack) return;
    this.coming = []; this.type(''); this.point(pack.id, true); this.tell(pack.id, 'install');
  }
  private get doing(): Doing { return {
    act: (action, pack) => {
      if ((action === 'off' || action === 'remove') && !this.certain(action, pack)) return;
      const back = pack.back && { id: pack.id, ...(pack.back.version ? { version: pack.back.version } : { revision: pack.back.revision }) };
      // The one that was pressed stays open: else the first with a fault would give way to the next.
      if (this.twin === null) this.at = action === 'remove' ? '' : pack.id;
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
    if (does === 'updateAll' || does === 'idleOff') {
      const ids = data.packs.filter(pack => does === 'idleOff' ? isIdle(pack, data) : needOf(pack, data, Date.now()) === 'update').map(pack => pack.id); this.plain(); void this.change(does === 'idleOff' ? 'off' : 'update', ids.map(id => ({ id })), ids);
    }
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
      this.type(''); this.dropped = { name: file.name.replace(/\.[^.]+$/, '') || say('untitled'), workflow, look: null, lacked: [] };
      await this.lookAgain();
    });
  }
  private async lookAgain() {
    const { dropped } = this; if (!dropped) return;
    const look = await lookAtWorkflow(this.where, dropped.workflow, this.leave.signal).catch(error => { if (this.dropped === dropped) this.dropped = null; throw error; });
    if (this.dropped === dropped) this.dropped = { ...dropped, look, lacked: [...dropped.lacked, ...look.packs.filter(pack => !dropped.lacked.some(item => lackId(item) === lackId(pack)))] };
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
  /** Asked for once a text: what stands here first, then the first of those that can be installed, and what the pointer rests on. */
  private koreanSoon(rows: readonly Row[], open: string) {
    const row = rows.find(item => item.id === open && item.found) ?? rows.find(item => item.found);
    if (getLocale() !== 'ko' || this.wordsOut || !this.data) return;
    const unasked = (texts: string[]) => [...new Set(texts)].filter(text => needsKorean(text) && !this.wordsAsked.has(text)).slice(0, WORDS_AT_ONCE), mine = unasked(this.data.packs.map(wordsOf));
    const next = mine.length || !row?.found ? mine : needsKorean(plainText(row.found.description)) && !this.wordsAsked.has(plainText(row.found.description)) ? unasked(rows.slice(rows.indexOf(row)).map(item => plainText(item.found?.description))) : [];
    clearTimeout(this.wordsSoon); if (!next.length) return;
    this.wordsSoon = window.setTimeout(async () => {
      this.wordsOut = true; for (const text of next) this.wordsAsked.add(text);
      // Without them the maker's own words stay; that is no fault to speak of.
      try { this.words = { ...this.words, ...(await inKorean(this.where, next.map(text => text.slice(0, 2000)), this.leave.signal)).words }; } catch { /* the original stands */ }
      this.wordsOut = false; if (this.isConnected) this.requestUpdate();
    }, 500);
  }
  private korean(text: string) { return this.words[text.slice(0, 2000)]; }

  /* ---------- who stands on the wall ---------- */
  private rows(data: NodeBoard): Row[] {
    const query = this.query.trim(), kind = findKind(query), of = (pack: BoardPack): Row => ({ id: pack.id, name: shortName(pack), pack }), group = this.twin === null ? undefined : data.overlaps[this.twin];
    if (group) return group.nodes.flatMap(({ pack: key }) => { const pack = data.packs.find(item => item.key === key); return pack ? [of(pack)] : []; });
    if (this.removedOpen) return data.removed.map(gone => ({ id: 'gone:' + gone.jobId, name: gone.name, gone }));
    if (kind === 'git' || kind === 'local') return [{ id: 'place', name: draftSource(kind, query), place: kind }];
    if (query) return [...findMine(data.packs, query).map(({ pack, nodes }) => ({ ...of(pack), inside: nodes })), ...(this.found ? findNew(this.found.rows, data.packs, query).slice(0, 60) : []).map(found => ({ id: 'new:' + found.id, name: shortName({ name: found.name || found.id }), found }))];
    if (this.dropped) {
      const { look, lacked } = this.dropped; if (!look) return [];
      const came = lacked.filter(lack => !look.packs.some(item => lackId(item) === lackId(lack))).flatMap(lack => { const pack = cameIn(data.packs, [lackId(lack)]); return pack && !look.off.includes(pack.id) ? [of(pack)] : []; });
      return [...look.packs.map(lack => ({ id: 'lack:' + lackId(lack), name: shortName(lack), lack })), ...data.packs.filter(pack => look.off.includes(pack.id)).map(of), ...came];
    }
    const left = this.hunting ? this.care!.left : undefined, first = (pack: BoardPack) => ['broken', 'found', 'stop', 'update'].indexOf(needOf(pack, data, Date.now())) + 1 || 9;
    return data.packs.filter(pack => left ? left.includes(pack.key) : !this.only || isHit(pack, this.only, data, 0)).sort((a, b) => first(a) - first(b)).map(of);
  }
  /** The one that is open: as pointed at; else, among all of mine, the first with a fault. */
  private subject(rows: readonly Row[] = this.data ? this.rows(this.data) : []) {
    if (this.hunting || this.twin !== null) return '';
    if (rows.some(row => row.id === this.at)) return this.at;
    if (rows[0]?.place) return rows[0].id;
    const first = this.query.trim() || this.dropped || this.removedOpen || this.only || !this.data ? undefined : rows[0]?.pack; return first && ['broken', 'found', 'stop'].includes(needOf(first, this.data!, Date.now())) ? first.id : '';
  }
  private told(row: Row, data: NodeBoard, open: boolean): Told {
    const { doing, held } = this, { pack, found, lack, gone, place } = row, view = open ? this.view : '', now = Date.now();
    if (gone) return toldGone(say('removedAgo', { ago: this.ago(gone.at) }), { step: this.step(gone.jobId), held, sure: this.sure === gone.jobId }, { restore: () => void this.change('restore', [{ jobId: gone.jobId, name: gone.name }], [gone.jobId]), purge: () => this.purge(gone.jobId) });
    if (place) { const git = place === 'git'; return toldPlace(git, { step: this.step(row.name), held }, () => void this.change(git ? 'git' : 'folder', [git ? { repository: row.name } : { source: row.name }], [row.name])); }
    if (lack) return toldLack(lack, { name: this.dropped!.name, step: this.step(lackId(lack)), held }, () => this.installAll([lack]));
    if (found) return toldNew(found, { now, korean: this.korean(plainText(found.description)), original: view === 'original', step: this.step(found.id), times: found.downloads ? this.many(found.downloads) : '' }, { held, install: () => { this.point(row.id, true); void this.change('install', [{ nodeId: found.id }], [found.id]); }, original: () => { this.at = row.id; this.view = this.view ? '' : 'original'; } });
    const twin = this.twin === null ? undefined : data.overlaps[this.twin]?.nodes.find(node => node.pack === pack!.key), korean = this.korean(wordsOf(pack!)), step = this.step(row.id);
    if (twin) return toldTwin(pack!, twin.type, { step, korean }, doing);
    return toldPack(pack!, { need: needOf(pack!, data, now), view, versions: this.versions, step, done: this.done?.id === row.id ? this.done.text : '', now, korean, found: open ? row.inside ?? [] : [], searching: Boolean(this.query.trim()), workflows: data.flows.length > 0, caught: data.found?.flow ?? '' }, doing);
  }

  /* ---------- drawing ---------- */
  private purge(jobId: string) {
    if (this.sure !== jobId) { this.sure = jobId; return; }
    this.sure = ''; void this.run(async () => { await purgeNode(this.where, jobId); nodeBoardOf(this.where).nudge(); this.context.toast(say('purged'), { kind: 'success' }); });
  }
  private ago(value: string | null | undefined) { const words = ago(value, Date.now()); return words ? say(words.key, words.values) : ''; }

  private many(count: number) { return new Intl.NumberFormat(getLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(count); }

  private field(first = false) { return html`<input class="q" type="search" spellcheck="false" autocomplete="off" placeholder=${say(first ? 'findFirst' : 'find')} aria-label=${say('find')} .value=${live(this.query)} @input=${(event: Event) => this.type((event.target as HTMLInputElement).value)}>`; }
  private line(line: Line, note = false) {
    const { act } = line;
    return html`<p class="${line.tone} ${note ? 'note' : ''}">${say(line.key, line.values)} ${act ? press(say(act.key), () => this.saying(act.does, act.arg), { lead: act.lead, off: this.held && act.does !== 'launcher' }) : nothing}</p>`;
  }
  /** The line above: how all of them are and what the wall can be narrowed to, or what is going on instead. */
  private bar(data: NodeBoard, rows: Row[], zero: boolean) {
    const korean = getLocale() === 'ko', { feature, held } = this, query = this.query.trim(), group = this.twin === null ? undefined : data.overlaps[this.twin], back = press(say('goBack'), () => { this.plain(); this.removedOpen = false; });
    const large = (text: string, tone: string, ...acts: unknown[]) => html`<div><h1 class=${tone}>${text}</h1>${acts}</div>`;
    if (this.hunting) { const { head, note } = huntWords(data, this.care!, { feature, korean }); return html`${large(say(head.key, head.values), head.tone, this.care!.stopping ? nothing : press(say('huntStop'), () => this.saying('stop')))}${this.line(note, true)}`; }
    if (group) return large(say(group.nodes.length === 2 ? 'twinBoth' : 'twinAll', { words: twinWords(group.words, korean), count: group.nodes.length }), '', data.overlaps.length > 1 ? press(say('twinNext'), () => { this.twin = (this.twin! + 1) % data.overlaps.length; }) : nothing, back);
    if (this.removedOpen) return large(say('removedTitle'), '', back);
    const { state, notes, finds } = overall(data, this.care, { now: Date.now(), core: this.coreMoving, korean });
    if (!query && this.dropped) return this.lacking(data, notes);
    if (!query && data.state === 'none') return large(say('noFolder'), '');
    let above, below, after;
    if (zero) above = html`<h1>${say('zero')}<br><span>${say('zeroHelp')}</span></h1>`;
    else if (query) {
      const { found } = this, others = rows.filter(row => row.found).length, mine = rows.filter(row => row.pack).length;
      below = html`${rows[0]?.place ? nothing : html`<p role="status">${mine ? say('have', { count: mine }) + ' ' : ''}${!found ? '' : found.state === 'searching' ? say('searching') : found.state === 'failed' ? say('searchFailed', { why: found.why }) : others ? say('others', { count: others }) : mine ? '' : say('othersNone')}</p>`}
        <p>${say('elsewhere')} ${press(say('folder'), () => void this.chooseFolder())}</p>`;
      after = notes.filter(line => /^care/.test(line.key)).map(line => this.line(line, true));
    } else {
      below = html`${state.map(line => this.line(line))}
      ${finds.map(({ only, count }) => html`<button type="button" class="bare find ${this.only === only ? 'on' : ''}" aria-pressed=${String(this.only === only)} @click=${() => { const on = this.only !== only; this.plain(); if (only === 'twin') this.twin = 0; else if (on) this.only = only; }}>${say(`only.${only}`)}<b>${count}</b></button>`)}
      ${this.only === 'new' || this.only === 'idle' ? html`<button type="button" class="bare go" ?disabled=${held} @click=${() => this.saying(this.only === 'new' ? 'updateAll' : 'idleOff')}>${say(this.only === 'idle' ? 'idleOff' : rows.length > 1 ? 'updateAll' : 'do.update')}</button>` : nothing}`;
      after = html`${this.only === 'idle' ? html`<p class="note">${say('idleHelp')}</p>` : nothing}${notes.map(line => this.line(line, true))}`;
    }
    // One field for all three: drawn anew at the first letter, it would lose what is being typed.
    return html`${above}<div>${this.field(zero)}${below}</div>${after}`;
  }
  /** What a dropped workflow lacks, and how to get all of it. */
  private lacking(data: NodeBoard, notes: Line[]) {
    const { look, name } = this.dropped!, close = press(say('close'), () => this.leaveDropped()), large = (text: string, tone: string, ...acts: unknown[]) => html`<div><h1 class=${tone}>${text}</h1>${acts}</div>`; if (!look) return large(say('looking'), '');
    if (!look.missing.length && !look.off.length) return large(say('whole', { name }), 'good', press(say('open'), () => this.openInCanvas(), { lead: true }), close);
    const off = data.packs.filter(pack => look.off.includes(pack.id)), count = look.packs.length + off.length;
    return html`${large(say(count ? 'lack' : 'lackNone', { name, count }), 'bad', this.held || !look.packs.length ? nothing : press(say(look.packs.length > 1 ? 'lackAll' : 'lackOne'), () => this.installAll(look.packs), { lead: true, title: say('installRuns') }),
      this.held || !off.length ? nothing : press(say('do.on'), () => void this.change('on', off.map(pack => ({ id: pack.id })), off.map(pack => pack.id)), { lead: !look.packs.length }), close)}
      <p class="note">${off.length ? say('lackOff', { names: off.map(shortName).join(', ') }) + ' ' : ''}${look.unknown.length ? say('lackUnknown', { names: look.unknown.slice(0, 4).join(', ') }) : say('lackKnown')}</p>${notes.filter(line => /^care/.test(line.key)).map(line => this.line(line, true))}`;
  }
  private wall(data: NodeBoard, rows: Row[]) {
    const twins = this.twin !== null, shape = shapeOf(rows.length, twins), open = this.subject(rows), few = shape.kind === 'few' || this.page && Boolean(open);
    return html`<div class="packs wall ${shape.kind} ${shape.size} ${open ? 'on' : ''} ${open && this.page ? 'alone' : ''}">${repeat(rows, row => row.id, row => {
      const on = twins || row.id === open, told = this.told(row, data, on), text = told.text, running = told.tone === 'good' && this.running;
      return html`<div class="it ${on ? 'open' : ''} ${told.tone ?? ''} ${row.pack?.state === 'off' ? 'off' : ''} ${isLong(text) ? 'long' : ''}" data-id=${row.id}>
        <button type="button" class="bare hd" aria-expanded=${String(on)} title=${on ? '' : told.title ?? ''} @click=${() => this.point(row.id, true)} @focus=${(event: FocusEvent) => { if ((event.target as Element).matches(':focus-visible')) this.point(row.id, true); }}><span class="line"><b>${row.name}</b>${running ? html`<i class="busy"></i>` : nothing}${told.tag ? html`<small class=${told.fresh ? 'new' : ''}>${told.tag}</small>` : nothing}<span class="say">${text}</span></span></button>
        <div class="bd" ?inert=${!on}>${on ? html`${few ? nothing : html`<p class="full ${told.tone ?? ''}">${text}</p>`}${told.more()}` : nothing}</div></div>`; })}</div>`;
  }

  protected willUpdate() {
    const { data } = this; if (!data) return;
    if (this.twin !== null && !data.overlaps[this.twin]) this.twin = null;
    if (this.only && !data.packs.some(pack => isHit(pack, this.only, data, 0))) this.only = '';
    if (this.removedOpen && !data.removed.length) this.removedOpen = false;
  }
  protected updated() {
    const { data } = this, stage = this.renderRoot.querySelector<HTMLElement>('.stage'); if (!data || !stage) return;
    const rows = this.rows(data), open = this.subject(rows); this.koreanSoon(rows, open);
    stage.classList.toggle('wrong', this.hunting || Boolean(this.renderRoot.querySelector('.bar .bad, .it.bad'))); this.place(rows, open, stage);
  }
  /** Puts every one where it stands: the wall under the line above, the open one with the room its words take. */
  private place(rows: readonly Row[], open: string, stage: HTMLElement) {
    const wall = this.renderRoot.querySelector<HTMLElement>('.packs'), bar = this.renderRoot.querySelector<HTMLElement>('.bar'); if (!wall || !bar) { this.laid = null; this.standing.clear(); return; }
    const k = stage.getBoundingClientRect().height / this.size.h || 1, tall = (part: Element) => part.getBoundingClientRect().height / k, top = Math.max(164, 78 + tall(bar) + 28), width = this.size.w - this.size.left - 90, high = this.high = this.size.h - top - 78;
    wall.style.top = `${top}px`; wall.style.width = `${width + 8}px`; wall.style.height = `${high}px`;
    const twins = this.twin !== null, laid = wallIn(shapeOf(rows.length, twins), { w: width, h: high }), values = getComputedStyle(wall), line = parseFloat(values.getPropertyValue('--large')) * LINE, few = laid.kind === 'few', items = new Map([...wall.querySelectorAll<HTMLElement>('.it')].map(item => [item.dataset.id!, item]));
    const at = rows.findIndex(row => row.id === open), alone = this.page && at >= 0, head = (item: HTMLElement) => few || alone ? this.wrapped(item, alone ? width : laid.width, k) : parseFloat(values.getPropertyValue('--opened')) * LINE;
    for (const [id, item] of items) item.style.width = `${alone && id === open ? width : laid.width}px`;
    wall.style.overflowY = alone || laid.total > high ? 'auto' : 'hidden';
    let opened: Opened = null; const one = items.get(open), title = one ? head(one) : 0;
    if (one && !alone) opened = { at, extra: Math.max(few ? 166 : 190, tall(one.querySelector('.bd')!) + title - line + (few ? 34 : 46)) };
    // Going on from a taller one, the room stays as wide: else the pointer would be past the next one before it had opened.
    const before = this.laid; if (opened && before?.opened && !this.kept && before.ids.length === rows.length) opened.extra = Math.max(opened.extra, before.opened.at === at ? 0 : before.opened.extra);
    rows.forEach(({ id }, index) => {
      const item = items.get(id)!, on = twins || id === open, spot = placeOf(laid, index, opened), whole = alone && on, born = !item.hasAttribute('data-set'), first = whole ? 4 : twins ? spot.high * .24 : Math.max(0, (spot.high - line) / 2);
      item.style.transform = whole ? 'none' : `translate(${spot.x}px, ${spot.y}px)`; item.querySelector<HTMLElement>('.hd')!.style.transform = `translateY(${first}px)`;
      if (on) item.querySelector<HTMLElement>('.bd')!.style.transform = `translateY(${first + (twins ? head(item) : title) + 6}px)`; item.style.height = whole ? `${tall(item.querySelector('.bd')!) + title + 10}px` : `${line}px`;
      if (!born) return;
      item.getBoundingClientRect(); item.dataset.set = '';
      if (!motionReduced()) item.querySelector('.line')!.animate([{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], { duration: 550, delay: Math.min(index, 40) * 7, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' });
    });
    // Those that left fade out where they stood.
    const left = wall.parentElement!.querySelector<HTMLElement>('.gone')!; left.style.cssText = wall.style.cssText;
    if (!motionReduced()) for (const [id, item] of this.standing) if (!items.has(id) && !item.isConnected) { left.className = `wall gone ${this.dress}`; left.append(item); item.inert = true; item.animate([{ opacity: .5 }, { opacity: 0 }], { duration: 300 }).finished.catch(() => {}).then(() => item.remove()); }
    this.standing = items; this.dress = `${laid.kind} ${laid.size}`; if (alone) wall.scrollTop = 0; else if (this.kept && one) this.bring(wall, placeOf(laid, at, opened), high);
    const spot = one && !alone ? placeOf(laid, at, opened) : null; stage.style.setProperty('--light-x', `${Math.round(this.size.left + (spot ? spot.x + laid.width * .4 : width * .45))}px`); stage.style.setProperty('--light-y', `${Math.round(top + (spot ? spot.y + 90 - wall.scrollTop : alone ? 90 : high * .45))}px`);
    this.laid = { wall: laid, ids: rows.map(row => row.id), opened };
  }
  /** How the wall was dressed before, for those that leave it. */
  private dress = '';
  private high = 1;
  private bring(wall: HTMLElement, spot: { y: number; tall: number }, high: number) { if (spot.y < wall.scrollTop) wall.scrollTop = spot.y; else if (spot.y + spot.tall > wall.scrollTop + high) wall.scrollTop = spot.y + spot.tall - high; }
  /** How high a name with its sentence is once it has grown: measured beside the wall, for the letters are still growing. */
  private wrapped(item: HTMLElement, width: number, k: number) {
    const probe = this.renderRoot.querySelector<HTMLElement>('.probe')!, wall = item.parentElement!; probe.className = `wall probe ${wall.className.replace('packs wall', '')}`; probe.style.width = `${width + 8}px`;
    const copy = item.cloneNode() as HTMLElement; copy.removeAttribute('style'); copy.style.width = `${width}px`; copy.append(item.querySelector('.line')!.cloneNode(true)); probe.replaceChildren(copy);
    const height = copy.firstElementChild!.getBoundingClientRect().height / k; probe.replaceChildren(); return height;
  }
  render() {
    const { data } = this, { w, h, k, left } = this.size, environments = this.context.environments(); if (!w) return nothing;
    const stage = (inside: TemplateResult) => html`<div class="stage" style=${`width:${w}px;height:${h}px;zoom:${k};--left:${left}px`}><i class="glow"></i><i class="glow amber"></i>
      <header><awiw-comfy-env-picker .items=${environments} .current=${this.context.environment()} .pick=${(id: string) => this.context.select(id)}></awiw-comfy-env-picker>${press(say('workspace') + ' ↗', () => this.context.navigate('comfy', 'workspace'))}</header>${inside}</div>`;
    if (!data) return stage(html`<div class="none">${this.board.error ? html`<h1 class="bad">${this.board.error.message}</h1>${press(say('retry'), () => nodeBoardOf(this.where).nudge(), { lead: true })}` : html`<p class="wait" role="status">${say('reading')}</p>`}</div>`);
    const rows = this.rows(data), zero = !data.packs.length && data.state !== 'none' && !this.query && !this.dropped && !this.removedOpen && !this.running && !this.sending && !this.coreMoving && !this.care?.finishedAt;
    return stage(html`<div class=${zero ? 'none' : 'bar'} aria-live="polite">${this.bar(data, rows, zero)}</div>
      ${zero ? nothing : this.wall(data, rows)}<div class="gone" aria-hidden="true"></div><div class="probe" aria-hidden="true"></div>
      <footer>${data.packs.length ? html`<span>${this.checking ? say('checking') : data.checkedAt ? say('checked', { ago: this.ago(data.checkedAt) }) : ''} ${this.checking ? nothing : press(say('check'), () => void this.check(), { off: this.held })}</span>` : nothing}
        ${data.removed.length ? press(say('removed', { count: data.removed.length }), () => { const open = !this.removedOpen; this.plain(); this.removedOpen = open; }) : nothing}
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
