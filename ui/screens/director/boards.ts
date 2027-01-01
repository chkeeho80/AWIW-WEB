// The canvases beside each other: what comes into sight on stepping back from one. Each is a small picture of itself, drawn on one
// sheet; its name and what can be done with it stand under it. Going into one flies to it, until it is the canvas itself.
import { keepChoice } from '../../../shared/app-choices.js';
import { css, html } from 'lit';
import type { PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { FarBoard } from '../../data/director-types.ts';
import { getLocale } from '../../../shared/i18n.js';
import { base, deepFocus, motionReduced } from '../../parts/base.ts';
import { Far, mix, smooth } from './far-board.ts';
import { rowsOf } from './far-rows.ts';
import { pointOn } from './hand.ts';
import { DeskPart, deskStyles } from './part.ts';
import { penOn, sharpness } from './pen.ts';
import { hold, pointsApart, viewOf } from './surface.ts';
import type { Point, View } from './surface.ts';
import { tr } from './words.ts';

const SORT_KEY = 'awiw.canvas.boardSort', DAY = 864e5, AGAIN = 4000, FADE = 140, FLIGHT = 380;
/** What it looks at: the middle of the screen in the overview's own places, and how near (1: before all of them). */
type Eye = { x: number; y: number; z: number };
type Flight = { from: Eye; to: () => Eye; at: number; ms: number; done: () => void };
type Told = { text: string; undo?: () => Promise<unknown> };
const keyOf = (row: FarBoard) => row.key || row.id;
const toward = (now: number, to: number, dt: number, speed: number) => now + (to - now) * (1 - Math.exp(-dt * speed));

export class CanvasBoards extends DeskPart {
  static properties = { find: { state: true }, sort: { state: true }, bin: { state: true }, over: { state: true }, naming: { state: true }, sure: { state: true }, told: { state: true }, leaving: { state: true } };
  declare find: string;
  declare sort: string;
  /** Those in the trash are looked at. */
  declare bin: boolean;
  /** The one pointed at, the one being given a name, and the thing that is done on a second press (with what it says). */
  declare over: string;
  declare naming: string;
  declare sure: { key: string; text: string } | null;
  declare told: Told | null;
  declare leaving: boolean;
  static styles = [base, deskStyles, css`
    :host { --f: max(.72px, var(--short)); position: absolute; z-index: var(--layer-canvas-window); inset: 0; overflow: hidden; background: var(--canvas-ground); user-select: none; transition: opacity ${FADE}ms; }
    @container style(--motion:full) { :host { animation: come .18s both; } }
    :host([leaving]) { opacity: 0; pointer-events: none; }
    canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; outline: none; }
    canvas.on { cursor: pointer; }
    button { padding: 0; border: 0; background: none; cursor: pointer; }
    header { position: absolute; z-index: var(--layer-canvas-2); inset: 0 0 auto; display: flex; align-items: center; gap: calc(var(--f) * 14); height: calc(var(--f) * 84); padding: 0 calc(var(--f) * 56) 0 calc(var(--f) * 48); font-size: var(--font-size-far-tool); transition: opacity .2s; }
    @container style(--motion:full) { header { animation: line .25s var(--ease-board) both; } }
    /* Clear of the floating menu, where the menu floats. */
    @media (min-width: 721px) and (min-height: 860px) { header { padding-left: max(88px, calc(var(--f) * 104)); } }
    header.off { opacity: 0; pointer-events: none; }
    h2 { margin: 0; font-size: var(--font-size-far-title); font-weight: var(--weight-bold); letter-spacing: -.02em; white-space: nowrap; }
    h2 span { margin-left: calc(var(--f) * 8); color: var(--canvas-soft); font-weight: var(--weight-medium); }
    .grow { flex: 1; }
    .t, .find { height: calc(var(--f) * 42); padding: 0 calc(var(--f) * 18); border-radius: var(--radius-pill); }
    .t { color: color-mix(in srgb, var(--canvas-ink) 82%, transparent); font-weight: var(--weight-bold); white-space: nowrap; transition: background .2s, color .2s; }
    .t:hover { background: var(--canvas-field); color: var(--canvas-ink); }
    .t.main { background: var(--canvas-accent); color: var(--canvas-on-accent); } .t.main:hover { background: color-mix(in srgb, var(--canvas-accent) 88%, var(--canvas-white)); }
    .find { width: calc(var(--f) * 300); min-width: 0; margin-left: calc(var(--f) * 18); border: 0; outline: none; background: var(--canvas-field); transition: background .2s; } .find:focus { background: var(--canvas-field-lit); } .find::placeholder { color: var(--canvas-soft); }
    .sort { display: flex; } .sort button { height: calc(var(--f) * 42); padding: 0 calc(var(--f) * 10); color: var(--canvas-soft); white-space: nowrap; transition: color .2s; } .sort button[aria-pressed=true], .sort button:hover { color: var(--canvas-ink); }
    .lab { position: absolute; left: 0; top: 0; opacity: 0; white-space: nowrap; will-change: transform; }
    .name { display: block; max-width: 100%; overflow: hidden; font-size: var(--font-size-far-name); font-weight: var(--weight-bold); letter-spacing: -.01em; line-height: 1.4; text-align: left; text-overflow: ellipsis; }
    input.name { width: 100%; min-width: calc(var(--f) * 230); margin: 0 calc(var(--f) * -10); padding: 0 calc(var(--f) * 10); border: 0; border-radius: var(--radius-8); outline: none; background: var(--canvas-field-lit); user-select: text; }
    .what, .acts { display: flex; align-items: center; height: calc(var(--f) * 30); color: var(--canvas-soft); font-size: var(--font-size-far-small); }
    .what.here { color: var(--canvas-accent); } .what.making { color: var(--color-accent); }
    .acts { gap: calc(var(--f) * 16); }
    @container style(--motion:full) { .acts { animation: fade .2s both; } }
    .acts button { height: 100%; color: color-mix(in srgb, var(--canvas-ink) 82%, transparent); font-weight: var(--weight-bold); transition: color .15s; } .acts button:hover { color: var(--canvas-accent); } .acts .away:hover, .acts .sure, .acts .sure:hover { color: var(--canvas-bad); }
    .bare { position: absolute; left: 0; right: calc(var(--f) * 56); top: 0; display: flex; flex-wrap: wrap; align-items: center; gap: calc(var(--f) * 8) calc(var(--f) * 20); color: var(--canvas-soft); font-size: var(--font-size-far-bare); }
    .bare button { color: color-mix(in srgb, var(--canvas-ink) 82%, transparent); font-weight: var(--weight-bold); } .bare button:not(.t):hover { color: var(--canvas-accent); }
    .none { position: absolute; inset: 0; display: grid; place-items: center; color: var(--canvas-soft); font-size: var(--font-size-far-none); pointer-events: none; }
    @container style(--motion:full) { .none { animation: fade .3s both; } }
    .told { position: absolute; z-index: var(--layer-canvas-3); left: 50%; bottom: calc(var(--f) * 40); display: flex; gap: calc(var(--f) * 18); max-width: 90%; padding: calc(var(--f) * 14) calc(var(--f) * 24); border-radius: var(--radius-pill); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-panel); font-size: var(--font-size-far-bare); transform: translateX(-50%); }
    @container style(--motion:full) { .told { animation: told .4s var(--ease-board) both; } }
    .told button { flex: none; color: var(--canvas-accent); font-weight: var(--weight-bold); }
    @keyframes come { from { opacity: 0; } }
    @keyframes fade { from { opacity: 0; } }
    @keyframes line { from { opacity: 0; transform: scale(1.03); } }
    @keyframes told { from { opacity: 0; transform: translate(-50%, 100%); } }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  readonly #all = new Map<string, Far>();
  #seenFar: unknown;
  #rows: Far[] = [];
  #here = '';
  #eye: Eye = { x: 0, y: 0, z: 1 };
  #flight: Flight | null = null;
  #scroll = 0; #most = 0;
  /** How much light runs on the lines: none while it flies, so that nothing else moves then. */
  #light = 0;
  #frame = 0; #last = 0; #time = 0; #width = 0;
  #unused = new Map<string, { at: string; count: number }>();
  #counting?: ReturnType<typeof setTimeout>;
  #telling?: ReturnType<typeof setTimeout>;
  #again?: ReturnType<typeof setInterval>;
  #pointer: Point | null = null;
  constructor() {
    super(); this.find = this.over = this.naming = ''; this.bin = this.leaving = false; this.sure = null; this.told = null;
    try { this.sort = localStorage.getItem(SORT_KEY) || 'edited'; } catch { this.sort = 'edited'; }
  }
  protected boardMoved() { if (this.#width !== this.desk.surface.width) this.#place(true); }
  connectedCallback() {
    super.connectedCallback();
    const { desk } = this; this.#here = desk.board?.id || ''; desk.pictures.heard = () => this.#look(); deepFocus()?.blur();
    this.addEventListener('pointermove', this.#move); this.addEventListener('pointerleave', this.#gone); this.addEventListener('wheel', this.#wheel, { passive: false });
    this.#again = setInterval(() => { if (desk.boards.far?.items.some(row => row.making)) void desk.boards.readFar().catch(() => {}); }, AGAIN);
  }
  disconnectedCallback() {
    super.disconnectedCallback(); cancelAnimationFrame(this.#frame); clearInterval(this.#again); clearTimeout(this.#counting); clearTimeout(this.#telling);
    this.desk.pictures.heard = undefined; for (const far of this.#all.values()) far.quiet();
    this.removeEventListener('pointermove', this.#move); this.removeEventListener('pointerleave', this.#gone); this.removeEventListener('wheel', this.#wheel);
  }

  // --- which ones, and where -----------------------------------------------
  get #u() { const { width, height } = this.desk.surface; return hold(Math.min(width / 1920, height / 1080), .72, 2.2); }
  get #bare() { return this.bin ? [] : (this.desk.boards.far?.items || []).filter(row => !row.sketch.cards.length); }
  /** Reads the list again into what is drawn; one put away fades from where it stood. */
  #take() {
    const { far } = this.desk.boards; if (!far || this.#seenFar === far) return; this.#seenFar = far;
    const rows = [...far.items, ...far.trash].filter(row => row.sketch.cards.length), now = new Set(rows.map(keyOf));
    for (const row of rows) { const kept = this.#all.get(keyOf(row)); if (kept) kept.read(row); else this.#all.set(keyOf(row), new Far(row)); }
    for (const [key, one] of this.#all) if (!now.has(key)) { one.quiet(); this.#all.delete(key); }
    // The cards of the open canvas are as tall as they were measured there.
    const { surface } = this.desk, open = this.#all.get(this.desk.board?.id || ''); if (open) for (const card of open.cards) card.w = surface.boxes([card.card.id]).get(card.card.id)?.w || card.w;
  }
  #sorted() {
    const { far } = this.desk.boards, find = this.find.trim().toLowerCase(), when = (row: FarBoard) => String((this.bin ? row.removedAt : this.sort === 'made' ? row.createdAt : row.updatedAt) || row.updatedAt || '');
    return ((this.bin ? far?.trash : far?.items) || []).filter(row => row.sketch.cards.length && (!find || row.name.toLowerCase().includes(find))).sort((a, b) => when(b).localeCompare(when(a))).map(row => this.#all.get(keyOf(row))!);
  }
  /** Gives every canvas its place; `at once`: they stand there already. */
  #place(atOnce = false) {
    const { width, height } = this.desk.surface, u = this.#u, head = this.renderRoot.querySelector('header'); if (!width || !head) return; this.#width = width;
    const left = parseFloat(getComputedStyle(head).paddingLeft) + 26 * u, { slots, end } = rowsOf(this.#rows, { left, right: width - 90 * u, u }), standing = new Set(this.#rows);
    for (const one of this.#all.values()) if (!standing.has(one)) one.slot = null;
    this.#rows.forEach((one, at) => { const fresh = !one.slot && one.shown < .02; one.slot = slots[at]; if (atOnce || fresh) one.settle(slots[at]); });
    for (const [key, label] of this.#labels) label.style.minWidth = label.style.maxWidth = (this.#all.get(key)?.slot?.w || 0) + 'px';
    const bare = this.renderRoot.querySelector<HTMLElement>('.bare'); if (bare) { bare.style.left = left + 'px'; bare.style.top = end + 'px'; }
    this.#most = Math.max(0, end + (bare?.offsetHeight || 0) + 60 * u - height); this.#scroll = hold(this.#scroll, 0, this.#most); this.#look();
  }

  // --- stepping back and going in ------------------------------------------
  #before = (): Eye => { const { width, height } = this.desk.surface; return { x: width / 2, y: height / 2 + this.#scroll, z: 1 }; };
  /** The eye that sees one as the canvas itself is seen in a view. */
  #as(one: Far, { x, y, k }: View): Eye { const { width, height } = this.desk.surface, z = k / one.scale; return { x: one.x - (x + one.bx * k - width / 2) / z, y: one.y - (y + one.by * k - height / 2) / z, z }; }
  #fly(to: () => Eye, ms: number) { return new Promise<void>(done => { if (motionReduced()) { this.#eye = to(); this.#look(); return done(); } this.#flight = { from: { ...this.#eye }, to, at: performance.now(), ms, done }; this.#look(); }); }
  #stepBack() {
    const { desk } = this, one = this.#all.get(this.#here), { surface } = desk;
    this.#place(true); for (const far of this.#all.values()) far.shown = far.slot ? 1 : 0;
    if (one?.slot) {
      const { y, h } = one.slot, live = { ...surface.view }; if (surface.far) desk.fit();
      if (!motionReduced()) this.#eye = this.#as(one, live);
      this.#scroll = hold(y + h - surface.height + 160 * this.#u, 0, this.#most);
    } else this.#eye = this.#before();
    void this.#fly(this.#before, FLIGHT);
  }
  async #goIn(id: string) {
    const { desk } = this, { surface } = desk, one = this.#all.get(id), same = id === desk.board?.id; if (this.leaving || this.#flight && this.#going) return;
    this.#going = true; this.over = ''; this.naming = ''; this.told = null; one?.quiet();
    try {
      const view = () => same ? surface.view : viewOf(one!.cards, surface);
      const flight = one?.slot ? this.#fly(() => this.#as(one, view()), FLIGHT) : Promise.resolve();
      if (same) await flight; else await desk.boards.openBoard(id, false, flight);
      this.#here = id;
      // The canvas itself stands under this one now: it is seen just as it is there, and this one goes.
      for (let waited = 0; desk.toFit && waited < 40; waited += 1) await new Promise(go => requestAnimationFrame(go));
      desk.arriving = true; desk.paint(); this.leaving = true; this.toggleAttribute('leaving', true);
      if (one?.slot) void this.#fly(() => this.#as(one, surface.view), 120);
      setTimeout(() => { if (this.isConnected) desk.closeBoards(); }, motionReduced() ? 0 : FADE);
    } catch (error) { this.#going = false; desk.report(error); void this.#fly(this.#before, FLIGHT); }
  }
  #going = false;
  #back() { if (this.desk.board) void this.#goIn(this.desk.board.id); }

  // --- drawing -------------------------------------------------------------
  #look() { this.#frame ||= requestAnimationFrame(this.#step); }
  #step = (now: number) => {
    this.#frame = 0; if (!this.isConnected) return;
    const still = motionReduced(), dt = still ? 9 : Math.min(.05, (now - this.#last) / 1000 || .016); this.#last = now; if (!still) this.#time += dt;
    const flight = this.#flight, eye = this.#eye;
    if (flight) {
      const t = hold((now - flight.at) / flight.ms, 0, 1), e = 1 - (1 - t) ** 3, { from } = flight, to = flight.to();
      eye.z = from.z * (to.z / from.z) ** e;
      // The middle moves as fast as the nearness lets it, so that what is flown to stays in sight.
      const share = Math.abs(1 / from.z - 1 / to.z) < 1e-6 ? e : (1 / from.z - 1 / eye.z) / (1 / from.z - 1 / to.z); eye.x = mix(from.x, to.x, share); eye.y = mix(from.y, to.y, share);
      if (t === 1) { this.#flight = null; flight.done(); this.#rest(); }
    } else if (!this.#going) { const to = this.#before(); eye.x = to.x; eye.z = 1; eye.y = toward(eye.y, to.y, dt, 14); }
    this.#light = flight || this.#going ? 0 : toward(this.#light, 1, dt, 3); this.#draw(dt);
    if (!still || this.#flight) this.#look();
  };
  #draw(dt: number) {
    const { surface, pictures } = this.desk, { width, height } = surface, pen = penOn(this.renderRoot.querySelector('canvas'), surface); if (!pen) return;
    const u = this.#u, eye = this.#eye, near = smooth(1.15, 2.6, eye.z), dots = sharpness(), style = getComputedStyle(this), making = style.getPropertyValue('--color-accent').trim(), here = this.#all.get(this.#here);
    // The ground's points come into sight with the canvas being gone into.
    if (here && near > .01) this.#points(pen, here, near, style.getPropertyValue('--canvas-dot'));
    for (const [key, one] of this.#all) {
      const { slot } = one, lit = this.over === key && !this.#flight && !this.#going, label = this.#labels.get(key);
      if (slot && !this.#going) { one.x = toward(one.x, slot.x, dt, 9); one.y = toward(one.y, slot.y, dt, 9); one.scale = toward(one.scale, slot.scale, dt, 9); }
      one.shown = toward(one.shown, slot ? 1 : 0, dt, slot ? 7 : 11); one.lit = toward(one.lit, lit ? 1 : 0, dt, lit ? 8 : 12); one.clear = toward(one.clear, this.over && !lit ? .32 : 1, dt, 8);
      if (lit && !one.since) { one.since = this.#time; if (!this.bin && !motionReduced()) one.play(); } else if (!lit && one.since) { one.since = 0; one.quiet(); }
      const k = one.scale * eye.z, x = (one.x - eye.x) * eye.z + width / 2, y = (one.y - eye.y) * eye.z + height / 2, under = y + one.bh * k + 16 * u, clear = one.shown * one.clear * (one === here ? 1 : 1 - near);
      if (clear > .01 && x < width && y < height && x + Math.max(one.bw * k, (slot?.w || 0)) > 0 && y + one.bh * k > 0) one.draw(pen, pictures, { x, y, k, clear, u, dots, time: this.#time, light: this.#light, making }, one.larger(eye.z));
      if (!label) continue;
      const seen = clear * (1 - smooth(1, 1.7, eye.z)) * smooth(56 * u, 100 * u, under); label.style.opacity = seen.toFixed(3); label.style.visibility = seen > .02 && under < height ? '' : 'hidden';
      label.style.transform = `translate(${lit ? Math.min(x, width - 20 * u - label.offsetWidth) : x}px, ${under}px)`;
    }
    // What is scrolled up goes out of sight before it reaches the line at the top.
    if (this.#scroll && eye.z < 1.8) { const ground = style.getPropertyValue('--canvas-ground').trim(), veil = pen.createLinearGradient(0, 60 * u, 0, 120 * u); veil.addColorStop(0, ground); veil.addColorStop(1, ground + '00'); pen.globalAlpha = (1 - smooth(1, 1.8, eye.z)) * smooth(0, 40 * u, this.#scroll); pen.fillStyle = veil; pen.fillRect(0, 0, width, 120 * u); pen.globalAlpha = 1; }
    const bare = this.renderRoot.querySelector<HTMLElement>('.bare'); if (bare) { bare.style.transform = `translateY(${height / 2 - eye.y}px)`; bare.style.opacity = String((1 - smooth(1, 1.6, eye.z)) * (this.over ? .3 : 1)); }
  }
  #points(pen: CanvasRenderingContext2D, here: Far, near: number, colour: string) {
    const { width, height } = this.desk.surface, { x, y, z } = this.#eye, k = here.scale * z, gap = pointsApart(k);
    const ox = ((here.x - x) * z + width / 2 - here.bx * k) % gap, oy = ((here.y - y) * z + height / 2 - here.by * k) % gap; pen.globalAlpha = near; pen.fillStyle = colour;
    for (let px = ox - gap; px < width + gap; px += gap) for (let py = oy - gap; py < height + gap; py += gap) pen.fillRect(px + gap / 2 - 1.2, py + gap / 2 - 1.2, 2.4, 2.4);
    pen.globalAlpha = 1;
  }

  // --- the hands -----------------------------------------------------------
  #hit([x, y]: Point) {
    const u = this.#u, { width, height } = this.desk.surface, px = x - width / 2 + this.#eye.x, py = y - height / 2 + this.#eye.y, edge = 30 * u;
    return this.#rows.find(one => { const slot = one.slot!, wide = Math.max(slot.w, this.#labels.get(keyOf(one.row))?.offsetWidth || 0); return px > slot.x - edge && px < slot.x + wide + edge && py > slot.y - edge && py < slot.y + slot.h + 66 * u; });
  }
  #point(key: string) { if (this.naming || this.over === key) return; this.over = key; if (this.sure && this.sure.key !== key) this.sure = null; clearTimeout(this.#counting); if (key && !this.bin) this.#counting = setTimeout(() => void this.#count(key), 260); }
  #move = (event: PointerEvent) => {
    this.#pointer = pointOn(this, event); if (this.#flight || this.#going) return;
    const path = event.composedPath(), on = path[0], label = path.find((row): row is HTMLElement => row instanceof HTMLElement && row.matches('.lab'));
    if (label) this.#point(label.dataset.key!); else { const one = on instanceof HTMLCanvasElement ? this.#hit(this.#pointer) : undefined; this.#point(one ? keyOf(one.row) : ''); }
  };
  #gone = () => { this.#pointer = null; this.#point(''); };
  #wheel = (event: WheelEvent) => {
    event.preventDefault(); if (this.#flight || this.#going) return;
    this.#scroll = hold(this.#scroll + event.deltaY, 0, this.#most); this.#look();
    clearTimeout(this.#settling); this.#settling = setTimeout(() => this.#rest(), 260);
  };
  #settling?: ReturnType<typeof setTimeout>;
  /** What came to stand under a pointer that did not move itself. */
  #rest() { if (!this.#pointer || this.#flight || this.#going || !this.isConnected) return; const one = this.#hit(this.#pointer); this.#point(one ? keyOf(one.row) : ''); }
  #press = (event: PointerEvent) => { if (this.#flight || this.#going || this.naming) return; const one = this.#hit(pointOn(this, event)); if (one && !this.bin) void this.#goIn(one.row.id); };
  /** Keys, handed on by the canvas. (A name being written takes its own first.) */
  key(event: KeyboardEvent) {
    const field = this.renderRoot.querySelector<HTMLInputElement>('.find')!;
    if (event.key === 'Escape') { event.preventDefault(); if (this.bin || this.find) { this.bin = false; this.find = ''; this.#scroll = 0; } else this.#back(); return; }
    if (event.key === 'Enter' && deepFocus() === field && this.#rows.length && !this.bin) { event.preventDefault(); return void this.#goIn(this.#rows[0].row.id); }
    if ((event.key.length === 1 && event.key !== ' ' || event.key === 'Process') && !event.ctrlKey && !event.metaKey && !event.altKey && !(deepFocus() instanceof HTMLInputElement)) field.focus();
  }

  // --- what can be done with one -------------------------------------------
  async #count(id: string) {
    const row = this.#all.get(id)?.row; if (!row || row.making || this.#unused.get(id)?.at === row.updatedAt) return;
    const count = await this.desk.boards.unused(id).catch(() => 0); this.#unused.set(id, { at: row.updatedAt || '', count }); this.requestUpdate();
  }
  #tell(text: string, undo?: Told['undo']) { this.told = { text, undo }; clearTimeout(this.#telling); this.#telling = setTimeout(() => { this.told = null; }, 7000); }
  /** The first press says what will go, the second does it. */
  #surely(key: string, text: string) { if (this.sure?.key === key) { this.sure = null; return true; } this.sure = { key, text }; return false; }
  async #putAway(rows: FarBoard[]) {
    const { desk } = this, { boards } = desk, last = rows.filter(row => row.id === desk.board?.id), ids = new Set(rows.map(row => row.id)); this.over = '';
    for (const row of [...rows.filter(row => !last.includes(row)), ...last]) await desk.putAway(row.id);
    this.#here = desk.board?.id || '';
    this.#tell(rows.length > 1 ? tr('boardsBarePut', { count: rows.length }) : tr('trashPut', { name: rows[0].name }), async () => {
      for (const row of boards.far!.trash.filter((row, at, all) => ids.has(row.id) && all.findIndex(other => other.id === row.id) === at)) await boards.bringBack(row.key!);
    });
  }
  async #clear(row: FarBoard, count: number) { if (!this.#surely(row.id, tr('tidySure'))) return; const gone = await this.desk.boards.unused(row.id, true); this.#unused.set(row.id, { at: row.updatedAt || '', count: Math.max(0, count - gone) }); await this.desk.boards.readFar(); this.#tell(tr('tidyDone', { count: gone })); }
  async #purge(row: FarBoard) {
    const key = row.key!, { boards } = this.desk;
    if (this.sure?.key !== key) { const { files, own } = await boards.countPurge(key); this.sure = { key, text: tr('trashPurgeSure', { count: files + own }) }; return; }
    this.sure = null; this.over = ''; await boards.purge(key); this.#tell(tr('trashPurged', { name: row.name }));
  }
  async #restore(row: FarBoard) { this.over = ''; await this.desk.boards.bringBack(row.key!); this.#tell(tr('trashBack', { name: row.name })); }
  #name(row: FarBoard) { this.naming = row.id; void this.updateComplete.then(() => { const field = this.renderRoot.querySelector<HTMLInputElement>('input.name'); field?.focus(); field?.select(); }); }
  #named(row: FarBoard, field: HTMLInputElement, keep = true) { if (this.naming !== row.id) return; this.naming = ''; if (keep) this.desk.go(this.desk.boards.rename(row.id, field.value)); }
  #sortBy(sort: string) { this.sort = sort; try { keepChoice(localStorage, SORT_KEY, sort); } catch { /* for now */ } }
  async #new() { const { desk } = this, was = desk.board; if (was?.nodes.length) await desk.newBoard(); this.#here = ''; void this.#goIn(desk.board!.id); }

  // --- what is written -----------------------------------------------------
  #labels = new Map<string, HTMLElement>();
  willUpdate(changed: PropertyValues) { super.willUpdate(changed); this.#take(); this.#rows = this.#sorted(); }
  protected firstUpdated() { this.#stepBack(); }
  protected updated() {
    this.#labels = new Map([...this.renderRoot.querySelectorAll<HTMLElement>('.lab')].map(label => [label.dataset.key!, label]));
    this.#place(); this.#look();
  }
  #when(iso = '') {
    const at = new Date(iso), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / DAY); if (Number.isNaN(days)) return '–';
    return days < 2 ? new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' }).format(-days, 'day') : at.toLocaleDateString(getLocale(), { month: 'long', day: 'numeric', ...(days > 300 ? { year: 'numeric' as const } : {}) });
  }
  #label({ row }: Far) {
    const { desk } = this, key = keyOf(row), hot = this.over === key, sure = this.sure?.key === key ? this.sure.text : '', count = this.#unused.get(key)?.count || 0, act = (label: string, does: () => unknown, cls = '', title = '') => html`<button type="button" class=${cls} title=${title} @click=${() => desk.go(Promise.resolve(does()))}>${label}</button>`;
    const here = row.id === this.#here && !this.bin, state = this.bin ? '' : row.making ? 'making' : here ? 'here' : '';
    return html`<div class="lab" data-key=${key}>${this.naming === row.id ? html`<input class="name" maxlength="120" .value=${row.name} aria-label=${tr('boardRename')} @blur=${(event: Event) => this.#named(row, event.target as HTMLInputElement)}
          @keydown=${(event: KeyboardEvent) => { event.stopPropagation(); if (event.isComposing || !['Enter', 'Escape'].includes(event.key)) return; this.#named(row, event.target as HTMLInputElement, event.key === 'Enter'); }}>`
        : html`<button type="button" class="name" ?disabled=${this.bin} @focus=${() => { if (!this.#flight) this.#point(key); }} @click=${() => this.#goIn(row.id)}>${row.name || tr('canvas')}</button>`}
      ${!hot ? html`<span class="what ${state}">${state === 'making' ? tr('boardMaking', { count: row.making }) : state === 'here' ? tr('boardHere') : tr('boardWhen', { when: this.#when(this.bin ? row.removedAt : this.sort === 'made' ? row.createdAt : row.updatedAt), cards: row.cards })}</span>`
        : html`<span class="acts">${sure ? act(sure, () => this.bin ? this.#purge(row) : this.#clear(row, count), 'sure') : this.bin ? html`${act(tr('trashRestore'), () => this.#restore(row))}${act(tr('trashPurge'), () => this.#purge(row), 'away', tr('trashNote'))}`
          : html`${act(tr('boardRename'), () => this.#name(row))}${count ? act(tr('tidyGo', { count }), () => this.#clear(row, count)) : ''}${row.making ? '' : act(tr('trashBoard'), () => this.#putAway([row]), 'away')}`}</span>`}</div>`;
  }
  render() {
    const { desk } = this, { far } = desk.boards, bare = this.find ? [] : this.#bare, unread = this.bin || this.find ? [] : far?.unread || [], none = !this.#rows.length && !bare.length && !unread.length;
    return html`<canvas class=${this.over && !this.bin ? 'on' : ''} @click=${this.#press}></canvas>${repeat(this.#rows, one => keyOf(one.row), one => this.#label(one))}
      ${bare.length || unread.length ? html`<div class="bare">${unread.length ? html`<span role="alert">${tr('boardsUnread', { names: unread.join(', ') })}</span>` : ''}${bare.length ? html`<span>${tr('boardsBare', { count: bare.length })}</span>${bare.map(row => html`<button type="button" @click=${() => this.#goIn(row.id)}>${row.name || tr('canvas')}</button>`)}<button type="button" class="t" @click=${() => desk.go(this.#putAway(bare))}>${tr('boardsBareAway')}</button>` : ''}</div>` : ''}
      ${none ? html`<p class="none">${tr(this.find ? 'boardFindNone' : this.bin ? 'trashEmpty' : 'boardsNone')}</p>` : ''}
      <header class=${this.leaving ? 'off' : ''}><h2>${this.bin ? tr('trashTitle') : html`${tr('boardsTitle')}<span>${far?.items.length || 0}</span>`}</h2>
        <input class="find" type="text" .value=${this.find} placeholder=${tr('boardFind')} aria-label=${tr('boardFind')} @input=${(event: Event) => { this.find = (event.target as HTMLInputElement).value; this.over = ''; this.#scroll = 0; }}>
        ${this.bin ? '' : html`<div class="sort">${[['edited', 'boardSortEdited'], ['made', 'boardSortMade']].map(([value, label]) => html`<button type="button" aria-pressed=${this.sort === value} @click=${() => this.#sortBy(value)}>${tr(label)}</button>`)}</div>`}<span class="grow"></span>
        <button type="button" class="t" ?hidden=${!this.bin && !far?.trash.length} @click=${() => { this.bin = !this.bin; this.over = ''; this.sure = null; this.#scroll = 0; }}>${this.bin ? tr('boardsBack') : tr('trash', { count: far?.trash.length || 0 })}</button>
        ${this.bin ? '' : html`<button type="button" class="t main" @click=${() => desk.go(this.#new())}>${tr('newBoard')}</button>`}</header>
      ${this.told ? html`<div class="told" role="status"><span>${this.told.text}</span>${this.told.undo ? html`<button type="button" @click=${() => { const { undo } = this.told!; this.told = null; desk.go(undo!()); }}>${tr('undo')}</button>` : ''}</div>` : ''}`;
  }
}
customElements.define('awiw-canvas-boards', CanvasBoards);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-boards': CanvasBoards } }
