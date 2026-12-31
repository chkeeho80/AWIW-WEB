// Talking with the star, on any screen. What the person says rises into it, its answer comes in letters of light, the pictures it means are
// brought beside it, and what it keeps goes round it as a small warm light. On a screen where something is made it also sees the work, says
// what an earlier picture can be there and what it would change. Without a connected AI it says so and brings what they made.
import { html, nothing } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { smallPicture } from '../../data/ask-star.ts';
import type { Change, Part, Reply, StarTalk, Work } from '../../data/ask-star.ts';
import type { Earlier } from '../../data/image-assistance.ts';
import { mediaFile, thumbnail } from '../../data/reminique.js';
import { find, lastWorks, mind } from '../../data/star-voice.ts';
import { turnPage } from '../earlier-works.ts';
import { openedWork } from '../library/subject.ts';
import type { StarHost, Use } from './host.ts';
import { wait } from './voice.ts';
import type { Answer, Box, Shown, StarVoice } from './voice.ts';

type Row = { id: string; work?: Work; item?: Earlier };
/** What the friend does for the talk. `later`: it is still for a while, or until it is told otherwise. */
type Friend = {
  voice: StarVoice; host?: StarHost; talk: StarTalk; again: () => AbortSignal; close: () => void; seat: () => void;
  hears: (text: string) => (() => void) | undefined; later: (how: 'now' | 'until' | 'lively') => void; quiet: () => boolean; days: () => void;
};
const SHOWN = 3, short = (text: string) => text.length > 26 ? text.slice(0, 25) + '…' : text;
export const address = ({ kind, id }: Work) => kind === 'canvas' ? '#director/canvas?board=' + encodeURIComponent(id) : `#${kind === 'edit' ? 'edit/video' : 'composer/' + (kind === 'character' ? 'character-studio' : kind)}?work=${encodeURIComponent(id)}`;

/** The work that is open in the library, as the picture on the screen. */
async function openedPicture() {
  const id = openedWork(); if (!id) return; const picture = new Image(); picture.src = thumbnail(id) + '?size=1024';
  try { await picture.decode(); return smallPicture(picture); } catch { return undefined; /* A song has none. */ }
}

/** Where pictures stand to the left of its words; nothing when there is no room for them. */
export function besideWords(voice: StarVoice, count: number): Box[] | undefined {
  const u = voice.unit, right = voice.seat.x - voice.seat.w / 2 - 70 * u, one = count === 1, gap = 22 * u, w = Math.min((one ? 368 : 300) * u, (right - 40 * u - gap * (count - 1)) / count), h = w * (one ? 1.337 : 1.34);
  return w < 60 ? undefined : Array.from({ length: count }, (_, at) => ({ x: right - (count - at) * w - (count - 1 - at) * gap, y: (one ? 250 : 290) * u, w, h }));
}

