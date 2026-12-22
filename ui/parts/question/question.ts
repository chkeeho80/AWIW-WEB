// A yes/no question asked in place (inside a window or a screen), instead of the browser's confirm().
// ask() shows it, puts focus on "yes" by default and resolves with the answer. Asking again answers the earlier question "no";
// so does the question leaving the page (its window closed, the screen left), and Escape while it asks.
import { LitElement, css, html } from 'lit';
import { base, emit } from '../base.ts';
import { controls } from '../controls.ts';

export class Question extends LitElement {
  static properties = { text: {}, yesLabel: { attribute: 'yes-label' }, noLabel: { attribute: 'no-label' }, danger: { type: Boolean }, asking: { type: Boolean, reflect: true } };
  declare text: string;
  declare yesLabel: string;
  declare noLabel: string;
  /** The yes removes or deletes something: the yes button is red. */
  declare danger: boolean;
  /** Shown only while it asks; otherwise it takes no room at all (margins included). */
  declare asking: boolean;
  #resolve: ((yes: boolean) => void) | null = null;

  constructor() { super(); this.text = ''; this.yesLabel = ''; this.noLabel = ''; this.danger = false; this.asking = false; }

  static styles = [base, controls, css`
    :host(:not([asking])) { display: none; }
    div {
      display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-12) var(--spacing-24); padding: var(--spacing-12) var(--spacing-24);
      border-radius: var(--radius-16); background: color-mix(in srgb, var(--color-progress) 8%, var(--color-raised-2));
      font-size: var(--font-size-14); animation: arrive var(--duration-base) var(--ease-out);
    }
    p { flex: 1 1 240px; margin: 0; }
    span { display: flex; align-items: center; gap: var(--spacing-24); }
    .primary { height: 40px; }
    @keyframes arrive { from { opacity: 0; transform: translateY(-4px); } }
  `];

  render() {
    return html`<div role="group" aria-live="polite" @keydown=${(event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.#answer(false); } }}><p>${this.text}</p><span>
      <button type="button" class=${this.danger ? 'primary danger' : 'primary'} @click=${() => this.#answer(true)}>${this.yesLabel}</button>
      <button type="button" class="quiet" @click=${() => this.#answer(false)}>${this.noLabel}</button></span></div>`;
  }

  ask(focus: 'yes' | 'no' = 'yes'): Promise<boolean> {
    this.#resolve?.(false);
    this.asking = true;
    const answer = new Promise<boolean>(resolve => { this.#resolve = resolve; });
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(focus === 'no' ? '.quiet' : '.primary')?.focus());
    return answer;
  }

  #answer(yes: boolean) {
    const resolve = this.#resolve;
    this.#resolve = null; this.asking = false;
    resolve?.(yes);
    emit(this, 'awiw-answer', { yes });
  }

  // A window that holds this question closing is the same as "no".
  #windowClosed = (event: Event) => { if (this.#resolve && (event.composedPath()[0] as Node).contains(this)) this.#answer(false); };

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('awiw-close', this.#windowClosed);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('awiw-close', this.#windowClosed);
    if (this.#resolve) this.#answer(false);
  }
}
customElements.define('awiw-question', Question);
declare global {
  interface HTMLElementTagNameMap { 'awiw-question': Question }
  interface HTMLElementEventMap { 'awiw-answer': CustomEvent<{ yes: boolean }> }
}
