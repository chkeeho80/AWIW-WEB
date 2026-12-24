// What every piece of the canvas shares: it draws the desk (desk.ts), again each time the desk says something changed.
import { LitElement, css } from 'lit';
import type { PropertyDeclarations, PropertyValues } from 'lit';
import type { Size } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import type { Point } from './surface.ts';

export class DeskPart extends LitElement {
  static properties: PropertyDeclarations = { desk: { attribute: false } };
  declare desk: Desk;
  /** False once what it shows is put away: it is about to be taken off the screen, and draws nothing more. */
  protected get live() { return true; }
  #leave?: () => void;
  connectedCallback() { super.connectedCallback(); this.#leave = this.desk.follow(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leave?.(); }
  protected shouldUpdate() { return this.live; }
}

/** A piece that floats over the board and follows what it belongs to. Its place depends on its size, so it is set once drawn. */
export abstract class Floating extends DeskPart {
  #leaveMoves?: () => void;
  readonly #size = new ResizeObserver(() => this.place());
  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.place()); this.#size.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); this.#size.disconnect(); }
  /** Where its top left corner goes on the screen, given its size; null leaves it where it is. */
  protected abstract spot(size: Size): Point | null;
  protected updated() { this.place(); }
  place() {
    const at = this.isConnected && this.live && !this.hidden && this.offsetWidth ? this.spot([this.offsetWidth, this.offsetHeight]) : null;
    if (at) { this.style.left = Math.round(at[0]) + 'px'; this.style.top = Math.round(at[1]) + 'px'; }
  }
}

/** A panel along the bottom of the board: what floats over the board stands above it. */
export abstract class BottomPanel extends DeskPart {
  static panel = css`:host { position: absolute; background: color-mix(in srgb, var(--canvas-panel) 97%, transparent); box-shadow: var(--shadow-canvas-rise); }`;
  readonly #size = new ResizeObserver(() => this.#cover());
  connectedCallback() { super.connectedCallback(); this.#size.observe(this); }
  disconnectedCallback() { super.disconnectedCallback(); this.#size.disconnect(); this.#cover(); }
  protected updated(_changed: PropertyValues) { this.#cover(); }
  #cover() { const { surface } = this.desk, under = this.isConnected ? this.offsetHeight : 0; if (surface.under !== under) { surface.under = under; this.desk.shift(); } }
}

/** A piece that is itself a panel over the board. */
export const panelStyles = css`:host { position: absolute; border: 1px solid var(--canvas-line); border-radius: var(--radius-18); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-panel); }`;

/** Buttons, fields and small marks as the canvas draws them. */
export const deskStyles = css`
  :host { color: var(--canvas-ink); font-size: var(--font-size-13); line-height: var(--line-height-tight, 1.4); --focus-outline: 1.5px solid var(--canvas-accent); }
  svg { display: block; width: 15px; height: 15px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
  svg .solid { fill: currentColor; stroke: none; }
  p, h3, h4, ul { margin: 0; }
  ul { padding: 0; list-style: none; }
  button, input, select, textarea { font: inherit; color: inherit; }
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 30px; padding: 0 10px; border: 1px solid var(--canvas-line);
    border-radius: var(--radius-9); background: var(--canvas-panel); color: var(--canvas-ink); font-size: var(--font-size-13); line-height: 1; white-space: nowrap; cursor: pointer;
  }
  .btn:hover:not(:disabled) { border-color: var(--canvas-soft); }
  .btn:disabled { opacity: .45; cursor: default; }
  .btn.plain { border-color: transparent; background: transparent; }
  .btn.plain:hover:not(:disabled) { background: var(--canvas-hover); }
  .btn.lead { border-color: transparent; background: var(--canvas-ink); color: var(--canvas-ground); font-weight: var(--weight-bold); }
  .btn.lead:hover:not(:disabled) { opacity: .9; }
  .btn.on { border-color: var(--canvas-accent); color: var(--canvas-accent); }
  .btn.warn { border-color: var(--canvas-warn-ink); color: var(--canvas-warn-ink); }
  .btn.danger:hover:not(:disabled) { border-color: var(--canvas-bad); color: var(--canvas-bad); }
  .btn.small { height: 26px; padding: 0 9px; font-size: var(--font-size-12); }
  .btn.square { width: 30px; padding: 0; }
  .note { color: var(--canvas-soft); font-size: var(--font-size-12); line-height: 1.5; }
  .note.bad { color: var(--canvas-bad); }
  .select, .input { height: 30px; min-width: 0; padding: 0 8px; border: 1px solid var(--canvas-line); border-radius: var(--radius-9); background: var(--canvas-panel); color: var(--canvas-ink); font-size: var(--font-size-13); }
  .input { background: transparent; }
  .select:focus, .input:focus, textarea:focus { outline: none; border-color: var(--canvas-accent); }
  .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .grow { flex: 1; }
  .cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .panel { border: 1px solid var(--canvas-line); border-radius: var(--radius-18); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-panel); }
  .spin { width: 16px; height: 16px; flex: none; border: 2px solid var(--canvas-accent-soft); border-top-color: var(--canvas-accent); border-radius: var(--radius-50pct); animation: turn .9s linear infinite; }
  .state { display: inline-flex; align-items: center; gap: 6px; color: var(--canvas-soft); }
  .dot { width: 7px; height: 7px; flex: none; border-radius: var(--radius-50pct); background: currentColor; }
  .state.ok, .badge.ok .dot { color: var(--canvas-ok); } .state.warn, .badge.warn .dot { color: var(--canvas-warn); } .state.bad, .badge.bad .dot { color: var(--canvas-bad); }
  @keyframes turn { to { transform: rotate(360deg); } }
  :host-context([data-motion=reduced]) .spin { animation: none; }
`;
