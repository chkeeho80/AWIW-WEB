// The film under an opened joining card: its cuts side by side as long as they are used, the way each meets the one before, and the
// sounds under them. A cut is dragged to another place, its ends set what of it is used, and a sound lies where it is put.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { CaptionLine, Card, Use, Wire } from '../../data/director-types.ts';
import { base, emit } from '../../parts/base.ts';
import { kindOf } from '../../../shared/canvas-direct.js';
import { nameOf, say, useOf } from './direct.ts';
import { carrySideways, pointOn } from './hand.ts';
import type { Cut, JoinClock, Laid } from './join-clock.ts';
import { DeskPart, deskStyles } from './part.ts';
import type { Film } from './reel.ts';
import { filmOf } from './reel.ts';
import './wave.ts';

type Placed = Cut & { x: number; wide: number };
const LEAST = 10, SEAMS = ['cut', 'j', 'l'] as const, between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** How tall it is, in parts of the screen: the cuts, the captions, a lane for each sound, and what is said under them. */
export const joinTall = (sounds: number, captions: boolean) => 5.6 + (captions ? 2 : 0) + sounds * 2.5 + 3.6;

export class JoinLine extends DeskPart {
  static properties = { card: { attribute: false }, clock: { attribute: false }, films: { state: true }, menu: { state: true }, held: { state: true }, trimming: { state: true }, scripting: { type: Boolean }, written: { type: Boolean } };
  declare card: Card;
  declare clock: JoinClock;
  /** The captions are open beside it. */
  declare scripting: boolean;
  /** Its captions have their row below the cuts. */
  declare written: boolean;
  declare films: Map<string, Film>;
  /** The cut whose meeting with the one before is being chosen. */
  declare menu: string;
  /** The cut in the hand, and where it is held. */
  declare held: { id: string; x: number } | null;
  /** Widths are kept while an end is dragged, and the line may stand a little to the right. */
  declare trimming: { px: number; shift: number } | null;
  static styles = [base, deskStyles, css`
    :host { position: absolute; display: block; touch-action: none; font-size: var(--font-size-open-small); }
    button { padding: 0; border: 0; background: none; cursor: pointer; }
    .reel { position: relative; height: calc(var(--u) * 5.6); }
    .cut { position: absolute; top: 0; height: 100%; overflow: hidden; border-radius: var(--radius-open-small); background: var(--canvas-card); cursor: grab; transition: left .32s var(--ease-out), width .32s var(--ease-out), box-shadow .2s; }
    .cut:hover { box-shadow: var(--shadow-canvas-card-lit); }
    .cut.sel { box-shadow: var(--shadow-join-picked); }
    .cut.held { z-index: var(--layer-canvas-3); cursor: grabbing; transition: box-shadow .2s; box-shadow: var(--shadow-join-held); }
    .still .cut, .still .seam, .still .more { transition: none; }
    .run { position: absolute; top: 0; bottom: 0; display: flex; pointer-events: none; }
    .run i { flex: 1; background-size: 2600% 100%; }
    .late { background: color-mix(in srgb, var(--canvas-ink) 5%, transparent); }
    .late span { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 calc(var(--u) * .9); font-weight: var(--weight-medium); }
    .late small { color: var(--canvas-warm); font-size: var(--font-size-open-note); }
    .mute { position: absolute; left: calc(var(--u) * .6); bottom: calc(var(--u) * .4); overflow: hidden; max-width: calc(100% - var(--u) * 1.2); padding: 0 calc(var(--u) * .5); border-radius: var(--radius-pill); background: var(--canvas-glass-lit); font-size: var(--font-size-open-note); text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
    .edge { position: absolute; top: 0; bottom: 0; width: calc(var(--u) * .95); cursor: ew-resize; opacity: 0; transition: opacity .15s; }
    .edge::after { content: ''; position: absolute; top: 18%; bottom: 18%; left: calc(var(--u) * .32); width: calc(var(--u) * .3); border-radius: var(--radius-pill); background: var(--canvas-white); box-shadow: var(--shadow-canvas-float); }
    .edge.a { left: 0; } .edge.b { right: 0; }
    :is(.cut, .bar):hover .edge, .sel .edge, .edge:focus-visible { opacity: 1; }
    .seam { position: absolute; z-index: var(--layer-canvas-2); top: calc(var(--u) * -.75); width: calc(var(--u) * 1.5); height: calc(var(--u) * 1.5); margin-left: calc(var(--u) * -.75); border-radius: var(--radius-50pct); opacity: 0; transition: opacity .2s, left .32s var(--ease-out); }
    .seam::after { content: ''; position: absolute; inset: calc(var(--u) * .35); border-radius: var(--radius-50pct); background: var(--canvas-ink); outline: calc(var(--u) * .22) solid var(--canvas-ground); }
    .reel:hover .seam, .seam:is(.on, :focus-visible) { opacity: 1; }
    .seam.on::after { background: var(--canvas-accent); }
    .menu { position: absolute; z-index: var(--layer-canvas-menu); bottom: calc(100% + var(--u)); padding: calc(var(--u) * .4); border-radius: var(--radius-open-field); background: var(--canvas-panel); box-shadow: var(--shadow-open-menu); }
    .menu button { display: block; width: 100%; padding: calc(var(--u) * .45) var(--u); border-radius: var(--radius-open-small); font-weight: var(--weight-medium); text-align: left; white-space: nowrap; }
    .menu button:hover, .menu [aria-pressed=true] { background: var(--canvas-hover); }
    .more { position: absolute; top: 0; width: calc(var(--u) * 3.4); height: 100%; margin-left: calc(var(--u) * .3); color: var(--canvas-soft); font-size: var(--font-size-open-ask); transition: left .32s var(--ease-out); }
    .more.first { width: auto; margin: 0; color: var(--canvas-ink); font-size: var(--font-size-open-text); font-weight: var(--weight-medium); }
    .more:hover { color: var(--canvas-ink); }
    .head { position: absolute; z-index: var(--layer-canvas-3); top: calc(var(--u) * -.35); bottom: calc(var(--u) * -.35); width: 3px; margin-left: -1.5px; border-radius: var(--radius-pill); background: var(--canvas-white); pointer-events: none; }
    .lane { position: relative; height: calc(var(--u) * 2.1); margin-top: calc(var(--u) * .4); }
    .bar { position: absolute; top: 0; height: 100%; overflow: hidden; border-radius: var(--radius-open-small); background: color-mix(in srgb, var(--tone) 13%, transparent); cursor: grab; }
    .bar awiw-canvas-wave { color: var(--tone); opacity: .55; }
    .bar b { position: absolute; left: calc(var(--u) * 1.1); top: 50%; padding: calc(var(--u) * .1) calc(var(--u) * .6); border-radius: var(--radius-pill); background: var(--canvas-glass-lit); font-size: var(--font-size-open-note); font-weight: var(--weight-medium); white-space: nowrap; transform: translateY(-50%); pointer-events: none; }
    .words { position: relative; height: calc(var(--u) * 1.6); margin-top: calc(var(--u) * .4); }
    .word { position: absolute; top: 0; height: 100%; cursor: grab; text-align: left; touch-action: none; }
    .word::before { content: ''; position: absolute; left: 0; right: 0; bottom: calc(var(--u) * .2); height: calc(var(--u) * .19); border-radius: var(--radius-pill); background: var(--canvas-caption); opacity: .55; transition: opacity .2s; }
    .word:is(:hover, .now, :focus-visible)::before { opacity: 1; }
    .word span { position: absolute; left: 0; top: 0; overflow: hidden; color: var(--canvas-caption-soft); font-size: var(--font-size-open-note); font-weight: var(--weight-medium); line-height: 1.5; text-overflow: ellipsis; white-space: nowrap; pointer-events: none; }
    .word.now span { color: var(--canvas-caption); }
    .word i { position: absolute; top: 0; bottom: 0; width: calc(var(--u) * .6); cursor: ew-resize; }
    .word .a { left: calc(var(--u) * -.25); } .word .b { right: calc(var(--u) * -.25); }
    .run i { transition: filter .6s; }
    .run i.waits { filter: blur(2px) brightness(.45); }
    .off { position: absolute; right: calc(var(--u) * 1.2); top: calc(var(--u) * .3); width: calc(var(--u) * 1.5); height: calc(var(--u) * 1.5); border-radius: var(--radius-50pct); background: var(--canvas-shade); line-height: 1; opacity: 0; }
    .bar:hover .off, .off:focus-visible { opacity: 1; }
    .say { display: flex; align-items: center; gap: calc(var(--u) * 1.4); height: calc(var(--u) * 2.4); margin-top: calc(var(--u) * .7); color: var(--canvas-soft); white-space: nowrap; }
    .say button { color: var(--canvas-ink); font-weight: var(--weight-medium); }
    .say button:hover { color: var(--canvas-accent); }
    .say .play, .say .play:hover { min-width: calc(var(--u) * 5.4); height: calc(var(--u) * 2.4); border-radius: var(--radius-pill); background: var(--canvas-ink); color: var(--canvas-ground); text-align: center; }
    .say b { color: var(--canvas-ink); font-weight: var(--weight-bold); }
    .say .now { min-width: calc(var(--u) * 7.5); font-variant-numeric: tabular-nums; }
    @container style(--motion:reduced) { .cut, .cut.held, .seam, .more, .edge, .word::before, .run i { transition: none; } }
  `];
  #frame = 0;
  constructor() { super(); this.films = new Map(); this.menu = ''; this.held = this.trimming = null; }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  /** The cuts are as wide as the window lets them be: laid again when it changes. */
  readonly #size = new ResizeObserver(() => { this.requestUpdate(); });
  connectedCallback() { super.connectedCallback(); this.#size.observe(this); this.#frame = requestAnimationFrame(this.#tick); addEventListener('keydown', this.#keys); addEventListener('pointerdown', this.#outside, true); }
  disconnectedCallback() { super.disconnectedCallback(); this.#size.disconnect(); cancelAnimationFrame(this.#frame); removeEventListener('keydown', this.#keys); removeEventListener('pointerdown', this.#outside, true); }
  #outside = (event: Event) => { if (this.menu && !event.composedPath().some(at => at instanceof Element && at.matches('.menu, .seam'))) this.menu = ''; };
  willUpdate() {
    this.clock.read(); this.clock.readWords();
    for (const { shown } of this.clock.cuts) if (shown && !this.films.has(shown.key)) { this.films.set(shown.key, { seconds: 0, strip: '', size: [16, 9] }); void filmOf(shown).then(film => { if (film) { this.films = new Map(this.films).set(shown.key, film); } }); }
  }

  // --- where everything lies ----------------------------------------------
  /** A cut is as wide as it is long; one still to be made keeps a narrow empty place. */
  #laid() {
    const u = parseFloat(getComputedStyle(this).getPropertyValue('--u')) || 16, { cuts } = this.clock, gap = .5 * u, none = 8 * u, late = cuts.filter(cut => !cut.ready).length, long = cuts.reduce((sum, cut) => sum + cut.seconds, 0);
    const px = this.trimming?.px || (this.offsetWidth - 4 * u - gap * Math.max(0, cuts.length - 1) - late * none) / Math.max(4, long); let x = this.trimming?.shift || 0;
    const placed: Placed[] = cuts.map(cut => { const at = x, wide = cut.ready ? cut.seconds * px : none; x += wide + gap; return { ...cut, x: at, wide }; });
    const X = (t: number) => { const cut = this.clock.cutAt(t, placed) as Placed | undefined; return cut ? cut.x + Math.min(cut.wide, (t - cut.at) * px) : 0; }, T = (at: number) => { const cut = placed.filter(row => row.ready && row.x <= at).at(-1) || placed.find(row => row.ready); return cut ? cut.at + between((at - cut.x) / px, 0, cut.seconds) : 0; };
    return { u, px, placed, X, T, end: x, long };
  }
  #tick = () => {
    this.#frame = requestAnimationFrame(this.#tick); if (!this.live) return; this.clock.tick(); this.clock.follow?.();
    const head = this.renderRoot.querySelector<HTMLElement>('.head'), now = this.renderRoot.querySelector('.say .now'); if (!head || !now) return;
    const { X, long } = this.#laid(), said = say('filmAt', { a: this.clock.t.toFixed(1), b: long.toFixed(1) }); head.style.left = X(this.clock.t) + 'px'; if (now.textContent !== said) now.textContent = said;
    const line = this.clock.captioned ? this.clock.lineNow : undefined, at = line ? this.clock.lines.indexOf(line) : -1; for (const word of this.renderRoot.querySelectorAll<HTMLElement>('.word')) word.classList.toggle('now', Number(word.dataset.at) === at);
    const play = this.renderRoot.querySelector('.play'), does = say(this.clock.running ? 'pause' : 'play'); if (play && play.textContent !== does) play.textContent = does;
  };

