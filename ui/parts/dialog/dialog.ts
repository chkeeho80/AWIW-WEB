// A window in the middle of the page beside the app's side menu (never over the menu): a native modal <dialog>,
// so the browser keeps focus inside, makes the page behind inert and answers Esc. One window at a time: opening one
// closes the one before with reason 'replaced'. Opening focuses what the inside marks autofocus (looking into the
// inside's own parts), else the close word. Closing gives focus back to what had it before opening.
// A screen may put one more word beside the close word (action-label); pressing it sends 'awiw-action'.
import { LitElement, css, html, type ReactiveElement } from 'lit';
import { base, deepFocus, emit } from '../base.ts';
import { controls } from '../controls.ts';

type CloseReason = 'button' | 'escape' | 'replaced';
let shown: Dialog | null = null;

/** The first element marked autofocus, inside parts' shadow roots too. */
function autofocusIn(root: ParentNode): HTMLElement | null {
  for (const element of root.querySelectorAll<HTMLElement>('*')) {
    if (element.hasAttribute('autofocus')) return element;
    const inner = element.shadowRoot && autofocusIn(element.shadowRoot);
    if (inner) return inner;
  }
  return null;
}

export class Dialog extends LitElement {
  static properties = {
    open: { type: Boolean, reflect: true }, heading: {}, closeLabel: { attribute: 'close-label' },
    size: { reflect: true }, busy: { type: Boolean }, actionLabel: { attribute: 'action-label' }, finish: { type: Boolean },
  };
  declare open: boolean;
  declare heading: string;
  declare closeLabel: string;
  /** small 600 px, normal 720 px, large 820 px wide at most; wide 1180 px (a patch beside its file list). */
  declare size: 'small' | 'normal' | 'large' | 'wide';
  declare busy: boolean;
  /** A word beside the close word (for example "Check connection"); empty for none. */
  declare actionLabel: string;
  /** The close word is what the person presses when finished (a window things are chosen in): the lime button, staying in view. */
  declare finish: boolean;
  #returnFocus: HTMLElement | null = null;

  constructor() { super(); this.open = false; this.heading = ''; this.closeLabel = ''; this.size = 'normal'; this.busy = false; this.actionLabel = ''; this.finish = false; }

  static styles = [base, controls, css`
    :host { display: contents; }
    dialog {
      /* The shell keeps --sidebar-width; the window and its dim backdrop start right of the menu. */
      position: fixed; inset: 0 0 0 var(--sidebar-width, 0px); margin: auto; height: fit-content;
      width: min(720px, calc(100vw - var(--sidebar-width, 0px) - 72px)); max-width: none; max-height: min(88dvh, 980px);
      padding: 50px 56px 46px; border: 0; border-radius: var(--radius-24); overflow: auto; scrollbar-width: none;
      background: var(--color-raised-1); color: var(--color-ink); box-shadow: var(--shadow-window);
    }
    :host([size=small]) dialog { width: min(600px, calc(100vw - var(--sidebar-width, 0px) - 72px)); }
    :host([size=large]) dialog { width: min(820px, calc(100vw - var(--sidebar-width, 0px) - 72px)); }
    :host([size=wide]) dialog { width: min(1180px, calc(100vw - var(--sidebar-width, 0px) - 64px)); }
    dialog[open] { animation: arrive var(--duration-slow) var(--ease-out); }
    /* On a large screen the app's windows are a quarter larger again on top of the page zoom (the old windows' rule);
       zoom also scales the left offset, so it is divided back. */
    @media (min-height: 1300px) and (min-width: 2200px) { dialog { zoom: 1.25; inset: 0 0 0 calc(var(--sidebar-width, 0px) / 1.25); } }
    dialog::backdrop { left: var(--sidebar-width, 0px); background: color-mix(in srgb, var(--color-stage) 72%, transparent); backdrop-filter: var(--backdrop-scrim); }
    header { display: flex; align-items: baseline; gap: var(--spacing-24); margin-bottom: var(--spacing-24); }
    h2 {
      flex: 1; min-width: 0; margin: 0; font-size: var(--font-size-36); font-weight: var(--weight-bold);
      line-height: var(--line-height-tight); letter-spacing: var(--tracking-display); overflow-wrap: anywhere; word-break: keep-all;
    }
    /* The close word and the screen's word beside it, in the same faint look. */
    header .quiet { font-size: var(--font-size-14); font-weight: var(--weight-regular); }
    header .primary { height: 42px; font-size: var(--font-size-15); }
    @keyframes arrive { from { opacity: 0; transform: translateY(26px) scale(.965); } }
  `];

  render() {
    return html`<dialog aria-labelledby="heading" aria-busy=${this.busy ? 'true' : 'false'} @cancel=${this.#cancel}>
      <header><h2 id="heading">${this.heading}</h2>
        ${this.actionLabel ? html`<button type="button" class="quiet" @click=${() => emit(this, 'awiw-action', {})}>${this.actionLabel}</button>` : ''}
        <button type="button" class="${this.finish ? 'primary' : 'quiet'} close" @click=${() => this.close('button')}>${this.closeLabel}</button></header>
      <slot></slot>
    </dialog>`;
  }

  /** Closes the window and tells the screen why. */
  close(reason: CloseReason = 'button') {
    if (!this.open) return;
    this.open = false;
    emit(this, 'awiw-close', { reason });
  }

  // The inside is drawn with the window, a moment after it opens. The close word takes focus without the focus ring,
  // as the old app's windows showed it (a ring appears once the person moves with the keyboard). showModal() may already
  // have focused it with the ring when a key was the last input (measured in Edge 159: Esc, then a click on the opener),
  // and focusing an element that has focus changes nothing, so it lets go first.
  async #focusFirst(dialog: HTMLDialogElement) {
    await Promise.all([...this.children].map(child => (child as Partial<ReactiveElement>).updateComplete));
    if (!dialog.open) return;
    const marked = autofocusIn(this);
    if (marked) { marked.focus(); return; }
    const close = this.renderRoot.querySelector<HTMLElement>('.close');
    close?.blur();
    close?.focus({ focusVisible: false } as FocusOptions);
  }

  #cancel(event: Event) { event.preventDefault(); this.close('escape'); }

  protected updated() {
    const dialog = this.renderRoot.querySelector('dialog')!;
    if (this.open && !dialog.open) {
      if (shown && shown !== this) shown.close('replaced');
      shown = this; this.#returnFocus = deepFocus();
      dialog.showModal();
      void this.#focusFirst(dialog);
    } else if (!this.open && dialog.open) {
      dialog.close();
      if (shown === this) shown = null;
      if (this.#returnFocus?.isConnected) this.#returnFocus.focus();
      this.#returnFocus = null;
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (shown === this) shown = null;
  }
}
customElements.define('awiw-dialog', Dialog);
declare global {
  interface HTMLElementTagNameMap { 'awiw-dialog': Dialog }
  interface HTMLElementEventMap { 'awiw-close': CustomEvent<{ reason: CloseReason }> }
}
