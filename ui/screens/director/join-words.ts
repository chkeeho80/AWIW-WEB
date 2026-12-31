// The words of a film before it is joined, over its cuts: what is said in them, what is sung beneath, and the title of the song.
// The server times them (backend/canvas-direct-join.mjs) and writes them into the film the same way.
import { motionReduced } from '../../parts/base.ts';
import { CaptionWords } from '../../parts/caption-words.js';
import { CAPTION_LOOKS, CAPTION_TINTS, captionBreak, captionLinger, captionLookOwn, captionRoom, standingCaptions } from '../../../shared/caption-looks.js';
import { CAPTION_AT, CAPTION_FOOT, darkAt, plainCaption, plainCaptionSize, TITLED, titleSize } from '../../../shared/canvas-direct-join.js';
import type { Card, JoinWords } from '../../data/director-types.ts';

type Look = keyof typeof CAPTION_LOOKS;
type Row = { start: number; end: number; text: string };
const faces = new Set<string>();
/** The letters a look is written in, once they are here. */
function faceOf(id: string) {
  if (!faces.has(id)) { faces.add(id); void new FontFace('Edit_' + id, `url("/api/edit-video/fonts/${id}/file")`).load().then(face => { document.fonts.add(face); }, () => { faces.delete(id); }); }
  return `Edit_${id}, var(--font-family-ui)`;
}

export class FilmWords {
  readonly #drawn = new CaptionWords();
  #of: unknown; #at: unknown; #rows: Row[] = []; #own = captionLookOwn('plain', { width: 1, height: 1 });
  /** Both at this moment of the film; standing still, every word of a line is there to be read. */
  draw(root: ParentNode, words: JoinWords | null, settings: Card['settings'] = {}, t: number, seconds: number, on: boolean) {
    const line = root.querySelector<HTMLElement>('.told'), title = root.querySelector<HTMLElement>('.titled'); if (!line || !title) return; line.hidden = title.hidden = true; if (!words) return;
    const [width, height] = words.size, look = (settings.captionLook || 'plain') as Look, plain = look === 'plain', box = line.parentElement!, by = Math.min(box.clientWidth / width, box.clientHeight / height), light = settings.fade && on ? 1 - darkAt(t, seconds) : 1;
    if (this.#of !== words || this.#at !== look) {
      this.#of = words; this.#at = look; this.#own = { ...captionLookOwn(look, { width, height }), ...(plain && { fontSize: plainCaptionSize({ width, height }) }) };
      this.#rows = standingCaptions(words.lines.map(({ from, to, text }) => ({ start: from, end: to, text: plain ? plainCaption(text, { width, height }) : captionBreak(text, captionRoom({ look, fontSize: this.#own.fontSize }, width)) })), plain);
    }
    const rows = this.#rows, at = rows.findIndex((row, index) => t >= row.start && t < row.end + (plain ? 0 : captionLinger(rows, index))), row = rows[at], place = (settings.captions || 'bottom') as keyof typeof CAPTION_AT;
    if (row) {
      const high = height * by * (plain ? CAPTION_AT : CAPTION_FOOT)[place] + (box.clientHeight - height * by) / 2; line.hidden = false; line.dataset.look = look;
      Object.assign(line.style, { top: high + 'px', translate: `-50% ${plain ? '-50%' : '-100%'}`, fontSize: this.#own.fontSize * by + 'px', color: this.#own.color, fontFamily: plain ? '' : faceOf(CAPTION_LOOKS[look].font) }); line.style.setProperty('--tint', CAPTION_TINTS.hand);
      if (plain) { this.#drawn.clear(line); if (line.textContent !== row.text) line.textContent = row.text; line.style.opacity = String(light); }
      else { this.#drawn.draw(line, look, row.text, on && !motionReduced() ? t - row.start : Infinity, row.end - row.start, on ? captionLinger(rows, at) : null); line.style.opacity = String(Number(line.style.opacity || 1) * light); }
    }
    const since = t - TITLED.at; if (!words.title || since < 0 || since > TITLED.long) return;
    const come = Math.min(1, since / TITLED.come), go = Math.max(0, (since - TITLED.stay) / (TITLED.long - TITLED.stay)); title.hidden = false; if (title.textContent !== words.title) title.textContent = words.title;
    Object.assign(title.style, { top: height * by * TITLED.high + (box.clientHeight - height * by) / 2 + 'px', fontSize: titleSize(words.title, { width, height }) * by + 'px', fontFamily: faceOf('maruburi'), opacity: String(come * (1 - go) * light), translate: `-50% calc(-50% - ${go * .7}em)` });
  }
}
