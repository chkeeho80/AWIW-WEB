// How far a long job is: the step it is on, "m of n" and a bar. Only the step name is read out when it changes.
import { LitElement, css, html } from 'lit';
import { base } from '../base.ts';

export class Progress extends LitElement {
  static properties = {
    heading: {}, count: {}, value: { type: Number }, max: { type: Number }, barLabel: { attribute: 'bar-label' },
  };
  /** The step the job is on, in words. */
  declare heading: string;
  /** "3 of 10 steps", in words. */
  declare count: string;
  declare value: number;
  declare max: number;
  declare barLabel: string;

  constructor() { super(); this.heading = ''; this.count = ''; this.value = 0; this.max = 0; this.barLabel = ''; }

  static styles = [base, css`
    header { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--spacing-4) var(--spacing-12); }
    strong { font-weight: var(--weight-medium); }
    small { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    progress { display: block; width: 100%; height: 4px; margin: var(--spacing-12) 0; border: 0; border-radius: var(--radius-pill); overflow: hidden; background: var(--color-line); appearance: none; }
    progress::-webkit-progress-bar { background: var(--color-line); }
    progress::-webkit-progress-value { background: var(--color-accent); transition: width var(--duration-base) var(--ease-out); }
  `];

  render() {
    return html`<header><strong aria-live="polite">${this.heading}</strong><small>${this.count}</small></header>
      ${this.max ? html`<progress max=${this.max} .value=${this.value} aria-label=${this.barLabel}></progress>` : ''}`;
  }
}
customElements.define('awiw-progress', Progress);
declare global { interface HTMLElementTagNameMap { 'awiw-progress': Progress } }
