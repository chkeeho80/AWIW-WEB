// A word in a sentence that opens a small board of choices under it (above it when there is no room below).
// The board is a native popover: the browser closes it on an outside click or Esc and keeps one open at a time;
// CSS anchor positioning keeps it at the word whatever the page zoom. Picking a choice closes the board and tells
// the screen; picking the current one only closes it.
import { LitElement, css, html, nothing } from 'lit';
import { base, emit } from '../base.ts';
import { controls } from '../controls.ts';

export type MenuOption = { id: string; label: string; detail?: string; note?: string; disabled?: boolean };

export class WordMenu extends LitElement {
  static properties = {
    value: {}, label: {}, name: {}, options: { attribute: false }, changed: { type: Boolean }, disabled: { type: Boolean }, quiet: { type: Boolean }, open: { state: true },
  };
  declare value: string;
  /** The word shown in the sentence (the current choice in words). */
  declare label: string;
  /** What the word is called when it does not say so itself (an arrow). */
  declare name: string;
  declare options: readonly MenuOption[];
  /** The choice differs from what is saved or running: the word turns lime. */
  declare changed: boolean;
  declare disabled: boolean;
  /** A fainter word (a tool, not a setting in a sentence). */
  declare quiet: boolean;
  declare open: boolean;
  #focusWasInside = false;

  constructor() { super(); this.value = ''; this.label = ''; this.name = ''; this.options = []; this.changed = false; this.disabled = false; this.quiet = false; this.open = false; }

  static styles = [base, controls, css`
    /* The word takes the size of the sentence it stands in. */
    :host { display: inline; font-size: inherit; line-height: inherit; }
    .trigger { anchor-name: --word; }
    .trigger.word { color: var(--color-ink); }
    .trigger.quiet { font-weight: var(--weight-regular); }
    .trigger.changed { color: var(--color-accent); }
    .menu {
      position-anchor: --word; position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
      inset: auto; top: anchor(bottom); left: anchor(left); margin: var(--spacing-8) 0 0 calc(-1 * var(--spacing-8));
      min-width: 270px; max-width: 440px; max-height: min(480px, 70vh); overflow: auto; scrollbar-width: none;
      padding: var(--spacing-8); border: 0; border-radius: var(--radius-16); color: var(--color-ink); font-size: var(--font-size-14); font-weight: var(--weight-regular); line-height: 1.45; white-space: normal;
      background: color-mix(in srgb, var(--color-raised-2) 92%, transparent); backdrop-filter: var(--backdrop-scrim); box-shadow: var(--shadow-popover);
    }
    .menu:popover-open { animation: open var(--duration-base) var(--ease-out); }
    [role=listbox] { display: grid; gap: 2px; }
    [role=option] {
      display: flex; align-items: baseline; gap: var(--spacing-12); width: 100%; padding: var(--spacing-8) var(--spacing-12);
      border-radius: var(--radius-8); text-align: start; color: var(--color-ink-muted); transition: background var(--duration-fast), color var(--duration-fast);
    }
    [role=option]::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; transform: translateY(-1px); }
    [role=option]:is(:hover, :focus-visible):not([aria-disabled=true]) { background: var(--color-line); color: var(--color-ink); }
    [role=option][aria-selected=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
    [role=option][aria-selected=true]::before { background: var(--color-accent); }
    [role=option][aria-disabled=true] { color: var(--color-ink-faint); cursor: default; }
    .text { display: grid; gap: 2px; min-width: 0; }
    .detail { font-size: var(--font-size-12); color: var(--color-ink-subtle); overflow-wrap: anywhere; }
    .note { margin-left: auto; font-size: var(--font-size-12); color: var(--color-ink-subtle); white-space: nowrap; }
    ::slotted(*) { display: block; margin: var(--spacing-8) var(--spacing-12) 6px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-ink-muted); }
    ::slotted(hr) { margin: var(--spacing-8) 4px; border: 0; border-top: 1px solid var(--color-line); }
    @keyframes open { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
  `];

  render() {
    return html`<button type="button" class=${`${this.quiet ? 'quiet' : 'word'} trigger${this.changed ? ' changed' : ''}`} popovertarget="menu"
        aria-label=${this.name || nothing} title=${this.name || nothing} aria-haspopup="listbox" aria-expanded=${this.open ? 'true' : 'false'} ?disabled=${this.disabled}>${this.label}</button><div id="menu" class="menu" popover="auto" @beforetoggle=${this.#beforeToggle} @toggle=${this.#toggle} @keydown=${this.#keydown}>
        <div role="listbox" aria-label=${this.label}>${this.options.map(option => html`
          <button type="button" role="option" tabindex="-1" aria-selected=${option.id === this.value ? 'true' : 'false'}
            aria-disabled=${option.disabled ? 'true' : 'false'} @click=${() => this.#pick(option)}>
            <span class="text"><span>${option.label}</span>${option.detail ? html`<span class="detail">${option.detail}</span>` : ''}</span>
            ${option.note ? html`<span class="note">${option.note}</span>` : ''}</button>`)}</div>
        <slot name="help"></slot><slot name="footer"></slot>
      </div>`;
  }

  get #menu() { return this.renderRoot.querySelector<HTMLElement>('.menu')!; }
  get #choices() { return [...this.renderRoot.querySelectorAll<HTMLElement>('[role=option]')]; }

  /** Closes the board (after an action from the footer, for example). */
  close() { if (this.open) this.#menu.hidePopover(); }

  #pick(option: MenuOption) {
    if (option.disabled) return;
    this.close();
    if (option.id !== this.value) emit(this, 'awiw-pick', { value: option.id });
  }

  #beforeToggle(event: ToggleEvent) {
    if (event.newState === 'closed') this.#focusWasInside = this.#menu.matches(':focus-within');
  }

  async #toggle(event: ToggleEvent) {
    this.open = event.newState === 'open';
    emit(this, 'awiw-toggle', { open: this.open });
    await this.updateComplete;
    if (this.open) (this.#choices.find(choice => choice.getAttribute('aria-selected') === 'true') ?? this.#choices[0])?.focus();
    else if (this.#focusWasInside) this.renderRoot.querySelector<HTMLElement>('.trigger')?.focus();
  }

  #keydown(event: KeyboardEvent) {
    const choices = this.#choices, at = choices.indexOf(this.renderRoot.querySelector<HTMLElement>('[role=option]:focus')!);
    const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : null;
    if (to === null || !choices.length) return;
    event.preventDefault();
    choices[(to + choices.length) % choices.length].focus();
  }
}
customElements.define('awiw-word-menu', WordMenu);
declare global {
  interface HTMLElementTagNameMap { 'awiw-word-menu': WordMenu }
  interface HTMLElementEventMap { 'awiw-pick': CustomEvent<{ value: string }>; 'awiw-toggle': CustomEvent<{ open: boolean }> }
}
