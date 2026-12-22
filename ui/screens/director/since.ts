// How long something has been going on, counted on screen every second.
import { css, LitElement } from 'lit';
import { base } from '../../parts/base.ts';
import { clock } from './rules.ts';

export class CanvasSince extends LitElement {
  static properties = { from: {} };
  /** When it began, as the server wrote it. */
  declare from: string;
  static styles = [base, css`:host { display: inline; font: inherit; color: inherit; font-variant-numeric: tabular-nums; }`];
  #beat?: ReturnType<typeof setInterval>;
  connectedCallback() { super.connectedCallback(); this.#beat = setInterval(() => this.requestUpdate(), 1000); }
  disconnectedCallback() { super.disconnectedCallback(); clearInterval(this.#beat); }
  render() { return clock(Math.max(0, (Date.now() - (Date.parse(this.from) || Date.now())) / 1000)); }
}
customElements.define('awiw-canvas-since', CanvasSince);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-since': CanvasSince } }
