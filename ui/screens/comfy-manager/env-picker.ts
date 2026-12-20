// The environment name on the top line of both management screens: with one environment it is the name only (a
// disabled button), with several it opens the list and choosing one asks the shell to show that environment (the
// screen is then mounted again for it). One picker for Custom nodes and Updates, as the old screens shared
// environmentPicker() (src/comfy-manager.js:278, used at src/comfy-manager-layout.js:33 and :77).
import { LitElement, css, html, nothing } from 'lit';
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import { base } from '../../parts/base.ts';
import { managerStyles } from './styles.ts';

export class ComfyEnvPicker extends LitElement {
  static properties = { items: { attribute: false }, current: { attribute: false }, open: { state: true } };
  declare items: readonly EnvironmentRow[];
  declare current: EnvironmentRow | null;
  declare open: boolean;
  /** Called with the chosen environment's id (not called for the one already shown). */
  pick: (id: string) => void = () => {};

  constructor() { super(); this.items = []; this.current = null; this.open = false; }

  static styles = [base, managerStyles, css`
    :host { display: inline-block; position: relative; flex: none; font-size: var(--font-size-13); color: inherit; white-space: nowrap; }
    .name { font-size: var(--font-size-13); color: inherit; }
    .name:disabled { opacity: 1; }
    .list { position: absolute; left: -14px; top: calc(100% + 8px); display: grid; gap: 2px; min-width: 220px; padding: 10px 14px;
      border-radius: var(--radius-16); background: var(--color-raised-2); backdrop-filter: blur(18px); }
    .list button { padding: 6px 0; font-size: var(--font-size-13); color: var(--color-ink-muted); text-align: left; white-space: nowrap;
      transition: color var(--duration-fast), transform var(--duration-fast); }
    .list button:hover { color: var(--color-ink); transform: translateX(3px); }
    .list button[aria-pressed=true] { color: var(--color-accent); }
  `];

  connectedCallback() { super.connectedCallback(); document.addEventListener('pointerdown', this.outside); }
  disconnectedCallback() { super.disconnectedCallback(); document.removeEventListener('pointerdown', this.outside); }
  /** A press outside the list closes it. */
  private outside = (event: PointerEvent) => { if (this.open && !event.composedPath().includes(this)) this.open = false; };

  private choose(id: string) { this.open = false; if (id !== this.current?.id) this.pick(id); }

  render() {
    const many = this.items.length > 1;
    return html`<button type="button" class="bare name" aria-expanded=${String(this.open)} ?disabled=${!many} @click=${() => { this.open = !this.open; }}>${this.current?.name || 'ComfyUI'}${many ? ' ▾' : ''}</button>
      ${many && this.open ? html`<span class="list">${this.items.map(item => html`<button type="button" class="bare" aria-pressed=${String(item.id === this.current?.id)} @click=${() => this.choose(item.id)}>${item.name || item.id}</button>`)}</span>` : nothing}`;
  }
}
customElements.define('awiw-comfy-env-picker', ComfyEnvPicker);
