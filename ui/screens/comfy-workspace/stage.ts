// The canvas stage (awiw-comfy-canvas): placed once, the first time the workspace opens, beside the shell's page
// (the app shell's placeCanvas: right after #workspace-content) and never taken off while the page lives. Each environment's
// ComfyUI iframe is a light-DOM child of it and is only hidden or shown, never moved: a moved iframe loads again, and the
// person's graph and runs would be lost. The workspace element (the off scene and the bar) is put in when the leaf opens
// and taken out when it closes; that changes only the iframe's sibling. Decision 1 of the design (2026-12-19).
import { LitElement, css, html } from 'lit';
import { motionReduced } from '../../parts/base.ts';
import { canvasMessages, channelTarget } from './frame/messages.ts';
import { createCanvasReload, type ReloadState } from './frame/reload.ts';

export class ComfyCanvas extends LitElement {
  static properties = { running: { type: Boolean } };
  /** A workflow runs: the light goes round the canvas. */
  declare running: boolean;
  constructor() { super(); this.running = false; }
  /* The canvas lies in the page as a rounded sheet: the --canvas-* values are its place, read by the workspace too (its
     line over the canvas, what drops under that line). Full screen gives everything to ComfyUI. */
  static styles = css`
    :host { position: relative; display: block; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; isolation: isolate;
      --canvas-top: 76px; --canvas-left: 12px; --canvas-edge: 28px; --canvas-corner: var(--radius-18); --canvas-line: flex; }
    @media (min-width: 721px) and (min-height: 860px) { :host { --canvas-left: 84px; background: var(--backdrop-workspace), var(--color-stage); } }
    @media (max-height: 780px) { :host { --canvas-top: 56px; --canvas-edge: 14px; } }
    @media (max-width: 720px) { :host { --canvas-top: 52px; --canvas-left: 10px; --canvas-edge: 10px; } }
    :host([hidden]) { display: none; }
    :host(:fullscreen) { flex: none; width: 100vw; height: 100dvh; --canvas-top: 0px; --canvas-left: 0px; --canvas-edge: 0px; --canvas-corner: 0px; --canvas-line: none; }
    :host(:fullscreen) .light { display: none; }
    /* The colours of the menu island's light, but only the turning is animated: a wide blur drawn anew every frame took the
       graphics card's time from the run itself (4K: 22 frames a second). */
    .light { position: absolute; inset: calc(var(--canvas-top) - 24px) calc(var(--canvas-edge) - 24px) calc(var(--canvas-edge) - 24px) calc(var(--canvas-left) - 24px); overflow: hidden; pointer-events: none;
      mask: var(--mask-canvas-light); visibility: hidden; opacity: 0; transition: opacity .6s, visibility .6s; }
    .light.is-shown { visibility: visible; opacity: 1; }
    .light::before { content: ''; position: absolute; left: 50%; top: 50%; width: 125%; aspect-ratio: 1; margin: -62.5% 0 0 -62.5%; background: conic-gradient(var(--menu-round)); }
    .is-shown::before { animation: round 9s linear infinite; }
    @keyframes round { to { transform: rotate(360deg); } }
    :host-context([data-motion=reduced]) .light { --menu-round: var(--color-accent), var(--color-accent); transition: none; }
    :host-context([data-motion=reduced]) .light.is-shown { opacity: .45; }
    :host-context([data-motion=reduced]) .light::before { animation: none; }
    ::slotted(iframe) { position: absolute; left: var(--canvas-left); top: var(--canvas-top); display: block; width: calc(100% - var(--canvas-left) - var(--canvas-edge)); height: calc(100% - var(--canvas-top) - var(--canvas-edge));
      border: 0; border-radius: var(--canvas-corner); transform-origin: 0 0; }
    ::slotted(iframe[hidden]) { display: none; }
    ::slotted(:not(iframe)) { position: absolute; inset: 0; }
  `;
  connectedCallback() { super.connectedCallback(); this.addEventListener('fullscreenchange', this.grown); }
  disconnectedCallback() { this.removeEventListener('fullscreenchange', this.grown); super.disconnectedCallback(); }
  private readonly place = () => this.querySelector<HTMLIFrameElement>('iframe:not([hidden])');
  private lay: DOMRect | null = null;
  /** Full screen: the sheet grows to the screen's edges from where it lay (ComfyUI lays itself out once, not every frame). */
  grow() { this.lay = this.place()?.getBoundingClientRect() ?? null; return this.requestFullscreen(); }
  private readonly grown = () => {
    const from = this.lay, frame = this.place();
    this.lay = null;
    if (!from || !frame || !document.fullscreenElement || motionReduced()) return;
    const to = frame.getBoundingClientRect(), zoom = frame.currentCSSZoom ?? 1;
    if (!to.width || !to.height) return;
    frame.animate([{ transform: `translate(${(from.left - to.left) / zoom}px, ${(from.top - to.top) / zoom}px) scale(${from.width / to.width}, ${from.height / to.height})`, borderRadius: 'var(--radius-18)' },
      { transform: 'none', borderRadius: '0px' }], { duration: 480, easing: 'cubic-bezier(.2, .85, .2, 1)' });
  };
  render() { return html`<i class=${this.running ? 'light is-shown' : 'light'} aria-hidden="true"></i><slot></slot>`; }
}
customElements.define('awiw-comfy-canvas', ComfyCanvas);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-canvas': ComfyCanvas }
}

