// A short before its cards: the plan is the cuts themselves, each a frame as wide as it is long, with what they are made of under
// them. Words are changed where they stand, a frame's edge is its length, a frame carried along is its order. Laid out, the same
// frames go to where their cards are.
import { css, html } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { Ask, Short, ShortCut, ShortMaterial } from '../../data/director-types.ts';
import { base, deepFocus, motionReduced } from '../../parts/base.ts';
import { logicalRect, readUiScale } from '../../../shared/ui-rect.js';
import { cutSeconds, MOST, overLong, planSeconds } from '../../../shared/canvas-short.js';
import { t } from '../../../shared/i18n.js';
import '../../../shared/locales/canvas-short.js';
import { DeskPart, deskStyles } from './part.ts';
import { carried, cutAfter, HEADLINE, placed, planLayout } from './short-rules.ts';
import type { Place, PlanLayout } from './short-rules.ts';
import { shortStyles } from './short-styles.ts';
import { ShortThreads } from './short-threads.ts';
import './since.ts';

export const words = (key: string, values?: Record<string, unknown>): string => t('canvasShort.' + key, values);
const TONES = 8, FLY = 900, STAGGER = 55;
type Kept = Pick<Short, 'title' | 'story' | 'materials' | 'cuts'>;
type Hold = { id: string; what: 'edge' | 'frame'; from: [number, number]; seconds: number; perSecond: number; place: Place; moved: boolean; at: [number, number] };

