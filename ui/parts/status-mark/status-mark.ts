// A coloured dot and a short word: on (lime) or off (grey).
// The word is the name; the dot is only a picture of it. `strong`: a larger word, lime when on.
import { LitElement, css, html } from 'lit';
import { base } from '../base.ts';

type StatusTone = 'on' | 'off';

export class StatusMark extends LitElement {
  static properties = { tone: { reflect: true }, label: {}, strong: { type: Boolean, reflect: true } };
  declare tone: StatusTone;
  declare label: string;
  /** A larger word in the tone's colour when it is on (an installation's state beside its title). */
  declare strong: boolean;

  constructor() { super(); this.tone = 'off'; this.label = ''; this.strong = false; }

  static styles = [base, css`
    :host { display: inline-flex; align-items: center; gap: var(--spacing-8); font-size: var(--font-size-13); color: var(--color-ink-muted); white-space: nowrap; }
    i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--tone); }
    :host([tone=on]) { --tone: var(--color-accent); }
    :host([tone=off]) { --tone: var(--color-ink-faint); }
    :host([strong]) { font-size: var(--font-size-14); font-weight: var(--weight-medium); }
    :host([strong][tone=on]) { color: var(--tone); }
  `];

  render() { return html`<i aria-hidden="true"></i><span>${this.label}</span>`; }
}
customElements.define('awiw-status-mark', StatusMark);
declare global { interface HTMLElementTagNameMap { 'awiw-status-mark': StatusMark } }