const frames = new Map<string, HTMLIFrameElement>();
const reloadWatchers = new Set<(frame: HTMLIFrameElement, state: ReloadState, previous: ReloadState) => void>();
let element: ComfyCanvas | null = null, reloads = 0;
/** Reload confirmation for every frame (frame/reload.ts); the workspace on show hears the result. */
const reload = createCanvasReload({ eventTarget: channelTarget('awiw-comfy-workflow-import'), onChange: (frame, state, previous) => { for (const watch of reloadWatchers) watch(frame, state, previous); } });

export const stage = {
  /** The stage, placed by the shell on first use; shown. */
  take(place: (stage: HTMLElement) => void) {
    const shown = element ?? (element = document.createElement('awiw-comfy-canvas'));
    if (!shown.isConnected) place(shown);
    shown.hidden = false;
    return shown;
  },
  /** Hidden while another page is on show (the iframes stay). */
  hide() { if (element) element.hidden = true; },
  frameOf: (environmentId: string) => frames.get(environmentId) ?? null,
  /** The environment's canvas, made the first time (or when its address changed); the others are hidden. */
  open(environmentId: string, url: string, title: string) {
    let frame = frames.get(environmentId) ?? null;
    if (frame && frame.dataset.source !== url) { reload.forget(frame); canvasMessages.dismiss(frame); frame.remove(); frames.delete(environmentId); frame = null; }
    if (!frame && element) {
      frame = document.createElement('iframe');
      Object.assign(frame, { className: 'comfy-native-canvas', title, allowFullscreen: true, referrerPolicy: 'origin', src: url });
      frame.dataset.source = url; frame.dataset.environment = environmentId;
      reload.track(frame); canvasMessages.admit(frame);
      element.prepend(frame); frames.set(environmentId, frame);
    }
    this.showOnly(environmentId);
    return frame;
  },
  showOnly(environmentId: string) { for (const [id, frame] of frames) frame.hidden = id !== environmentId; },
  /** The environment was removed: its canvas goes. */
  forget(environmentId: string) {
    const frame = frames.get(environmentId);
    if (frame) { reload.forget(frame); canvasMessages.dismiss(frame); frame.remove(); frames.delete(environmentId); }
  },
  /** Loads the canvas again (the address gets awiw_reload, so ComfyUI's own workflow hash cannot keep the old document). */
  reload(frame: HTMLIFrameElement) {
    const url = new URL(frame.dataset.source!);
    url.searchParams.set('awiw_reload', `${Date.now()}-${++reloads}`);
    reload.begin(frame, url.href);
  },
  reloadState: (frame: HTMLIFrameElement | null) => reload.state(frame),
  /** The workspace on show hears reload results; returns how to stop (the canvas it followed is no longer watched). */
  followReloads(watch: (frame: HTMLIFrameElement, state: ReloadState, previous: ReloadState) => void) {
    reloadWatchers.add(watch);
    return () => { reloadWatchers.delete(watch); reload.suspend(); };
  },
  /** The canvas whose reload messages count (the one on show). */
  watchReloadsOf: (frame: HTMLIFrameElement | null) => reload.activate(frame),
  fullscreen: () => element?.grow(),
  /** The light round the canvas while its workflow runs. */
  running(on: boolean) { if (element) element.running = on; },
};
