// Which part of a video's moment the next one begins on: a frame of any shape, drawn, moved and sized over the picture.
import { html } from 'lit';
import { cleanView, LEAST_VIEW } from '../../../shared/canvas-direct.js';
import type { View } from '../../data/director-types.ts';

type Spot = [number, number];
/** Left, top, width and height, in parts of the picture. */
type Part = [number, number, number, number];
/** How wide or tall a video may be (21:9 and 9:21), and how near its own shape the frame takes hold of it. */
const WIDEST = 21 / 9, NEAR = .07;
const within = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value)), KEYS: Record<string, Spot> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
export class Framing {
  on = false;
  #part: Part = [0, 0, 1, 1];
  /** The picture's own width for its height. */
  #ratio = 1;
  /** What a hand holds: the spot it draws from and the sides it draws, or none: it carries the frame. */
  #held: { from: Spot; was: Part; draws: [boolean, boolean] | null } | null = null;
  readonly #changed: () => void;
  constructor(changed: () => void) { this.#changed = changed; }
  start(ratio: number) { this.on = true; this.#ratio = ratio; this.#part = [0, 0, 1, 1]; this.#held = null; this.#changed(); }
  stop() { if (this.on) { this.on = false; this.#changed(); } }
  /** The part it shows; none: all of the picture. */
  get box() { return (cleanView({ box: this.#part }) as View | null)?.box; }
  /** It has the shape of the video it lies on. */
  get same() { return Math.abs(this.#part[2] - this.#part[3]) < .002; }
  /** Its width for its height, as it is seen. */
  get shape() { return this.#part[2] / this.#part[3] * this.#ratio; }
  get #whole() { return !this.box; }
  #put([x, y, w, h]: Part) { this.#part = [within(x, 0, 1 - w), within(y, 0, 1 - h), w, h]; this.#changed(); }
  /** A width and a height a video can have, and the picture's own shape where they come near it (not where one side alone is drawn). */
  #fit(w: number, h: number, room: Spot, [wide, high]: [boolean, boolean]): Spot {
    w = within(w, LEAST_VIEW, room[0]); h = within(h, LEAST_VIEW, room[1]);
    if (wide && high && Math.abs(Math.log(w / h)) < NEAR) { const side = Math.min(Math.max(w, h), ...room); return [side, side]; }
    const shape = w / h * this.#ratio;
    if (shape > WIDEST) { if (wide) w = Math.max(LEAST_VIEW, h * WIDEST / this.#ratio); else h = Math.min(room[1], w * this.#ratio / WIDEST); }
    if (shape < 1 / WIDEST) { if (high) h = Math.max(LEAST_VIEW, w * WIDEST * this.#ratio); else w = Math.min(room[0], h / WIDEST / this.#ratio); }
    return [w, h];
  }
  /** Larger or smaller in the shape it has, around a spot of the picture, which stays where it is in the frame. */
  #size(by: number, [px, py]: Spot) { const [x, y, w, h] = this.#part, k = within(by, LEAST_VIEW / Math.min(w, h), 1 / Math.max(w, h)); this.#put([px - (px - x) * k, py - (py - y) * k, w * k, h * k]); }
  #at(event: MouseEvent): Spot { const { left, top, width, height } = (event.currentTarget as HTMLElement).getBoundingClientRect(); return [within((event.clientX - left) / width, 0, 1), within((event.clientY - top) / height, 0, 1)]; }
  #hand = (event: PointerEvent) => {
    const at = this.#at(event);
    if (event.type === 'pointerdown') {
      if (event.button) return; (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      const edge = (event.target as HTMLElement).dataset.edge, was = this.#part, [x, y, w, h] = was;
      // (An edge or a corner is drawn from the one across it; inside, the frame is carried; anywhere else a new one is drawn.)
      this.#held = edge ? { from: [edge.includes('l') ? x + w : x, edge.includes('t') ? y + h : y], was, draws: [/[lr]/.test(edge), /[tb]/.test(edge)] }
        : { from: at, was, draws: !this.#whole && at.every((value, side) => value >= was[side] && value <= was[side] + was[side + 2]) ? null : [true, true] };
      return this.#changed();
    }
    const held = this.#held; if (!held) return;
    if (event.type !== 'pointermove') { this.#held = null; return this.#changed(); }
    const { from, was, draws } = held, go: Spot = [at[0] - from[0], at[1] - from[1]];
    if (!draws) return this.#put([was[0] + go[0], was[1] + go[1], was[2], was[3]]);
    if (draws[0] && draws[1] && Math.max(Math.abs(go[0]), Math.abs(go[1])) < .04) return this.#put(was);
    // (Drawn as far as the picture goes on that side.)
    const room = go.map((way, side) => !draws[side] ? 1 : Math.max(LEAST_VIEW, way < 0 ? from[side] : 1 - from[side])) as Spot, [w, h] = this.#fit(draws[0] ? Math.abs(go[0]) : was[2], draws[1] ? Math.abs(go[1]) : was[3], room, draws);
    this.#put([draws[0] && go[0] < 0 ? from[0] - w : from[0], draws[1] && go[1] < 0 ? from[1] - h : from[1], w, h]);
  };
  #wheel = (event: WheelEvent) => { event.preventDefault(); this.#size(Math.exp(event.deltaY * .001), this.#at(event)); };
  #keys = (event: KeyboardEvent) => {
    const by = KEYS[event.key], step = event.shiftKey ? .05 : .01, grows = ({ '+': .95, '=': .95, '-': 1.05 } as Record<string, number>)[event.key]; if (!by && !grows) return;
    event.preventDefault(); event.stopPropagation(); const [x, y, w, h] = this.#part;
    if (by) this.#put([x + by[0] * step, y + by[1] * step, w, h]); else this.#size(grows, [x + w / 2, y + h / 2]);
  };
  view(label: string) {
    const [x, y, w, h] = this.#part.map(value => value * 100 + '%');
    return html`<div class="framing ${this.#held ? 'held' : ''}" tabindex="0" role="group" aria-label=${label} @pointerdown=${this.#hand} @pointermove=${this.#hand} @pointerup=${this.#hand} @pointercancel=${this.#hand} @wheel=${this.#wheel} @keydown=${this.#keys}>
      <div class="looks ${this.#whole ? '' : 'part'}" style="left:${x};top:${y};width:${w};height:${h}">${['l', 'r', 't', 'b', 'tl', 'tr', 'bl', 'br'].map(edge => html`<i class=${edge} data-edge=${edge}></i>`)}</div></div>`;
  }
}
