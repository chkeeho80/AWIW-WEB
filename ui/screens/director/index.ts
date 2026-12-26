// Director's canvas: the endless board with its cards and lines, and the hands on it — press, drag, wheel, keys, files dropped.
// What the hands do is in desk.ts; each thing seen on or over the board is a piece of its own.
import { css, html, LitElement } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { repeat } from 'lit/directives/repeat.js';
import type { Card, Kind } from '../../data/director-types.ts';
import { base, deepFocus, motionReduced } from '../../parts/base.ts';
import { logicalRect, readUiScale } from '../../../shared/ui-rect.js';
import { libraryPicker } from './bringing.ts';
import { CanvasCard } from './card.ts';
import { unitOf } from './direct.ts';
import { DirectCard } from './direct-card.ts';
import { OpenCard } from './open-card.ts';
import { Desk } from './desk.ts';
import type { DeskOptions, From } from './desk.ts';
import type { CanvasFrameStrip } from './frame-strip.ts';
import type { CanvasGroups } from './groups.ts';
import type { CanvasLook } from './look.ts';
import { deskStyles } from './part.ts';
import { isSong } from '../../../shared/canvas-short.js';
import { WIDTH } from './rules.ts';
import { hold } from './surface.ts';
import type { Point } from './surface.ts';
import type { CanvasTrimPanel } from './trim-panel.ts';
import type { CanvasViewer } from './viewer.ts';
import { Threads } from './threads.ts';
import { drawnThread, threadsOf, wireLines } from './wires.ts';
import type { Drawing, Thread } from './wires.ts';
import { tr } from './words.ts';
import './add-menu.ts';
import './film.ts';
import type { DirectorFilm } from './film.ts';
import './frame-strip.ts';
import './groups.ts';
import './look.ts';
import './making-box.ts';
import './peek.ts';
import './people.ts';
import './song.ts';
import './pulse.ts';
import './stages.ts';
import type { CanvasShort } from './short.ts';
import './short.ts';
import type { CanvasMv } from './mv.ts';
import './mv.ts';
import './mv-songs.ts';
import './short-stories.ts';
import './short-bar.ts';
import './short-choose.ts';
import type { ShortPlay } from './short-play.ts';
import './short-play.ts';
import './start.ts';
import './talk-box.ts';
import './timeline.ts';
import './tools.ts';
import './top-bar.ts';
import './trim-panel.ts';
import './viewer.ts';

type BoardCard = CanvasCard | DirectCard;
const isCard = (row: unknown): row is BoardCard => row instanceof CanvasCard || row instanceof DirectCard;
type Drag = { start: Point; moved: boolean } & (
  | { kind: 'pan'; view: { x: number; y: number } }
  | { kind: 'move'; origin: Map<string, Point>; card?: string; narrow?: boolean }
  | ({ kind: 'wire'; takes: Set<string> } & Drawing)
  | { kind: 'marquee'; from: Point; to: Point });
/** On the screen: how near a line catches a card, from how far cards lean to it, and how much. */
const REACH = 40, PULL = 220, LEAN = 10;
const FIELDS = 'textarea, input, select';
const FILES = 'image/png,image/jpeg,image/webp,video/mp4,video/webm,audio/wav,audio/mpeg,audio/flac';

