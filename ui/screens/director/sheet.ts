// An opened song, voice or sound: its words are what is seen. While it is played they are read along, each line lit when it is
// really heard — measured from the sound itself, and left unlit where that is not known.
import { css, html } from 'lit';
import type { Card, Song, Take } from '../../data/director-types.ts';
import { shownTake } from '../../data/director-board.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { kindOf } from '../../../shared/canvas-direct.js';
import { linesIn, linesSaid } from '../../../shared/canvas-direct-sound.js';
import { heardSong, say } from './direct.ts';
import { DeskPart, deskStyles } from './part.ts';

const PARTS: [string, string][] = [['verse', 'Verse'], ['chorus', 'Chorus'], ['bridge', 'Bridge'], ['inst', 'Instrumental'], ['outro', 'Outro']];
/** A song's heading, as its model reads it: "[Chorus]". */
const heading = (line: string) => /^\s*\[([^\]]*)\]\s*$/.exec(line)?.[1];
const named = (tag: string) => { const part = PARTS.find(row => row[1].toLowerCase() === tag.trim().toLowerCase()); return part ? say('part.' + part[0]) : tag; };

/** What is read along while it plays: the words as they stand, and when each line of them is heard. */
type Said = { settings: Take['settings']; lines?: Take['lines'] };

