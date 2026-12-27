// What is drawn by hand on the canvas shares this: a pen on a sheet as sharp as the screen, a page of 1920 by 1080 set in the middle
// of the room there is, and a place along a curve.
import { readUiScale } from '../../../shared/ui-rect.js';
import type { Bend, Point } from './surface.ts';

/** How many dots a sheet has to a unit of the page. */
export const sharpness = () => Math.min(2, devicePixelRatio * readUiScale(window));
/** A clean sheet over an area and the pen on it, counted in the page's own units; null while there is nothing to draw on. */
export function penOn(canvas: HTMLCanvasElement | null, { width: wide, height: tall }: { width: number; height: number }): CanvasRenderingContext2D | null {
  const sharp = sharpness(), width = Math.round(wide * sharp), height = Math.round(tall * sharp); if (!canvas?.isConnected || !width || !height) return null;
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const pen = canvas.getContext('2d')!; pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, width, height); pen.setTransform(sharp, 0, 0, sharp, 0, 0); return pen;
}
export const sizeOf = ({ clientWidth: width, clientHeight: height }: HTMLElement) => ({ width, height });
export const pageOf = ({ width, height }: { width: number; height: number }) => { const u = Math.min(width / 1920, height / 1080); return { u, ox: (width - 1920 * u) / 2, oy: (height - 1080 * u) / 2 }; };
/** Where a curve is at `t`, 0 at its beginning and 1 at its end. */
export const along = ([a, b, c, d]: Bend, t: number): Point => { const u = 1 - t, p = u * u * u, q = 3 * u * u * t, r = 3 * u * t * t, s = t * t * t; return [p * a[0] + q * b[0] + r * c[0] + s * d[0], p * a[1] + q * b[1] + r * c[1] + s * d[1]]; };