class DirectorCanvas extends LitElement {
  static properties = { peeking: { state: true } };
  /** The board is looked at past the card opened over it. */
  declare peeking: boolean;
  static styles = [base, deskStyles, css`
    :host { position: relative; display: block; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: var(--canvas-ground); }
    .viewport { position: absolute; inset: 0; overflow: hidden; background: radial-gradient(var(--canvas-dot) 1.2px, transparent 1.3px); outline: none; touch-action: none; user-select: none; }
    .viewport.panning { cursor: grabbing; }
    .viewport { transition: opacity .45s, filter .45s; }
    .viewport.behind { opacity: .16; filter: blur(26px); }
    .viewport.laying { opacity: 0; transition: none; }
    .viewport.adding { opacity: .22; filter: blur(5px); }
    .panning .layer { will-change: transform; }
    .layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
    .threads:last-child { z-index: var(--layer-canvas-3); }
    .wires { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; }
    .threads { position: absolute; left: 0; top: 0; transform-origin: 0 0; color: var(--canvas-accent); pointer-events: none; }
    .wire-hit { stroke: transparent; stroke-width: 16; pointer-events: stroke; cursor: pointer; }
    .order circle { fill: var(--canvas-accent); stroke: none; }
    .order text { fill: var(--canvas-on-accent); stroke: none; font-size: var(--font-size-12); font-weight: var(--weight-bold); text-anchor: middle; }
    .marquee { position: absolute; z-index: var(--layer-canvas-marquee); border: 1px solid var(--canvas-accent); background: var(--canvas-accent-soft); pointer-events: none; }
    awiw-canvas-top-bar { position: absolute; z-index: var(--layer-canvas-top); inset: 0 0 auto; }
    awiw-canvas-stages { position: absolute; z-index: var(--layer-canvas-bar); left: 50%; top: 52px; transform: translateX(-50%); }
    awiw-canvas-transport { position: absolute; z-index: var(--layer-canvas-bar); left: 14px; bottom: 14px; }
    awiw-canvas-tools { z-index: var(--layer-canvas-tool); }
    .stale { position: absolute; z-index: var(--layer-canvas-large); left: 50%; bottom: 20px; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; max-width: calc(100% - 32px); padding: 10px 12px 10px 16px; border: 1px solid var(--canvas-warn-ink); border-radius: var(--radius-12); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-panel); }
  `];
  readonly desk: Desk;
  #drag: Drag | null = null;
  #threads?: Threads;
  #shown: Thread[] = [];
  /** The card a line was just joined to, lit for a moment. */
  #took = ''; #from = '';
  #events?: AbortController;
  #library?: ReturnType<typeof libraryPicker>;
  #leave: (() => void)[] = [];
  readonly #watched = new Set<Element>();
  readonly #sizes = new ResizeObserver(rows => this.#measure(rows.map(row => row.target)));
  constructor(desk: Desk) { super(); this.desk = desk; }

