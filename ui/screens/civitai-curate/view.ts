// Pure rules of Curate's motion, as the old gallery computed them (src/civitai-curate-gallery.js, main 79c4d029): where
// each picture stands in front of you (walk) and on the wall, where each place stands in the street, how far one step
// eases each frame, and the four strongest colours of a small picture (the room's light).

/** A picture's size on the page: what is known of it; 2:3 when nothing is. */
type Sized = { width?: number; height?: number };
const ratio = (image: Sized) => (image.width || 0) > 0 && (image.height || 0) > 0 ? image.width! / image.height! : 2 / 3;
export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** The share of the remaining way one frame covers: the same time whatever the frame rate (old G:235-236). */
export const easeStep = (dt: number) => 1 - Math.exp(-Math.min(100, Math.max(1, dt)) / 96);
/** The wheel takes one step per 170 ms (old G:58); a drag starts after 8 px (old G:65). */
export const WHEEL_GAP = 170, DRAG_START = 8;
/** How many pictures (walk) or places (street) a drag of dx px moves, on a stage w px wide (old G:67-68). */
export const dragSteps = (dx: number, w: number, street: boolean) => dx / (w * (street ? .34 : .3));

/** The size a picture stands at in front of you: up to 74% of the stage's height and 56% of its width (old G:174-175). */
export function fit(image: Sized, w: number, h: number): [number, number] {
  const r = ratio(image), tall = h * .74, widest = w * .56;
  let ph = tall, pw = ph * r;
  if (pw > widest) { pw = widest; ph = pw / r; }
  return [pw, ph];
}

type Stand = { w: number; h: number; transform: string; opacity: number; z: number; dim: number };
/** One picture in the walk: d = its distance from the walker in pictures (fractional while moving); centreWidth = the
 *  width of the picture in front; about = "About this picture" is open (the picture steps aside, the others go) (old G:189-199). */
export function walkStand(image: Sized, d: number, centreWidth: number, w: number, h: number, about: boolean, offset = 0): Stand {
  const [pw, ph] = fit(image, w, h), a = Math.abs(d), scale = 1 - Math.min(a, 1) * .42 - clamp(a - 1, 0, 3) * .06;
  const near = centreWidth / 2 + pw * .58 / 2 + w * .035, x = Math.sign(d) * (Math.min(a, 1) * near + Math.max(0, a - 1) * w * .13) + (about ? -w * .2 : 0);
  const opacity = about ? (a < .5 ? 1 : 0) : Math.max(0, 1 - Math.max(0, a - 1) * .4);
  return { w: pw, h: ph, transform: `translate(${x}px,${offset}px) rotateY(${-clamp(d, -1.6, 1.6) * 22}deg) scale(${scale})`, opacity, z: 100 - Math.round(a * 10), dim: a > .5 ? Math.min(.6, a * .2) : 0 };
}

/** One place in the street (old G:158-166): its card width and grid height, and where it stands at distance d. */
export const hallSize = (w: number, h: number) => ({ width: clamp(w * .34, 300, 680), grid: clamp(h * .44, 200, 520) });
export function streetStand(d: number, w: number) {
  const a = Math.abs(d), opacity = Math.max(0, 1 - Math.max(0, a - 1) * .45);
  return { transform: `translate(${Math.sign(d) * (Math.min(a, 1) * w * .34 + Math.max(0, a - 1) * w * .2)}px,0) rotateY(${-clamp(d, -1.4, 1.4) * 30}deg) scale(${1 - Math.min(a, 1) * .24})`,
    opacity, z: 100 - Math.round(a * 10), dim: a > .5 ? Math.min(.6, a * .28) : 0 };
}

type WallSpot = { w: number; h: number; x: number; y: number };
/** The wall (old G:140-153): rows 88% of the stage wide with 14 px between, a row about 26% of the stage high (150–300 px),
 *  each row stretched to the full width but the last, which stays at most 1.15 rows high; the first row 210 px down. */
export function wallPlan(images: Sized[], w: number, h: number) {
  const full = w * .88, gap = 14, rowHeight = clamp(h * .26, 150, 300), rows: [number, number][][] = [];
  let row: [number, number][] = [], sum = 0;
  images.forEach((image, index) => { const r = ratio(image); row.push([index, r]); sum += r * rowHeight + gap; if (sum > full) { rows.push(row); row = []; sum = 0; } });
  if (row.length) rows.push(row);
  const plan: WallSpot[] = []; let y = 210;
  rows.forEach((items, n) => {
    const ratios = items.reduce((total, item) => total + item[1], 0), fitted = (full - gap * (items.length - 1)) / ratios;
    const height = n === rows.length - 1 ? Math.min(rowHeight * 1.15, fitted) : fitted, width = items.reduce((total, item) => total + item[1] * height, 0) + gap * (items.length - 1);
    let x = (w - width) / 2;
    for (const item of items) { const pw = item[1] * height; plan[item[0]] = { w: pw, h: height, x: x + pw / 2, y: y + height / 2 }; x += pw + gap; }
    y += height + gap;
  });
  return { plan, height: y + 130 };
}

export type Colour = { css: string; lum: number; score: number };
/** The four strongest colours of a picture's pixels (RGBA): 8 levels a channel, scored by how many and how vivid (old G:23-31). */
export function strongest(data: ArrayLike<number>): Colour[] {
  const bins = new Map<number, number[]>();
  for (let i = 0; i < data.length; i += 4) {
    const key = (data[i] >> 5) << 6 | (data[i + 1] >> 5) << 3 | data[i + 2] >> 5, bin = bins.get(key) || [0, 0, 0, 0];
    bin[0]++; bin[1] += data[i]; bin[2] += data[i + 1]; bin[3] += data[i + 2]; bins.set(key, bin);
  }
  return [...bins.values()].map(bin => {
    const r = bin[1] / bin[0], g = bin[2] / bin[0], b = bin[3] / bin[0];
    return { css: `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`, lum: r * .3 + g * .59 + b * .11, score: bin[0] * (.6 + (Math.max(r, g, b) - Math.min(r, g, b)) / 255 * 1.6) };
  }).sort((a, b) => b.score - a.score).slice(0, 4);
}
/** The two lights' colours: the first two bright ones (luminance over 40), else the first two (old G:43-45). */
export function lights(colours: Colour[]): [string, string] | null {
  const bright = colours.filter(colour => colour.lum > 40), pick = bright.length ? bright : colours;
  return pick[0] ? [pick[0].css, (pick[1] || pick[0]).css] : null;
}

/** The small, still picture of a Civitai media file (old K:92-96). */
export const thumbnailUrl = (url: unknown) => typeof url === 'string' ? url.replace(/^\/api\/civitai\/media\/[a-f0-9]{64}$/i, '$&/thumbnail') : null;
