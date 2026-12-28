// ComfyUI › Custom nodes (awiw-comfy-nodes): the packs one has, drawn as ComfyUI groups with their nodes folded inside,
// wired to the workflows that use them. What is broken stands first and is put right by one press on its card; the
// sentences at the top say it in words. A pack opens where it stands; the one field finds in the packs here and installs
// what is not; a workflow file dropped anywhere shows which nodes it lacks. Rebuilt 2026-12-28 from the wall of names.
import { LitElement, html, nothing, svg, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { getLocale } from '../../../shared/i18n.js';
import { checkUpdates, nodeChanges, purgeNode, searchRegistry } from '../../data/comfy-management.ts';
import { isCoreCare } from '../../data/comfy-core.ts';
import { changeNodes, closeCare, lookAtWorkflow, nodeBoardOf, nodeCareOf, packVersions, searchCause, stopSearch } from '../../data/comfy-node-board.ts';
import type { BoardPack, NodeBoard, NodeCare, NodeVersions, RegistryNode, SourceReceipt, WorkflowLook } from '../../data/comfy-types.ts';
import { failureOf, isAbort, type Reading } from '../../data/live.ts';
import { base } from '../../parts/base.ts';
import { nodePackWindow } from '../comfy-workspace/windows/node-pack.ts';
import { handWorkflow } from '../comfy-workspace/handoff.ts';
import { nodeBoardStyles, openStyles } from './board-styles.ts';
import { say } from './board-text.ts';
import {
  ago, CORE, type Drawing, drawingOf, EDGE, findMine, findNew, fitDrawing, flowName, HEAD, inOverlap, isUsed, jo, type Layout, LEFT, needOf, placeBoard, type PlacedFlow, type PlacedPack, registryQuery, ROW, type Say,
  sentences, shortName, socket, tint, usedFlows, workflowInPng,
} from './board-view.ts';
import { openedPack, sameNodes, type Doing } from './pack-open.ts';
import { findKind, draftSource, receiptValid, registryResults, safeLink } from './view.ts';
import { WireField, type Line } from './wires.ts';
import './env-picker.ts';
import './source.ts';
import type { NodesContext } from './index.ts';

type Box = { left: number; top: number; width: number; height: number };
type Found = { query: string; state: 'searching' | 'failed' | 'complete'; rows: RegistryNode[]; why: string };
type Dropped = { name: string; workflow: object; drawing: Drawing; look: WorkflowLook | null };
type Source = { nodeId: string; loading: boolean; receipt: SourceReceipt | null; error: string };
const NARROWEST = .8, CHECK_AFTER = 12 * 3_600_000, TOP = 26;

export class ComfyNodes extends LitElement {
  static properties = {
    context: { attribute: false }, board: { state: true }, care: { state: true }, coreMoving: { state: true }, failure: { state: true }, sending: { state: true }, size: { state: true }, talk: { state: true }, hover: { state: true },
    opened: { state: true }, from: { state: true }, versions: { state: true }, twin: { state: true }, pointing: { state: true }, query: { state: true }, found: { state: true }, dropped: { state: true },
    sure: { state: true }, removedOpen: { state: true }, checking: { state: true }, source: { state: true }, packOpen: { state: true },
  };
  declare context: NodesContext;
  declare board: Reading<NodeBoard>;
  declare care: NodeCare | null;
  declare coreMoving: boolean;
  declare failure: string;
  /** The change just pressed, until the server has taken it. */
  declare sending: string[] | null;
  /** The board's room in its own units, and how large one unit is drawn. */
  declare size: { w: number; h: number; k: number };
  declare talk: number;
  declare hover: string;
  declare opened: string;
  /** Where the opened pack grows out of (and back into); null once it stands open. */
  declare from: Box | null;
  declare versions: NodeVersions | 'reading' | null;
  declare twin: number | null;
  declare pointing: boolean;
  declare query: string;
  declare found: Found | null;
  declare dropped: Dropped | null;
  /** The press that asks once more before it is done ("off:<pack>"). */
  declare sure: string;
  declare removedOpen: boolean;
  declare checking: boolean;
  declare source: Source | null;
  declare packOpen: boolean;

  static styles = [base, nodeBoardStyles, openStyles];

  private leave = new AbortController();
  private stops: (() => void)[] = [];
  private seen = new ResizeObserver(() => this.measureRoom());
  private asking: AbortController | null = null;
  private typing = 0;
  private asked = false;
  private pen = document.createElement('canvas').getContext('2d')!;
  private look: CSSStyleDeclaration | null = null;
  private wires = new WireField(() => this.renderRoot.querySelector('canvas'), key => this.renderRoot.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`), name => this.color(name), key => key.startsWith('p:') ? 10 : 0, TOP);

  constructor() {
    super();
    this.board = { data: null, error: null }; this.care = null; this.coreMoving = false; this.failure = ''; this.sending = null; this.size = { w: 0, h: 0, k: 1 }; this.talk = 80; this.hover = ''; this.opened = ''; this.from = null; this.versions = null; this.twin = null;
    this.pointing = false; this.query = ''; this.found = null; this.dropped = null; this.sure = ''; this.removedOpen = false; this.checking = false; this.source = null; this.packOpen = false;
  }
  private get where() { return this.context.environment()?.id ?? ''; }
  private get data() { return this.board.data; }
  private get running() { return Boolean(this.care && !this.care.finishedAt); }
  private get held() { return this.running || this.coreMoving || Boolean(this.sending); }
  private color(name: string) { this.look ??= getComputedStyle(this); return this.look.getPropertyValue(name).trim(); }

  connectedCallback() {
    super.connectedCallback();
    if (this.leave.signal.aborted) this.leave = new AbortController();
    const id = this.where; if (!id) return;
    this.stops = [
      nodeBoardOf(id).subscribe(value => { this.board = value; if (value.data) void this.askVersions(value.data); }),
      nodeCareOf(id).subscribe(({ data }) => {
        // A change of ComfyUI itself is told by Launcher; here it only holds the buttons until it ends.
        const next = data?.care ?? null, core = isCoreCare(next) && !next.finishedAt;
        if (this.coreMoving && !core) nodeBoardOf(id).nudge();
        this.coreMoving = core;
        const before = this.care; this.care = isCoreCare(next) ? null : next;
        if (before && !before.finishedAt && this.care?.finishedAt) { nodeBoardOf(id).nudge(); if (this.dropped) void this.lookAgain(); }
      }),
    ];
    nodeBoardOf(id).refresh();
    this.seen.observe(this);
    document.addEventListener('keydown', this.onKey); document.addEventListener('pointerdown', this.onPress);
    this.addEventListener('dragover', this.onOver); this.addEventListener('drop', this.onDrop);
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = []; this.leave.abort(); this.asking?.abort(); clearTimeout(this.typing); this.seen.disconnect(); this.wires.stop();
    document.removeEventListener('keydown', this.onKey); document.removeEventListener('pointerdown', this.onPress); this.removeEventListener('dragover', this.onOver); this.removeEventListener('drop', this.onDrop);
  }
  private measureRoom() {
    const w = this.clientWidth, h = this.clientHeight; if (!w || !h) return;
    const k = Math.max(NARROWEST, Math.min(w / 1920, h / 1080));
    if (Math.abs(this.size.w - w / k) > .5 || Math.abs(this.size.h - h / k) > .5) this.size = { w: w / k, h: h / k, k };
  }
  private onPress = (event: Event) => { if (this.removedOpen && !event.composedPath().some(part => (part as Element).classList?.contains('gone'))) this.removedOpen = false; };
  private onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || this.source || this.packOpen) return;
    if (this.opened || this.twin !== null) this.shut(); else if (this.query) this.type(''); else if (this.removedOpen) this.removedOpen = false; else if (this.dropped) this.dropped = null;
  };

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
  /** What the button of a pack says while its own change is running. */
  private step(id: string) {
    if (this.sending?.includes(id)) return say('step.checking');
    const { care } = this; if (!this.running || !care?.ids?.includes(id)) return '';
    return care.step === 'changing' && care.ids[care.at ?? 0] !== id ? say('step.wait') : say(`step.${care.step}`);
  }
  private do: Doing = {
    act: (action, pack) => {
      if ((action === 'off' || action === 'remove') && !this.certain(action, pack)) return;
      const back = pack.back && { id: pack.id, ...(pack.back.version ? { version: pack.back.version } : { revision: pack.back.revision }) };
      if (action === 'back' ? back : true) void this.change(action === 'back' ? 'version' : action, [action === 'back' ? back! : { id: pack.id }], [pack.id]);
    },
    version: (pack, item) => { void this.change('version', [{ id: pack.id, ...(item.revision ? { revision: item.revision } : { version: item.version }) }], [pack.id]); },
    versions: pack => {
      if (this.versions) { this.versions = null; return; }
      this.versions = 'reading';
      void this.run(async signal => { try { const value = await packVersions(this.where, pack.id, signal); if (this.opened === pack.id) this.versions = value; } catch (error) { this.versions = null; throw error; } });
    },
    source: pack => { void this.openSource(pack.id); },
    own: () => { this.packOpen = true; },
    label: (action, pack) => action === 'off' || action === 'remove' ? this.sureWords(action, pack) : say(`do.${action}`),
    step: id => this.step(id), held: () => this.held, close: () => this.shut(),
    flow: id => flowName(this.data, id, this.feature),
  };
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
    if (does === 'twins') this.twin = 0;
    if (does === 'updateAll') { const ids = data.packs.filter(pack => needOf(pack, data, Date.now()) === 'update').map(pack => pack.id); void this.change('update', ids.map(id => ({ id })), ids); }
  }
  private async openSource(nodeId: string) {
    this.source = { nodeId, loading: true, receipt: null, error: '' };
    try {
      const receipt = await nodeChanges(this.where, nodeId, this.leave.signal);
      this.source = { nodeId, loading: false, receipt: receiptValid(receipt, nodeId) ? receipt : null, error: receiptValid(receipt, nodeId) ? '' : say('retry') };
    } catch (error) { if (!isAbort(error)) this.source = { nodeId, loading: false, receipt: null, error: failureOf(error).message }; }
  }

  /* ---------- a pack opened in place ---------- */
  private boxOf(element: Element | null | undefined): Box | null {
    const stage = this.renderRoot.querySelector('.stage'); if (!element || !stage) return null;
    const a = element.getBoundingClientRect(), b = stage.getBoundingClientRect(), k = b.width / this.size.w || 1;
    return { left: (a.left - b.left) / k, top: (a.top - b.top) / k, width: a.width / k, height: a.height / k };
  }
  private open(id: string, event: Event) {
    if (this.running && this.care?.action === 'search') return;
    this.from = this.boxOf((event.currentTarget as HTMLElement).closest('.g, .u, .hit')); this.opened = id; this.versions = null; this.sure = '';
    requestAnimationFrame(() => requestAnimationFrame(() => { this.from = null; }));
  }
  private shut() {
    this.twin = null; this.versions = null; this.sure = '';
    if (!this.opened) return;
    const pack = this.data?.packs.find(item => item.id === this.opened), id = this.opened;
    this.from = this.boxOf(this.renderRoot.querySelector(`[data-key="${CSS.escape('p:' + pack?.key)}"]`)) ?? { left: this.size.w / 2 - 100, top: this.size.h / 2, width: 200, height: 40 };
    const gone = () => { if (this.opened === id && this.from) { this.opened = ''; this.from = null; } };
    if (document.documentElement.dataset.motion === 'reduced') gone(); else setTimeout(gone, 280);
  }

  /* ---------- finding and installing ---------- */
  private type(text: string) {
    this.query = text; clearTimeout(this.typing); this.asking?.abort(); this.found = null;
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
    if (this.twin !== null || this.opened) this.shut();
    await this.run(async () => {
      let workflow: unknown = null;
      if (file.size < 64 * 1024 ** 2) { const bytes = new Uint8Array(await file.arrayBuffer()); try { workflow = workflowInPng(bytes) ?? JSON.parse(new TextDecoder().decode(bytes)); } catch { /* said below */ } }
      const drawing = drawingOf(workflow); if (!drawing) throw new Error(say('notWorkflow'));
      this.type(''); this.dropped = { name: file.name.replace(/\.[^.]+$/, '') || say('untitled'), workflow: workflow as object, drawing, look: null };
      await this.lookAgain();
    });
  }
  private async lookAgain() {
    const { dropped } = this; if (!dropped) return;
    const look = await lookAtWorkflow(this.where, dropped.workflow, this.leave.signal).catch(error => { if (this.dropped === dropped) this.dropped = null; throw error; });
    if (this.dropped === dropped) this.dropped = { ...dropped, look };
  }
  private installAll(packs: WorkflowLook['packs']) {
    // Registry packs in one go; what only a repository is named for goes the Git way after them.
    const registry = packs.filter(pack => pack.nodeId), rest = packs.filter(pack => !pack.nodeId);
    const group = registry.length ? registry : rest; if (!group.length) return;
    void this.change(registry.length ? 'install' : 'git', group.map(pack => pack.nodeId ? { nodeId: pack.nodeId } : { repository: pack.repository }), group.map(pack => pack.nodeId ?? pack.repository ?? ''));
  }
  private openInCanvas() { if (this.dropped) { const where = handWorkflow({ name: this.dropped.name, workflow: this.dropped.workflow, environmentId: this.where }, this.context.toast); if (where) this.context.navigate('comfy', where); } }

  /* ---------- drawing ---------- */
  private dots(input: readonly string[], output: readonly string[]) {
    const side = (list: readonly string[], place: string) => list.slice(0, 3).map((type, at, all) => html`<i class=${place} style=${`top:${15.5 + (at - (all.length - 1) / 2) * 10}px;--c:var(${socket(type)})`}></i>`);
    return html`${side(input, 'l')}${side(output, 'r')}`;
  }
  private foot({ pack, need }: PlacedPack) {
    const step = this.step(pack.id), failure = pack.failure, part = failure?.parts?.[0]?.split(/[\s<>=!~[;]/)[0] || failure?.part || '';
    const parts = Boolean(failure?.parts?.length) || failure?.kind === 'missing' && failure.parts === null, flow = this.do.flow(pack.stop?.flow ?? '');
    const words = need === 'broken' ? failure?.kind === 'missing' || parts ? say('missing', { part, iran: jo(part, '이라는', '라는') }) : failure?.kind === 'mismatch' ? say('mismatch', { part }) : failure?.text || say('brokenOther')
      : need === 'stop' ? say(pack.stop?.since ? 'stopSince' : 'stop', { flow, i: jo(`‘${flow}’`, '이', '가') }) : need === 'found' ? say('caught') : need === 'back' ? say('updated') : pack.update?.version ? say('newVersion', { version: pack.update.version }) : say('newer');
    const way = need === 'broken' ? parts ? 'parts' : pack.update ? 'update' : pack.back ? 'back' : 'off' : need === 'stop' ? pack.stop?.since && pack.back ? 'back' : 'hunt' : need === 'found' ? 'off' : need === 'back' ? 'undo' : 'update';
    const press = () => way === 'hunt' ? this.saying('hunt', pack.stop?.flow) : this.do.act(way === 'undo' ? 'back' : way, pack);
    const label = way === 'off' ? this.sureWords('off', pack) : say(`do.${way}`), retry = way !== 'hunt' || pack.stop?.retry;
    return html`<div class="foot"><span class=${need === 'update' || need === 'back' ? 'was' : ''} title=${failure?.trace || pack.stop?.text || pack.update?.notes || ''}>${words}</span>
      ${retry ? html`<button type="button" class="bare b ${step ? 'step' : need === 'back' ? '' : 'lead'}" ?disabled=${this.held && !step} @click=${press}>${step || label}</button>` : nothing}</div>`;
  }
  private dimmed(key: string, layout: Layout) {
    if (this.running && this.care?.action === 'search') return key.startsWith('p:') && !this.care.left?.includes(key.slice(2));
    if (this.pointing) return !this.data?.overlaps[0]?.nodes.some(node => key === 'p:' + node.pack);
    if (!this.hover || !layout.wires.some(wire => wire.from === this.hover || wire.to === this.hover)) return false;
    return key !== this.hover && !layout.wires.some(wire => wire.from === this.hover && wire.to === key || wire.to === this.hover && wire.from === key);
  }
  private group(place: PlacedPack, layout: Layout) {
    const { pack } = place, bad = ['broken', 'stop', 'found'].includes(place.need), overlap = this.pointing ? this.data?.overlaps[0] : undefined;
    return html`<article class="g ${bad ? 'bad' : ''} ${pack.state === 'off' ? 'off' : ''} ${this.dimmed(place.key, layout) ? 'dim' : ''}" data-key=${place.key} style=${`width:${place.w}px;height:${place.h}px;--t:var(${tint(pack)})`}
        @pointerenter=${() => { this.hover = place.key; }} @pointerleave=${() => { this.hover = ''; }}>
      <h3><button type="button" class="bare" @click=${(event: Event) => this.open(pack.id, event)}>${shortName(pack)}</button></h3><span class="no">${pack.nodes.length || ''}</span>
      ${place.rows.map((node, at) => html`<div class="p ${node.flows.length || place.plain ? '' : 'idle'} ${inOverlap(overlap, pack.key, node.type) ? 'twin' : ''}" style=${`top:${HEAD + at * ROW}px`}><span>${node.title}</span>${this.dots(node.in, node.out)}</div>`)}
      ${place.rest ? html`<div class="rest" style=${`top:${HEAD + place.rows.length * ROW + 2}px`}>${say('andMore', { count: place.rest })}</div>` : nothing}
      ${place.foot ? this.foot(place) : nothing}</article>`;
  }
  /** A workflow as a small drawing of its own nodes, each in the colour of its pack. */
  private map(place: PlacedFlow) {
    const { nodes } = place.flow, tints = new Map(this.data!.packs.map(pack => [pack.key, tint(pack)]));
    if (!nodes.length) return nothing;
    const x = Math.min(...nodes.map(node => node[0])), y = Math.min(...nodes.map(node => node[1])), w = Math.max(...nodes.map(node => node[0] + node[2])) - x, h = Math.max(...nodes.map(node => node[1] + node[3])) - y;
    return html`<svg viewBox=${`${x} ${y} ${w} ${h}`} aria-hidden="true">${nodes.map(node => svgRect(node, tints.get(node[4])))}</svg>`;
  }
  private flow(place: PlacedFlow, layout: Layout) {
    const { flow } = place, name = flow.name, why = flow.failed?.text || flow.missing.map(item => item.type).join(', ');
    return html`<div class="w ${place.small ? 'small' : ''} ${place.cut ? 'cut' : ''} ${this.dimmed(place.key, layout) ? 'dim' : ''}" data-key=${place.key} style=${`width:${place.w}px;height:${place.h}px`} title=${why || name}
      @pointerenter=${() => { this.hover = place.key; }} @pointerleave=${() => { this.hover = ''; }}><b>${name}</b><div class="map">${this.map(place)}</div><i></i></div>`;
  }
  private packsBoard(data: NodeBoard, layout: Layout) {
    const off = say('do.off');
    return html`${repeat(layout.packs, place => place.key, place => this.group(place, layout))}
      ${repeat(layout.flows, place => place.key, place => this.flow(place, layout))}
      ${layout.idle.length ? html`<div class="lab" style=${`left:${LEFT}px;top:${layout.idleY}px`}>${say('idle', { count: layout.idle.length })}${layout.idleOn.length > 3 ? html`<button type="button" class="bare b" title=${off} ?disabled=${this.held}
        @click=${() => this.change('off', layout.idleOn.map(pack => ({ id: pack.id })), layout.idleOn.map(pack => pack.id))}>${layout.idleOn.some(pack => this.step(pack.id)) ? say('step.' + (this.care?.step ?? 'checking')) : say('idleOff')}</button>` : nothing}</div>` : nothing}
      ${repeat(layout.idle, place => place.key, ({ key, pack, w }) => html`<button type="button" class="bare u ${pack.state === 'off' ? 'out' : ''} ${this.dimmed(key, layout) ? 'dim' : ''}" data-key=${key} style=${`width:${w}px;--t:var(${tint(pack)})`}
        @click=${(event: Event) => this.open(pack.id, event)}>${shortName(pack)}</button>`)}
      ${this.end(data, layout.removedY)}`;
  }
  /** When new versions were last asked for, and what was removed: a list that opens upwards from its own word. */
  private end(data: NodeBoard, y: number) {
    return html`<div class="end" style=${`left:${LEFT}px;top:${y}px`}>
        ${data.packs.length ? html`<span>${this.checking ? say('checking') : data.checkedAt ? say('checked', { ago: this.ago(data.checkedAt) }) : ''}${this.checking ? nothing : html`<button type="button" class="bare" ?disabled=${this.held} @click=${() => this.check()}>${say('check')}</button>`}</span>` : nothing}
        ${data.removed.length ? html`<div class="gone"><button type="button" class="bare" aria-expanded=${String(this.removedOpen)} @click=${() => { this.removedOpen = !this.removedOpen; this.sure = ''; }}>${say('removed', { count: data.removed.length })}</button>
          ${this.removedOpen ? html`<ul>${data.removed.map(row => html`<li><b title=${row.name}>${row.name}</b><small>${this.ago(row.at)}</small><button type="button" class="bare" ?disabled=${this.held} @click=${() => this.change('restore', [{ jobId: row.jobId, name: row.name }], [row.jobId])}>${this.step(row.jobId) || say('do.restore')}</button>
            <button type="button" class="bare ${this.sure === row.jobId ? 'sure' : ''}" ?disabled=${this.held} @click=${() => this.purge(row.jobId)}>${say(this.sure === row.jobId ? 'purgeSure' : 'purge')}</button></li>`)}</ul>` : nothing}</div>` : nothing}
      </div>`;
  }
  private purge(jobId: string) {
    if (this.sure !== jobId) { this.sure = jobId; return; }
    this.sure = ''; void this.run(async () => { await purgeNode(this.where, jobId); nodeBoardOf(this.where).nudge(); this.context.toast(say('purged'), { kind: 'success' }); });
  }
  private ago(value: string | null | undefined) { const words = ago(value, Date.now()); return words ? say(words.key, words.values) : ''; }

  /** ComfyUI nodes drawn whole: its own at work on an empty board, or a dropped workflow with what is missing in red. */
  private scene(drawing: Drawing, missing: ReadonlySet<string>, room: { x: number; y: number; w: number; h: number }) {
    const fit = fitDrawing(drawing, room);
    return drawing.nodes.map((node, at) => {
      const rows = Array.from({ length: Math.max(node.in.length, node.out.length) }, (_, row) => html`<div class="row">${node.in[row] ? html`<i class="l" style=${`--c:var(${socket(node.in[row])})`}></i>${node.in[row]}` : ' '}${node.out[row] ? html`<span>${node.out[row]}</span><i class="r" style=${`--c:var(${socket(node.out[row])})`}></i>` : nothing}</div>`);
      return html`<div class="n ${missing.has(node.type) ? 'bad' : ''}" data-key=${`n:${at}`} style=${`width:${node.w * fit.k}px;height:${node.h * fit.k}px`}><div style=${`width:${node.w}px;height:${node.h}px;zoom:${fit.k}`}><h4>${node.title}</h4>${rows}${node.type === 'Save Image' && drawing === CORE ? html`<img alt="" src="/public/media/landscape.jpg" draggable="false">` : nothing}</div></div>`;
    });
  }
  private sceneRoom() { const top = this.dropped ? 40 : this.size.h * .47 - this.top; return { x: LEFT, y: top, w: this.size.w - LEFT - EDGE, h: this.size.h - this.top - top - 50 }; }
  private get top() { return Math.max(112, this.talk + 32); }

  private talking(lines: Say[][]) {
    const part = (item: Say) => item.act && !item.act.key ? html`<button type="button" class="bare link ${item.tone}" @click=${() => this.saying(item.act!.does, item.act!.arg)} @pointerenter=${() => { this.pointing = true; }} @pointerleave=${() => { this.pointing = false; }}>${say(item.key, item.values)}</button> `
      : html`<span class=${item.tone}>${say(item.key, item.values)}</span>${item.act ? html`<button type="button" class="bare b ${item.act.lead ? 'lead' : ''}" ?disabled=${this.held && item.act.does !== 'stop'} @click=${() => this.saying(item.act!.does, item.act!.arg)}>${say(item.act.key, item.act.values)}</button>` : nothing} `;
    return lines.map(line => html`<p>${line.map(part)}</p>`);
  }
  private lacking() {
    const { look } = this.dropped!; if (!look) return html`<p>${say('looking')}</p>`;
    const off = look.off.map(id => this.data?.packs.find(pack => pack.id === id)).filter(pack => pack !== undefined), step = this.running || this.sending ? say(`step.${this.care && this.running ? this.care.step : 'checking'}`) : '';
    const mine = html`<button type="button" class="bare b" @click=${() => { this.dropped = null; }}>${say('toMine')}</button>`;
    if (!look.missing.length && !off.length) return html`<p>${say('whole')}<button type="button" class="bare b lead" @click=${() => this.openInCanvas()}>${say('open')}</button>${mine}</p>`;
    return html`<p><span class="bad">${say('lack')}</span></p>
      ${look.packs.length ? html`<p>${say('lackOnly', { names: look.packs.map(shortName).join(', ') })}<button type="button" class="bare b ${step ? 'step' : 'lead'}" ?disabled=${this.held && !step} title=${say('installRuns')} @click=${() => this.installAll(look.packs)}>${step || say(look.packs.length > 1 ? 'lackAll' : 'lackOne')}</button>${off.length ? nothing : mine}</p>` : nothing}
      ${off.length ? html`<p>${say('lackOff', { names: off.map(shortName).join(', ') })}<button type="button" class="bare b ${step ? 'step' : 'lead'}" ?disabled=${this.held && !step} @click=${() => this.change('on', off.map(pack => ({ id: pack.id })), off.map(pack => pack.id))}>${step || say('do.on')}</button>${mine}</p>` : nothing}
      ${look.unknown.length ? html`<p class="soft">${say('lackUnknown', { names: look.unknown.slice(0, 4).join(', ') })}${off.length || look.packs.length ? nothing : mine}</p>` : nothing}`;
  }

  private list(data: NodeBoard) {
    const query = this.query.trim(), kind = findKind(query);
    if (kind === 'git' || kind === 'local') {
      const source = draftSource(kind, query), step = this.step(source);
      return html`<div class="hit"><b>${source.replace(/\.git$|[\\/]+$/g, '').split(/[\\/]/).at(-1)}</b><p>${say(kind === 'git' ? 'fromGit' : 'fromFolder')} · ${source}</p><span></span><span></span>
        <button type="button" class="bare b ${step ? 'step' : 'lead'}" ?disabled=${this.held && !step} @click=${() => this.change(kind === 'git' ? 'git' : 'folder', [kind === 'git' ? { repository: source } : { source }], [source])}>${step || say('do.install')}</button></div><p class="tail">${say('installRuns')}</p>`;
    }
    const mine = findMine(data.packs, query), found = this.found, others = found ? findNew(found.rows, data.packs, query).slice(0, 60) : [];
    return html`${mine.length ? html`<h5>${say('mine')}</h5>${mine.map(({ pack, nodes }) => { const at = ago(pack.at, Date.now()); return html`<div class="hit"><button type="button" class="bare own" @click=${(event: Event) => this.open(pack.id, event)}>${pack.name}</button><p>${nodes.length ? nodes.join(', ') : pack.about}</p><span></span>
        <span class=${at?.old ? 'old' : ''}>${at ? say(at.key, at.values) : ''}</span><span class="has">${say('installed')}</span></div>`; })}` : nothing}
      ${found ? html`<h5 role="status">${found.state === 'searching' ? say('searching') : found.state === 'failed' ? say('searchFailed', { why: found.why }) : others.length ? say('others', { count: others.length }) : mine.length ? '' : say('othersNone')}</h5>` : nothing}
      ${others.map(row => { const at = ago(row.latest_version?.createdAt, Date.now()), link = safeLink(row.repository), step = this.step(row.id), done = this.care?.finishedAt && this.care.action === 'install' && this.care.ids?.includes(row.id) && this.care.results[this.care.ids.indexOf(row.id)]?.ok;
        return html`<div class="hit"><b>${link ? html`<a href=${link} target="_blank" rel="noopener noreferrer">${row.name || row.id}</a>` : row.name || row.id}</b><p title=${row.description ?? ''}>${row.description || ''}</p><span>${row.downloads ? say('times', { count: this.many(row.downloads) }) : ''}</span>
          <span class=${at?.old ? 'old' : ''}>${at ? say(at.key, at.values) : ''}</span>${done ? html`<span class="has">${say('justInstalled')}</span>` : html`<button type="button" class="bare b ${step ? 'step' : ''}" ?disabled=${this.held && !step} title=${say('installRuns')} @click=${() => this.change('install', [{ nodeId: row.id }], [row.id])}>${step || say('do.install')}</button>`}</div>`; })}
      <p class="tail">${say('elsewhere')} <button type="button" class="bare" @click=${() => this.chooseFolder()}>${say('folder')}</button></p>`;
  }
  private many(count: number) { return new Intl.NumberFormat(getLocale(), { notation: 'compact', maximumFractionDigits: 1 }).format(count); }

  private lines(layout: Layout | null, scene: Drawing | null, missing: ReadonlySet<string>): Line[] {
    if (scene) { const { k } = fitDrawing(scene, this.sceneRoom()), y = (row: number) => (40 + 27 * row + 13.5) * k; return scene.links.map(link => ({ from: `n:${link.from}`, to: `n:${link.to}`, fromY: y(link.out), toY: y(link.in), color: this.color(socket(link.type)), cut: missing.has(scene.nodes[link.from].type) || missing.has(scene.nodes[link.to].type), alpha: .95 })); }
    if (!layout || this.running && this.care?.action === 'search') return [];
    const flows = new Map(layout.flows.map(place => [place.key, place])), pointed = this.hover && layout.wires.some(wire => wire.from === this.hover || wire.to === this.hover);
    return layout.wires.flatMap(wire => {
      const to = flows.get(wire.to); if (!to) return [];
      const lit = !this.pointing && (wire.from === this.hover || wire.to === this.hover), alpha = (this.pointing ? .05 : pointed ? lit ? 1 : .06 : wire.cut ? .7 : layout.many ? .16 : .55) * (wire.off ? .2 : 1);
      return [{ from: wire.from, to: wire.to, fromY: wire.at, toY: to.h / 2, color: this.color(wire.cut ? '--color-board-bad' : socket(wire.type)), cut: wire.cut, alpha, lit }];
    });
  }
  private layout: Layout | null = null;
  private drawn: Drawing | null = null;
  private lacks: ReadonlySet<string> = new Set();
  protected updated() {
    const talk = this.renderRoot.querySelector<HTMLElement>('.say')?.offsetHeight ?? 0; if (talk && Math.abs(talk - this.talk) > 2) this.talk = talk;
    const canvas = this.renderRoot.querySelector('canvas'), scale = Math.min(2, devicePixelRatio) * ((canvas as (HTMLCanvasElement & { currentCSSZoom?: number }) | null)?.currentCSSZoom ?? 1);
    if (canvas) { const w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } }
    const places = new Map<string, { x: number; y: number; w: number; h: number }>(), { layout, drawn } = this;
    if (drawn) { const fit = fitDrawing(drawn, this.sceneRoom()); drawn.nodes.forEach((node, at) => places.set(`n:${at}`, { x: node.x * fit.k + fit.x, y: node.y * fit.k + fit.y, w: node.w * fit.k, h: node.h * fit.k })); }
    else if (layout) { for (const place of [...layout.packs, ...layout.flows]) places.set(place.key, place); for (const place of layout.idle) places.set(place.key, { ...place, h: 32 }); }
    this.wires.lines = this.query.trim() ? [] : this.lines(layout, drawn, this.lacks); this.wires.settle(places);
  }

  render() {
    const { data } = this, environments = this.context.environments(), environment = this.context.environment(), { w, h, k } = this.size;
    if (!w) return nothing;
    const stage = (inside: TemplateResult, classes = '') => html`<div class="stage ${classes}" style=${`width:${w}px;height:${h}px;zoom:${k}`}>${inside}</div>`;
    if (!data) { this.layout = null; this.drawn = null; return stage(this.board.error ? html`<div class="say"><p><span class="bad">${this.board.error.message}</span><button type="button" class="bare b" @click=${() => nodeBoardOf(this.where).nudge()}>${say('retry')}</button></p></div>` : html`<div class="say"><p class="soft wait" role="status">${say('reading')}</p></div>`); }
    const { dropped } = this, zero = !dropped && !data.packs.length, room = h - this.top - TOP, now = Date.now(), query = Boolean(this.query.trim());
    this.pen.font = `600 14.5px ${this.color('font-family') || 'sans-serif'}`;
    this.layout = placeBoard(data, { width: w, room, now, measure: text => this.pen.measureText(text).width, search: this.running && this.care?.action === 'search' });
    this.drawn = dropped?.drawing ?? (zero ? CORE : null); this.lacks = new Set(dropped?.look?.missing);
    const lines = sentences(data, this.care, { now, core: this.coreMoving, korean: getLocale() === 'ko', feature: this.feature, counted: count => say('counted', { count }) });
    const pack = data.packs.find(item => item.id === this.opened), twin = this.twin === null ? undefined : data.overlaps[this.twin % Math.max(1, data.overlaps.length)], away = Boolean(pack && !this.from || twin);
    const long = !this.drawn && this.layout.height > room + 1 ? 'long' : '';
    return stage(html`<canvas class=${long} aria-hidden="true" style=${`top:${this.top}px;height:${h - this.top}px`}></canvas>
      <div class="board ${long}" style=${`top:${this.top}px;height:${h - this.top}px`} ?inert=${away || query} @scroll=${(event: Event) => { this.wires.scroll = (event.currentTarget as HTMLElement).scrollTop - TOP; this.wires.wake(); }}>
        <div class="world" style=${`height:${this.drawn ? room : this.layout.height}px`}>${this.drawn ? html`${this.scene(this.drawn, this.lacks, this.sceneRoom())}${zero ? this.end(data, room - 58) : nothing}` : this.packsBoard(data, this.layout)}</div></div>
      <div class="say" ?inert=${away} role="status">${query ? nothing : dropped ? this.lacking() : this.talking(lines)}</div>
      <div class="find ${zero && !query ? 'middle' : ''}" ?inert=${away} style=${zero && !query ? `transform:translate(${-(w / 2 - 340)}px, ${h * .3 - 34}px)` : ''}><input class="q" type="search" spellcheck="false" autocomplete="off" placeholder=${say(zero ? 'findFirst' : 'find')} aria-label=${say('find')} .value=${live(this.query)} @input=${(event: Event) => this.type((event.target as HTMLInputElement).value)}>
        ${environments.length > 1 && environment ? html`<awiw-comfy-env-picker .items=${environments} .current=${environment} .pick=${(id: string) => this.context.select(id)}></awiw-comfy-env-picker>` : nothing}</div>
      ${query ? html`<div class="list" ?inert=${away}>${this.list(data)}</div>` : nothing}
      ${dropped || query || data.state === 'none' ? nothing : html`<p class="drop" style=${`top:${zero ? h * .3 + 68 : h - 53}px`}>${say('drop')}<label>${say('pick')}<input type="file" accept=".json,.png,application/json,image/png" @change=${(event: Event) => { const input = event.target as HTMLInputElement, file = input.files?.[0]; input.value = ''; if (file) void this.take(file); }}></label></p>`}
      ${away ? html`<button type="button" class="bare veil" aria-label=${say('close')} @click=${() => this.shut()}></button>` : nothing}
      ${pack ? openedPack(pack, { width: w, height: h, from: this.from, versions: this.versions, now, workflows: data.flows.length > 0 }, this.do) : nothing}
      ${twin ? sameNodes(twin, data, this.twin! + 1 < data.overlaps.length || this.twin! > 0, () => { this.twin = (this.twin! + 1) % data.overlaps.length; }, this.do) : nothing}
      ${this.failure ? html`<p class="wrong" role="alert"><button type="button" class="bare" @click=${() => { this.failure = ''; }}>${this.failure}</button></p>` : nothing}
      ${this.source ? this.sourceWindow(this.source, data) : nothing}
      ${this.packOpen ? nodePackWindow(this.where, this.context, () => { this.packOpen = false; }) : nothing}`, `${away ? 'away' : ''} ${twin ? 'deep' : ''} ${query ? 'search' : ''}`);
  }
  private sourceWindow(source: Source, data: NodeBoard) {
    const pack = data.packs.find(item => item.id === source.nodeId), close = () => { this.source = null; };
    return html`<awiw-comfy-source .nodeId=${source.nodeId} name=${pack?.name ?? source.nodeId} .receipt=${source.receipt} ?loading=${source.loading} error=${source.error}
      @source-close=${close} @source-refresh=${() => this.openSource(source.nodeId)}></awiw-comfy-source>`;
  }
}
const svgRect = ([x, y, w, h]: readonly [number, number, number, number, string], color?: string) => svg`<rect x=${x} y=${y} width=${w} height=${h} rx="16" style=${color ? `fill:var(${color})` : ''}></rect>`;
customElements.define('awiw-comfy-nodes', ComfyNodes);
