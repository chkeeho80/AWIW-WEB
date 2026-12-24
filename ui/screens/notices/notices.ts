// The notices in the lower right corner. They stand in the page itself and go into the window in front while there is one:
// what lies outside such a window can be neither seen past its veil nor pressed.
import { LitElement, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { koEn } from '../../../shared/i18n.js';
import { base, deepFocus, motionReduced } from '../../parts/base.ts';
import { lookForWindow, onWindowInFront, windowInFront } from '../../parts/open-window.ts';
import { zoomOf } from '../../parts/side-menu.ts';
import { NoticeList } from './list.ts';
import { noticeStyles } from './style.ts';

const SIGNS = {
  success: 'M5 12l4 4L19 6',
  error: 'M12 8v5m0 3h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  info: 'M12 11v5m0-8h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
};
const LONG = 200;

export class Notices extends LitElement {
  static styles = [base, noticeStyles];
  /** What floats at the bottom of the page on show, for the notices to stand clear of. */
  floor: () => Element | null | undefined = () => null;
  private list = new NoticeList(() => this.requestUpdate(), () => motionReduced() ? 0 : 160);
  private home?: Node;

  connectedCallback() {
    super.connectedCallback();
    if (this.home) return;
    this.home = this.parentNode!; this.popover = 'manual'; this.role = 'region';
    onWindowInFront(() => this.place());
  }

  show = (message: unknown, options?: { kind?: string; duration?: number } | null) => this.list.add(message, options, deepFocus());
  leave() { this.list.leave(); }
  clear() { this.list.clear(); }

  protected updated() {
    this.ariaLabel = koEn('알림', 'Notifications');
    lookForWindow(this.list.items.length > 0);
  }
  private place() {
    if (!this.list.items.length) { if (this.parentNode !== this.home) this.home!.appendChild(this); if (this.matches(':popover-open')) this.hidePopover(); return; }
    const parent = windowInFront() ?? this.home!;
    if (this.parentNode !== parent) {
      const focused = this.matches(':focus-within') ? deepFocus() : null;
      parent.appendChild(this); this.showPopover(); focused?.focus({ preventScroll: true });
    } else if (!this.matches(':popover-open')) this.showPopover();
    // Boxes and the window's height are in screen pixels, a length in the element's own.
    const floor = this.floor()?.getBoundingClientRect();
    this.style.setProperty('--floor', `${floor?.height ? Math.max(16, (innerHeight - floor.top) / zoomOf(this) + 12) : 16}px`);
  }

  private async close(entry: NoticeList['items'][number], node: Element) {
    const focused = node.matches(':focus-within');
    this.list.close(entry);
    if (!focused) return;
    // On to the next notice, else back to where the person was, else into the window or the page.
    await this.updateComplete;
    const inside = windowInFront() ?? document.querySelector('#main');
    for (const next of [this.renderRoot.querySelector<HTMLElement>('.notice:not(.leaving) button'), entry.from, inside?.querySelector<HTMLElement>('button, input, select, textarea, a[href]')]) {
      next?.focus({ preventScroll: true });
      if (next && deepFocus() === next) return;
    }
  }

  private item(entry: NoticeList['items'][number]) {
    const first = entry.message.split('\n')[0]!, long = entry.message.length > LONG || first !== entry.message;
    const hold = (why: 'pointer' | 'focus' | 'details', on: boolean) => this.list.hold(entry, why, on);
    const close = (event: Event) => void this.close(entry, (event.currentTarget as Element).closest('.notice')!);
    return html`<div class="notice is-${entry.kind} ${entry.leaving ? 'leaving' : ''}"
      @keydown=${(event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(event); } }}
      @pointerenter=${() => hold('pointer', true)} @pointerleave=${() => hold('pointer', false)}
      @focusin=${() => hold('focus', true)} @focusout=${(event: FocusEvent) => { if (!(event.currentTarget as Element).contains(event.relatedTarget as Node)) hold('focus', false); }}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d=${SIGNS[entry.kind]}></path></svg>
      <div><p role=${entry.kind === 'error' ? 'alert' : 'status'} aria-atomic="true">${first.length > LONG ? first.slice(0, LONG) + '…' : first}</p>
        ${long ? html`<details @toggle=${(event: Event) => hold('details', (event.currentTarget as HTMLDetailsElement).open)}>
          <summary>${koEn('자세히', 'Details')}</summary><p>${entry.message}</p></details>` : nothing}</div>
      <button aria-label=${koEn('알림 닫기', 'Dismiss notification')} @click=${close}>×</button></div>`;
  }
  protected render() { return repeat(this.list.items, entry => entry, entry => this.item(entry)); }
}
