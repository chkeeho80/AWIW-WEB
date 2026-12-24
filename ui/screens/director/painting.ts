// A part of a picture painted over by hand, as Edit › Image paints it: shown as a tint, sent as white on black in the picture's size.
import { brushMask, displayMask } from '../../../shared/image-edit-mask.js';
import type { Size } from '../../data/director-types.ts';

const LONG = 1024;
type Spot = { x: number; y: number };
export class Painting {
  on = false; any = false; erases = false;
  /** How wide the brush is, as a share of the picture's longer side. */
  wide = .07;
  readonly #changed: () => void;
  readonly #raw = document.createElement('canvas');
  #shown: HTMLCanvasElement | null = null;
  #last?: Spot;
  constructor(changed: () => void) { this.#changed = changed; }
  start() { this.on = true; this.any = this.erases = false; this.#shown = null; this.#changed(); }
  stop() { if (this.on) { this.on = false; this.#shown = null; this.#changed(); } }
  swap() { this.erases = !this.erases; this.#changed(); }
  /** The canvas it is drawn on, once the screen has put one over the picture. */
  follow(canvas: HTMLCanvasElement | null) {
    if (!canvas || canvas === this.#shown) return;
    const { offsetWidth: w, offsetHeight: h } = canvas, k = LONG / Math.max(w, h);
    this.#shown = canvas; canvas.width = this.#raw.width = Math.round(w * k); canvas.height = this.#raw.height = Math.round(h * k);
    const pen = this.#raw.getContext('2d', { willReadFrequently: true })!; pen.fillStyle = '#000'; pen.fillRect(0, 0, this.#raw.width, this.#raw.height);
  }
  #at(event: MouseEvent): Spot { const { left, top, width, height } = this.#shown!.getBoundingClientRect(); return { x: (event.clientX - left) / width * this.#raw.width, y: (event.clientY - top) / height * this.#raw.height }; }
  #ring(event: MouseEvent) { const { style } = this.#shown!.nextElementSibling as HTMLElement, at = this.#at(event); style.left = at.x / this.#raw.width * 100 + '%'; style.top = at.y / this.#raw.height * 100 + '%'; }
  stroke = (event: PointerEvent) => {
    if (!this.#shown) return;
    this.#ring(event);
    if (event.type === 'pointerdown') { if (event.button) return; this.#shown.setPointerCapture(event.pointerId); this.#last = this.#at(event); }
    else if (event.type !== 'pointermove') { this.#last = undefined; return; }
    if (!this.#last) return;
    const at = this.#at(event);
    const shown = this.#shown.getContext('2d')!;
    brushMask(this.#raw.getContext('2d')!, shown, this.erases ? 'erase' : 'paint', this.wide * LONG, at, this.#last);
    // (Drawn again from what is kept: strokes over each other do not add up to a darker tint.)
    this.#last = at; this.any = displayMask(this.#raw, shown).selected;
  };
  wheel = (event: WheelEvent) => { event.preventDefault(); this.wide = Math.min(.3, Math.max(.015, this.wide * Math.exp(-event.deltaY * .001))); this.#changed(); };
  async file([width, height]: Size) {
    const canvas = Object.assign(document.createElement('canvas'), { width, height });
    canvas.getContext('2d')!.drawImage(this.#raw, 0, 0, width, height);
    return new File([await new Promise<Blob>(done => canvas.toBlob(blob => done(blob!)))], 'paint.png', { type: 'image/png' });
  }
}
