// The steps of a ComfyUI version change, on the thread where the start-up output stands otherwise: what will be done,
// how far it is, and how it ended. The marks are the lines each step really wrote. "Command output" shows them as text.
import { LitElement, css, html } from 'lit';
import { base, emit } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { thread } from '../../parts/log-view/thread.ts';
import { say, tr } from './text.ts';
import type { VersionView } from './version.ts';

export class CoreSteps extends LitElement {
  static properties = { view: { attribute: false }, output: { attribute: false } };
  declare view: VersionView;
  /** The command output, when it is asked for. */
  declare output: string | null;
  constructor() { super(); this.output = null; }

  static styles = [base, controls, thread, css`
    :host { display: flex; flex-direction: column; min-height: 0; --row: var(--log-row, 40px); }
    .inner { min-height: calc(var(--row) * 9 + 116px); }
    section { transition: opacity var(--duration-slow); }
    section[data-state=wait] { opacity: .55; }
    section[data-state=wait] .dot { background: var(--color-stage); border: 1.5px solid var(--color-ink-subtle); }
    section[data-state=warn] .dot { background: var(--color-progress); }
    section[data-state=warn] .title { color: var(--color-progress); }
    .side { overflow: hidden; text-overflow: ellipsis; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    .why { margin: 0; padding-bottom: 10px; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-progress); white-space: normal; }
    .names { grid-column: 3 / -1; display: flex; flex-wrap: wrap; gap: 4px 22px; padding: 0 12px 14px 0; font-size: var(--font-size-15); color: var(--color-ink-subtle); }
    .names span { transition: color var(--duration-slow); }
    .names .lit { color: var(--color-ink); }
    .names .no { color: var(--color-progress); font-weight: var(--weight-medium); }
    .thread i { position: absolute; left: 0; top: 0; width: 1px; height: var(--lit, 0px); background: var(--color-accent); box-shadow: var(--shadow-thread-lit); }
    .out { padding: 6px 12px 40px 96px; }
    .out .line { white-space: pre-wrap; overflow-wrap: anywhere; }
    @media (max-width: 1400px) { .names { font-size: var(--font-size-14); } }
    @container style(--motion: full) {
      section { animation: rise .5s var(--ease-out) backwards; animation-delay: calc(var(--n) * 45ms); }
      .names .lit { animation: lit .9s ease-out backwards; animation-delay: calc(var(--n) * 90ms); }
      section[data-state=live] .marks i:first-child { animation: grow .35s ease-out; }
      .thread i { transition: height .7s var(--ease-out); }
    }
    @keyframes rise { from { opacity: 0; transform: translateY(16px); } }
    @keyframes lit { from { color: var(--color-accent); } }
    @keyframes grow { from { transform: scaleY(0); transform-origin: bottom; } }
  `];

  render() {
    const { view, output } = this, steps = view.steps ?? [];
    return html`<div class="scroll" tabindex="0" role=${output === null ? 'group' : 'log'} aria-label=${tr(output === null ? 'coreSteps' : 'commandOutput')}>${output !== null
      ? html`<div class="out">${output.trim() ? output.trimEnd().split(/\r?\n/).slice(-400).map(line => html`<div class="line">${line}</div>`) : html`<p class="side">${tr('noCommandOutput')}</p>`}</div>`
      : html`<div class="inner"><div class="thread" aria-hidden="true"><i></i></div>${steps.map((step, index) => html`<section data-state=${step.state} data-step=${step.key} style="--n:${index}">
          <div class="row"><span class="offset">${step.at === null ? '' : tr('seconds', { seconds: Math.round(step.at) })}</span><i class="dot" aria-hidden="true"></i><span class="title">${say(step.title)}</span>
            ${step.marks.length ? html`<span class="marks" aria-hidden="true">${step.marks.slice(-120).reverse().map(length => html`<i style="--long:${Math.min(1, length / 110).toFixed(3)}"></i>`)}</span>`
              : html`<span class="side">${step.side ? say(step.side) : ''}</span>`}</div>
          ${step.line ? html`<div class="lines"><div class="line">${step.line}</div></div>` : ''}
          ${step.words && view.reason ? html`<p class="lines why">${say(view.reason)}</p>` : ''}
          ${step.packs.length ? html`<div class="names">${step.packs.map((pack, at) => html`<span class=${pack.state} style="--n:${at}">${pack.state === 'no' ? tr('packNo', { name: pack.name }) : pack.name}</span>`)}</div>` : ''}
        </section>`)}</div>`}</div>
      <div class="tools"><span>${view.hasOutput ? html`<button type="button" class="word" aria-pressed=${output !== null ? 'true' : 'false'} @click=${() => emit(this, 'awiw-core-output')}>${tr(output === null ? 'showCommandOutput' : 'backToSteps')}</button>` : ''}
        ${view.ended ? html`<button type="button" class="word" @click=${() => emit(this, 'awiw-core-start')}>${tr('showStartOutput')}</button>` : ''}</span></div>`;
  }

  protected updated() {
    const inner = this.renderRoot.querySelector<HTMLElement>('.inner'), box = this.renderRoot.querySelector<HTMLElement>('.scroll')!;
    if (!inner) { box.scrollTop = box.scrollHeight; return; }
    const tops = [...inner.querySelectorAll('section')].map(section => section.offsetTop); if (!tops.length) return;
    inner.style.setProperty('--thread', `${tops.at(-1)! - tops[0]}px`);
    inner.style.setProperty('--lit', this.view.lit < 0 ? '0px' : `${tops[Math.min(this.view.lit, tops.length - 1)] - tops[0]}px`);
  }
}
customElements.define('awiw-core-steps', CoreSteps);
declare global {
  interface HTMLElementTagNameMap { 'awiw-core-steps': CoreSteps }
  interface HTMLElementEventMap { 'awiw-core-output': CustomEvent; 'awiw-core-start': CustomEvent }
}
