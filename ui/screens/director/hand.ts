// What the hands do on the canvas, the same everywhere: where the pointer is on a piece, one press carried along, and the key that sends.
import { logicalRect, readUiScale } from '../../../shared/ui-rect.js';
import type { Point } from './surface.ts';

type At = { clientX: number; clientY: number };
/** Where the pointer is on a piece, before any scale of the screen. */
export const pointOn = (piece: Element, { clientX, clientY }: At): Point => { const { left, top } = logicalRect(piece), scale = readUiScale(window); return [clientX / scale - left, clientY / scale - top]; };
/** A press held on what was pressed and carried sideways: how far each time it moves, and once when it is let go. */
export function carrySideways(event: PointerEvent, move: (dx: number, now: PointerEvent) => void, done: () => void) {
  const element = event.currentTarget as HTMLElement, scale = readUiScale(window), go = (now: PointerEvent) => move((now.clientX - event.clientX) / scale, now);
  event.preventDefault(); event.stopPropagation(); element.setPointerCapture(event.pointerId); element.addEventListener('pointermove', go);
  element.addEventListener('lostpointercapture', () => { element.removeEventListener('pointermove', go); done(); }, { once: true });
}
/** Enter sends what was written, but not while a letter is still being put together, and with Shift it begins a new line. */
export const sends = (event: KeyboardEvent) => event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229;