export class CanvasShort extends DeskPart {
  static properties = { pointed: { state: true }, flying: { state: true } };
  /** The cut or material the pointer rests on: what goes with it is lit. */
  declare pointed: string;
  /** The frames are on their way to their cards. */
  declare flying: boolean;
  static styles = [base, deskStyles, shortStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-tool); inset: 0; overflow: hidden; background: var(--canvas-ground); transition: background .7s; user-select: none; }
    :host([flying]) { background: transparent; pointer-events: none; }
    .glow { position: absolute; left: 5%; top: 9%; width: 90%; height: 70%; background: radial-gradient(closest-side, color-mix(in srgb, var(--canvas-accent) 9%, transparent), transparent); pointer-events: none; }
    canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; transition: opacity .3s; } :host([flying]) canvas, :host([flying]) .glow { opacity: 0; }
  `];
  #layout!: PlanLayout;
  #hold: Hold | null = null;
  #threads?: ShortThreads;
  #events?: AbortController;
  /** How the plan was before each change, to go back to. */
  #past: string[] = [];
  #typed = '';
  #plan = '';
  #new = '';
  #arrive = false;
  #flew = false;
  #leaveMoves?: () => void;
  constructor() { super(); this.pointed = ''; this.flying = false; }
  connectedCallback() {
    super.connectedCallback(); this.#arrive = true; const { signal } = this.#events = new AbortController();
    window.addEventListener('pointermove', this.#move, { signal }); window.addEventListener('pointerup', this.#up, { signal }); window.addEventListener('pointercancel', this.#up, { signal });
    this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate());
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#events?.abort(); this.#leaveMoves?.(); this.#threads?.stop(); this.#threads = undefined; }

  get #short() { return this.desk.board!.short; }
  /** What an AI is writing here now. */
  get #writing(): Ask | undefined { return this.desk.boards.asks.running[0]; }
  protected willUpdate() {
    const { surface, board } = this.desk, short = this.#short, hold = this.#hold;
    if (this.#plan !== board!.id) { this.#plan = board!.id; this.#past = []; }
    this.#layout = planLayout(short?.cuts.length ? short : waiting(), surface.width, surface.height, hold?.what === 'edge' ? hold.perSecond : undefined);
  }
  protected firstUpdated() { this.#threads = new ShortThreads(this.renderRoot.querySelector('canvas')!, this); }
  protected updated() {
    if (this.desk.laying && this.#short?.laid && !this.#flew) { this.#flew = true; void this.#fly().finally(() => { this.desk.laying = this.flying = false; this.desk.paint(); }); }
    this.toggleAttribute('flying', this.flying); this.#threads?.wake();
    if (this.#new) { const field = this.renderRoot.querySelector<HTMLElement>(`[data-cut="${this.#new}"] .what`); this.#new = ''; if (field) { field.focus(); getSelection()?.selectAllChildren(field); } }
    if (this.#arrive && this.#short?.cuts.length) this.#arrive = false;
  }

  // --- changing the plan ---------------------------------------------------
  #keep() { const { title, story, materials, cuts } = this.#short!; return JSON.stringify({ title, story, materials, cuts }); }
  /** One step the person can take back; typing in one field is one step. */
  #edit(change: (short: Short) => void, field = '') {
    const short = this.#short; if (!short || this.#writing || this.flying) return;
    if (!field || field !== this.#typed) { this.#past.push(this.#keep()); if (this.#past.length > 60) this.#past.shift(); }
    this.#typed = field; change(short); this.desk.boards.touchPlan(); this.requestUpdate();
  }
  key(event: KeyboardEvent) {
    const at = event.composedPath()[0], typing = at instanceof HTMLElement && at.isContentEditable;
    if (event.key === 'Escape' && typing) return deepFocus()?.blur();
    if (typing || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
    event.preventDefault(); const last = this.#past.pop(); if (!last || !this.#short || this.#writing) return;
    Object.assign(this.#short, JSON.parse(last) as Kept); this.#typed = ''; this.desk.boards.touchPlan(); this.requestUpdate();
  }
  #dropCut(id: string) { this.pointed = ''; this.#edit(short => { short.cuts = short.cuts.filter(cut => cut.id !== id); }); }
  #addCut(at: number) { if (this.#short!.cuts.length < MOST.cuts) this.#edit(short => { const [cuts, fresh] = cutAfter(short.cuts, at, words('fresh')); short.cuts = cuts; this.#new = fresh.id; }); }

  // --- the hands -----------------------------------------------------------
  /** A point of the screen in the plan's units. */
  #at(event: PointerEvent): [number, number] { const { left, top } = logicalRect(this), scale = readUiScale(window), { u, ox, oy } = this.#layout; return [(event.clientX / scale - left - ox) / u, (event.clientY / scale - top - oy) / u]; }
  #down(event: PointerEvent, cut: ShortCut) {
    const on = event.target as HTMLElement; if (event.button || this.#writing || this.flying || on.closest('.x')) return;
    const from = this.#at(event), what = on.closest('.grip') ? 'edge' : 'frame'; if (what === 'edge') event.preventDefault();
    this.#hold = { id: cut.id, what, from, seconds: cut.seconds, perSecond: this.#layout.perSecond, place: this.#layout.cuts.get(cut.id)!, moved: false, at: from };
  }
  #move = (event: PointerEvent) => {
    const hold = this.#hold; if (!hold) return; if (event.pointerType === 'mouse' && !event.buttons) return this.#up();
    const at = this.#at(event), dx = at[0] - hold.from[0], dy = at[1] - hold.from[1], short = this.#short!;
    if (!hold.moved) {
      if (Math.hypot(dx, dy) < (hold.what === 'edge' ? 2 : 7)) return;
      hold.moved = true; this.#past.push(this.#keep()); this.#typed = ''; this.pointed = ''; deepFocus()?.blur(); getSelection()?.removeAllRanges();
    }
    hold.at = at;
    if (hold.what === 'edge') { const cut = short.cuts.find(row => row.id === hold.id); if (cut) cut.seconds = cutSeconds(hold.seconds + dx / hold.perSecond); }
    else short.cuts = carried(short.cuts, hold.id, [hold.place.x + hold.place.w / 2 + dx, hold.place.y + dy], this.#layout);
    this.requestUpdate();
  };
  #up = () => { const hold = this.#hold; if (!hold) return; this.#hold = null; if (hold.moved) this.desk.boards.touchPlan(); this.requestUpdate(); };

  // --- becoming cards ------------------------------------------------------
  /** Once the cards stand on the board under it, every frame goes to its own. */
  async #fly() {
    const { surface, board } = this.desk; await this.updateComplete;
    for (let tries = 0; tries < 60 && (this.desk.toFit || !surface.width); tries += 1) await new Promise(go => requestAnimationFrame(go));
    if (motionReduced() || !this.isConnected) return;
    this.flying = true; await this.updateComplete;
    const cards = board!.short?.cards || {}, { k } = surface.view;
    [...this.renderRoot.querySelectorAll<HTMLElement>('[data-cut], [data-material]')].forEach((frame, at) => {
      const card = board!.nodes.find(row => row.id === cards[frame.dataset.cut || frame.dataset.material || '']); if (!card) return void (frame.style.opacity = '0');
      const [x, y] = surface.toScreen(card.x, card.y);
      Object.assign(frame.style, { left: x + 'px', top: y + 'px', width: card.w * k + 'px', height: card.w * k * this.desk.shape(card) + 'px', transitionDelay: at * STAGGER / 2 + 'ms' });
    });
    await new Promise(go => setTimeout(go, FLY)); this.renderRoot.querySelectorAll<HTMLElement>('[data-cut], [data-material]').forEach(frame => { frame.style.opacity = '0'; }); await new Promise(go => setTimeout(go, 320));
  }

  // --- what is drawn -------------------------------------------------------
  #field(name: string, value: string, label: string, change: (short: Short, text: string) => void, key: string) {
    return html`<div class=${name} role="textbox" aria-label=${label} data-hint=${label} contenteditable=${this.#writing || this.flying ? 'false' : 'plaintext-only'} spellcheck="false" .textContent=${live(value)} ?data-empty=${!value}
      @input=${(event: Event) => { const text = (event.currentTarget as HTMLElement).textContent!; this.#edit(short => change(short, text), key); }}
      @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); (event.currentTarget as HTMLElement).blur(); } }} @blur=${() => { this.#typed = ''; }}></div>`;
  }
  #tone(id: string) { const at = this.#short!.materials.findIndex(row => row.id === id); return `var(--model-tone-${at % TONES + 1})`; }
  #cut(cut: ShortCut, at: number) {
    const place = this.#layout.cuts.get(cut.id)!, short = this.#short!, hold = this.#hold, mine = hold?.id === cut.id && hold.moved, over = this.pointed, one = (row: ShortCut) => row.id === cut.id;
    const scene = cut.uses.find(id => short.materials.find(row => row.id === id)?.kind === 'place') || cut.uses[0], held = mine && hold.what === 'frame' ? { ...place, x: hold.place.x + hold.at[0] - hold.from[0], y: hold.place.y + (hold.at[1] - hold.from[1]) * (this.#layout.two ? 1 : .35) } : place;
    const known = short.materials.some(row => row.id === over);
    return html`<div class="cut ${mine ? hold.what === 'edge' ? 'pulling' : 'held' : ''} ${known && cut.uses.includes(over) ? 'lit' : ''} ${known && !cut.uses.includes(over) ? 'wait' : ''} ${this.#writing ? 'busy' : ''}" data-cut=${cut.id} aria-label=${words('cut', { n: at + 1 })}
        style="${placed(this.#layout, held)};--c:${scene ? this.#tone(scene) : 'var(--canvas-accent)'};--what:var(--font-size-short-${place.size});--says:var(--font-size-short-${place.size + 1});--i:${at}" @pointerdown=${(event: PointerEvent) => this.#down(event, cut)} @pointerenter=${() => { if (!this.#hold) this.pointed = cut.id; }} @pointerleave=${() => { if (!this.#hold) this.pointed = ''; }}>
      <div class="pane"><span class="no">${at + 1}</span><div class="words">${this.#field('what', cut.what, words('what'), (now, text) => { now.cuts.find(one)!.what = text; }, cut.id + 'what')}
        ${this.#field('line', cut.line, words(cut.line ? 'line' : 'lineNone'), (now, text) => { const row = now.cuts.find(one)!; row.line = text.replace(/["“”]/g, ''); }, cut.id + 'line')}</div>
        <div class="sec">${cut.seconds}<small>${words('second')}</small></div></div>
      <button type="button" class="x" aria-label=${words('drop')} title=${words('drop')} @click=${() => this.#dropCut(cut.id)}>×</button><div class="grip" title=${words('edge')}></div></div>`;
  }
  #material(row: ShortMaterial) {
    const place = this.#layout.materials.get(row.id); if (!place) return '';
    const { desk } = this, over = this.#short!.cuts.find(cut => cut.id === this.pointed), card = row.card && desk.view.card(row.card), shown = card && desk.media(card), one = (item: ShortMaterial) => item.id === row.id;
    return html`<div class="material ${over ? over.uses.includes(row.id) ? 'lit' : 'wait' : ''} ${this.#writing ? 'busy' : ''}" data-material=${row.id} style="${placed(this.#layout, place)};--c:${this.#tone(row.id)}" @pointerenter=${() => { if (!this.#hold) this.pointed = row.id; }} @pointerleave=${() => { if (!this.#hold) this.pointed = ''; }}>
      <div class="face">${shown ? html`<img src=${shown.thumb || shown.url} alt="" draggable="false">` : this.#field('tell', row.tell, words('tell'), (now, text) => { now.materials.find(one)!.tell = text; }, row.id + 'tell')}</div>
      ${this.#field('name', row.name, words('name'), (now, text) => { now.materials.find(one)!.name = text; }, row.id + 'name')}</div>`;
  }
  render() {
    const short = this.#short, writing = this.#writing, { u, ox, oy, cuts, gaps, two } = this.#layout, spot = (x: number, y: number) => styleMap({ left: ox + x * u + 'px', top: oy + y * u + 'px' });
    if (!short?.cuts.length) return stage(html`<div class="head" style=${spot(130, HEADLINE)}><h1 class="shine">${words(writing?.status === 'checking' ? 'reading' : 'writing')}</h1><p>${writing?.text || this.desk.talk.starting}${writing ? html` <span class="ran"><awiw-canvas-since .from=${writing.at}></awiw-canvas-since></span>` : ''}</p></div>
      ${[...cuts].map(([, place], at) => html`<div class="cut empty busy" style="${placed(this.#layout, place)};--i:${at}"><div class="pane"></div></div>`)}`);
    const total = planSeconds(short), over = overLong(short);
    return stage(html`<div class="head" style=${spot(130, HEADLINE)}>${this.#field('title', short.title, words('title'), (now, text) => { now.title = text; }, 'title')}${this.#field('story', short.story, words('story'), (now, text) => { now.story = text; }, 'story')}</div>
      <div class="sum ${over ? 'over' : ''}" title=${over ? words('over') : ''} style=${styleMap({ right: ox + 130 * u + 'px', top: oy + (HEADLINE - 4) * u + 'px' })}><b>${total}</b> / ${words('long', { n: short.limit })}</div>
      <div class="stage ${two ? 'two' : ''} ${this.#hold?.moved ? 'dragging' : ''} ${this.#arrive ? 'arriving' : ''}">${repeat(short.cuts, cut => cut.id, (cut, at) => this.#cut(cut, at))}
        ${writing || this.#hold?.moved || this.flying ? '' : gaps.map((place, at) => html`<div class="gap" style=${placed(this.#layout, place)}><button type="button" aria-label=${words('add')} title=${words('add')} @click=${() => this.#addCut(at)}>+</button></div>`)}
        ${repeat(short.materials, row => row.id, row => this.#material(row))}</div>`);
  }
}
/** The ground is one and the same while what stands on it changes: the threads are drawn on it. */
const stage = (inside: unknown) => html`<div class="glow"></div><canvas></canvas>${inside}`;
/** Frames of no cuts yet, while they are written. */
const waiting = () => ({ title: '', story: '', limit: 30, materials: [], cuts: [4, 6, 4, 5, 6, 5].map((seconds, at) => ({ id: 'w' + at, what: '', line: '', seconds, uses: [] })) });
customElements.define('awiw-canvas-short', CanvasShort);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-short': CanvasShort } }
