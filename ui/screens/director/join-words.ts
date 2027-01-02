// The words of a film before it is joined, over its cuts: what is said in them, what is sung beneath, and the title of the song.
// The server times them (backend/canvas-direct-join.mjs) and writes them into the film the same way.
import { motionReduced } from '../../parts/base.ts';
import { CaptionWords } from '../../parts/caption-words.js';
import { CAPTION_LOOKS, CAPTION_TINTS, captionBreak, captionLinger, captionLookOwn, captionRoom, standingCaptions } from '../../../shared/caption-looks.js';
import { readUiScale } from '../../../shared/ui-rect.js';
import { captionHigh, darkAt, plainCaption, plainCaptionSize, TITLED, titleSize } from '../../../shared/canvas-direct-join.js';
import type { CaptionLine, Card, JoinWords } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';

type Look = keyof typeof CAPTION_LOOKS;
type Row = { start: number; end: number; text: string; spoken?: boolean };
const faces = new Set<string>();
/** The letters a look is written in, once they are here. */
export function faceOf(id: string) {
  if (!faces.has(id)) { faces.add(id); void new FontFace('Edit_' + id, `url("/api/edit-video/fonts/${id}/file")`).load().then(face => { document.fonts.add(face); }, () => { faces.delete(id); }); }
  return `Edit_${id}, var(--font-family-ui)`;
}

const within = (box: HTMLElement, [width, height]: JoinWords['size']) => Math.min(box.clientWidth / width, box.clientHeight / height);
/** The words over the picture in the hand: up and down is where all of them stand; only pressed, they are to be changed. */
export function carryWords(event: PointerEvent, desk: Desk, card: Card, words: JoinWords, pressed: () => void) {
  if (event.button) return; event.preventDefault(); event.stopPropagation();
  const line = event.currentTarget as HTMLElement, { settings = {} } = card, plain = (settings.captionLook || 'plain') === 'plain', from = settings.captionAt ?? captionHigh(settings, plain) - (plain ? 0 : .02), tall = words.size[1] * within(line.parentElement!, words.size) * readUiScale(window); let moved = false;
  const move = (now: PointerEvent) => { const by = now.clientY - event.clientY; if (!moved && Math.abs(by) < 4) return; if (!moved) { moved = true; desk.dragging = true; desk.boards.checkpoint(); } desk.setValues(card, { captionAt: Math.round(Math.min(.95, Math.max(.05, from + by / tall)) * 1000) / 1000 }); };
  line.setPointerCapture(event.pointerId); line.addEventListener('pointermove', move);
  line.addEventListener('lostpointercapture', () => { line.removeEventListener('pointermove', move); if (moved) { desk.dragging = false; desk.paint(); } else pressed(); }, { once: true });
}
export class FilmWords {
  readonly #drawn = new CaptionWords();
  #of: unknown; #at: unknown; #rows: Row[] = []; #own = captionLookOwn('plain', { width: 1, height: 1 });
  /** Both at this moment of the film; standing still, every word of a line is there to be read. */
  draw(root: ParentNode, words: JoinWords | null, lines: CaptionLine[], settings: Card['settings'] = {}, t: number, seconds: number, on: boolean) {
    const line = root.querySelector<HTMLElement>('.told'), title = root.querySelector<HTMLElement>('.titled'); if (!line || !title) return; line.hidden = title.hidden = true; if (!words) return;
    const [width, height] = words.size, look = (settings.captionLook || 'plain') as Look, plain = look === 'plain', box = line.parentElement!, by = within(box, words.size), light = settings.fade && on ? 1 - darkAt(t, seconds) : 1;
    if (this.#of !== lines || this.#at !== look) {
      this.#of = lines; this.#at = look; this.#own = { ...captionLookOwn(look, { width, height }), ...(plain && { fontSize: plainCaptionSize({ width, height }) }) };
      this.#rows = standingCaptions(lines.filter(row => row.text.trim()).map(({ from, to, text, sung }) => ({ start: from, end: to, spoken: !sung, text: plain ? plainCaption(text, { width, height }) : captionBreak(text, captionRoom({ look, fontSize: this.#own.fontSize }, width)) })), plain);
    }
    const rows = this.#rows, at = rows.findIndex((row, index) => t >= row.start && t < row.end + (plain ? 0 : captionLinger(rows, index))), row = rows[at];
    if (row) {
      const high = height * by * captionHigh(settings, plain) + (box.clientHeight - height * by) / 2; line.hidden = false; line.dataset.look = look;
      Object.assign(line.style, { top: high + 'px', translate: `-50% ${plain ? '-50%' : '-100%'}`, fontSize: this.#own.fontSize * by + 'px', color: this.#own.color, fontFamily: plain ? '' : faceOf(CAPTION_LOOKS[look].font) }); line.style.setProperty('--tint', CAPTION_TINTS.hand);
      if (plain) { this.#drawn.clear(line); if (line.textContent !== row.text) line.textContent = row.text; line.style.opacity = String(light); }
      else { this.#drawn.draw(line, look, row.text, on && !motionReduced() ? t - row.start : Infinity, row.end - row.start, on ? captionLinger(rows, at) : null, row.spoken); line.style.opacity = String(Number(line.style.opacity || 1) * light); }
    }
    const since = t - TITLED.at; if (!words.title || since < 0 || since > TITLED.long) return;
    const come = Math.min(1, since / TITLED.come), go = Math.max(0, (since - TITLED.stay) / (TITLED.long - TITLED.stay)); title.hidden = false; if (title.textContent !== words.title) title.textContent = words.title;
    Object.assign(title.style, { top: height * by * TITLED.high + (box.clientHeight - height * by) / 2 + 'px', fontSize: titleSize(words.title, { width, height }) * by + 'px', fontFamily: faceOf('maruburi'), opacity: String(come * (1 - go) * light), translate: `-50% calc(-50% - ${go * .7}em)` });
  }
}
