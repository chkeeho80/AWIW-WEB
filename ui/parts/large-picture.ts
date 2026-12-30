// One picture over the whole window: it grows from where it stands, comes nearer under the wheel, is moved by dragging,
// and goes back to its place when pressed again.
import { LitElement, css, html, nothing } from 'lit';
import { base, motionReduced } from './base.ts';

type Shown = { src: string; name: string; width: number; height: number; from: DOMRect };
type View = { x: number; y: number; k: number };
const placed = ({ x, y, k }: View) => `translate(${x}px,${y}px) scale(${k})`;

export class LargePicture extends LitElement {
  static styles = [base, css`
    :host { display: contents; }
    dialog { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; background: none; outline: none; cursor: zoom-out; touch-action: none; }
    dialog::backdrop { background: none; }
    dialog.is-near { cursor: grab; }
    dialog.is-held { cursor: grabbing; }
    .veil { position: absolute; inset: 0; background: color-mix(in srgb, var(--color-stage) 90%, transparent); backdrop-filter: var(--backdrop-scrim); opacity: 0; }
    .is-open .veil { opacity: 1; }
    img { position: absolute; left: 0; top: 0; transform-origin: 0 0; user-select: none; }
    @container style(--motion:full) { .veil { transition: opacity .32s; } }
  `];
  private shown?: Shown;
  private view: View = { x: 0, y: 0, k: 1 };
  private open = false;
  /** The picture on its way; nothing while it rests. */
  private moving?: Animation;
  private held?: { x: number; y: number; from: View; moved: boolean };

  private get dialog() { return this.renderRoot.querySelector('dialog'); }
  /** The page may be drawn enlarged: places on the screen in the picture's own measure. */
  private at(x: number, y: number) { const { offsetWidth, offsetHeight } = this.dialog!, box = this.dialog!.getBoundingClientRect(); return { x: (x - box.left) * offsetWidth / box.width, y: (y - box.top) * offsetHeight / box.height }; }
  /** The whole picture, as large as the window lets it be. */
  private whole(): View {
    const { width, height } = this.shown!, { offsetWidth: w, offsetHeight: h } = this.dialog!, k = Math.min(w / width, h / height);
    return { k, x: (w - width * k) / 2, y: (h - height * k) / 2 };
  }
  private place(): View {
    const { from, width } = this.shown!, a = this.at(from.left, from.top), b = this.at(from.right, from.bottom);
    return { k: (b.x - a.x) / width, ...a };
  }

  async show(shown: Shown) {
    this.moving?.cancel(); this.moving = undefined;
    this.shown = shown; this.open = false;
    this.requestUpdate(); await this.updateComplete;
    this.dialog!.showModal();
    this.view = this.place(); this.requestUpdate(); await this.updateComplete;
    this.dialog!.getBoundingClientRect();
    this.open = true; void this.glide(this.whole());
  }
  close = async () => {
    if (!this.shown || !this.open) return;
    this.open = false; await this.glide(this.place());
    this.dialog?.close(); this.shown = undefined; this.requestUpdate();
  };
  private async glide(view: View) {
    const picture = this.renderRoot.querySelector('img')!, from = getComputedStyle(picture).transform;
    this.moving?.cancel();
    this.view = view; this.requestUpdate();
    const moving = this.moving = picture.animate([{ transform: from }, { transform: placed(view) }], { duration: motionReduced() ? 0 : 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
    await moving.finished.catch(() => {});
    if (this.moving === moving) this.moving = undefined;
  }
  /** The hand takes it over where it is going. */
  private take(view: View) { this.moving?.cancel(); this.moving = undefined; this.view = this.hold(view); this.requestUpdate(); }
  private get near() { return this.open && this.view.k > this.whole().k * 1.001; }

  /** Never smaller than the whole, and no edge of it leaves the window's. */
  private hold(view: View): View {
    const { width, height } = this.shown!, { offsetWidth: w, offsetHeight: h } = this.dialog!, all = this.whole();
    if (view.k <= all.k) return all;
    const side = (at: number, size: number, room: number) => size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, at));
    return { k: view.k, x: side(view.x, width * view.k, w), y: side(view.y, height * view.k, h) };
  }
  private wheel = (e: WheelEvent) => {
    e.preventDefault(); if (!this.open) return;
    const { x, y } = this.at(e.clientX, e.clientY), { view } = this, all = this.whole().k;
    // Up to twice its own pixels, and always some way closer than the whole.
    const k = Math.min(Math.max(2, all * 3), Math.max(all, view.k * Math.exp(-e.deltaY * (e.ctrlKey ? .012 : .0017))));
    this.take({ k, x: x - (x - view.x) * k / view.k, y: y - (y - view.y) * k / view.k });
  };
  private press = (e: PointerEvent) => {
    if (e.button || !this.open) return;
    this.held = { ...this.at(e.clientX, e.clientY), from: this.view, moved: false };
    if (e.isTrusted) this.dialog!.setPointerCapture(e.pointerId);
  };
  private move = (e: PointerEvent) => {
    const { held } = this; if (!held) return;
    const { x, y } = this.at(e.clientX, e.clientY);
    if (!held.moved && Math.hypot(x - held.x, y - held.y) < 5) return;
    held.moved = true; this.take({ k: held.from.k, x: held.from.x + x - held.x, y: held.from.y + y - held.y });
  };
  private release = (e: PointerEvent) => { const { held } = this; this.held = undefined; this.requestUpdate(); if (held && !held.moved && e.type === 'pointerup') this.close(); };
  private key = (e: KeyboardEvent) => { if (!['Escape', 'Enter', ' '].includes(e.key)) return; e.preventDefault(); e.stopPropagation(); this.close(); };
  private resized = () => { if (this.open) this.take(this.whole()); };

  connectedCallback() { super.connectedCallback(); window.addEventListener('resize', this.resized); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('resize', this.resized); this.moving?.cancel(); }

  render() {
    const { shown, view } = this;
    if (!shown) return nothing;
    return html`<dialog class=${[this.open ? 'is-open' : '', this.dialog && this.near ? 'is-near' : '', this.held?.moved ? 'is-held' : ''].join(' ')} aria-label=${shown.name}
      @wheel=${this.wheel} @pointerdown=${this.press} @pointermove=${this.move} @pointerup=${this.release} @pointercancel=${this.release}
      @keydown=${this.key} @cancel=${(e: Event) => { e.preventDefault(); this.close(); }}>
      <div class="veil"></div><img src=${shown.src} alt=${shown.name} width=${shown.width} height=${shown.height} draggable="false"
        style=${`transform:${placed(view)}`}></dialog>`;
  }
}
customElements.define('awiw-large-picture', LargePicture);
