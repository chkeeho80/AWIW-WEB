// What stands in a card's frame before its picture does: the colours of what it is made of, at its edge while it waits; woven across
// the frame while it is made; and drawn out into the picture itself, row by row, when it is done.
import { css, LitElement } from 'lit';
import type { Card } from '../../data/director-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import type { Desk } from './desk.ts';
import { between } from './strands.ts';
import { adrift, letters } from './letters.ts';

const UNFOLD = 1.7, ROWS = 90;
const ease = (t: number) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
type Made = HTMLImageElement | HTMLVideoElement;

export class CanvasWeave extends LitElement {
  static properties = { desk: { attribute: false }, card: { attribute: false }, since: {}, usual: { type: Number }, words: {}, apart: { type: Boolean } };
  declare desk: Desk;
  declare card: Card;
  /** When its making began, as the server wrote it; empty while it is not being made. */
  declare since: string;
  /** How many seconds one like it takes: the weave has covered most of the frame by then. (No share of the work is known, so none is said.) */
  declare usual: number;
  /** Made of words alone: they are what is woven, in colours that never stop changing. */
  declare words: string;
  /** It stands over the board, not on it. */
  declare apart: boolean;
  static styles = [base, css`:host { position: absolute; inset: 0; pointer-events: none; } canvas { display: block; width: 100%; height: 100%; }`];
  readonly #canvas = document.createElement('canvas');
  readonly #cloth = document.createElement('canvas');
  readonly #hue = Math.random() * 360;
  #frame = 0; #reached = 0; #time = Math.random() * 60; #last = 0;
  #unfolding: { media: Made; at: number; done: () => void } | null = null;
  #leave?: () => void;
  connectedCallback() { super.connectedCallback(); this.#leave = this.desk.strands.follow(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leave?.(); cancelAnimationFrame(this.#frame); this.#frame = 0; this.#unfolding?.done(); this.#unfolding = null; }
  render() { return this.#canvas; }
  updated() { this.#frame ||= requestAnimationFrame(this.#step); }

  /** The picture comes out of the strands; done when it stands. */
  unfold(media: Made) { return new Promise<void>(done => { this.#unfolding = { media, at: 0, done }; this.#frame ||= requestAnimationFrame(this.#step); }); }

  #step = (now: number) => {
    this.#frame = 0;
    const dt = between((now - this.#last) / 1000, 0, .05), { surface, film } = this.desk, box = surface.boxOf(this.card), [x, y] = surface.toScreen(box.x, box.y), { k } = surface.view;
    this.#last = now;
    const moving = Boolean(this.since || this.#unfolding), inSight = this.apart || !film && x < surface.width && y < surface.height && x + box.w * k > 0 && y + box.h * k > 0, still = motionReduced();
    if (inSight || !moving) {
      this.#time += still ? 0 : dt;
      // As sharp as it is seen, in steps, so that zooming does not make it anew all the time.
      const sharp = this.apart ? Math.min(1.5, devicePixelRatio * readUiScale(window)) : [.35, .75, 1.5].find(step => step >= k * devicePixelRatio * readUiScale(window)) || 1.5, width = Math.round(this.offsetWidth * sharp), height = Math.round(this.offsetHeight * sharp), pen = this.#canvas.getContext('2d')!;
      if (!width || !height) return;
      if (this.#canvas.width !== width || this.#canvas.height !== height) { this.#canvas.width = width; this.#canvas.height = height; }
      pen.clearRect(0, 0, width, height);
      if (this.#unfolding) this.#unfold(pen, this.#unfolding, dt); else if (this.since) this.#weave(pen, this.#reached = this.#grown); else this.#edge(pen);
    }
    // Without motion it is only brought up to date now and then.
    if (still && moving) setTimeout(() => { if (this.isConnected) this.#frame ||= requestAnimationFrame(this.#step); }, 1000);
    else if (moving && this.isConnected && (this.since || this.#unfolding)) this.#frame ||= requestAnimationFrame(this.#step);
  };
  /** Ever slower towards the end, since nobody knows when that is. */
  get #grown() { const gone = Math.max(0, Date.now() - (Date.parse(this.since) || Date.now())) / 1000; return .96 * (1 - Math.exp(-1.7 * gone / Math.max(5, this.usual || 60))); }
  #colours(waiting = false) { if (this.words && !waiting) return adrift(this.#hue, this.#time); const rows = this.desk.strands.into(this.desk, this.card); return rows.length || waiting ? rows : this.desk.strands.of(this.desk, this.card).rows; }

  /** The strands' colours run into each other, up and down: a tiny picture drawn large. */
  #ground(rows: string[], width: number, front: (row: number) => number) {
    const canvas = this.#cloth, share = 60 / width; canvas.width = 60; canvas.height = rows.length;
    const pen = canvas.getContext('2d')!;
    rows.forEach((colour, row) => {
      const reach = Math.max(2, front(row) * share), fill = pen.createLinearGradient(0, 0, reach, 0);
      fill.addColorStop(0, colour); fill.addColorStop(1, 'transparent'); pen.fillStyle = fill; pen.fillRect(0, row, reach, 1);
    });
    return canvas;
  }
  #edge(pen: CanvasRenderingContext2D) {
    const rows = this.#colours(true), { width, height } = pen.canvas;
    if (!rows.length) return;
    pen.globalAlpha = .5; pen.filter = 'blur(26px)'; pen.drawImage(this.#ground(rows, width, () => width * .72), -40, -24, width + 40, height + 48); pen.filter = 'none'; pen.globalAlpha = 1;
  }
  #weave(pen: CanvasRenderingContext2D, grown: number) {
    const rows = this.#colours(), { width, height } = pen.canvas, time = this.#time, count = Math.min(Math.max(rows.length, 78), Math.round(height / 3)), unit = width / 570, waving = (6 + 16 * (1 - grown)) * unit;
    const front = (row: number) => width * (.1 + grown * 1.25) + (Math.sin(row * 1.7 + time * 1.1) * 46 + Math.sin(row * .31 + time * .7) * 40) * unit;
    pen.imageSmoothingQuality = 'high'; pen.globalAlpha = .62; pen.drawImage(this.#ground(rows, width, row => front(row * count / rows.length)), 0, 0, width, height);
    // Over it the strands themselves: restless at first, lying ever straighter.
    pen.globalCompositeOperation = 'lighter'; pen.lineCap = 'round';
    for (let row = 0; row < count; row += 1) {
      const colour = rows[Math.floor(row * rows.length / count)], y = (row + .5) * height / count, reach = Math.min(width + 60, front(row)), ink = pen.createLinearGradient(0, 0, reach, 0);
      ink.addColorStop(0, colour); ink.addColorStop(.7, colour); ink.addColorStop(1, 'transparent');
      pen.beginPath(); pen.moveTo(0, y);
      for (let step = 1; step <= 12; step += 1) { const t = step / 12; pen.lineTo(reach * t, y + Math.sin(t * 5 + row * .33 - time * 1.8) * waving * t); }
      pen.strokeStyle = ink; pen.lineWidth = 1.5; pen.globalAlpha = .3 + .28 * Math.sin(row * 2.3) ** 2; pen.stroke();
      pen.setLineDash([width * .16, width * 1.3]); pen.lineDashOffset = -time * (230 + row % 7 * 34) * unit - row * 77; pen.lineWidth = 2.2; pen.globalAlpha = .85; pen.stroke(); pen.setLineDash([]);
    }
    if (this.words) letters(pen, this.words, rows, { count, unit, waving, time, front });
    pen.globalAlpha = 1; pen.globalCompositeOperation = 'source-over';
  }
  #unfold(pen: CanvasRenderingContext2D, own: { media: Made; at: number; done: () => void }, dt: number) {
    const { media } = own, { width, height } = pen.canvas, wide = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth, high = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
    own.at += dt / UNFOLD;
    if (own.at >= 1 || !wide || !high) { this.#unfolding = null; return own.done(); }
    const scale = Math.max(width / wide, height / high), left = (wide - width / scale) / 2, top = (high - height / scale) / 2, tall = height / ROWS;
    this.#weave(pen, this.#reached + (1 - this.#reached) * Math.min(1, own.at / .3));
    for (let row = 0; row < ROWS; row += 1) {
      const late = .16 * (.5 + .5 * Math.sin(row * 1.9)) + .1 * (.5 + .5 * Math.sin(row * .23 + 1)), x = width * ease(between((own.at - .1 - late) / .62, 0, 1)), y = top + row * tall / scale;
      pen.globalAlpha = between((own.at - late * .3) / .16, 0, 1);
      if (x < width - 1) pen.drawImage(media, between(left + x / scale, 0, wide - 1), y, 1, tall / scale, x, row * tall, width - x, tall + .6);
      if (x > 1) pen.drawImage(media, left, y, x / scale, tall / scale, 0, row * tall, x, tall + .6);
    }
    pen.globalAlpha = 1;
  }
}
customElements.define('awiw-canvas-weave', CanvasWeave);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-weave': CanvasWeave } }
