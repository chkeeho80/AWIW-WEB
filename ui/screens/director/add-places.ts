// Where everything that can be put down stands around the spot that was pressed, and what typed words point at.
import { hold } from './surface.ts';
import type { Point } from './surface.ts';

export type Look = 'person' | 'text' | 'image' | 'video' | 'join' | 'song' | 'voice' | 'audio' | 'sound' | 'upload' | 'library';
export const LOOKS: Record<Look, [number, number]> = {
  person: [92, 108], text: [140, 84], image: [140, 94], video: [168, 94], join: [148, 66], song: [140, 84], voice: [140, 84], audio: [140, 84], sound: [140, 84], upload: [64, 60], library: [64, 60],
};
// On empty ground: what is seen above, what is heard (and read) below; what comes in at the left, what goes on at the right.
const AROUND: Record<Look, Point> = {
  person: [-222, -186], image: [0, -186], video: [234, -186], join: [348, 0], song: [-196, 172], voice: [0, 172], sound: [196, 172], text: [-98, 172], audio: [98, 172], upload: [-336, -46], library: [-336, 56],
};
/** The line in the middle, the room the app's side menu takes, and what a name (with the words under it) and the row of ways need around a card. */
export const LINE: Point = [430, 58];
const NAME = 54, WAYS = 84, EDGE = 14, TOP = 58, MENU = 78, ROW = 168;

/** Beside a card: one column, or two when there are more than three, the second set between the rows of the first (its threads pass
 *  under the words there). */
function fan(count: number, side: 'in' | 'out'): Point[] {
  const near = count > 3 ? Math.ceil(count / 2) : count, sign = side === 'out' ? 1 : -1, far = count - near;
  return Array.from({ length: count }, (_, at) => { const second = at >= near, row = second ? at - near : at, rows = second ? far : near; return [sign * (second ? 400 : 200), (row - (rows - 1) / 2 + (second && far === near ? .5 : 0)) * ROW + (second ? 16 : 0)]; });
}

export type Places = { k: number; mid: Point; at: Point[] };
/** `spot`: where it was pressed; `room`: the width and height that can be used. All of it stays in sight. */
export function placesFor(looks: Look[], spot: Point, room: Point, side?: 'in' | 'out'): Places {
  const at = side ? fan(looks.length, side) : looks.map(look => AROUND[look]), boxes = looks.map((look, i) => ({ x: at[i][0], y: at[i][1], w: LOOKS[look][0], h: LOOKS[look][1] }));
  if (!side) boxes.push({ x: 0, y: 0, w: LINE[0], h: LINE[1] });
  const left = Math.min(...boxes.map(box => box.x - box.w / 2)), right = Math.max(...boxes.map(box => box.x + box.w / 2)), top = Math.min(...boxes.map(box => box.y - box.h / 2)) - WAYS, bottom = Math.max(...boxes.map(box => box.y + box.h / 2)) + NAME;
  const usual = hold(Math.min(room[0] / 1920, room[1] / 1080), .84, 2), k = Math.max(.5, Math.min(usual, (room[1] - TOP - EDGE) / (bottom - top), (room[0] - EDGE - MENU) / (right - left)));
  return { k, mid: [hold(spot[0], MENU - left * k, room[0] - EDGE - right * k), hold(spot[1], TOP - top * k, room[1] - EDGE - bottom * k)], at };
}

/** Which of these the typed words speak of. A name of one letter counts only when it is written alone. */
export function meant(typed: string, rows: { words: string }[]): number[] {
  const said = typed.trim().toLowerCase().split(/\s+/).filter(Boolean), short = (word: string) => word.length < (/^[\x20-\x7e]+$/.test(word) ? 3 : 2);
  return rows.flatMap(({ words }, at) => words.toLowerCase().split(/[\s·,]+/).some(word => word && said.some(own => own === word || !short(own) && (word.startsWith(own) || !short(word) && own.startsWith(word)))) ? [at] : []);
}

/** The next one from `now` in the direction of an arrow key; -1 when there is none that way. */
export function toward(at: Point[], now: Point, key: string): number {
  const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, Point>)[key];
  let best = -1, least = Infinity;
  at.forEach(([x, y], i) => { const ahead = (x - now[0]) * dx + (y - now[1]) * dy, aside = Math.abs((x - now[0]) * dy) + Math.abs((y - now[1]) * dx), far = ahead + aside * 2; if (ahead > 8 && far < least) { least = far; best = i; } });
  return best;
}
