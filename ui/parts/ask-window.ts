// A window that is opened for one answer (a folder, the LoRAs to add, a permanent deletion). It stands on the page's body, so it may
// open over another window, and leaves the page with its answer; focus goes back to where it was. One of each kind at a time.
import { LitElement, css, type PropertyValues } from 'lit';
import { deepFocus } from './base.ts';

export abstract class AskWindow<Answer> extends LitElement {
  /** The answer of a window closed without one. */
  protected abstract readonly none: Answer;
  /** True while the window may not be closed (a deletion on its way). */
  protected get held() { return false; }
  #settle: ((answer: Answer) => void) | null = null;
  #back: HTMLElement | null = null;

  ask(signal?: AbortSignal): Promise<Answer> {
    const before = document.body.querySelector<AskWindow<Answer>>(`:scope > ${this.localName}`);
    if (signal?.aborted || before?.held) return Promise.resolve(this.none);
    before?.leave();
    this.#back = deepFocus();
    const answered = new Promise<Answer>(resolve => { this.#settle = resolve; });
    signal?.addEventListener('abort', () => this.leave(), { once: true });
    document.body.append(this);
    return answered;
  }
  /** Closes the window with its answer. */
  protected answer(value: Answer) {
    const settle = this.#settle;
    if (!settle) return;
    this.#settle = null;
    this.remove();
    if (this.#back?.isConnected) this.#back.focus({ preventScroll: true });
    settle(value);
  }
  leave = () => { if (!this.held) this.answer(this.none); };

  protected get dialog() { return this.renderRoot.querySelector('dialog')!; }
  protected firstUpdated(_changed: PropertyValues) {
    if (!this.isConnected) return;
    const { dialog } = this;
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.leave(); });
    dialog.showModal();
  }
  /** Without this the browser closes a held window at the second Esc. */
  protected updated(_changed: PropertyValues) { this.dialog.setAttribute('closedby', this.held ? 'none' : 'closerequest'); }
}

/** The frame, in the middle of the page beside the side menu as ui/parts/dialog/dialog.ts; --ask-width is each window's own. */
export const askFrame = css`
  :host { display: contents; }
  dialog {
    position: fixed; inset: 0 0 0 var(--sidebar-width, 0px); margin: auto; height: fit-content; max-height: min(88dvh, 980px);
    width: min(var(--ask-width), calc(100vw - var(--sidebar-width, 0px) - 40px)); max-width: none; padding: 0; border: 0;
    border-radius: var(--radius-24); overflow: auto; scrollbar-width: thin; background: var(--color-raised-1); color: var(--color-ink); box-shadow: var(--shadow-window);
  }
  dialog[open] { animation: arrive var(--duration-slow) var(--ease-out); }
  dialog::backdrop { left: var(--sidebar-width, 0px); background: color-mix(in srgb, var(--color-stage) 72%, transparent); backdrop-filter: var(--backdrop-scrim); }
  h2 { margin: 0; font-weight: var(--weight-bold); line-height: var(--line-height-tight); letter-spacing: var(--tracking-display); overflow-wrap: anywhere; word-break: keep-all; }
  @media (min-height: 1300px) and (min-width: 2200px) { dialog { zoom: 1.25; inset: 0 0 0 calc(var(--sidebar-width, 0px) / 1.25); } }
  @keyframes arrive { from { opacity: 0; transform: translateY(26px) scale(.965); } }
`;