export class StarTalking {
  readonly #at: Friend;
  /** Its answer is on the way: a press somewhere else does not send it off. */
  thinking = false;
  /** Everything its words are about, those that stand beside it now, and the one that is chosen. */
  #rows: Row[] = []; #from = 0; #shown = new Map<string, Shown>(); #on = ''; #changes: Change[] = [];
  constructor(at: Friend) { this.#at = at; }
  /** `first`: what they already said to it. */
  async begin(signal: AbortSignal, first = '') {
    const { voice, talk } = this.#at; voice.mood('warm'); this.#at.seat(); talk.wake(); voice.field = this.#said; voice.addEventListener('wheel', this.#wheel, { passive: true }); this.#foot(); await voice.updateComplete; voice.line?.focus({ preventScroll: true });
    // (Who answers is asked to the end, also when something is said meanwhile.)
    try { await talk.meet(new AbortController().signal); } catch { talk.brain.met = false; } if (voice.isConnected) this.#foot(); if (signal.aborted) return; if (first) this.#said(first); else if (talk.brain.met && !talk.brain.id) await this.#alone(signal);
  }
  /** Lets go of what is held; false when there is nothing. */
  free() {
    if (this.thinking) { this.thinking = false; this.#at.again(); this.#at.voice.mood('warm'); this.#at.voice.mine = null; return true; }
    if (this.#on && this.#rows.length > 1) { this.#hold(''); return true; } return false;
  }

  // --- what is said -------------------------------------------------------------
  #said = (text: string) => {
    const { voice, hears, close } = this.#at, night = hears(text); if (night) { close(); return night(); }
    voice.asleep = false; voice.heard(text); void this.#answer(text, this.#at.again());
  };
  async #answer(text: string, signal: AbortSignal) {
    const { voice, host, talk } = this.#at, canvas = host?.canvas() || '', before = this.#rows; this.thinking = true; this.#changes = []; voice.mood('seeking'); for (const shown of this.#shown.values()) voice.turn(shown, 'dim');
    try {
      const seen = host?.seen() || { picture: await openedPicture() }; signal.throwIfAborted();
      const { items, near } = await talk.find(text, seen.words || '', canvas, signal).catch(error => { if (signal.aborted) throw error; return { items: [], near: [] }; });
      // (What is there already is given too: "only the striped one" is about those.)
      const known = new Map<string, Row>([...before, ...[...items, ...near].map(item => ({ id: item.id, item }))].map(row => [row.id, row]));
      const reply = await talk.answer(text, location.hash.slice(1).split('?')[0] || 'home', seen, { found: [...new Set([...before.slice(0, 6).filter(row => row.item).map(row => row.id), ...items.map(item => item.id)])], near: near.map(item => item.id) }, canvas, signal);
      if (reply === 'no-ai') return await this.#alone(signal, items.map(item => ({ id: item.id, item }))); if (reply === 'lost') return await this.#lost(signal);
      await this.#tell(reply, reply.show.map(row => ({ ...known.get(row.id), ...row })), signal);
    } catch { if (!signal.aborted) await this.#lost(signal); } finally { if (!signal.aborted) this.thinking = false; }
  }
  async #tell(reply: Reply, rows: Row[], signal: AbortSignal) {
    const { voice, later, close } = this.#at, first = rows[0], spot = first && reply.spot ? find(first.id, reply.spot, signal) : undefined;
    await this.#bring(rows, signal); if (signal.aborted) return; this.thinking = false; this.#changes = reply.changes; voice.mood(reply.hush === 'now' || reply.hush === 'until' ? 'still' : reply.changes.length ? 'looking' : 'warm');
    if (reply.hush === 'lively') { later('lively'); this.#foot(); }
    const meant = () => { const shown = first && this.#shown.get(first.id); if (shown) void Promise.resolve(spot).then(at => { if (!signal.aborted && voice.lines.length) voice.link(shown.at(at?.x ?? .5, at?.y ?? .5)); }); };
    if (!await voice.say(reply.lines, signal, meant, .6)) return; this.#offer();
    for (const { n, short: name, words } of reply.kept) { await voice.keep(words, signal); voice.note = { gold: true, text: koEn('기억해 둘게 · ', 'I will remember · ') + name, label: koEn('잊어 줘', 'Forget it'), run: () => void this.#forget(n) }; }
    if (reply.hush === 'now' || reply.hush === 'until') { await wait(reply.kept.length ? 2600 : 1000, signal); if (!signal.aborted) { later(reply.hush); close(); } }
  }
  async #forget(n: number) {
    const { voice } = this.#at, signal = this.#at.again(), done = mind(n, 'forget'); voice.lose(); voice.quietly(); voice.mood('still'); await wait(500, signal);
    if (await voice.say([await done ? koEn('응, 잊었어.', 'Okay, forgotten.') : koEn('어, 방금 건 못 지웠어. 이따 다시 말해 줘.', 'I could not let go of that. Tell me again later.')], signal, undefined, .6)) this.#offer();
  }
  async #lost(signal: AbortSignal) {
    const { voice } = this.#at; this.thinking = false; voice.mood('still'); const text = voice.mine?.text; if (!await voice.say([koEn('어, 지금은 말이 잘 안 나오네.', 'I cannot find the words just now.')], signal, undefined, .6) || !text) return;
    voice.reply([{ label: koEn('다시 말해 볼래', 'Try again'), run: () => this.#said(text) }], null);
  }
  /** Nobody is there to put it into words: what they made is brought instead. */
  async #alone(signal: AbortSignal, found: Row[] = []) {
    const { voice, close } = this.#at, looked = Boolean(voice.mine), rows = found.length ? found : looked ? [] : (await lastWorks(signal))?.items || []; if (signal.aborted) return;
    voice.asleep = true; voice.mood('still'); await this.#bring(rows, signal); this.thinking = false; const last = [...this.#shown.values()].at(-1);
    const lines = !looked ? [koEn('지금은 말을 지을 AI가 없어.', 'There is no AI to put my words together.'), ...last ? [koEn('그래도 [네가 만든 것들]은 여기 있어.', 'But [what you made] is here.')] : []] : rows.length ? [koEn('말은 못 해도, [비슷한 건] 찾았어.', 'I cannot talk now, but I found [some like it].')] : [koEn('비슷한 건 못 찾았어. 말은 AI가 있어야 할 수 있어.', 'I found nothing like it, and to talk I need an AI.')];
    if (!await voice.say(lines, signal, () => { if (last) voice.link(last.at(.96, .5)); }, .6)) return;
    voice.reply([{ label: koEn('AI 연결하기', 'Connect an AI'), run: () => { close(); location.hash = '#settings/ai-connections'; } }, { label: koEn('괜찮아', 'That is fine'), run: close }], null);
  }

  // --- the pictures it means -------------------------------------------------------
  async #bring(rows: Row[], signal: AbortSignal, from = 0) {
    const { voice } = this.#at; if (rows === this.#rows && from === this.#from) return; voice.clear(); this.#shown.clear(); this.#rows = rows; this.#from = from; this.#on = ''; const now = rows.slice(from, from + SHOWN); voice.back = now.length > 0; this.#foot(); if (!now.length) return;
    const places = besideWords(voice, now.length), one = now.length === 1; if (!places) return;
    const brought = await Promise.all(now.map((row, at) => voice.bring(thumbnail(row.id), places[at], signal))); if (signal.aborted) return;
    for (const [at, shown] of brought.entries()) if (shown) { const row = now[at]; void voice.sharpen(shown, mediaFile(row.id)); shown.take = { label: this.#name(row), run: () => this.#press(row.id) }; this.#shown.set(row.id, shown); } if (one) this.#on = now[0].id;
  }
  #name({ item }: Row) { const { host } = this.#at; return item && host ? host.named(item).name : koEn('이 그림 고르기', 'Choose this picture'); }
  #press(id: string) { this.#hold(this.#on === id && this.#rows.length > 1 ? '' : id); }
  #hold(id: string) { const { voice } = this.#at; this.#on = id; voice.look(-1); for (const [key, shown] of this.#shown) voice.turn(shown, id && key !== id ? 'dim' : 'on'); if (voice.lines.length) this.#offer(); }
  /** What can be done with the chosen one, or with what it would change. */
  #offer() {
    const { voice, host, close } = this.#at, row = this.#rows.find(({ id }) => id === this.#on), uses = row?.item && host ? host.uses(row.item) : [];
    const open: Answer[] = !row || uses.length ? [] : [row.work ? { label: koEn('이 작업 열기', 'Open this work'), run: () => { close(); location.hash = address(row.work!); } } : { label: koEn('작품 보기', 'See this one'), run: () => { close(); location.hash = '#assets/images?asset=' + encodeURIComponent(row.id); } }];
    voice.reply([...this.#changes.map(change => ({ label: this.#wording(change), run: () => this.#change(change), point: (on: boolean) => host?.point(on ? change : undefined) })), ...uses.map(use => ({ label: use.label, run: () => void this.#use(use) })), ...open], null);
  }
  async #use({ run }: Use) { const { voice, close } = this.#at; voice.reply([], null); const done = await run(); if (done === 'leave') return close(); if (done) this.#did(done.text, done.undo); this.#offer(); }
  #wording(change: Change) {
    if (change.what === 'words') return change.from ? `${short(change.from)} → ${change.to}` : '+ ' + change.to;
    return `${change.what === 'lora' ? short(this.#at.host!.short(change.from)) : change.what === 'steps' ? koEn('단계', 'Steps') : 'CFG'} ${change.was} → ${change.to}`;
  }
  #change(change: Change) {
    const was = this.#changes, done = this.#at.host?.change(change); this.#changes = was.filter(row => row !== change); this.#at.host?.point(); this.#offer(); this.#at.voice.line?.focus({ preventScroll: true });
    if (done) this.#did(done.text, () => { done.undo(); this.#changes = was; this.#offer(); });
  }
  #did(text: string, undo: () => void) { const { voice } = this.#at; voice.note = { text, label: koEn('되돌리기', 'Undo'), run: () => { voice.note = null; undo(); } }; }

  /** The next pictures, or those before; also by the wheel over them. */
  #turn(way: 1 | -1) { void this.#bring(this.#rows, this.#at.again(), turnPage(this.#rows.length, this.#from, way, SHOWN)).then(() => this.#offer()); }
  #turned = 0;
  #wheel = (event: WheelEvent) => { if (this.#rows.length <= SHOWN || this.thinking || event.timeStamp - this.#turned < 420) return; this.#turned = event.timeStamp; this.#turn(event.deltaY > 0 ? 1 : -1); };

  // --- under the field ---------------------------------------------------------------
  #foot() {
    const { voice, host, talk, quiet, later, days, close } = this.#at, { brain } = talk, many = this.#rows.length, parts: [Part, string, boolean][] = [['words', koEn('글', 'words'), Boolean(host?.words().trim())], ['picture', koEn('그림', 'picture'), Boolean(host ? host.picture() : openedWork())], ['values', koEn('모델과 값', 'model and values'), Boolean(host)], ['found', koEn('찾은 그림의 글', 'words of found pictures'), true]];
    const link = (label: string, run: () => void) => html`<button type="button" @click=${run}>${label}</button>`;
    voice.foot = html`${many > SHOWN ? html`${link(koEn(`다른 그림도 보기 · ${many}장`, `See the others · ${many}`), () => this.#turn(1))}<hr>` : nothing}
      ${brain.id && (host || openedWork()) ? html`<span title=${koEn('꺼 둔 것은 AI에 보내지 않아요.', 'What is off is not sent to the AI.')}>${koEn(`${brain.name}에게 보이는 것`, `${brain.name} is shown`)}</span>${parts.filter(([, , there]) => there).map(([part, name]) => html`<button type="button" aria-pressed=${talk.sees(part)} @click=${() => { talk.turn(part); this.#foot(); }}>${name}</button>`)}<hr>` : nothing}
      ${quiet() ? link(koEn('이제 먼저 말 걸어도 돼', 'You can speak up again'), () => { later('lively'); this.#foot(); }) : nothing}${link(koEn('우리 지나온 날', 'Our days'), () => { close(); days(); })}`;
  }
}
