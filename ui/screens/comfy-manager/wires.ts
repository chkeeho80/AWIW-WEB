// The wires of the custom nodes board and the glide of its cards, in one frame loop: a card moves smoothly to where the
// layout puts it and its wires follow, with a light travelling along each. With motion reduced everything stands at once.
import { motionReduced } from '../../parts/base.ts';

export type Line = { from: string; to: string; fromY: number; toY: number; color: string; cut: boolean; alpha: number; lit?: boolean };
type Place = { x: number; y: number; w: number; h: number };
const along = (u: number, a: number, b: number, c: number, d: number) => { const v = 1 - u; return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d; };

export class WireField {
  lines: Line[] = [];
  /** How far the board is scrolled; the wires stand still in the window and are drawn moved. */
  scroll: number;
  private places = new Map<string, Place & { nx: number; ny: number }>();
  private frame = 0; private last = 0;
  private canvas: () => HTMLCanvasElement | null;
  private card: (key: string) => HTMLElement | null;
  private color: (name: string) => string;
  /** How far inside a card's right edge its wires begin. */
  private inset: (key: string) => number;
  constructor(canvas: WireField['canvas'], card: WireField['card'], color: WireField['color'], inset: WireField['inset'], start: number) { this.scroll = -start; this.canvas = canvas; this.card = card; this.color = color; this.inset = inset; }

  /** Where every card belongs now; a card not seen before starts there. */
  settle(places: Map<string, Place>, jump = false) {
    for (const key of this.places.keys()) if (!places.has(key)) this.places.delete(key);
    for (const [key, place] of places) { const now = this.places.get(key), still = !now || jump || motionReduced(); this.places.set(key, { ...place, nx: still ? place.x : now.nx, ny: still ? place.y : now.ny }); }
    this.wake();
  }
  wake() { if (!this.frame) { this.last = 0; this.frame = requestAnimationFrame(this.draw); } }
  stop() { cancelAnimationFrame(this.frame); this.frame = 0; }

  private draw = (now: number) => {
    this.frame = 0;
    const canvas = this.canvas(), pen = canvas?.getContext('2d'); if (!canvas || !pen) return;
    const step = 1 - Math.exp(-Math.min(.05, this.last ? (now - this.last) / 1000 : .016) * 8), still = motionReduced(); this.last = now;
    let moving = false;
    for (const [key, place] of this.places) {
      if (Math.abs(place.x - place.nx) + Math.abs(place.y - place.ny) > .2) { place.nx += (place.x - place.nx) * step; place.ny += (place.y - place.ny) * step; moving = true; } else { place.nx = place.x; place.ny = place.y; }
      const card = this.card(key); if (card) card.style.transform = `translate(${place.nx.toFixed(2)}px, ${place.ny.toFixed(2)}px)`;
    }
    const scale = canvas.width / Math.max(1, canvas.clientWidth); pen.setTransform(scale, 0, 0, scale, 0, 0); pen.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight); pen.lineCap = 'round';
    this.lines.forEach((line, index) => {
      const a = this.places.get(line.from), b = this.places.get(line.to); if (!a || !b) return;
      const x0 = a.nx + a.w - this.inset(line.from), y0 = a.ny + line.fromY - this.scroll, x1 = b.nx, y1 = b.ny + line.toY - this.scroll, bend = Math.max(46, Math.abs(x1 - x0) * .45);
      if (Math.max(y0, y1) < -20 || Math.min(y0, y1) > canvas.clientHeight + 20) return;
      pen.strokeStyle = line.color; pen.lineWidth = line.lit ? 3.4 : 2.5; pen.globalAlpha = line.alpha * .75; pen.setLineDash(line.cut ? [3, 11] : []);
      pen.beginPath(); pen.moveTo(x0, y0); pen.bezierCurveTo(x0 + bend, y0, x1 - bend, y1, x1, y1); pen.stroke(); pen.setLineDash([]);
      if (line.cut || still) return;
      const u = (now / 1000 * .26 + index * .37) % 1, x = along(u, x0, x0 + bend, x1 - bend, x1), y = along(u, y0, y0, y1, y1), glow = pen.createRadialGradient(x, y, 0, x, y, 13);
      glow.addColorStop(0, this.color('--color-board-ink')); glow.addColorStop(.25, line.color); glow.addColorStop(1, 'transparent');
      pen.globalAlpha = line.alpha * Math.sin(Math.PI * u); pen.fillStyle = glow; pen.beginPath(); pen.arc(x, y, 13, 0, 7); pen.fill();
    });
    pen.globalAlpha = 1;
    if (moving || this.lines.length && !still) this.frame = requestAnimationFrame(this.draw);
  };
}
