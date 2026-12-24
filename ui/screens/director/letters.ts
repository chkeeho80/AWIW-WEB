// A card made of words alone: its own words are woven into the picture. At the front of the weave they can still be read; where it
// has passed they are drawn out into strands. Their colours begin anywhere and never stop changing.
import { between, STRANDS } from './strands.ts';

type RGB = [number, number, number];
const shade = (angle: number, light: number): RGB => {
  const part = (n: number) => { const k = (n + (angle % 360 + 360) % 360 / 30) % 12; return 255 * (light - .8 * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [part(0), part(8), part(4)];
};
/** Three lights going round the colours, each at its own pace, run into each other from top to bottom. */
export function adrift(hue: number, time: number) {
  const lights = [hue + time * 31, hue + 75 + time * 47 + Math.sin(time * .6) * 40, hue + 190 + time * 23 + Math.sin(time * .43) * 55].map((angle, at) => shade(angle, at === 1 ? .8 : .72));
  return Array.from({ length: STRANDS }, (_, row) => {
    const t = row / (STRANDS - 1) * 2, from = Math.min(1, Math.floor(t)), part = t - from, soft = part * part * (3 - 2 * part);
    return `rgb(${lights[from].map((value, at) => Math.round(value + (lights[from + 1][at] - value) * soft)).join(' ')})`;
  });
}

type Cloth = { count: number; unit: number; waving: number; time: number; front(row: number): number };
export function letters(pen: CanvasRenderingContext2D, words: string, rows: string[], { count, unit, waving, time, front }: Cloth) {
  const { width, height } = pen.canvas, lines = Math.round(between(height / 17, 6, 26)), size = height / lines * .66, step = size * .98, text = [...words, ' ', ' ', ' '];
  pen.font = `600 ${size}px ${getComputedStyle(document.documentElement).fontFamily}`; pen.textAlign = 'center'; pen.textBaseline = 'middle';
  for (let line = 0; line < lines; line += 1) {
    const row = (line + .5) / lines * count, y = (line + .5) * height / lines, reach = Math.min(width * 1.4, front(row)), band = width * .62, move = time * (26 + line % 5 * 7) * unit;
    pen.fillStyle = rows[Math.floor(row * rows.length / count)];
    for (let at = Math.floor((reach - band - move) / step); at * step + move < reach; at += 1) {
      const x = at * step + move, near = 1 - (reach - x) / band, letter = text[((at + line * line * 7 + line * 3) % text.length + text.length) % text.length];
      if (near <= 0 || x < -size || x > width + size || letter === ' ') continue;
      const t = x / reach;
      pen.globalAlpha = between(near * 1.5, 0, 1) * between((1 - near) * 9, 0, 1) * .95;
      pen.save(); pen.translate(x, y + Math.sin(t * 5 + row * .33 - time * 1.8) * waving * t); pen.scale(1 + (1 - near) ** 2 * 1.6, near ** .7); pen.fillText(letter, 0, 0); pen.restore();
    }
  }
}
