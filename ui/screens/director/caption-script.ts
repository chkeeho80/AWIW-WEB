// The captions of a joined film as its script: every line with its time, what was said and what will be written, in a language and a
// lettering that are seen on the picture beside it. Nothing is made here: the film takes them when it is made.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { CaptionLine, Card, Settings } from '../../data/director-types.ts';
import { captionsSaid } from '../../../shared/canvas-direct-join.js';
import { CAPTION_LOOKS } from '../../../shared/caption-looks.js';
import { base, emit } from '../../parts/base.ts';
import { say } from './direct.ts';
import { sends } from './hand.ts';
import type { JoinClock } from './join-clock.ts';
import { faceOf } from './join-words.ts';
import { sideStyles } from './open-card-styles.ts';
import { DeskPart, deskStyles } from './part.ts';

/** The languages offered, by their own names; any other is typed. */
const LANGUAGES = ['', 'English', '日本語', '中文', 'Español'], keyOf = ({ card, nth, said }: CaptionLine) => [card, nth, said].join('\n');
const clockOf = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

export class CaptionScript extends DeskPart {
  static properties = { card: { attribute: false }, clock: { attribute: false }, naming: { state: true }, turning: { state: true }, trouble: { state: true } };
  declare card: Card;
  declare clock: JoinClock;
  /** Another language is being typed. */
  declare naming: boolean;
  /** It is being put into the chosen language; why that did not work. */
  declare turning: boolean;
  declare trouble: string;
  static styles = [base, deskStyles, sideStyles, css`
    :host { display: flex; flex-direction: column; height: 100%; font-size: var(--font-size-open-small); line-height: 1.5; pointer-events: auto; }
    .langs { display: flex; flex-wrap: wrap; align-items: baseline; gap: calc(var(--u) * .25) calc(var(--u) * 1.25); font-size: var(--font-size-open-text); }
    .langs button, .looks button { color: var(--canvas-soft); font-weight: var(--weight-medium); transition: color .2s; }
    .langs button:hover, .looks button:hover { color: var(--canvas-ink); }
    .langs [aria-pressed=true], .looks [aria-pressed=true] { color: var(--canvas-caption); }
    .langs input { width: calc(var(--u) * 9); padding: 0; border: 0; outline: none; background: none; color: var(--canvas-caption); font-weight: var(--weight-medium); user-select: text; }
    .by { min-height: 1.5em; margin: calc(var(--u) * .35) 0 calc(var(--u) * .7); color: var(--canvas-soft); font-size: var(--font-size-open-note); }
    .by.bad { color: var(--canvas-warm); }
    .by button { margin-left: calc(var(--u) * .5); color: var(--canvas-ink); font-weight: var(--weight-medium); }
    .lines { flex: 1; min-height: 0; margin-left: calc(var(--u) * -1); overflow: hidden auto; scrollbar-width: none; }
    .line { position: relative; padding: calc(var(--u) * .42) calc(var(--u) * 2.1) calc(var(--u) * .5) calc(var(--u) * 4.6); border-radius: var(--radius-open-small); opacity: .62; cursor: text; transition: opacity .3s; }
    .line:is(:hover, .now, :focus-within) { opacity: 1; }
    time { position: absolute; left: var(--u); top: calc(var(--u) * .78); color: var(--canvas-soft); font-size: var(--font-size-open-note); font-variant-numeric: tabular-nums; }
    .now time { color: var(--canvas-caption); }
    .line textarea { min-height: 0; max-height: none; padding: 0; border-radius: 0; background: none; font-size: var(--font-size-open-model); font-weight: var(--weight-medium); letter-spacing: -.015em; line-height: 1.5; resize: none; caret-color: var(--canvas-caption); transition: opacity .35s, filter .35s; }
    .line textarea:focus { background: none; }
    .turning textarea { opacity: .25; filter: blur(5px); }
    .line small { display: block; }
    .off { position: absolute; right: calc(var(--u) * .5); top: calc(var(--u) * .6); width: calc(var(--u) * 1.5); height: calc(var(--u) * 1.5); color: var(--canvas-soft); font-size: var(--font-size-open-text); line-height: 1; opacity: 0; }
    .line:hover .off, .off:focus-visible { opacity: 1; }
    .off:hover { color: var(--canvas-ink); }
    .more { margin: calc(var(--u) * .4) 0 0 calc(var(--u) * 4.6); }
    .none { margin: calc(var(--u) * .4) 0 0 var(--u); }
    .looks { display: flex; flex-wrap: wrap; align-items: baseline; gap: calc(var(--u) * .3) calc(var(--u) * 1.5); margin: calc(var(--u) * .9) 0 calc(var(--u) * 1.1); font-size: var(--font-size-open-model); }
    .looks [data-look=plain] { font-size: var(--font-size-open-text); font-weight: var(--weight-bold); }
    .looks [data-look=hand] { font-size: var(--font-size-open-value); }
    @keyframes come { from { opacity: 0; transform: translateX(calc(var(--u) * 1.6)); } }
    @container style(--motion:full) { :host { animation: come .42s var(--ease-out); } }
    @container style(--motion:reduced) { .line, .line textarea, .langs button, .looks button { transition: none; } }
  `];
  #asked = ''; #near = '';
  constructor() { super(); this.naming = this.turning = false; this.trouble = ''; }
  protected get live() { return Boolean(this.desk.board && this.desk.view.card(this.card.id)); }
  get #own(): Settings { return this.card.settings || {}; }
  #set(values: Partial<Settings>) { this.desk.setValues(this.card, values); this.clock.told(); }

