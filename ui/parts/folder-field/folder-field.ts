// A folder path field and its "browse" word on one line. Browsing calls the folder chooser the screen hands over
// (the app's one folder window, ui/parts/folder-window); the word waits while
// the window is open, focus comes back to it after, and a cancelled choice changes nothing.
// With `clear-label` a second word empties the field (an empty folder means "use the inherited one" on the downloads page).
// With `box` it takes the squarer, smaller field of the settings pages and the words sit beside it; `shortcuts` (folders the
// app already knows, such as the registered model folders) go to the window to open from.
import { LitElement, css, html } from 'lit';
import { base, emit } from '../base.ts';
import { controls } from '../controls.ts';

/** The app's folder window: resolves with the chosen folder, or null when cancelled. */
export type FolderShortcut = { name: string; path: string };
export type ChooseFolder = (request: { title: string; initialPath: string; signal: AbortSignal; shortcuts?: readonly FolderShortcut[] }) => Promise<string | null>;

export class FolderField extends LitElement {
  static properties = {
    value: {}, label: {}, placeholder: {}, browseLabel: { attribute: 'browse-label' }, clearLabel: { attribute: 'clear-label' }, pickTitle: { attribute: 'pick-title' },
    disabled: { type: Boolean }, box: { type: Boolean, reflect: true }, choose: { attribute: false }, start: { attribute: false }, shortcuts: { attribute: false }, picking: { state: true },
  };
  declare value: string;
  declare label: string;
  declare placeholder: string;
  declare browseLabel: string;
  /** Without it the field has no clear word. */
  declare clearLabel: string;
  /** The folder window's heading. */
  declare pickTitle: string;
  declare disabled: boolean;
  declare box: boolean;
  /** Where the folder window opens while the field is empty. */
  declare start: string;
  declare shortcuts: readonly FolderShortcut[];
  /** Without a chooser the field has no browse word (a path typed by hand). */
  declare choose: ChooseFolder | null;
  declare picking: boolean;
  #picking: AbortController | null = null;

  constructor() {
    super();
    this.value = ''; this.label = ''; this.placeholder = ''; this.browseLabel = ''; this.clearLabel = ''; this.pickTitle = '';
    this.disabled = false; this.box = false; this.start = ''; this.shortcuts = []; this.choose = null; this.picking = false;
  }

  static styles = [base, controls, css`
    div { display: flex; align-items: flex-end; gap: var(--spacing-12); }
    label { flex: 1; }
    .browse, .clear { display: inline-flex; align-items: center; height: 52px; margin: 0; }
    :host([box]) div { align-items: center; gap: var(--spacing-8); }
    :host([box]) :is(.browse, .clear) { height: 36px; font-size: var(--field-type, var(--font-size-13)); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    :host([box]) :is(.browse, .clear):disabled { color: var(--color-ink-faint); }
  `];

  render() {
    return html`<div><label class=${this.box ? 'field box compact' : 'field'}>${this.label ? html`<span>${this.label}</span>` : ''}
        <input .value=${this.value} placeholder=${this.placeholder} aria-label=${this.label || this.pickTitle} spellcheck="false" autocomplete="off" ?disabled=${this.disabled}
          @input=${this.#input} @keydown=${this.#keydown}></label>
      ${this.choose ? html`<button type="button" class="word browse" ?disabled=${this.disabled || this.picking} @click=${this.#browse}>${this.browseLabel}</button>` : ''}
      ${this.clearLabel ? html`<button type="button" class="quiet clear" ?disabled=${this.disabled || this.picking || !this.value} @click=${this.#clear}>${this.clearLabel}</button>` : ''}</div>`;
  }

  #input(event: Event) {
    this.value = (event.target as HTMLInputElement).value;
    emit(this, 'awiw-input', { value: this.value });
  }

  #clear() {
    this.value = '';
    emit(this, 'awiw-input', { value: '' });
    this.renderRoot.querySelector<HTMLInputElement>('input')?.focus();
  }

  #keydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); emit(this, 'awiw-submit', { value: this.value }); }
  }

  async #browse() {
    if (!this.choose || this.picking) return;
    const picking = this.#picking = new AbortController();
    this.picking = true;
    try {
      const folder = await this.choose({ title: this.pickTitle, initialPath: this.value || this.start, signal: picking.signal, shortcuts: this.shortcuts });
      if (folder && !picking.signal.aborted) { this.value = folder; emit(this, 'awiw-input', { value: folder }); }
    } finally {
      if (this.#picking === picking) {
        this.#picking = null; this.picking = false;
        await this.updateComplete;
        this.renderRoot.querySelector<HTMLElement>('.browse')?.focus();
      }
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#picking?.abort(); this.#picking = null; this.picking = false;
  }
}
customElements.define('awiw-folder-field', FolderField);
declare global {
  interface HTMLElementTagNameMap { 'awiw-folder-field': FolderField }
  interface HTMLElementEventMap { 'awiw-input': CustomEvent<{ value: string }>; 'awiw-submit': CustomEvent<{ value: string }> }
}