  connectedCallback() {
    super.connectedCallback();
    const signal = (this.#events = new AbortController()).signal, view = window;
    view.addEventListener('pointermove', this.#move, { signal }); view.addEventListener('pointerup', this.#up, { signal }); view.addEventListener('pointercancel', this.#up, { signal });
    view.addEventListener('keydown', this.#keys, { signal });
    this.#leave = [this.desk.follow(() => this.requestUpdate()), this.desk.followMoves(() => this.requestUpdate()), this.desk.strands.follow(() => this.requestUpdate())];
    this.#sizes.observe(this); this.#library = libraryPicker(this.desk, this);
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#library?.end(); this.#events?.abort(); this.#leave.forEach(leave => leave()); this.#sizes.disconnect(); this.#watched.clear(); this.#drag = null; this.#threads?.stop(); this.#threads = undefined; }
  get #cards() { return [...this.renderRoot.querySelectorAll<BoardCard>('awiw-canvas-card, awiw-canvas-direct-card')]; }

  willUpdate() {
    const { desk } = this, { strip } = desk, shows = (id: string) => { const card = desk.board && desk.view.card(id); return card ? desk.media(card)?.kind : ''; };
    if (strip && (desk.only?.id !== strip.id || shows(strip.id) !== 'video')) desk.strip = null;
    if (desk.trimming && !(desk.board && desk.view.card(desk.trimming))) desk.trimming = '';
    if (desk.large && !shows(desk.large)) desk.large = '';
    if (desk.opened && !(desk.board?.direct && desk.view.card(desk.opened))) desk.opened = '';
  }
  updated() {
    this.#library?.follow();
    this.#drawThreads();
    const cards = new Set<Element>(this.#cards);
    for (const card of this.#watched) if (!cards.has(card)) { this.#sizes.unobserve(card); this.#watched.delete(card); }
    for (const card of cards) if (!this.#watched.has(card)) { this.#watched.add(card); this.#sizes.observe(card); }
    const fresh = this.#cards.find(row => row.card.id === this.desk.blank);
    if (fresh instanceof CanvasCard && fresh.card.kind === 'text') { this.desk.blank = ''; void fresh.updateComplete.then(() => fresh.focusWords()); }
    this.#fitWhenMeasured();
    if (this.desk.uploadTo && !this.#asking) this.#askFiles();
  }
  #drawThreads() {
    const [under, over] = this.renderRoot.querySelectorAll<HTMLCanvasElement>('.threads'), drag = this.#drag;
    if (!under) { this.#threads?.stop(); this.#threads = undefined; return; }
    (this.#threads ||= new Threads(this.desk, under, over)).show(this.#shown, drag?.kind === 'wire' && drag.moved ? drawnThread(this.desk, drag) : null);
  }
  /** Every card's height, read as it is drawn: lines, frames and the layout stand by it. */
  #measure(found: Element[]) {
    const { surface } = this.desk;
    for (const element of found) {
      if (isCard(element)) surface.heights.set(element.card.id, element.offsetHeight);
      else { surface.width = this.clientWidth; surface.height = this.clientHeight; this.style.setProperty('--u', unitOf(surface.width, surface.height) + 'px'); this.style.setProperty('--short', Math.min(surface.width / 1920, surface.height / 1080) + 'px'); }
    }
    this.desk.shift(); this.desk.keepHeights();
  }
  #fitWhenMeasured() {
    const { desk } = this, { toFit, surface } = desk;
    if (!toFit || !desk.board || desk.film || !surface.width || desk.standing.some(card => !surface.heights.has(card.id))) return;
    desk.toFit = null; desk.fit(toFit.ids);
  }

  // --- files ---------------------------------------------------------------
  #asking = false;
  #askFiles() { const field = this.renderRoot.querySelector<HTMLInputElement>('input[type=file]')!; this.#asking = true; field.click(); }
  #filesChosen(event: Event) {
    const field = event.target as HTMLInputElement, to = this.desk.uploadTo, files = [...field.files || []];
    this.#asking = false; this.desk.uploadTo = null; field.value = ''; if (!files.length) this.desk.forget();
    if (to && files.length) this.desk.go(this.desk.addFiles(files, to.at, to.from));
  }
  #over(event: DragEvent) { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); }
  #drop(event: DragEvent) {
    const files = event.dataTransfer?.files;
    if (!files?.length || !this.desk.board) return;
    event.preventDefault(); this.desk.go(this.desk.addFiles(files, this.#toCanvas(event)));
  }

  /** A song dropped on the songs to choose from is the one. */
  #dropSong(event: DragEvent) {
    const files = [...event.dataTransfer?.files || []].filter(file => file.type.startsWith('audio/')).slice(0, 1), { desk } = this; if (!files.length) return;
    event.preventDefault(); desk.bringOne('audio', card => desk.takeSong(card), true); desk.uploadTo = null; desk.go(desk.addFiles(files, [0, 0]));
  }

  // --- the hands -----------------------------------------------------------
  #at(event: { clientX: number; clientY: number }): Point { const { left, top } = logicalRect(this), scale = readUiScale(window); return [event.clientX / scale - left, event.clientY / scale - top]; }
  #toCanvas(event: { clientX: number; clientY: number }) { return this.desk.surface.toCanvas(this.#at(event)); }
  /** What a press landed on, looking into the pieces. */
  #under(event: Event) {
    const path = event.composedPath().filter((row): row is HTMLElement => row instanceof Element), find = (what: string) => path.find(row => row.matches(what));
    return { path, find, card: path.find(isCard), wire: find('[data-wire]')?.dataset.wire, group: find('[data-group]')?.dataset.group };
  }
  #down(event: PointerEvent) {
    const { desk } = this, start: Point = [event.clientX, event.clientY];
    if (event.button !== 0 || !desk.board) return;
    const { find, card, wire, group } = this.#under(event), port = find('.port')?.dataset.port as 'in' | 'out' | undefined, id = card?.card.id || '';
    if (desk.stage && !find('awiw-canvas-stage-dot')) desk.stage = '';
    if (desk.menu || desk.boardsOpen) { desk.menu = null; desk.boardsOpen = false; }
    const moving = (): Drag => ({ kind: 'move', start, moved: false, origin: new Map(desk.pickedCards.map(row => [row.id, [row.x, row.y]])) });
    if (port) { event.preventDefault(); this.#drag = { kind: 'wire', from: id, side: port, at: this.#toCanvas(event), start, moved: false, takes: new Set(desk.standing.filter(row => port === 'out' ? desk.view.canWire(id, row.id) : desk.view.canWire(row.id, id)).map(row => row.id)) }; return desk.paint(); }
    if (card) {
      if (find('button, a, summary')) return desk.paint();
      if (event.shiftKey) return desk.togglePick(id);
      // One of several picked: dragging moves them all, a plain press picks just that card (decided when the press ends).
      const narrow = desk.picked.has(id) && desk.picked.size > 1;
      if (!desk.picked.has(id)) desk.pick([id]); else desk.paint();
      if (find(`${FIELDS}, video[controls], [data-free]`)) { if (narrow) desk.pick([id]); return; }
      this.#drag = { ...moving(), card: id, narrow } as Drag;
    } else if (wire) desk.pickWire(wire);
    else if (group) {
      const row = desk.board.groups.find(item => item.id === group);
      if (!row || find(`button, ${FIELDS}`)) return desk.paint();
      desk.pick(desk.view.cards(row.nodeIds).map(item => item.id)); this.#drag = moving();
    } else {
      this.#drag = event.shiftKey ? { kind: 'marquee', start, from: this.#at(event), to: this.#at(event), moved: false } : { kind: 'pan', start, view: { ...desk.surface.view }, moved: false };
      desk.paint();
    }
  }
  #move = (event: PointerEvent) => {
    const drag = this.#drag, { desk } = this;
    if (!drag) return;
    // The release was taken by something else (a video's own bar): a move with nothing held ends the drag where it is.
    if (event.pointerType === 'mouse' && event.buttons === 0) return this.#up(event);
    const scale = readUiScale(window), dx = (event.clientX - drag.start[0]) / scale, dy = (event.clientY - drag.start[1]) / scale, { surface } = desk;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true; desk.dragging = true; desk.peek = null;
      if (drag.kind === 'move') desk.boards.checkpoint();
      desk.paint();
    }
    if (drag.kind === 'pan') surface.look(drag.view.x + dx, drag.view.y + dy);
    else {
      if (drag.kind === 'move') for (const card of desk.view.cards(drag.origin.keys())) { const [x, y] = drag.origin.get(card.id)!; card.x = Math.round(x + dx / surface.view.k); card.y = Math.round(y + dy / surface.view.k); }
      else if (drag.kind === 'wire') { drag.at = this.#toCanvas(event); drag.near = this.#nearest(drag); } else drag.to = this.#at(event);
      desk.shift();
    }
  };
  #up = (event: PointerEvent) => {
    const drag = this.#drag, { desk } = this, { surface } = desk;
    if (!drag) return;
    this.#drag = null; desk.dragging = false;
    if (drag.kind === 'move') { if (drag.moved) desk.boards.touch(); else if (desk.board?.direct && drag.card) return desk.open(drag.card); else if (drag.narrow) return desk.pick([drag.card!]); }
    else if (drag.kind === 'pan') { if (!drag.moved) { if (desk.talk.box && !desk.talk.box.text.trim()) desk.talk.close(); return desk.pick([]); } }
    else if (drag.kind === 'marquee') {
      if (drag.moved) {
        const [a, b] = surface.toCanvas([Math.min(drag.from[0], drag.to[0]), Math.min(drag.from[1], drag.to[1])]), [c, d] = surface.toCanvas([Math.max(drag.from[0], drag.to[0]), Math.max(drag.from[1], drag.to[1])]);
        return desk.pick([...surface.boxes()].filter(([, box]) => box.x < c && box.x + box.w > a && box.y < d && box.y + box.h > b).map(([id]) => id));
      }
    } else if (event.type !== 'pointercancel') return this.#wired(drag, event);
    desk.paint();
  };
  /** The card a line would be joined to if let go here: the one under the pointer, else the closest within reach. */
  #nearest({ at: [x, y], takes, from }: Drawing & { takes: Set<string> }) {
    const { surface } = this.desk; let near: string | undefined, best = REACH / surface.view.k;
    for (const [id, box] of surface.boxes()) {
      const away = Math.hypot(x - hold(x, box.x, box.x + box.w), y - hold(y, box.y, box.y + box.h));
      if (!takes.has(id)) { if (!away && id !== from) return; } else if (away <= best) { near = id; best = away; }
    }
    return near;
  }
  /** While a line is in the hand: what it can be joined to leans towards it, what it cannot steps back. */
  #leaning(card: Card, drag: Drag | null) {
    const took = this.#took === card.id;
    if (this.desk.menu?.from) return { away: this.desk.menu.from.id !== card.id, lit: '' };
    if (drag?.kind !== 'wire' || !drag.moved) return { took, lit: took ? this.#lit(this.#from) : '' };
    if (!drag.takes.has(card.id)) return { away: card.id !== drag.from, lit: '' };
    const { surface } = this.desk, { k } = surface.view, box = surface.boxOf(card), [x, y] = drag.at, dx = x - box.x - box.w / 2, dy = y - box.y - box.h / 2, near = drag.near === card.id;
    const share = Math.max(0, 1 - Math.hypot(x - hold(x, box.x, box.x + box.w), y - hold(y, box.y, box.y + box.h)) * k / PULL) * LEAN / k / (Math.hypot(dx, dy) || 1);
    return { near, lit: (share && !motionReduced() ? `;translate:${(dx * share).toFixed(1)}px ${(dy * share).toFixed(1)}px` : '') + (near ? this.#lit(drag.side === 'out' ? drag.from : card.id) : '') };
  }
  #lit(id: string) { const card = this.desk.view.card(id); return card ? `;--lit:${this.desk.strands.of(this.desk, card).lit}` : ''; }
  /** A press on a card's + asks what to add next to it; a line let go on empty ground asks what to put there. */
  #wired(drag: Drawing & { moved: boolean }, event: PointerEvent) {
    const { desk } = this, [x, y] = this.#at(event), out = drag.side === 'out', from: From = { id: drag.from, side: drag.side };
    if (!drag.moved) return desk.openMenu([x, y], null, from);
    const other = drag.near || (this.renderRoot as ShadowRoot).elementsFromPoint(event.clientX, event.clientY).find(isCard)?.card.id;
    if (!other) return desk.openMenu([x, y], [drag.at[0] - (out ? 0 : WIDTH.image), drag.at[1] - 120], from);
    if (other === drag.from) return desk.paint();
    const [source, target] = out ? [drag.from, other] : [other, drag.from];
    if (drag.near) { this.#from = source; this.#took = target; setTimeout(() => { if (this.#took === target) { this.#took = ''; this.requestUpdate(); } }, 1100); }
    desk.wireUp([source], target);
  }
  #twice(event: MouseEvent) {
    const { desk } = this, { find, card, wire, group } = this.#under(event);
    if (!desk.board || find(`button, ${FIELDS}`)) return;
    if (card instanceof DirectCard) return;
    if (card && find('[data-name]')) return card.rename();
    if (group && find('[data-group-name]')) return this.renderRoot.querySelector<CanvasGroups>('awiw-canvas-groups')!.rename(group);
    if (card && find('.frame') && ['image', 'video'].includes(card.card.kind) && desk.view.result(card.card)?.status === 'done' && desk.media(card.card)) { desk.large = card.card.id; return desk.paint(); }
    if (!card && !wire) desk.openMenu(this.#at(event), this.#toCanvas(event));
  }
  #wheel = (event: WheelEvent) => {
    if (this.#under(event).find('textarea')) return;
    event.preventDefault(); this.desk.surface.zoomAt(Math.exp(-event.deltaY * .0015), this.#at(event));
  };
  /** Keys that belong to the board. (What is open over it takes its own first.) */
  #keys = (event: KeyboardEvent) => {
    const { desk } = this, at = event.composedPath()[0], key = event.key.toLowerCase(), mod = event.ctrlKey || event.metaKey, does = (act: () => void) => { event.preventDefault(); act(); };
    if (!desk.board || event.defaultPrevented || !(event.composedPath().includes(this) || at === document.body)) return;
    const playing = this.renderRoot.querySelector<ShortPlay>('awiw-canvas-short-play'), plan = this.renderRoot.querySelector<CanvasShort | CanvasMv>('awiw-canvas-short, awiw-canvas-mv');
    if (playing) return playing.key(event);
    if (desk.planning && !plan && !desk.opened) return;
    if (plan) return at instanceof Element && at.matches(FIELDS) ? undefined : plan.key(event);
    if (desk.film && desk.board.nodes.length) { if (!(at instanceof Element && at.matches(FIELDS))) this.renderRoot.querySelector<DirectorFilm>('awiw-director-film')?.key(event); return; }
    const opened = this.renderRoot.querySelector<OpenCard>('awiw-canvas-open-card');
    if (opened) return opened.key(event);
    const large = this.renderRoot.querySelector<CanvasViewer>('awiw-canvas-viewer'), look = this.renderRoot.querySelector<CanvasLook>('awiw-canvas-look'), strip = this.renderRoot.querySelector<CanvasFrameStrip>('awiw-canvas-frame-strip') || this.renderRoot.querySelector<CanvasTrimPanel>('awiw-canvas-trim-panel');
    if (large || look) return (large || look)!.key(event);
    if (strip && !(at instanceof Element && at.matches(`textarea, select, input:not([type=range])`)) && strip.key(event)) return;
    if (at instanceof Element && at.matches(FIELDS)) { if (event.key === 'Escape') deepFocus()?.blur(); return; }
    const button = at instanceof Element && at.matches('button, a, summary, video');
    if (event.key === 'Escape') { if (desk.stage) { desk.stage = ''; desk.paint(); } else desk.clear(); }
    // The space bar plays and pauses the song, wherever the board is looking.
    else if (key === ' ' && !mod && !button && desk.songs.active) does(() => void desk.songs.toggle(desk.songs.active!));
    else if (event.key === 'Delete' || event.key === 'Backspace') does(() => desk.remove());
    else if (mod && key === 'z') does(() => desk.undo());
    else if (mod && key === 'd') does(() => desk.duplicate());
    else if (mod && key === 'g') does(() => desk.group());
    else if (mod && key === 'a') does(() => desk.pick(desk.standing.map(card => card.id)));
  };

  // --- the companion -------------------------------------------------------
  /** A card the person confirmed in Reminique, put down here: nothing is connected, made or replaced. Its id, or nothing. */
  async takeCard(boardId: string, given: { kind: Kind; text?: string; assetId?: string; title?: string }, mode?: string) {
    const { desk } = this, { boards, surface } = desk, { kind, text = '', assetId = '', title = '' } = given;
    const free = () => boards.open && desk.board?.id === boardId && !desk.dragging && !boards.asks.running.length && !desk.board.state?.active && !desk.board.state?.queued?.length && !boards.outdated;
    const sound = kind === 'audio' && { mode: mode === 'voice' ? 'voice' : 'music' }, media = ['audio', 'image', 'video'].includes(kind) && /^[\w-]+$/.test(assetId);
    if (!free() || !(kind === 'text' ? text.trim() && text.length <= 300 : media)) return;
    await boards.flush();
    if (!free() || boards.unsettled || boards.saveError) return;
    const there = desk.board!.nodes.find(card => card.kind === kind && (kind === 'text' ? card.text === text : card.assetId === assetId));
    desk.film = false;
    if (there) { desk.show(there.id); return; }
    const props: Partial<Card> = kind === 'text' ? { text } : { assetId, title: title.slice(0, 80), ...sound }, card = desk.add(kind, surface.freeSpot(...surface.centre(), WIDTH[kind], kind === 'text' ? 240 : 380), { props });
    if (!card) return;
    await boards.flush();
    if (desk.board?.id === boardId && desk.show(card.id)) return card.id;
  }

  #marquee() {
    const drag = this.#drag;
    if (drag?.kind !== 'marquee' || !drag.moved) return '';
    const { from: [a, b], to: [c, d] } = drag;
    return html`<div class="marquee" style="left:${Math.min(a, c)}px;top:${Math.min(b, d)}px;width:${Math.abs(c - a)}px;height:${Math.abs(d - b)}px"></div>`;
  }
  #board() {
    const { desk } = this, { view, surface } = desk, asked = new Set(desk.boards.asks.running.flatMap(item => item.cardIds)), now = view.currentStep()?.group, targets = new Set(now ? view.stageTargets(now) : []), unused = view.unused(), drag = this.#drag;
    this.#shown = threadsOf(desk);
    return html`<div class="layer" style="transform:translate(${surface.view.x}px, ${surface.view.y}px) scale(${surface.view.k});--unzoom:${surface.unzoom}">
      <awiw-canvas-groups .desk=${desk}></awiw-canvas-groups>
      <canvas class="threads"></canvas><svg class="wires" aria-hidden="true">${wireLines(desk, this.#shown)}</svg>
      ${repeat(desk.standing, card => card.id, card => { const { near, away, took, lit } = this.#leaning(card, drag); return desk.board!.direct ? html`<awiw-canvas-direct-card data-id=${card.id} style="left:${card.x}px;top:${card.y}px;width:${card.w}px${lit}" ?near=${near} ?away=${away} .desk=${desk} .card=${card} .picked=${desk.picked.has(card.id)} .small=${surface.small(card)}></awiw-canvas-direct-card>` : html`<awiw-canvas-card data-id=${card.id} style="left:${card.x}px;top:${card.y}px;width:${card.w}px${lit}" ?near=${near} ?away=${away} ?took=${took} .desk=${desk} .card=${card} .picked=${desk.picked.has(card.id)} .small=${surface.small(card)}
        ?narrow=${card.w < 300} ?busy=${view.working(card) && !['image', 'video'].includes(card.kind) || asked.has(card.id)} ?target=${targets.has(card.id)} ?unused=${unused.has(card.id)}></awiw-canvas-card>`; })}
      <canvas class="threads"></canvas></div>`;
  }
  render() {
    const { desk } = this, { board, surface } = desk, { x, y, k } = surface.view, still = !desk.dragging, song = desk.songs.active, opened = board?.direct && desk.opened, planning = desk.planning && !(board?.short?.laid && desk.opened), short = board?.short, mv = isSong(short) || !short && (desk.talk.starting && desk.talk.startingPreset === 'mv' || desk.boards.asks.running.some(item => item.preset === 'mv'));
    if (!board) return html`<div class="viewport"></div><awiw-canvas-top-bar .desk=${desk}></awiw-canvas-top-bar>`;
    return html`<div class="viewport ${this.#drag?.kind === 'pan' && this.#drag.moved ? 'panning' : ''} ${opened && !this.peeking ? 'behind' : ''} ${desk.menu && !desk.menu.from ? 'adding' : ''} ${desk.laying ? 'laying' : ''}" tabindex="0" style="background-size:${24 * k}px ${24 * k}px;background-position:${x}px ${y}px"
        @wheel=${this.#wheel} @pointerdown=${this.#down} @dblclick=${this.#twice} @dragover=${this.#over} @drop=${this.#drop}>${this.#board()}${this.#marquee()}</div>
      ${opened ? html`<awiw-canvas-open-card tabindex="-1" .desk=${desk} @peek=${(event: CustomEvent<boolean>) => { this.peeking = event.detail; }}></awiw-canvas-open-card>` : html`<awiw-canvas-top-bar .desk=${desk}></awiw-canvas-top-bar>`}${board.direct ? '' : html`<awiw-canvas-stages .desk=${desk}></awiw-canvas-stages>`}
      ${song && !planning ? html`<awiw-canvas-transport .desk=${desk}></awiw-canvas-transport>` : ''}
      ${desk.picked.size && still && !opened && !planning ? html`<awiw-canvas-tools .desk=${desk}></awiw-canvas-tools>` : ''}
      ${desk.boards.outdated ? html`<div class="stale"><span>${tr('staleBuild')}</span><button type="button" class="btn lead" @click=${() => location.reload()}>${tr('staleReload')}</button></div>` : ''}
      ${board.direct ? '' : html`<awiw-canvas-making-box .desk=${desk}></awiw-canvas-making-box>`}${opened || planning || short || desk.menu && !desk.menu.from ? '' : html`<awiw-canvas-pulse .desk=${desk}></awiw-canvas-pulse>`}
      <awiw-canvas-talk-box .desk=${desk}></awiw-canvas-talk-box><awiw-canvas-add-menu .desk=${desk}></awiw-canvas-add-menu>
      ${planning ? keyed(board.id, mv ? short?.song ? html`<awiw-canvas-mv .desk=${desk}></awiw-canvas-mv>` : html`<awiw-canvas-mv-songs .desk=${desk} @dragover=${this.#over} @drop=${this.#dropSong}></awiw-canvas-mv-songs>` : short?.cuts.length ? html`<awiw-canvas-short .desk=${desk}></awiw-canvas-short>` : html`<awiw-canvas-stories .desk=${desk}></awiw-canvas-stories>`) : ''}${short && !opened ? html`<awiw-canvas-short-choose .desk=${desk}></awiw-canvas-short-choose>` : ''}${planning || short && !opened ? html`<awiw-canvas-short-bar .desk=${desk}></awiw-canvas-short-bar>` : ''}${desk.playing ? html`<awiw-canvas-short-play .desk=${desk}></awiw-canvas-short-play>` : ''}
      ${board.nodes.length || planning || short || desk.menu || desk.talk.box || desk.picking ? '' : html`<awiw-canvas-start .desk=${desk}></awiw-canvas-start>`}
      ${board.direct ? '' : desk.trimming ? html`<awiw-canvas-trim-panel .desk=${desk}></awiw-canvas-trim-panel>` : html`<awiw-canvas-timeline .desk=${desk}></awiw-canvas-timeline>`}
      ${desk.strip && still && !board.direct ? html`<awiw-canvas-frame-strip .desk=${desk}></awiw-canvas-frame-strip>` : ''}
      ${desk.picking?.what === 'character' ? html`<awiw-canvas-people .desk=${desk}></awiw-canvas-people>` : ''}
      ${desk.look ? html`<awiw-canvas-look .desk=${desk}></awiw-canvas-look>` : ''}${desk.large ? html`<awiw-canvas-viewer .desk=${desk}></awiw-canvas-viewer>` : ''}
      ${desk.film && board.nodes.length ? keyed(board.id, html`<awiw-director-film .desk=${desk}></awiw-director-film>`) : ''}
      <awiw-canvas-peek .desk=${desk}></awiw-canvas-peek>
      <input type="file" hidden multiple accept=${FILES} @change=${this.#filesChosen} @cancel=${this.#filesChosen}>`;
  }
}
customElements.define('awiw-director-canvas', DirectorCanvas);

/** Film and Canvas are two views of one board; the shell mounts it once and says which is shown. */
export function createDirectorCanvas(options: DeskOptions) {
  let canvas: DirectorCanvas | null = null, events: AbortController | null = null, shown = '';
  /** A switch made inside the page moves the address, and with it the menu. */
  const followView = (desk: Desk) => {
    const view = desk.film ? 'film' : 'canvas', [page, query] = location.hash.split('?');
    if (shown === view && page === '#director/' + view) return;
    shown = view;
    if (!page || /^#director\/(film|canvas)$/.test(page)) location.hash = `#director/${view}${query ? '?' + query : ''}`;
  };
  function mount(host: HTMLElement) {
    const desk = new Desk(options), page = canvas = new DirectorCanvas(desk), { signal } = events = new AbortController();
    shown = host.dataset.view === 'canvas' ? 'canvas' : 'film'; desk.film = shown === 'film';
    host.addEventListener('awiw:reminique-card', event => {
      const { detail } = event as CustomEvent;
      if (event.target === host && detail?.card && detail.board === desk.board?.id) detail.saved = page.takeCard(detail.board, detail.card, detail.mode);
    }, { signal });
    host.addEventListener('awiw:reminique-focus', event => {
      const { detail } = event as CustomEvent;
      if (event.target === host && detail?.focus && desk.board && detail.board === desk.board.id && desk.show(detail.focus.node, detail.focus.to)) detail.shown = true;
    }, { signal });
    desk.follow(() => {
      if (canvas !== page) return;
      if (desk.board) { host.dataset.reminiqueBoard = desk.board.id; followView(desk); } else delete host.dataset.reminiqueBoard;
    });
    signal.addEventListener('abort', () => { delete host.dataset.reminiqueBoard; desk.stop(); page.remove(); });
    host.replaceChildren(page);
    void desk.start(new URLSearchParams(location.hash.split('?')[1]));
  }
  function unmount() { const ending = events; canvas = events = null; ending?.abort(); }
  /** Shows the other view in place; false when there is nothing to switch. */
  function view(leaf: string) {
    if (!canvas) return false;
    shown = leaf === 'canvas' ? 'canvas' : 'film'; canvas.desk.film = shown === 'film'; canvas.desk.paint();
    return true;
  }
  return { mount, unmount, view };
}