  // --- the hands -----------------------------------------------------------
  /** One movement of the hand is one step that can be taken back. */
  #drag(event: PointerEvent, move: (dx: number, x: number) => void, done: (moved: boolean) => void, start = 4) {
    if (event.button) return; let moved = false;
    carrySideways(event, (dx, next) => { if (!moved && Math.abs(dx) < start) return; if (!moved) { moved = true; this.desk.dragging = true; this.desk.boards.checkpoint(); } move(dx, pointOn(this, next)[0]); this.clock.told(); }, () => { this.desk.dragging = false; done(moved); this.held = this.trimming = null; if (moved) { this.desk.boards.touch(); this.desk.paint(); } });
  }
  #trim = (event: PointerEvent, cut: Placed, end: 0 | 1) => {
    const { px } = this.#laid(), { a, b, wire } = cut, { clock } = this; clock.roll(false); clock.sel = cut.card.id;
    this.#drag(event, dx => {
      const by = Math.round(dx / px * cut.fps), use: Use = end ? [a, between(b + by, a + LEAST, cut.all)] : [between(a + by, 0, b - LEAST), b]; this.#use(wire, cut.card, use, cut.all); this.trimming = { px, shift: end ? 0 : (use[0] - a) / cut.fps * px };
      const now = clock.cuts.find(row => row.wire.id === wire.id)!; clock.t = now.at + (end ? now.seconds - 1 / cut.fps : 0); clock.show(end ? use[1] - 1 : use[0]);
    }, () => {}, 1);
  };
  /** The same stretch as the video's own card uses is not a choice of this film. */
  #use(wire: Wire, card: Card, use: Use, all: number) { const own = useOf(this.desk.board!, card) || [0, all]; if (use[0] === own[0] && use[1] === own[1]) delete wire.use; else wire.use = use; }
  #trimKeys = (event: KeyboardEvent, cut: Placed, end: 0 | 1) => { const by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key] * (event.shiftKey ? 10 : 1); if (!by) return; event.preventDefault(); event.stopPropagation(); const { a, b, all } = cut; this.desk.edit(() => this.#use(cut.wire, cut.card, end ? [a, between(b + by, a + LEAST, all)] : [between(a + by, 0, b - LEAST), b], all)); };
  #carry = (event: PointerEvent, cut: Placed) => {
    const { clock, desk } = this, id = cut.card.id, from = cut.x; clock.sel = id; this.requestUpdate();
    this.#drag(event, dx => {
      clock.roll(false); this.held = { id, x: from + dx }; const { placed } = this.#laid(), me = placed.find(row => row.card.id === id)!, middle = from + dx + me.wide / 2, rest = placed.filter(row => row !== me), at = rest.filter(row => row.x + row.wide / 2 < middle).length, ids = rest.map(row => row.card.id); ids.splice(at, 0, id);
      if (ids.join() === placed.map(row => row.card.id).join()) return; const { wires } = desk.board!, slots = wires.flatMap((wire, slot) => wire.to === this.card.id && wire.role === 'clip' ? [slot] : []), mine = new Map(slots.map(slot => [wires[slot].from, wires[slot]])); slots.forEach((slot, index) => { wires[slot] = mine.get(ids[index])!; });
    }, moved => { const now = clock.cuts.find(row => row.card.id === id); if (!now?.ready) return; if (moved) clock.seek(now.at); else clock.seek(this.#laid().T(pointOn(this, event)[0])); }, 6);
  };
  #lay = (event: PointerEvent, sound: Laid, edge?: 0 | 1) => {
    const { clock } = this, { placed, X, T, long } = this.#laid(), span = clock.span(sound, placed), from = X(span.at), { wire } = sound;
    this.#drag(event, dx => {
      let { at, seconds, from: into } = span; const whole = span.whole - span.from;
      if (edge === undefined) { at = between(T(from + dx), 0, long - .5); seconds = Math.min(span.loop || wire.put ? span.seconds : whole, long - at); }
      else if (edge === 0) { at = between(T(from + dx), span.loop ? 0 : Math.max(0, span.at - span.from), span.at + span.seconds - .5); into = span.loop ? 0 : span.from + at - span.at; seconds = span.at + span.seconds - at; }
      else seconds = between(T(X(span.at + span.seconds - .001) + dx) - span.at, .5, span.loop ? 1e9 : whole);
      // (It takes hold of the beginning of a cut close by.)
      const near = edge === 1 ? undefined : placed.filter(row => row.ready).map(row => row.at).find(t => Math.abs(X(t) - X(at)) < 9);
      if (near !== undefined) { if (edge === 0) { seconds += at - near; if (!span.loop) into += near - at; } at = near; }
      const cut = clock.cutAt(at, placed)!; wire.put = { id: cut.card.id, off: Math.max(0, at - cut.at), len: seconds, from: Math.max(0, into) };
    }, moved => { if (!moved) clock.seek(T(pointOn(this, event)[0])); });
  };
  /** A caption in the hand: all of it moves, or one of its ends; the film stands where it can be read. Only pressed, its words are to be changed. */
  #word = (event: PointerEvent, line: CaptionLine) => {
    const { clock } = this, { px } = this.#laid(), end = (event.target as HTMLElement).dataset.end, { from, to } = line, { seconds } = clock;
    this.#drag(event, dx => {
      clock.roll(false); const by = dx / px, [a, b] = end === 'a' ? [between(from + by, 0, to - .3), to] : end === 'b' ? [from, between(to + by, from + .3, seconds)] : [between(from + by, 0, seconds - (to - from)), 0]; this.#place(line, a, end ? b : a + to - from);
    }, moved => { if (moved) return; clock.roll(false); clock.seek(Math.min(to - .05, from + (to - from) * .9)); emit(this, 'caption', clock.t); });
  };
  #place(line: CaptionLine, from: number, to: number) { const { clock } = this; clock.write(line, { from, to }); clock.seek(Math.min(to - .05, from + (to - from) * .9)); }
  #wordKeys = (event: KeyboardEvent, line: CaptionLine) => {
    const by = ({ ArrowLeft: -.1, ArrowRight: .1 } as Record<string, number>)[event.key]; if (!by) { if (event.key === 'Enter') { event.preventDefault(); emit(this, 'caption', (line.from + line.to) / 2); } return; }
    event.preventDefault(); event.stopPropagation(); const from = between(line.from + by, 0, this.clock.seconds - (line.to - line.from)); this.desk.boards.checkpoint(); this.#place(line, from, from + line.to - line.from);
  };
  #scrub = (event: PointerEvent) => { if (!event.button) this.clock.seek(this.#laid().T(pointOn(this, event)[0])); };
  #wire(id: string) { return this.desk.board!.wires.find(row => row.to === this.card.id && row.from === id)!; }
  #meets(cut: Cut, seam: typeof SEAMS[number]) {
    const { cuts } = this.clock, before = cuts[cuts.findIndex(row => row.card.id === cut.card.id) - 1]; this.menu = ''; this.desk.edit(() => { const wire = this.#wire(cut.card.id); if (seam === 'cut') delete wire.seam; else wire.seam = seam; });
    if (seam === 'j' && !cut.a) this.desk.toast(say('seamNeedsHead')); if (seam === 'l' && before?.b === before?.all) this.desk.toast(say('seamNeedsTail'));
  }
  #keys = (event: KeyboardEvent) => {
    const at = event.composedPath()[0], by = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[event.key]; if (event.defaultPrevented || at instanceof Element && at.matches('textarea, input, [role=slider]')) return;
    if (by) { event.preventDefault(); this.clock.roll(false); this.clock.seek(this.clock.t + by * (event.shiftKey ? 10 : 1) / 24); }
    else if (event.key === 'Delete' && this.clock.sel) { event.preventDefault(); this.#drop(this.clock.sel); }
  };
  #drop(id: string) { this.clock.roll(false); if (this.clock.sel === id) this.clock.sel = ''; this.desk.unwire(id, this.card.id); }

  // --- what is seen --------------------------------------------------------
  #edges(name: string, press: (event: PointerEvent, end: 0 | 1) => void, keys?: (event: KeyboardEvent, end: 0 | 1) => void) {
    return ([0, 1] as const).map(end => html`<button type="button" class="edge ${end ? 'b' : 'a'}" role="slider" aria-valuenow="0" aria-label=${say(end ? 'endOf' : 'startOf', { name })} title=${say(end ? 'endHint' : 'startHint')} @pointerdown=${(event: PointerEvent) => press(event, end)} @keydown=${keys && ((event: KeyboardEvent) => keys(event, end))}></button>`);
  }
  #cut(cut: Placed, px: number, u: number) {
    const { desk, clock, held } = this, { card, shown, wire } = cut, name = nameOf(desk, card), film = shown && this.films.get(shown.key), wide = cut.all / cut.fps * px, cells = Math.max(1, Math.round(wide / (4.15 * u))), mine = held?.id === card.id;
    return html`<div class="cut ${cut.ready ? '' : 'late'} ${clock.sel === card.id ? 'sel' : ''} ${mine ? 'held' : ''}" style="left:${mine ? held!.x : cut.x}px;width:${cut.wide}px" title=${name} @pointerdown=${(event: PointerEvent) => this.#carry(event, cut)}>${cut.ready
      ? html`<div class="run" style="width:${wide}px;left:${-cut.a / cut.fps * px}px">${film?.strip ? Array.from({ length: cells }, (_, at) => html`<i class=${cut.at + ((at + .5) / cells * cut.all - cut.a) / cut.fps > this.#reached() ? 'waits' : ''} style="background-image:url(${film.strip});background-position:${Math.round((at + .5) / cells * 26 - .5) * 4}% 0"></i>`) : ''}</div>${this.#edges(name, (event, end) => this.#trim(event, cut, end), (event, end) => this.#trimKeys(event, cut, end))}`
      : html`<span>${name}<small>${say(desk.view.working(card) ? 'making' : shown ? 'reading' : 'notYet')}</small></span>`}${cut.ready && desk.view.working(card) ? html`<small class="mute">${say('making')}</small>` : wire.mute || wire.view?.box ? html`<small class="mute">${[...wire.view?.box ? [say('partOnly')] : [], ...wire.mute ? [say('muted')] : []].join(' · ')}</small>` : ''}</div>`;
  }
  #words(X: (t: number) => number, u: number) {
    const { lines } = this.clock;
    return html`<div class="words">${lines.map((line, at) => { const left = X(line.from), next = lines[at + 1], room = next ? X(next.from) - left - .4 * u : Infinity; return html`<button type="button" class="word" data-at=${at} style="left:${left}px;width:${Math.max(.5 * u, X(line.to) - left)}px" title=${say('captionMove')} aria-label=${say('captionLine', { n: at + 1 }) + ': ' + line.text} @pointerdown=${(event: PointerEvent) => this.#word(event, line)} @keydown=${(event: KeyboardEvent) => this.#wordKeys(event, line)}><span style=${styleMap({ width: Number.isFinite(room) ? Math.max(0, room) + 'px' : '', visibility: room < 2.6 * u ? 'hidden' : '' })}>${line.text}</span><i class="a" data-end="a"></i><i class="b" data-end="b"></i></button>`; })}</div>`;
  }
  /** While the film is made larger, what is not reached yet lies in the dark. */
  #reached() { const { desk, card } = this, own = desk.view.result(card), { active } = desk.board!.state || {}; return own?.enlarge && active?.nodeId === card.id && active.share !== undefined ? active.share * this.clock.seconds : Infinity; }
  #lane(sound: Laid, X: (t: number) => number, u: number, placed: Placed[]) {
    const span = this.clock.span(sound, placed), left = X(span.at), wide = Math.max(24, X(span.at + span.seconds - .001) - left), name = nameOf(this.desk, sound.card);
    return html`<div class="lane"><div class="bar" style="--tone:var(--canvas-${kindOf(sound.card)});left:${left}px;width:${wide}px" @pointerdown=${(event: PointerEvent) => this.#lay(event, sound)}><awiw-canvas-wave .shown=${sound.shown} .count=${Math.max(8, Math.round(wide / (.42 * u)))} .from=${sound.skip + span.from} .span=${span.seconds}></awiw-canvas-wave><b>${name}</b>
      ${this.#edges(name, (event, end) => this.#lay(event, sound, end))}<button type="button" class="off" aria-label=${say('drop', { name })} title=${say('drop', { name })} @pointerdown=${(event: Event) => event.stopPropagation()} @click=${() => { this.desk.unwire(sound.card.id, this.card.id); }}>×</button></div></div>`;
  }
  #said(placed: Placed[]) {
    const { clock, desk } = this, at = placed.findIndex(cut => cut.card.id === clock.sel), cut = placed[at], change = (act: (wire: Wire) => void) => { desk.edit(() => act(this.#wire(cut.card.id))); };
    return html`<div class="say">${placed.some(row => row.ready) ? html`<button type="button" class="play" @click=${() => { clock.roll(); }}></button><span class="now"></span>` : ''}${cut ? html`<b>${say('cutNo', { n: at + 1, name: nameOf(desk, cut.card) })}</b>${cut.ready ? html`<span>${say('seconds', { n: cut.seconds.toFixed(2) })} (${(cut.a / cut.fps).toFixed(2)}~${(cut.b / cut.fps).toFixed(2)})</span>
        ${cut.wire.use ? html`<button type="button" @click=${() => change(wire => { delete wire.use; })}>${say('cutWhole')}</button>` : ''}<button type="button" @click=${() => change(wire => { if (wire.mute) delete wire.mute; else wire.mute = true; })}>${say(cut.wire.mute ? 'soundOn' : 'soundOff')}</button><button type="button" @click=${() => emit(this, 'part', cut.card.id)}>${say('part')}</button>` : ''}
        <button type="button" @click=${() => desk.open(cut.card.id)}>${say('openCard')}</button><button type="button" @click=${() => this.#drop(cut.card.id)}>${say('takeOff')}</button>` : placed.length ? html`<span>${say(this.scripting ? 'captionHint' : 'joinHint')}</span>` : ''}</div>`;
  }
  protected updated() { this.clock.show(); }
  render() {
    if (!this.offsetWidth) { requestAnimationFrame(() => this.requestUpdate()); return ''; }
    const { placed, px, u, X, end } = this.#laid(), { menu } = this, chosen = placed.find(cut => cut.card.id === menu);
    return html`<div class="reel ${this.trimming ? 'still' : ''}" @pointerdown=${this.#scrub}>${repeat(placed, cut => cut.wire.id, cut => this.#cut(cut, px, u))}
        ${placed.slice(1).map(cut => { const how = say('seam.' + (cut.wire.seam || 'cut')); return html`<button type="button" class="seam ${cut.wire.seam ? 'on' : ''}" style="left:${cut.x - .25 * u}px" title=${how} aria-label=${say('seamOf', { name: nameOf(this.desk, cut.card), how })} aria-expanded=${menu === cut.card.id} @pointerdown=${(event: Event) => event.stopPropagation()} @click=${() => { this.menu = menu === cut.card.id ? '' : cut.card.id; }}></button>`; })}
        ${chosen ? html`<div class="menu" style="left:${Math.max(0, chosen.x - 6 * u)}px" @pointerdown=${(event: Event) => event.stopPropagation()}>${SEAMS.map(seam => html`<button type="button" aria-pressed=${(chosen.wire.seam || 'cut') === seam} @click=${() => this.#meets(chosen, seam)}>${say('seam.' + seam)}</button>`)}</div>` : ''}
        <button type="button" class="more ${placed.length ? '' : 'first'}" style="left:${end}px" title=${say('joinAdd')} aria-label=${say('joinAdd')} @pointerdown=${(event: Event) => event.stopPropagation()} @click=${() => emit(this, 'add', end)}>+${placed.length ? '' : ' ' + say('joinAdd')}</button>${placed.some(cut => cut.ready) ? html`<b class="head"></b>` : ''}</div>
      ${this.written ? this.#words(X, u) : ''}${this.clock.sounds.map(sound => this.#lane(sound, X, u, placed))}${this.#said(placed)}`;
  }
}
customElements.define('awiw-canvas-join-line', JoinLine);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-join-line': JoinLine } }
