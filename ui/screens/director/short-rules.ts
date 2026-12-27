// Where everything of a short's plan stands: every cut as a frame as wide as it is long, and under them what they are made of.
// Counted in the units of a 1920 by 1080 screen, set in the middle of the room there is.
import type { Short, ShortCut, ShortMaterial } from '../../data/director-types.ts';
import { t } from '../../../shared/i18n.js';
import '../../../shared/locales/canvas-short.js';
import { CUT, cutRows, sideBySide, usedMaterials } from '../../../shared/canvas-short.js';

export const words = (key: string, values?: Record<string, unknown>): string => t('canvasShort.' + key, values);
export type Place = { x: number; y: number; w: number; h: number };
export type PlanLayout = {
  u: number; ox: number; oy: number; two: boolean; perSecond: number;
  cuts: Map<string, Place & { size: number }>; gaps: Place[]; materials: Map<string, Place>;
};
const LEFT = 130, RIGHT = 1790, GAP = 14, HEAD = 84, ONE = { y: 196, h: 396 }, TWO = { y: 180, h: 214, step: 226 }, GROUND = 886;
/** What the shortest cut needs for its words, whatever its length. */
const ROOM = 88, WIDEST = 46;
const MATERIAL_SIZE: Record<string, [number, number]> = { person: [124, 164], clothes: [132, 132], place: [236, 132], thing: [132, 132] };

/** Letters of Korean are wider than those of English. */
export const weight = (text: string) => [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? 1 : .56), 0);
/** The sizes a cut's words can have, as --font-size-short-1 and on; what is said stands one size larger. */
const SIZES = [12.5, 14.5, 16.5, 19, 22, 25, 28], SMALLEST = 12;
/** The largest of them its words can have to stand in its frame. */
function fitting({ what, line }: ShortCut, w: number, h: number, two: boolean, u: number) {
  const across = w - (two ? 28 : 40), down = h - (two ? 76 : 122), real = (size: number) => Math.max(size, SMALLEST / u);
  // (A word is not broken: a line loses a letter or two at its end, and takes one word of four letters at least.)
  const tall = (text: string, size: number) => text ? Math.ceil(weight(text) / Math.max(1, across / size - 1.4)) * size * 1.45 : 0;
  for (let step = two ? 4 : 6; step > 1; step -= 1) if (across / real(SIZES[step]) >= 4.2 && tall(what, real(SIZES[step - 1])) + tall(line && line + '“”', real(SIZES[step])) + 12 <= down) return step;
  return 1;
}
export function planLayout(plan: Pick<Short, 'cuts' | 'materials' | 'title' | 'limit' | 'story'>, width: number, height: number, held?: number): PlanLayout {
  const u = Math.min(width / 1920, height / 1080), lines = cutRows(plan.cuts) as ShortCut[][], two = lines.length > 1, row = two ? TWO : ONE;
  const perSecond = held || Math.min(WIDEST, ...lines.map(line => (RIGHT - LEFT - GAP * (line.length - 1) - ROOM * line.length) / Math.max(1, line.reduce((sum, cut) => sum + cut.seconds, 0))));
  const cuts: PlanLayout['cuts'] = new Map(), gaps: Place[] = [], middle: Record<string, number> = {};
  lines.forEach((line, at) => {
    const y = row.y + at * TWO.step; let x = LEFT;
    for (const cut of line) {
      const w = ROOM + cut.seconds * perSecond; cuts.set(cut.id, { x, y, w, h: row.h, size: fitting(cut, w, row.h, two, u) }); middle[cut.id] = x + w / 2; x += w + GAP;
      gaps.push({ x: x - GAP / 2 - 17, y: y + row.h / 2 - 40, w: 34, h: 80 });
    }
  });
  const wanted = (usedMaterials(plan) as ShortMaterial[]).map(item => { const mine = plan.cuts.filter(cut => cut.uses.includes(item.id)); return { item, w: MATERIAL_SIZE[item.kind][0] + 40, want: mine.reduce((sum, cut) => sum + middle[cut.id], 0) / mine.length }; }).sort((a, b) => a.want - b.want);
  // Too many to stand side by side as they are: all of them a little smaller.
  const small = Math.min(1, (RIGHT - LEFT + 20) / Math.max(1, wanted.reduce((sum, one) => sum + one.w, 0))), materials = new Map<string, Place>();
  for (const { item, at } of sideBySide(wanted.map(one => ({ ...one, w: one.w * small })), [LEFT - 10, RIGHT + 10]) as { item: ShortMaterial; at: number }[]) { const [w, h] = MATERIAL_SIZE[item.kind].map(side => side * small); materials.set(item.id, { x: at - w / 2, y: GROUND - h, w, h }); }
  return { u, ox: (width - 1920 * u) / 2, oy: (height - 1080 * u) / 2, two, perSecond, cuts, gaps, materials };
}
export const HEADLINE = HEAD;
/** A place on the screen, as a style. */
export const placed = ({ u, ox, oy }: Pick<PlanLayout, 'u' | 'ox' | 'oy'>, { x, y, w, h }: Place) => `left:${(ox + x * u).toFixed(1)}px;top:${(oy + y * u).toFixed(1)}px;width:${(w * u).toFixed(1)}px;height:${(h * u).toFixed(1)}px`;

/** The cuts with one taken to where the pointer holds it (in units): before the first whose middle it has not passed, in its row. */
export function carried(cuts: ShortCut[], id: string, [x, y]: [number, number], { cuts: at, two }: PlanLayout): ShortCut[] {
  const own = cuts.find(cut => cut.id === id)!, others = cuts.filter(cut => cut !== own), rowOf = (top: number) => two ? Math.max(0, Math.min(1, Math.round((top - TWO.y) / TWO.step))) : 0, mine = rowOf(y);
  const before = others.filter(cut => { const place = at.get(cut.id)!, row = rowOf(place.y); return row < mine || row === mine && x > place.x + place.w / 2; }).length;
  return [...others.slice(0, before), own, ...others.slice(before)];
}
/** A new cut after this one: what it is made of is that one's, its words still to be written. */
export function cutAfter(cuts: ShortCut[], at: number, what: string): [ShortCut[], ShortCut] {
  const fresh: ShortCut = { id: 'c' + crypto.randomUUID().slice(0, 8), what, line: '', seconds: CUT.usual, uses: [...cuts[at]?.uses || []] };
  return [[...cuts.slice(0, at + 1), fresh, ...cuts.slice(at + 1)], fresh];
}