  // --- the languages -------------------------------------------------------
  protected updated() {
    const { captionLang: lang = '' } = this.#own, waits = this.clock.lines.filter(line => line.waits && line.text.trim()).map(keyOf).join(); if (!lang || !waits || this.turning || this.trouble) return;
    const asked = lang + waits; if (asked !== this.#asked) { this.#asked = asked; void this.#translate(lang); }
  }
  async #translate(lang: string) {
    this.turning = true; this.trouble = '';
    try {
      const said = await this.desk.boards.translate(this.card.id), now = this.live && this.desk.view.card(this.card.id);
      // (Words the person wrote meanwhile stay theirs.)
      if (now && said && now.settings?.captionLang === lang) { const open = new Set(this.clock.lines.filter(line => line.waits).map(keyOf)); this.desk.setValues(now, captionsSaid(now.settings, { by: said.by, lines: said.lines.filter(line => open.has(keyOf(line))) })); }
    } catch (error) { this.trouble = error instanceof Error ? error.message : String(error); }
    this.turning = false; this.clock.told();
  }
  #speak(lang: string) { this.naming = false; this.trouble = ''; this.#asked = ''; if (lang !== (this.#own.captionLang || '')) { this.desk.boards.checkpoint(); this.#set({ captionLang: lang || undefined, captionBy: undefined }); } }
  #named = (event: Event) => { if (!this.naming) return; const name = (event.target as HTMLInputElement).value.trim().slice(0, 40); this.naming = false; if (name) this.#speak(name); };

