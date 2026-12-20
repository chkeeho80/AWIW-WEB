// The room's two lights take the colours of the picture in front of you (or of the place you stand before): the small
// picture drawn on a 24×24 canvas (same origin, so it can be read), its four strongest colours, kept for the last 400
// pictures. The lights change colour over 1.4 s in CSS (a registered --cg-c, design-values.css); here only the colour is set.
import { lights, strongest, thumbnailUrl, type Colour } from './view.ts';

const palettes = new Map<string, Promise<Colour[]>>();

/** The four strongest colours of a picture (old G:13-38); an unreadable picture gives none. */
function palette(key: string, url: string | null | undefined, doc: Document): Promise<Colour[]> {
  const kept = palettes.get(key);
  if (kept) return kept;
  const result = new Promise<Colour[]>(resolve => {
    const source = thumbnailUrl(url) || url;
    if (!source) { resolve([]); return; }
    const picture = new Image(); picture.decoding = 'async';
    picture.onerror = () => resolve([]);
    picture.onload = () => {
      try {
        const canvas = doc.createElement('canvas'); canvas.width = canvas.height = 24;
        const context = canvas.getContext('2d', { willReadFrequently: true })!;
        context.drawImage(picture, 0, 0, 24, 24);
        resolve(strongest(context.getImageData(0, 0, 24, 24).data));
      } catch { resolve([]); }
    };
    picture.src = source;
  });
  while (palettes.size >= 400) palettes.delete(palettes.keys().next().value!);
  palettes.set(key, result);
  return result;
}

/** Lights the two glows (and fills the caption's colour dots in the walk) for one picture; a later call wins (old G:39-49). */
export class Glow {
  private for = '';
  private a: HTMLElement; private b: HTMLElement; private dots: () => HTMLElement[];
  constructor(a: HTMLElement, b: HTMLElement, dots: () => HTMLElement[]) { this.a = a; this.b = b; this.dots = dots; }
  light(key: string, picture: { id: number | string; previewUrl?: string | null } | null, street: boolean) {
    if (!picture || this.for === key) return;
    this.for = key;
    void palette(String(picture.id), picture.previewUrl, this.a.ownerDocument).then(colours => {
      if (this.for !== key || !this.a.isConnected) return;
      const pair = lights(colours);
      if (pair) { this.a.style.setProperty('--cg-c', pair[0]); this.b.style.setProperty('--cg-c', pair[1]); }
      if (street) return;
      this.dots().forEach((dot, index) => { dot.style.background = colours[index]?.css || ''; dot.hidden = !colours[index]; });
    });
  }
  /** Forget the lit picture (the street asks again for its place). */
  reset() { this.for = ''; }
}
