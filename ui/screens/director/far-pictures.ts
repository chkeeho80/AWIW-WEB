// The small pictures of the canvases seen from far away: each read once, no larger than it is drawn, with its corners rounded and the
// colour its light has. A sound or words, which show no picture, get a face drawn for their kind.
import type { FarBoard, SketchCard } from '../../data/director-types.ts';
import { farMedia } from '../../data/director-board.ts';
import { coloursIn } from './strands.ts';

/** How round a picture's corners are, a share of its width. */
export const ROUND = .045;
const SIZES = [96, 192, 320, 480], LEAST = 12, AT_ONCE = 6, AHEAD = 2, PATIENCE = 200;
type Face = { picture: CanvasImageSource; lit: string };
/** A picture at its full size and at every half of it: shrinking a hundred of them well in each frame would be too much for it. */
type Kept = { sizes: ImageBitmap[]; wide: number; lit: string };
const halves = (first: ImageBitmap) => {
  const sizes = [first];
  for (let last = first; last.width / 2 >= LEAST; sizes.push(last)) {
    const sheet = new OffscreenCanvas(Math.round(last.width / 2), Math.max(1, Math.round(last.height / 2))), pen = sheet.getContext('2d')!;
    pen.drawImage(last, 0, 0, sheet.width, sheet.height); last = sheet.transferToImageBitmap();
  }
  return sizes;
};
/** The smallest that is still as wide as it is drawn. */
const fitting = ({ sizes, lit }: Kept, dots: number): Face => ({ picture: sizes.filter(size => size.width >= dots).at(-1) || sizes[0], lit });
const rounded = (wide: number, tall: number, draw: (pen: OffscreenCanvasRenderingContext2D) => void) => {
  const sheet = new OffscreenCanvas(wide, tall), pen = sheet.getContext('2d')!;
  pen.beginPath(); pen.roundRect(0, 0, wide, tall, wide * ROUND); pen.clip(); draw(pen);
  return sheet.transferToImageBitmap();
};
const colour = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export class FarPictures {
  readonly #faces = new Map<string, Kept>();
  readonly #plain = new Map<string, Kept>();
  /** Still to be read, those asked for last first, and the ones that could not be. */
  readonly #waiting = new Map<string, number>();
  readonly #bad = new Set<string>();
  #reading = 0;
  /** Hears that one more is there. */
  heard?: () => void;

  /** What a card looks like drawn this many dots wide. Its picture is read as large as it is drawn at `rest`: nothing is read again in the middle of a flight. */
  of(board: FarBoard, card: SketchCard, shape: number, dots: number, rest: number): Face {
    const url = farMedia(board, card)?.thumb;
    if (url && !this.#bad.has(url)) {
      const face = this.#faces.get(url), wide = SIZES.find(size => size >= rest) || SIZES.at(-1)!;
      if (!face || face.wide < wide) this.#ask(url, wide);
      if (face) return fitting(face, dots);
    }
    return fitting(this.#plainFace(card.kind, shape), dots);
  }
  /** Reads the small pictures of every canvas ahead of time, a few at once, so that they are there when one steps back; those of the open one larger, as it is left from near. */
  ahead(boards: FarBoard[], here: string | undefined, dots: number) {
    for (const board of boards) for (const card of board.sketch.cards) {
      const url = farMedia(board, card)?.thumb, wide = SIZES.find(size => size >= SIZES[board.id === here ? 2 : 0] * dots) || SIZES.at(-1)!;
      if (url && !this.#bad.has(url) && (this.#faces.get(url)?.wide || 0) < wide) this.#ask(url, wide);
    }
  }
  /** Waits, for a moment at most, until the pictures of one canvas are there. */
  async hold(board?: FarBoard) {
    const urls = (board?.sketch.cards || []).map(card => farMedia(board!, card)?.thumb).filter(url => url && !this.#faces.has(url)) as string[];
    for (const url of urls) this.#ask(url, SIZES[1]);
    for (let waited = 0; waited < PATIENCE && urls.some(url => !this.#faces.has(url) && !this.#bad.has(url)); waited += 20) await new Promise(go => setTimeout(go, 20));
  }
  #ask(url: string, wide: number) { if ((this.#waiting.get(url) || 0) >= wide) return; this.#waiting.set(url, wide); this.#next(); }
  #next() {
    while (this.#reading < (this.heard ? AT_ONCE : AHEAD)) {
      const next = [...this.#waiting].find(([url, wide]) => !this.#busy.has(url) && wide > (this.#faces.get(url)?.wide || 0)); if (!next) return;
      this.#reading += 1; this.#busy.add(next[0]);
      void this.#read(...next).finally(() => { this.#reading -= 1; this.#busy.delete(next[0]); if (this.#waiting.get(next[0]) === next[1]) this.#waiting.delete(next[0]); this.heard?.(); this.#next(); });
    }
  }
  readonly #busy = new Set<string>();
  async #read(url: string, wide: number) {
    const image = new Image(); image.src = url;
    try {
      await image.decode();
      const { naturalWidth, naturalHeight } = image, tall = Math.max(1, Math.round(wide * naturalHeight / naturalWidth)), picture = rounded(wide, tall, pen => { pen.imageSmoothingQuality = 'high'; pen.drawImage(image, 0, 0, wide, tall); });
      this.#faces.set(url, { sizes: halves(picture), wide, lit: this.#faces.get(url)?.lit || coloursIn(image).lit });
    } catch { this.#bad.add(url); this.#waiting.delete(url); }
  }
  /** A sound's waves, a page of words, or the empty frame of what is still to be made. */
  #plainFace(kind: string, shape: number): Kept {
    const wide = 300, tall = Math.round(wide * Math.max(.1, Math.min(6, shape))), key = `${kind}:${tall}`, kept = this.#plain.get(key); if (kept) return kept;
    const sound = ['song', 'voice', 'sound'].includes(kind), lit = colour(sound ? '--canvas-' + kind : '--canvas-thread');
    const picture = rounded(wide, tall, pen => {
      pen.fillStyle = colour('--canvas-card'); pen.fillRect(0, 0, wide, tall); pen.fillStyle = lit;
      if (sound) for (let bar = 0; bar < 30; bar += 1) { const high = (.18 + .6 * Math.abs(Math.sin(bar * 1.7) * Math.cos(bar * .53))) * tall * .6; pen.fillRect(16 + bar * 9, (tall - high) / 2, 4, high); }
      else if (kind === 'text') { pen.globalAlpha = .4; for (let line = 0; line < Math.floor(tall / 26); line += 1) pen.fillRect(20, 24 + line * 24, (wide - 40) * (line % 3 === 2 ? .6 : 1), 7); }
      else { pen.globalAlpha = .1; pen.fillRect(0, 0, wide, tall); }
    });
    const face = { sizes: halves(picture), wide, lit }; this.#plain.set(key, face); return face;
  }
}
