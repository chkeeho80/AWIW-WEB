// What a music video's plan says and draws of its song: the words of the screen, how loud the song is at a second, its wave.
import type { ShortCut, ShortMaterial, Song } from '../../data/director-types.ts';
import { beatsOf } from '../../../shared/canvas-mv.js';
import { t } from '../../../shared/i18n.js';
import '../../../shared/locales/canvas-mv.js';

export const sung = (key: string, values?: Record<string, unknown>): string => t('canvasMv.' + key, values);
export type Sort = 'sing' | 'dance' | 'scene';
export const SORTS: Sort[] = ['sing', 'dance', 'scene'];
/** The page is 1920 by 1080; what stands on the song goes from LEFT for WIDE. */
export const LEFT = 130, WIDE = 1660;
export const pageOf = (width: number, height: number) => { const u = Math.min(width / 1920, height / 1080); return { u, ox: (width - 1920 * u) / 2, oy: (height - 1080 * u) / 2 }; };
export const TONE: Record<Sort, string> = { sing: '--canvas-sing', dance: '--canvas-dance', scene: '--canvas-scene' };
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
/** "VERSE 2" in the person's words. */
export const partName = (name: string) => { const [, what, no] = /^(.*?)\s*(\d*)$/.exec(name.trim())!, known = sung(what.toUpperCase()); return (known.startsWith('canvasMv.') ? what : known) + (no ? ' ' + no : ''); };
/** Minutes of making, to the nearest five: measured on this kind of card, a cut takes about two, a picture half of one. */
export function howLong(cuts: number, pictures: number) { const all = Math.max(5, Math.round((cuts * 2.1 + pictures * .6) / 5) * 5), h = Math.floor(all / 60), n = all % 60; return h ? sung(n ? 'hours' : 'hour', { h, n }) : sung('minutes', { n }); }

/** How loud a song is at a second of it, 0 to 1. */
export const loudOf = ({ wave = [], seconds }: Pick<Song, 'wave' | 'seconds'>) => { const top = Math.max(.01, ...wave); return (at: number) => (wave[Math.min(wave.length - 1, Math.max(0, Math.floor(at / seconds * wave.length)))] || 0) / top; };
/** A wave round its middle line, over `w` from second `from` to `to`. */
export function drawWave(pen: CanvasRenderingContext2D, loud: (at: number) => number, [x, y, w, h]: [number, number, number, number], from: number, to: number, step = 2) {
  pen.beginPath(); for (let at = 0; at <= w; at += step) pen.lineTo(x + at, y + h / 2 - Math.max(.03, loud(from + (to - from) * at / w)) * h / 2);
  for (let at = w; at >= 0; at -= step) pen.lineTo(x + at, y + h / 2 + Math.max(.03, loud(from + (to - from) * at / w)) * h / 2); pen.closePath(); pen.fill();
}
/** The song as a cut has it: the voice stands up where it is sung, the beats where it is danced, and under a scene it only passes by. */
export function loudIn(song: Song, sort: Sort) {
  const loud = loudOf(song), beats = beatsOf(song) as number[], lines = song.lines || [];
  if (sort === 'scene') return (at: number) => loud(at) * .42;
  if (sort === 'sing') return (at: number) => loud(at) * (lines.some(line => at >= line.from && at <= line.to) ? 1.1 : .4);
  return (at: number) => { let low = 0, high = beats.length; while (low < high) { const mid = low + high >> 1; if (beats[mid] <= at) low = mid + 1; else high = mid; } const beat = beats[low - 1], next = beats[low]; return beat === undefined || next === undefined ? loud(at) * .5 : loud(at) * (1.2 - (at - beat) / (next - beat)); };
}
const WIDTHS: Record<ShortMaterial['kind'], number> = { person: 84, clothes: 104, thing: 104, place: 184, dance: 184 }, APART = 66, ROOM = 190;
/** Where the things a video is made of stand along the bottom, in the middle of the page; `end`: after the last. */
export function materialSpots(materials: ShortMaterial[]): Map<string, { x: number; w: number }> & { end: number } {
  const wide = materials.reduce((sum, row) => sum + WIDTHS[row.kind], 0), apart = Math.min(APART, (WIDE - ROOM - wide) / Math.max(1, materials.length - 1)), spots = new Map<string, { x: number; w: number }>(); let x = 960 - (wide + apart * (materials.length - 1)) / 2;
  for (const row of materials) { const w = WIDTHS[row.kind]; spots.set(row.id, { x, w }); x += w + apart; }
  return Object.assign(spots, { end: x });
}
export const sortOf = (cut: ShortCut): Sort => cut.sort || 'scene';
