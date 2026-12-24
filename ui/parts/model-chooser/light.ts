// The light of the model chooser: strands in the colours of the model in the middle, running down into the card it would make; and the
// plate a model without a picture shows, woven or, for music, a wave.
import { pictureStrands, plainStrands } from '../strand-colours.ts';

const STRANDS = 24;
type Box = { x: number; y: number; w: number; h: number };
const sum = (text: string) => [...text].reduce((all, letter) => all * 31 + letter.charCodeAt(0) >>> 0, 7);
/** The family's own colour, the same everywhere. */
export const toneOf = (family = '') => `--model-tone-${[...family].reduce((all, letter) => all + letter.charCodeAt(0), 0) % 8 + 1}`;
const tone = (family?: string) => getComputedStyle(document.documentElement).getPropertyValue(toneOf(family)).trim();
export const plainLight = (family?: string) => plainStrands(tone(family), STRANDS);
export const pictureLight = (picture: HTMLImageElement) => pictureStrands(picture, STRANDS, 8, true);

export function plate(canvas: HTMLCanvasElement, name: string, family: string | undefined, music: boolean) {
  const pen = canvas.getContext('2d')!, seed = sum(name), { width: w, height: h } = canvas;
  pen.clearRect(0, 0, w, h); pen.strokeStyle = tone(family); pen.lineCap = 'round';
  if (music) for (let i = 0; i < 26; i += 1) {
    const reach = 14 + 120 * Math.abs(Math.sin(i * (.31 + seed % 7 * .06)) * Math.sin(i * .13 + seed % 5)), x = 23 + i * 10;
    pen.lineWidth = 5; pen.globalAlpha = .35 + reach / 210; pen.beginPath(); pen.moveTo(x, h * .42 - reach); pen.lineTo(x, h * .42 + reach); pen.stroke();
  } else for (let i = 0; i < 30; i += 1) {
    const u = i / 29; pen.lineWidth = 1.4; pen.globalAlpha = .2 + .6 * Math.abs(Math.sin(i * 1.7 + seed)); pen.beginPath(); pen.moveTo(10 + u * (w - 20), 0);
    pen.bezierCurveTo(w / 2 + (u - .5) * 60 + seed % 90 - 45, h * .38, w / 2 + (u - .5) * 40 - seed % 70 + 35, h * .62, 10 + (1 - u) * (w - 20), h); pen.stroke();
  }
}

/** `power` 0–1: weak while the arc turns and for a model that cannot be used. A still picture (motion off) has no running light. */
export function pour(pen: CanvasRenderingContext2D, from: Box, card: Box, colours: string[], power: number, time: number, still: boolean) {
  const top = from.y + from.h, foot = card.y + 3, high = foot - top, mid = card.x + card.w / 2;
  pen.globalCompositeOperation = 'lighter'; pen.lineCap = 'round';
  for (let i = 0; i < STRANDS; i += 1) {
    const u = (i + .5) / STRANDS - .5, x0 = from.x + from.w / 2 + u * from.w * .92, x1 = mid + u * (card.w - 30), sway = still ? 0 : Math.sin(time * 1.1 + i * .8) * 9 + Math.sin(time * .7 + i * 2.1) * 7;
    const at = (t: number): [number, number] => { const q = 1 - t; return [q ** 3 * x0 + 3 * q * q * t * (mid + u * from.w * .5 + sway) + 3 * q * t * t * (mid + u * card.w * .55 - sway) + t ** 3 * x1, top + high * t]; };
    pen.strokeStyle = colours[i]; pen.globalAlpha = .3 * power; pen.lineWidth = 1.1; pen.beginPath(); pen.moveTo(...at(0));
    for (let t = .1; t <= 1.001; t += .1) pen.lineTo(...at(t));
    pen.stroke();
    const run = (time * (.5 + i * 7 % 5 * .07) + i * .37) % 1.3 - .15; pen.lineWidth = 2;
    for (let part = 0; !still && part < 6; part += 1) {
      const head = run - part * .035, tail = head - .035;
      if (tail < 0 || head > 1) continue;
      pen.globalAlpha = .95 * power * (1 - part / 6); pen.beginPath(); pen.moveTo(...at(head)); pen.lineTo(...at(tail)); pen.stroke();
    }
    pen.globalAlpha = .5 * power; pen.lineWidth = 3; pen.beginPath(); pen.moveTo(x1 - card.w / 52, foot - 2); pen.lineTo(x1 + card.w / 52, foot - 2); pen.stroke();
  }
  pen.globalCompositeOperation = 'source-over'; pen.globalAlpha = 1;
}
