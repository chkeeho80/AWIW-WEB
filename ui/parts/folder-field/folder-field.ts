// A folder path field and its "browse" word on one line. Browsing calls the folder chooser the screen hands over
// (today the app's one folder window, src/folder-picker.js, passed in by the old ComfyUI shell); the word waits while
// the window is open, focus comes back to it after, and a cancelled choice changes nothing.
import { LitElement, css, html } from 'lit';
import { base, emit } from '../base.ts';
import { controls } from '../controls.ts';

/** The app's folder window: resolves with the chosen folder, or null when cancelled. */
export type ChooseFolder = (request: { title: string; initialPath: string; signal: AbortSignal }) => Promise<string | null>;

export class FolderField extends LitElement {
  static properties = {
    value: {}, label: {}, placeholder: {}, browseLabel: { attribute: 'browse-label' }, pickTitle: { attribute: 'pick-title' },
    disabled: { type: Boolean }, choose: { attribute: false }, picking: { state: true },
  };
  declare value: string;
  declare label: string;
  declare placeholder: string;
  declare browseLabel: string;
  /** The folder window's heading. */
  declare pickTitle: string;
  declare disabled: boolean;
  /** Without a chooser the field has no browse word (a path typed by hand). */
  declare choose: ChooseFolder | null;
  declare picking: boolean;
  #picking: AbortController | null = null;

  constructor() {
    super();
    this.value = ''; this.label = ''; this.placeholder = ''; this.browseLabel = ''; this.pickTitle = '';
    this.disabled = false; this.choose = null; this.picking = false;
  }

  static styles = [base, controls, css`
    div { display: flex; align-items: flex-end; gap: var(--spacing-12); }
    label { flex: 1; }
    .browse { display: inline-flex; align-items: center; height: 52px; margin: 0; }
  `];

  render() {
    return html`<div><label class="field"><span>${this.label}</span>
        <input .value=${this.value} placeholder=${this.placeholder} spellcheck="false" autocomplete="off" ?disabled=${this.disabled}
          @input=${this.#input} @keydown=${this.#keydown}></label>
      ${this.choose ? html`<button type="button" class="word browse" ?disabled=${this.disabled || this.picking} @click=${this.#browse}>${this.browseLabel}</button>` : ''}</div>`;
  }

  #input(event: Event) {
    this.value = (event.target as HTMLInputElement).value;
    emit(this, 'awiw-input', { value: this.value });
  }

  #keydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); emit(this, 'awiw-submit', { value: this.value }); }
  }

  async #browse() {
    if (!this.choose || this.picking) return;
    const picking = this.#picking = new AbortController();
    this.picking = true;
    try {
      const folder = await this.choose({ title: this.pickTitle, initialPath: this.value, signal: picking.signal });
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