  // --- the lines -----------------------------------------------------------
  /** The film stands where this line can be read. */
  #to = ({ from, to }: CaptionLine) => { this.clock.roll(false); this.clock.seek(Math.min(to - .05, from + (to - from) * .9)); };
  /** Goes to the line that is there at this moment of the film, and its words can be changed. */
  focusAt(t: number) { const { lines } = this.clock, at = lines.findIndex(line => t >= line.from && t < line.to + .5); if (at >= 0) this.#focus(at); }
  #focus(at: number) { void this.updateComplete.then(() => this.renderRoot.querySelectorAll<HTMLElement>('.line textarea')[at]?.focus()); }
  #write = (line: CaptionLine, event: Event) => { const field = event.target as HTMLTextAreaElement; if (!field.dataset.wrote) { field.dataset.wrote = '1'; this.desk.boards.checkpoint(); } this.clock.write(line, { words: { [this.#own.captionLang || '']: field.value.replaceAll('\n', ' ').slice(0, 400) } }); };
  #left = (line: CaptionLine, event: Event) => { const field = event.target as HTMLTextAreaElement; delete field.dataset.wrote; if (!line.said && !field.value.trim()) this.clock.write(line, { gone: true }); };
  #keys = (at: number, event: KeyboardEvent) => { if (!sends(event)) return; event.preventDefault(); if (at + 1 < this.clock.lines.length) this.#focus(at + 1); else (event.target as HTMLElement).blur(); };
  #add = () => {
    const { clock, desk } = this, { lines, seconds } = clock, t = Math.max(0, Math.min(clock.t, seconds - 1.2)), cut = clock.cutAt(t); if (!cut) return;
    const next = lines.find(line => line.from > t + .3), line: CaptionLine = { card: cut.card.id, nth: crypto.randomUUID(), said: '', text: '', from: t, to: Math.min(seconds, next?.from ?? Infinity, t + 2) };
    clock.roll(false); desk.boards.checkpoint(); clock.write(line, { words: { [this.#own.captionLang || '']: '' }, from: line.from, to: line.to }); this.requestUpdate(); this.#focus(clock.lines.findIndex(row => row.nth === line.nth));
  };
  /** Called with every picture on the screen: the line that is read now. */
  mark() {
    const { clock } = this, now = clock.lineNow, key = now ? keyOf(now) : ''; if (key === this.#near) return; this.#near = key;
    for (const row of this.renderRoot.querySelectorAll<HTMLElement>('.line')) { const on = row.dataset.key === key; row.classList.toggle('now', on); if (on && clock.running) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }

  // --- what is seen --------------------------------------------------------
  #by(lang: string, lines: CaptionLine[]) {
    if (this.turning) return html`<p class="by" role="status">${say('captionTurns')}</p>`;
    if (this.trouble) return html`<p class="by bad" role="alert">${this.trouble}<button type="button" @click=${() => void this.#translate(lang)}>${say('captionRetry')}</button></p>`;
    return html`<p class="by">${!lang ? say('captionAsSaid') : this.#own.captionBy && lines.some(line => line.said) ? say('captionBy', { name: this.#own.captionBy }) : ''}</p>`;
  }
  #line(line: CaptionLine, at: number, lang: string) {
    return html`<div class="line ${keyOf(line) === this.#near ? 'now' : ''} ${this.turning && line.waits ? 'turning' : ''}" data-key=${keyOf(line)} @click=${(event: Event) => { if (!(event.target as Element).closest('.off')) this.#focus(at); }}><time>${clockOf(line.from)}</time>
      <textarea rows="1" maxlength="400" spellcheck="false" aria-label=${say('captionLine', { n: at + 1 })} .value=${line.text} @focus=${() => this.#to(line)} @input=${(event: Event) => this.#write(line, event)} @blur=${(event: Event) => this.#left(line, event)} @keydown=${(event: KeyboardEvent) => this.#keys(at, event)}></textarea>${lang && line.said ? html`<small>${line.said}</small>` : ''}
      <button type="button" class="off" title=${say('captionOff')} aria-label=${say('captionOff')} @click=${() => { this.desk.boards.checkpoint(); this.clock.write(line, { gone: true }); }}>×</button></div>`;
  }
  render() {
    const { clock } = this, { captionLang: lang = '', captionLook: look = 'plain' } = this.#own, { lines } = clock, offered = LANGUAGES.includes(lang) ? LANGUAGES : [...LANGUAGES, lang];
    return html`<div class="langs">${offered.map(name => html`<button type="button" aria-pressed=${name === lang} @click=${() => this.#speak(name)}>${name || say('captionSaid')}</button>`)}
        ${this.naming ? html`<input maxlength="40" aria-label=${say('captionOther')} placeholder=${say('captionOtherName')} @blur=${this.#named} @keydown=${(event: KeyboardEvent) => { event.stopPropagation(); if (event.key === 'Escape') this.naming = false; else if (sends(event)) (event.target as HTMLElement).blur(); }}>` : html`<button type="button" title=${say('captionOtherHint')} @click=${() => { this.naming = true; void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.langs input')?.focus()); }}>${say('captionOther')}</button>`}</div>
      ${this.#by(lang, lines)}
      <div class="lines">${clock.words ? lines.length ? '' : html`<p class="calm none">${say('captionNone')}</p>` : html`<p class="calm none" role="status">${say('captionListens')}</p>`}${repeat(lines, keyOf, (line, at) => this.#line(line, at, lang))}${clock.words ? html`<button type="button" class="quiet more" @click=${this.#add}>${say('captionAdd')}</button>` : ''}</div>
      <div class="looks" role="group" aria-label=${say('captionLook')}>${Object.keys(CAPTION_LOOKS).map(id => html`<button type="button" data-look=${id} style=${id === 'plain' ? '' : `font-family:${faceOf(CAPTION_LOOKS[id as 'film'].font)}`} aria-pressed=${id === look} @pointerenter=${() => { clock.trying = id; }} @pointerleave=${() => { clock.trying = ''; }} @click=${() => this.#set({ captionLook: id === 'plain' ? undefined : id })}>${say('look.' + id)}</button>`)}</div>
      <div class="doing"><button type="button" class="go" @click=${() => emit(this, 'done')}>${say('captionDone')}</button><button type="button" class="quiet" @click=${() => { this.desk.boards.checkpoint(); this.#set({ captions: undefined }); emit(this, 'done'); }}>${say('captionsOff')}</button></div>`;
  }
}
customElements.define('awiw-canvas-script', CaptionScript);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-script': CaptionScript } }