export class CanvasSheet extends DeskPart {
  static properties = { card: { attribute: false }, take: { attribute: false }, media: { attribute: false }, playing: { type: Boolean, reflect: true }, lit: { state: true }, measuring: { state: true } };
  declare card: Card;
  /** The take the pointer rests on. */
  declare take: Take | null;
  declare media: HTMLMediaElement | null;
  declare playing: boolean;
  /** The line that is heard now. */
  declare lit: number;
  declare measuring: boolean;
  static styles = [base, deskStyles, css`
    :host { position: absolute; inset: 0; --at: var(--canvas-song); }
    :host([data-kind=voice]) { --at: var(--canvas-voice); }
    :host([data-kind=sound]) { --at: var(--canvas-sound); }
    .glow { position: absolute; inset: 0; background: radial-gradient(70% 55% at 50% 100%, color-mix(in srgb, var(--at) 24%, transparent), transparent); }
    textarea, .sung { position: absolute; inset: 0; width: 100%; height: 100%; padding: calc(var(--u) * 2.2) calc(var(--u) * 2.4); overflow: auto; scrollbar-width: none; border: 0; outline: none; background: none; font-size: var(--font-size-open-ask); font-weight: var(--weight-medium); line-height: 1.75; letter-spacing: -.01em; overflow-wrap: break-word; word-break: keep-all; resize: none; user-select: text; transition: opacity .3s; }
    :host(:not([data-kind=song])) :is(textarea, .sung) { font-size: var(--font-size-open-title); line-height: 1.6; }
    :host([data-kind=song]) textarea { height: calc(100% - var(--u) * 4); }
    textarea::placeholder { color: var(--canvas-ink); opacity: .36; }
    .parts { position: absolute; left: calc(var(--u) * 2.1); bottom: var(--u); display: flex; gap: calc(var(--u) * .2); transition: opacity .3s; }
    .parts button { padding: calc(var(--u) * .45) calc(var(--u) * .6); border: 0; border-radius: var(--radius-open-small); background: none; color: var(--canvas-soft); font-size: var(--font-size-open-small); font-weight: var(--weight-medium); cursor: pointer; }
    .parts button:hover { color: var(--canvas-ink); }
    .sung { opacity: 0; pointer-events: none; cursor: pointer; }
    :host([playing]) .sung { opacity: 1; pointer-events: auto; }
    :host([playing]) :is(textarea, .parts) { opacity: 0; pointer-events: none; }
    .sung :is(p, span) { transform-origin: 0 50%; transition: color .35s, transform .5s var(--ease-out); }
    .timed :is(p, span) { color: color-mix(in srgb, var(--canvas-ink) 34%, transparent); }
    .timed .past { color: color-mix(in srgb, var(--canvas-ink) 62%, transparent); }
    .timed .lit { color: var(--canvas-ink); }
    .timed p.lit { transform: scale(1.12); }
    .sung small { display: block; color: var(--at); font-size: var(--font-size-open-small); line-height: 2.6; }
    .hear { position: absolute; left: calc(var(--u) * 2); bottom: calc(var(--u) * 1.4); padding: calc(var(--u) * .6) calc(var(--u) * 1.2); border: 0; border-radius: var(--radius-pill); background: var(--canvas-glass-lit); color: var(--canvas-ink); font-size: var(--font-size-open-small); font-weight: var(--weight-medium); cursor: pointer; transition: opacity .3s, background .2s; }
    .hear:hover { background: color-mix(in srgb, var(--at) 38%, transparent); }
    :host([playing]) .hear { opacity: 0; pointer-events: none; }
    .state { position: absolute; right: calc(var(--u) * 1.6); bottom: calc(var(--u) * 1.3); padding: calc(var(--u) * .35) calc(var(--u) * .9); border-radius: var(--radius-pill); background: var(--canvas-glass-lit); color: var(--canvas-soft); font-size: var(--font-size-open-note); }
    @container style(--motion:reduced) { textarea, .sung, .sung *, .parts, .hear { transition: none; } }
  `];
  #frame = 0; #heard: HTMLMediaElement | null = null;
  constructor() { super(); this.take = null; this.media = null; this.playing = this.measuring = false; this.lit = -1; }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.#frame); this.#listen(null); }
  focusWords() { const field = this.renderRoot.querySelector('textarea'); field?.focus({ preventScroll: true }); }
  /** What is on the card: the take under the pointer, else the one it shows; of a song brought in, its words as they are written there. */
  get #shown(): Said | null { return this.take || shownTake(this.desk.board!, this.card.id) || this.#brought; }
  /** A song brought in from outside: its words are written down as they are heard, and put right or written by the person. */
  get #holds() { return this.#song && this.desk.view.holds(this.card); }
  #known: Song | null = null; #brought: Said | null = null;
  #readBrought() {
    this.#known = this.#holds ? heardSong(this.desk, this.card) : null; const lines = this.#known?.lines || [], lyrics = !this.#holds ? '' : this.card.settings?.lyrics || (this.card.settings?.lyrics === '' && (this.renderRoot as ShadowRoot).activeElement?.matches('textarea') ? '' : lines.map(line => line.text).join('\n'));
    this.#brought = this.#holds ? { settings: { lyrics }, ...(lines.length ? { lines: linesIn(lines, linesSaid(lyrics)).map((line: typeof lines[number] | null) => line && [line.from, line.to]) as Take['lines'] } : {}) } : null;
  }
  get #song() { return kindOf(this.card) === 'song'; }
  willUpdate() { this.dataset.kind = kindOf(this.card); this.#readBrought(); if (this.media !== this.#heard) this.#listen(this.media); }
  #listen(media: HTMLMediaElement | null) {
    for (const name of ['play', 'pause', 'ended']) { this.#heard?.removeEventListener(name, this.#turn); media?.addEventListener(name, this.#turn); }
    this.#heard = media; this.playing = Boolean(media && !media.paused);
  }
  #turn = () => { this.playing = Boolean(this.media && !this.media.paused); cancelAnimationFrame(this.#frame); if (this.playing) { this.#measure(); this.#follow(); } };
  /** When each line is heard is read from the sound once, the first time it is played. */
  #measure() {
    const take = shownTake(this.desk.board!, this.card.id) || this.#brought, { kind } = this.dataset; if (this.measuring || !take || take.lines || this.#known || kind === 'sound' || !this.#lines(take).length) return;
    this.measuring = true; void this.desk.boards.times(this.card.id).catch(() => { /* read without the light */ }).finally(() => { this.measuring = false; });
  }
  /** The words of a song brought in are listened for when it is asked for: the computer works on it for half a minute. */
  #hear = () => { this.measuring = true; void this.desk.boards.times(this.card.id).catch(this.desk.report).finally(() => { this.measuring = false; }); };
  #lines(take: Said) { return linesSaid((this.#song ? take.settings.lyrics : take.settings.prompt) || '', this.#song); }
  #follow = () => {
    this.#frame = requestAnimationFrame(this.#follow);
    const now = this.media!.currentTime, lit = (this.#shown?.lines || []).reduce((last, row, at) => row && row[0] <= now + .08 ? at : last, -1); if (lit === this.lit) return;
    this.lit = lit; void this.updateComplete.then(() => this.renderRoot.querySelector('.lit')?.scrollIntoView({ block: 'center', behavior: motionReduced() ? 'auto' : 'smooth' }));
  };
  #typed = (event: Event) => { const { value } = event.target as HTMLTextAreaElement; this.desk.setValues(this.card, this.#song ? { lyrics: value } : { prompt: value }); };
  #part(tag: string) {
    const field = this.renderRoot.querySelector('textarea')!, { value, selectionStart: at, selectionEnd: to } = field, before = value.slice(0, at), gap = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n', added = `${gap}[${tag}]\n`;
    field.value = before + added + value.slice(to); field.selectionStart = field.selectionEnd = at + added.length; field.dispatchEvent(new Event('input')); field.focus();
  }
  #sung(take: Said) {
    const { lines } = take, state = (at: number) => !lines ? '' : at === this.lit ? 'lit' : at < this.lit ? 'past' : ''; let at = -1;
    const rows = this.#song ? (take.settings.lyrics || '').split('\n').map(line => { const head = heading(line); if (head !== undefined) return html`<small>${named(head)}</small>`; if (!line.trim()) return html`<br>`; at += 1; return html`<p class=${state(at)}>${line}</p>`; })
      : html`<p>${this.#lines(take).map((line, index) => html`<span class=${state(index)}>${line} </span>`)}</p>`;
    return html`<div class="sung ${lines ? 'timed' : ''}" @click=${() => this.media?.pause()}>${rows}</div>${this.measuring && this.playing ? html`<span class="state">${say(this.#song ? 'timing' : 'timingSaid')}</span>` : ''}`;
  }
  render() {
    const kind = kindOf(this.card), values = this.take?.settings || this.card.settings || {}, shown = this.#shown, held = this.desk.view.holds(this.card), still = Boolean(this.take) || held && !this.#holds, words = this.#holds ? 'brought' : kind, wordless = this.#holds && !this.#lines(this.#brought!).length;
    return html`<div class="glow"></div>${held && !this.#holds ? '' : html`<textarea aria-label=${say('sheet.' + words)} placeholder=${say(wordless && this.#known?.timing === 'no lyrics' ? 'sheet.unsung' : 'sheet.' + words)} spellcheck="false" ?readonly=${still} .value=${(this.#holds ? this.#brought!.settings.lyrics : this.#song ? values.lyrics : values.prompt) || ''} @input=${this.#typed} @blur=${() => this.requestUpdate()}></textarea>
      ${this.measuring && !this.playing ? html`<span class="state">${say(wordless ? 'hearing' : 'timing')}</span>` : this.#holds && !this.#known ? html`<button type="button" class="hear" @click=${this.#hear}>${say(wordless ? 'hearWords' : 'placeWords')}</button>` : ''}
      ${this.#song && !still && !held ? html`<div class="parts">${PARTS.map(([key, tag]) => html`<button type="button" @click=${() => this.#part(tag)}>+ ${say('part.' + key)}</button>`)}</div>` : ''}
      ${shown && kind !== 'sound' && this.#lines(shown).length ? this.#sung(shown) : ''}`}`;
  }
}
customElements.define('awiw-canvas-sheet', CanvasSheet);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-sheet': CanvasSheet } }
