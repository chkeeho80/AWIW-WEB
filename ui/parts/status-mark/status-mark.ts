// A coloured dot and a short word: on (lime, breathing when pulse), busy (amber), bad (red), off (grey), info (blue).
// The word is the name; the dot is only a picture of it. `strong`: a larger word, lime when on.
import { LitElement, css, html } from 'lit';
import { base } from '../base.ts';

type StatusTone = 'on' | 'busy' | 'bad' | 'off' | 'info';

export class StatusMark extends LitElement {
  static properties = { tone: { reflect: true }, label: {}, pulse: { type: Boolean, reflect: true }, strong: { type: Boolean, reflect: true } };
  declare tone: StatusTone;
  declare label: string;
  declare pulse: boolean;
  /** A larger word in the tone's colour when it is on (an installation's state beside its title). */
  declare strong: boolean;

  constructor() { super(); this.tone = 'off'; this.label = ''; this.pulse = false; this.strong = false; }

  static styles = [base, css`
    :host { display: inline-flex; align-items: center; gap: var(--spacing-8); font-size: var(--font-size-13); color: var(--color-ink-muted); white-space: nowrap; }
    i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--tone); }
    :host([tone=on]) { --tone: var(--color-accent); }
    :host([tone=busy]) { --tone: var(--color-progress); }
    :host([tone=bad]) { --tone: var(--color-danger); }
    :host([tone=off]) { --tone: var(--color-ink-faint); }
    :host([tone=info]) { --tone: var(--color-info); }
    :host([strong]) { font-size: var(--font-size-14); font-weight: var(--weight-medium); }
    :host([strong][tone=on]) { color: var(--tone); }
    :host([pulse]) i { animation: breathe var(--duration-breath) var(--ease-out) infinite alternate; }
    @keyframes breathe { to { opacity: .45; transform: scale(.8); } }
  `];

  render() { return html`<i aria-hidden="true"></i><span>${this.label}</span>`; }
}
customElements.define('awiw-status-mark', StatusMark);
declare global { interface HTMLElementTagNameMap { 'awiw-status-mark': StatusMark } }
