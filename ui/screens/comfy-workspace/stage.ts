// The canvas stage (awiw-comfy-canvas): placed once, the first time the workspace opens, beside the shell's page
// (the app shell's placeCanvas: right after #workspace-content) and never taken off while the page lives. Each environment's
// ComfyUI iframe is a light-DOM child of it and is only hidden or shown, never moved: a moved iframe loads again, and the
// person's graph and runs would be lost. The workspace element (the off scene and the bar) is put in when the leaf opens
// and taken out when it closes; that changes only the iframe's sibling. Decision 1 of the design (2026-12-19).
import { LitElement, css, html } from 'lit';
import { canvasMessages, channelTarget } from './frame/messages.ts';
import { createCanvasReload, type ReloadState } from './frame/reload.ts';

export class ComfyCanvas extends LitElement {
  static styles = css`
    :host { position: relative; display: block; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; background: var(--color-base); }
    :host([hidden]) { display: none; }
    :host(:fullscreen) { flex: none; width: 100vw; height: 100dvh; }
    ::slotted(iframe) { position: absolute; inset: 0; display: block; width: 100%; height: 100%; border: 0; }
    ::slotted(iframe[hidden]) { display: none; }
    ::slotted(:not(iframe)) { position: absolute; inset: 0; }
  `;
  render() { return html`<slot></slot>`; }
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
  fullscreen: () => element?.requestFullscreen(),
};
