// The light from what a cut is made of up into the cut, on the plan of a short. The frames move freely, so where a thread runs is
// read off the screen each time it is drawn.
import { motionReduced } from '../../parts/base.ts';
import { logicalRect, readUiScale } from '../../../shared/ui-rect.js';
import type { CanvasShort } from './short.ts';
import type { Bend, Point } from './surface.ts';

const PARTS = 14;
const along = ([a, b, c, d]: Bend, t: number): Point => { const v = 1 - t, at = (n: 0 | 1) => v ** 3 * a[n] + 3 * v * v * t * b[n] + 3 * v * t * t * c[n] + t ** 3 * d[n]; return [at(0), at(1)]; };

/** One light on its way along a thread, its head at `head` (0 to 1), its tail fading behind it; no farther than `most`. */
export function pulse(pen: CanvasRenderingContext2D, place: (t: number) => Point, head: number, { step, width, alpha, most = 1 }: { step: number; width: number; alpha: number; most?: number }) {
  pen.lineWidth = width;
  for (let part = 0; part < PARTS; part += 1) { const at = head - part * step; if (at < 0 || at > most) continue; pen.globalAlpha = alpha * (1 - part / PARTS); pen.beginPath(); pen.moveTo(...place(at)); pen.lineTo(...place(Math.min(most, at + step))); pen.stroke(); }
}

export class ShortThreads {
  readonly #canvas: HTMLCanvasElement;
  readonly #host: CanvasShort;
  readonly #colours = new Map<string, string>();
  #frame = 0;
  constructor(canvas: HTMLCanvasElement, host: CanvasShort) { this.#canvas = canvas; this.#host = host; }
  wake() { this.#frame ||= requestAnimationFrame(this.#draw); }
  stop() { cancelAnimationFrame(this.#frame); this.#frame = 0; }
  #colour(material: HTMLElement) { const name = /var\((--[\w-]+)\)/.exec(material.style.getPropertyValue('--c'))?.[1] || '--canvas-accent'; if (!this.#colours.has(name)) this.#colours.set(name, getComputedStyle(this.#host).getPropertyValue(name).trim()); return this.#colours.get(name)!; }
  #draw = (now: number) => {
    this.#frame = 0; const canvas = this.#canvas, host = this.#host, { desk, pointed } = host, cuts = desk.board?.short?.cuts || [], sharp = Math.min(2, devicePixelRatio * readUiScale(window)), width = Math.round(host.clientWidth * sharp), height = Math.round(host.clientHeight * sharp);
    if (!canvas.isConnected || !width || !height) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const pen = canvas.getContext('2d')!, still = motionReduced(), { left, top } = logicalRect(host), u = Math.min(host.clientWidth / 1920, host.clientHeight / 1080); pen.setTransform(sharp, 0, 0, sharp, 0, 0); pen.clearRect(0, 0, width, height); pen.lineCap = 'round';
    const find = (what: string, id: string) => host.renderRoot.querySelector<HTMLElement>(`[data-${what}="${id}"]`), boxes = new Map<string, ReturnType<typeof logicalRect>>(), box = (element: HTMLElement, id: string) => { if (!boxes.has(id)) boxes.set(id, logicalRect(element)); return boxes.get(id)!; };
    for (const [at, cut] of host.flying ? [] : cuts.entries()) {
      const frame = find('cut', cut.id); if (!frame) continue; const end = box(frame, cut.id);
      for (const [slot, id] of cut.uses.entries()) {
        const material = find('material', id); if (!material) continue;
        const start = box(material, id), mine = cuts.filter(row => row.uses.includes(id)), a: Point = [start.left - left + start.width * (mine.indexOf(cut) + 1) / (mine.length + 1), start.top - top - 4 * u], b: Point = [end.left - left + end.width * (slot + 1) / (cut.uses.length + 1), end.bottom - top + 4 * u], middle = (a[1] + b[1]) / 2;
        this.#thread(pen, [a, [a[0], middle], [b[0], middle], b], this.#colour(material), pointed ? pointed === cut.id || pointed === id ? 'lit' : 'dim' : '', still ? null : now, at + slot * .6, u);
      }
    }
    if (!still) this.wake();
  };
  #thread(pen: CanvasRenderingContext2D, run: Bend, colour: string, how: '' | 'lit' | 'dim', now: number | null, seed: number, u: number) {
    pen.strokeStyle = colour; pen.globalAlpha = how === 'dim' ? .05 : how ? .6 : .2; pen.lineWidth = (how === 'lit' ? 1.7 : 1.1) * u; pen.beginPath(); pen.moveTo(...run[0]); pen.bezierCurveTo(...run[1], ...run[2], ...run[3]); pen.stroke();
    if (now !== null) pulse(pen, t => along(run, t), (now / (how === 'lit' ? 1300 : 3600) + seed * .37) % 1.35, { step: .018, width: (how === 'lit' ? 2.8 : 1.9) * u, alpha: how === 'dim' ? .08 : how ? 1 : .65 });
    pen.globalAlpha = 1;
  }
}
