// Which part of a video's moment the next one begins on: a frame of the same shape, drawn, moved and sized over the picture.
import { html } from 'lit';
import { cleanView, LEAST_VIEW } from '../../../shared/canvas-direct.js';
import type { View } from '../../data/director-types.ts';

type Spot = [number, number];
const inside = (value: number, most: number) => Math.min(most, Math.max(0, value)), KEYS: Record<string, Spot> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
export class Framing {
  on = false;
  /** Its left and top edge and its size, in parts of the picture. */
  #x = 0; #y = 0; #k = 1;
  #held: { from: Spot; was: [number, number, number]; moves: boolean } | null = null;
  readonly #changed: () => void;
  constructor(changed: () => void) { this.#changed = changed; }
  start() { this.on = true; this.#x = this.#y = 0; this.#k = 1; this.#held = null; this.#changed(); }
  stop() { if (this.on) { this.on = false; this.#changed(); } }
  /** The part it shows; none: all of the picture. */
  get box() { return (cleanView({ box: [this.#x, this.#y, this.#k, this.#k] }) as View | null)?.box; }
  #put(x: number, y: number, k: number) { this.#k = Math.min(1, Math.max(LEAST_VIEW, k)); this.#x = inside(x, 1 - this.#k); this.#y = inside(y, 1 - this.#k); this.#changed(); }
  /** Larger or smaller around a spot of the picture, which stays where it is in the frame. */
  #size(k: number, [x, y]: Spot) { const next = Math.min(1, Math.max(LEAST_VIEW, k)), by = next / this.#k; this.#put(x - (x - this.#x) * by, y - (y - this.#y) * by, next); }
  #at(event: MouseEvent): Spot { const { left, top, width, height } = (event.currentTarget as HTMLElement).getBoundingClientRect(); return [inside((event.clientX - left) / width, 1), inside((event.clientY - top) / height, 1)]; }
  #hand = (event: PointerEvent) => {
    const at = this.#at(event);
    if (event.type === 'pointerdown') {
      if (event.button) return; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      const corner = (event.target as HTMLElement).dataset.corner, k = this.#k, was: [number, number, number] = [this.#x, this.#y, k];
      // (A corner is drawn from the one across it; inside, the frame is carried; anywhere else a new one is drawn.)
      this.#held = corner ? { from: [corner.includes('l') ? this.#x + k : this.#x, corner.includes('t') ? this.#y + k : this.#y], was, moves: false } : { from: at, was, moves: k < .995 && at.every((value, side) => value >= was[side] && value <= was[side] + k) };
      return this.#changed();
    }
    const held = this.#held; if (!held) return;
    if (event.type !== 'pointermove') { this.#held = null; return this.#changed(); }
    const { from, was } = held, go: Spot = [at[0] - from[0], at[1] - from[1]];
    if (held.moves) return this.#put(was[0] + go[0], was[1] + go[1], was[2]);
    const far = Math.max(Math.abs(go[0]), Math.abs(go[1])); if (far < .04) return this.#put(...was);
    // (Drawn as far as the picture goes on that side.)
    const room = Math.min(...go.map((way, side) => way < 0 ? from[side] : 1 - from[side])), k = Math.max(LEAST_VIEW, Math.min(far, room));
    this.#put(go[0] < 0 ? from[0] - k : from[0], go[1] < 0 ? from[1] - k : from[1], k);
  };
  #wheel = (event: WheelEvent) => { event.preventDefault(); this.#size(this.#k * Math.exp(event.deltaY * .001), this.#at(event)); };
  #keys = (event: KeyboardEvent) => {
    const by = KEYS[event.key], step = event.shiftKey ? .05 : .01, grows = ({ '+': -1, '=': -1, '-': 1 } as Record<string, number>)[event.key]; if (!by && !grows) return;
    event.preventDefault(); event.stopPropagation();
    if (by) this.#put(this.#x + by[0] * step, this.#y + by[1] * step, this.#k); else this.#size(this.#k + grows * .04, [this.#x + this.#k / 2, this.#y + this.#k / 2]);
  };
  view(label: string) {
    const part = (value: number) => value * 100 + '%';
    return html`<div class="framing ${this.#held ? 'held' : ''}" tabindex="0" role="group" aria-label=${label} @pointerdown=${this.#hand} @pointermove=${this.#hand} @pointerup=${this.#hand} @pointercancel=${this.#hand} @wheel=${this.#wheel} @keydown=${this.#keys}>
      <div class="looks ${this.#k < .995 ? 'part' : ''}" style="left:${part(this.#x)};top:${part(this.#y)};width:${part(this.#k)};height:${part(this.#k)}">${['tl', 'tr', 'bl', 'br'].map(corner => html`<i class=${corner} data-corner=${corner}></i>`)}</div></div>`;
  }
}
