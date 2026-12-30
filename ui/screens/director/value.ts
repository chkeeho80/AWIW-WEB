// One value of an opened card, large and plain: a number is dragged sideways or typed, one of a few is chosen from a small list.
import { css, html, LitElement } from 'lit';
import { base, emit } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import { say } from './direct.ts';

type Range = { min: number; max: number; by: number };
export class CardValue extends LitElement {
  static properties = { label: {}, value: {}, shown: {}, range: { attribute: false }, choices: { attribute: false }, differs: { type: Boolean, reflect: true }, held: { state: true }, open: { state: true }, typing: { state: true }, small: { type: Boolean, reflect: true } };
  declare label: string;
  declare value: string | number;
  /** What is written, where it is not the value itself. */
  declare shown: string;
  declare range?: Range;
  declare choices?: { value: string; label: string }[];
  /** Another result's, unlike the card's own. */
  declare differs: boolean;
  declare held: number | null;
  declare open: boolean;
  declare typing: boolean;
  declare small: boolean;
  static styles = [base, css`
    :host { position: relative; display: block; }
    button { display: block; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; line-height: 1.15; cursor: pointer; touch-action: none; }
    .number { cursor: ew-resize; }
    small { display: block; margin-bottom: calc(var(--u) * .15); color: var(--canvas-soft); font-size: var(--font-size-open-note); white-space: nowrap; }
    b, input { display: block; font-size: var(--font-size-open-value); font-weight: var(--weight-medium); letter-spacing: -.02em; font-variant-numeric: tabular-nums; transition: color var(--duration-fast); white-space: nowrap; }
    :host([small]) :is(b, input) { font-size: var(--font-size-open-text); }
    button:hover b { color: var(--canvas-accent); }
    :host([differs]) b { color: var(--canvas-warm); }
    input { width: 5em; padding: 0; border: 0; border-radius: var(--radius-4); outline: none; background: var(--canvas-hover); color: var(--canvas-ink); line-height: 1.15; }
    button[popovertarget] { anchor-name: --value; }
    /* (A native popover: the card's own scrolling column would cut it off.) */
    .menu { position-anchor: --value; position-try-fallbacks: flip-block; inset: auto; top: anchor(bottom); left: anchor(left); min-width: anchor-size(width); max-height: calc(var(--u) * 20); margin: calc(var(--u) * .3) 0 calc(var(--u) * .3) calc(var(--u) * -.8); border: 0; color: inherit; padding: calc(var(--u) * .4); overflow: auto; scrollbar-width: thin; border-radius: var(--radius-open-field); background: var(--canvas-panel); box-shadow: var(--shadow-open-menu); }
    .menu button { width: 100%; padding: calc(var(--u) * .45) var(--u); border-radius: var(--radius-open-small); font-size: var(--font-size-open-small); font-weight: var(--weight-medium); white-space: nowrap; }
    .menu button:hover, .menu [aria-selected=true] { background: var(--canvas-hover); }
  `];
  constructor() { super(); this.held = null; this.addEventListener('keydown', event => { if (this.open && event.key === 'Escape') event.stopPropagation(); }); }
  /** The value as a number; what is empty or no number stands at the lowest. */
  get #now() { const value = Number(this.value ?? ''); return String(this.value ?? '').trim() && Number.isFinite(value) ? value : this.range!.min; }
  #give(value: string | number) { this.held = null; if (String(value) !== String(this.value)) emit(this, 'value', value); }
  #fit(value: number) { const { min, max, by } = this.range!, places = String(by).split('.')[1]?.length || 0; return Number(Math.min(max, Math.max(min, min + Math.round((value - min) / by) * by)).toFixed(places)); }
  #down = (event: PointerEvent) => {
    if (event.button || !this.range) return;
    const button = event.currentTarget as HTMLElement, { min, max, by } = this.range, from = this.#now, x = event.clientX, step = Math.max(3, 340 / ((max - min) / by)) * readUiScale(window);
    let moved = false;
    button.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => { moved ||= Math.abs(next.clientX - x) > 3; if (moved) this.held = this.#fit(from + Math.round((next.clientX - x) / step) * by); };
    const done = (end: PointerEvent) => { button.removeEventListener('pointermove', move); button.removeEventListener('pointerup', done); button.removeEventListener('pointercancel', done); if (end.type === 'pointercancel') this.held = null; else if (moved) this.#give(this.held ?? from); else this.#type(); };
    button.addEventListener('pointermove', move); button.addEventListener('pointerup', done); button.addEventListener('pointercancel', done);
  };
  #type() { this.typing = true; void this.updateComplete.then(() => this.renderRoot.querySelector('input')?.select()); }
  #typed = (event: Event) => { if (!this.typing) return; this.typing = false; const text = (event.target as HTMLInputElement).value, value = Number(text); if (text.trim() && Number.isFinite(value)) this.#give(this.#fit(value)); };
  #keys = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (this.range && by) { event.preventDefault(); this.#give(this.#fit(this.#now + by * this.range.by)); }
    else if (this.range && event.key === 'Enter') { event.preventDefault(); this.#type(); }
  };
  #typeKeys = (event: KeyboardEvent) => { event.stopPropagation(); if (event.key === 'Escape') { this.typing = false; } else if (event.key === 'Enter') (event.target as HTMLElement).blur(); };
  #pick = (value: string) => () => { this.renderRoot.querySelector<HTMLElement>('.menu')!.hidePopover(); this.#give(value); };
  render() {
    const said = this.held !== null ? String(this.held) : this.shown || String(this.value ?? '');
    if (this.typing) return html`<small>${this.label}</small><input inputmode="decimal" aria-label=${this.label} .value=${String(this.value ?? '')} @blur=${this.#typed} @keydown=${this.#typeKeys}>`;
    if (this.range) return html`<button type="button" class="number" role="slider" aria-label=${this.label} aria-valuemin=${this.range.min} aria-valuemax=${this.range.max} aria-valuenow=${this.#now} aria-valuetext=${said} title=${say('dragHint')} @pointerdown=${this.#down} @keydown=${this.#keys}><small>${this.label}</small><b>${said}</b></button>`;
    return html`<button type="button" popovertarget="menu" aria-haspopup="listbox" aria-expanded=${Boolean(this.open)} title=${say('pickHint')}><small>${this.label}</small><b>${said}</b></button>
      <div id="menu" class="menu" popover @toggle=${(event: ToggleEvent) => { this.open = event.newState === 'open'; }}><div role="listbox" aria-label=${this.label}>${this.choices!.map(row => html`<button type="button" role="option" aria-selected=${row.value === String(this.value)} @click=${this.#pick(row.value)}>${row.label}</button>`)}</div></div>`;
  }
}
customElements.define('awiw-card-value', CardValue);
declare global { interface HTMLElementTagNameMap { 'awiw-card-value': CardValue } }
