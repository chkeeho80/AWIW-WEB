// A sound seen as bars, as loud as they are high: the whole of it, or the stretch asked for.
import { css, html, LitElement } from 'lit';
import type { Shown } from '../../data/director-types.ts';
import type { Heard } from './reel.ts';
import { soundOf } from './reel.ts';

export class CanvasWave extends LitElement {
  static properties = { shown: { attribute: false }, count: { type: Number }, from: { type: Number }, span: { type: Number }, heard: { state: true } };
  declare shown: Shown | null;
  /** How many bars. */
  declare count: number;
  /** Seconds into the sound it begins at, and how many it shows; past the end it begins again. */
  declare from: number;
  declare span: number;
  declare heard: Heard | null;
  static styles = css`:host { display: block; min-width: 0; height: 100%; } svg { display: block; width: 100%; height: 100%; } path { fill: currentColor; }`;
  #key = '';
  constructor() { super(); this.shown = this.heard = null; this.count = 200; this.from = 0; this.span = 0; }
  willUpdate() {
    const key = this.shown?.key || ''; if (key === this.#key) return;
    this.#key = key; this.heard = null; if (key) void soundOf(this.shown!).then(heard => { if (this.#key === key) this.heard = heard; });
  }
  render() {
    const { heard, count, from } = this, each = (this.span || heard?.seconds || 1) / count / (heard?.seconds || 1), start = from / (heard?.seconds || 1);
    const loud = (at: number) => { if (!heard) return 0; const { peaks } = heard, a = (start + at * each) * peaks.length, b = Math.max(a + 1, a + each * peaks.length); let most = 0; for (let i = Math.floor(a); i < b; i += 1) most = Math.max(most, peaks[i % peaks.length]); return most; };
    return html`<svg viewBox="0 0 ${count} 100" preserveAspectRatio="none" aria-hidden="true"><path d=${Array.from({ length: count }, (_, at) => { const half = 3 + loud(at) * 44; return `M${at} ${50 - half}h.62V${50 + half}h-.62z`; }).join('')}></path></svg>`;
  }
}
customElements.define('awiw-canvas-wave', CanvasWave);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-wave': CanvasWave } }
