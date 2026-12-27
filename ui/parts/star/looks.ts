// How the star looks, by its own taste. It asks whether it may look like that, turns into it in front of the person, and keeps it only when they say so; and it
// shows how it has looked until now, on a path that can be drawn along with the hand. It thinks a new look up by itself, which takes a minute or two.
import { getLocale, koEn } from '../../../shared/i18n.js';
import { thumbnail } from '../../data/reminique.js';
import { ownLook, thinkUp } from '../../data/star-voice.ts';
import type { Look, Looks } from '../../data/star-voice.ts';
import { drawable, mirror, wear } from './body.ts';
import { wait } from './voice.ts';
import type { Answer, Shown, StarVoice } from './voice.ts';

/** They ask how it looks, or tell it to look otherwise. (Asked about a picture, the star must not take it for itself.) */
export const askLooks = (text: string) => /(?:^|\s)(?:너는?|넌|너의|네|니|네가|니가|레미(?:니크)?(?:는|의|가)?)\s*(?:요즘\s*)?(?:지나온\s*|예전\s*|처음\s*|다른\s*)?(?:모습|생김새|겉모습)|(?:너|넌|네가|니가|레미(?:니크)?(?:는|가)?)\s*(?:어떻게|다르게)\s*생[겼기겨]|(?:how do you|what do you) look(?: like)?\b|change (?:your look|how you look)|your (?:old |past )?looks?\b/i.test(text);
/** What comes of it, however long it is left alone meanwhile. */
export const newLook = (begin: boolean) => thinkUp(begin, looks => looks.every(drawable) ? mirror(looks) : undefined);
/** As it is kept: what it wears is the same in every place it is drawn. */
export async function dress() { const told = await ownLook({ act: 'state' }); if (told) wear(told.now?.look || null); }

/** Where the pictures lie that it comes from, on a page of 1920 by 1080. */
const PLACES = [[290, 130], [1330, 150], [390, 470]], SIZE = 290, SEAT = { y: 325, r: .95 }, TURN = 5200, BACK = 3000, GAP = 200;

export class StarLooks {
  #told!: Looks; #past: (Look | null)[] = []; #head = 0; #at = -1; #aim = 0; #frame = 0; #life = new AbortController();
  readonly voice: StarVoice; readonly again: () => AbortSignal; readonly close: () => void; readonly reply: (answers: Answer[], later: Answer) => void;
  /** `reply`: answers that go back by themselves when nobody gives one. */
  constructor(voice: StarVoice, again: () => AbortSignal, close: () => void, reply: (answers: Answer[], later: Answer) => void) { this.voice = voice; this.again = again; this.close = close; this.reply = reply; }
  free() { return false; }
  leave() { this.#life.abort(); cancelAnimationFrame(this.#frame); }

  #sit(ms = 900) { const { voice } = this, u = voice.unit; voice.sit({ x: voice.offsetWidth / 2, y: SEAT.y * u, r: SEAT.r, w: Math.max(860 * u, 330) }, ms); }
  async #last(line: string, signal = this.again(), mood: 'glad' | 'warm' | 'still' = 'warm') { const { voice } = this; voice.quietly(); voice.touch = false; voice.mood(mood); await wait(320, signal); if (!await voice.say([line], signal)) return; await wait(1900, signal); if (!signal.aborted) this.close(); }

  // --- it asks -----------------------------------------------------------------------------
  async offer({ id, look, say, pictures }: NonNullable<Looks['offer']>, signal: AbortSignal) {
    const { voice } = this, u = voice.unit, side = (voice.offsetWidth - 1920 * u) / 2; voice.night = 'look'; voice.mood('warm'); this.#sit(); void ownLook({ act: 'offered', id }); await wait(1100, signal); if (signal.aborted) return;
    const shown: Shown[] = []; for (const [at, picture] of pictures.slice(0, PLACES.length).entries()) { const [x, y] = PLACES[at]; void wait(at * 350, signal).then(() => voice.bring(thumbnail(picture), { x: x * u + side, y: y * u, w: SIZE * u, h: SIZE * u }, signal, 'far')).then(one => { if (one) shown.push(one); }); }
    if (!await voice.say(say, signal, () => shown.forEach(one => voice.turn(one, 'on')))) return;
    this.reply([{ label: koEn('해 봐', 'Go on'), run: () => void this.#try(id, look, shown) }, { label: koEn('지금이 좋아', 'I like you as you are'), run: () => { void ownLook({ act: 'pass', id }); voice.clear(); void this.#last(koEn('그래? 그럼 이대로 있을게ㅋㅋ', 'Really? Then I will stay like this, haha.')); } }], { label: koEn('나중에 볼래', 'Later'), plain: true, run: this.close });
  }
  /** What it likes in the pictures goes into it, and it is wound up and spun anew. */
  async #try(id: number, look: Look, shown: Shown[]) {
    const { voice } = this, signal = this.again(), u = voice.unit; voice.quietly(); voice.mood('sure'); await wait(300, signal);
    for (let at = 0; at < 24 && shown.length; at += 1) { if (signal.aborted) return; const from = shown[at % shown.length]; voice.spark(from.at(.5, .5), { ...voice.body, w: 50 * u, h: 50 * u }, 6, 1500); if (at === 14) shown.forEach(one => voice.turn(one, 'off')); await wait(70, signal); }
    voice.become(look, TURN); await wait(900, signal); voice.clear(); await wait(TURN - 300, signal); if (signal.aborted) return; voice.mood('warm'); voice.touch = true; this.#judge(id, look, false, signal);
  }
  async #judge(id: number, look: Look, dim: boolean, signal: AbortSignal, line = koEn('…어때? 좀 낯설지.', '... So? A bit strange, is it?')) {
    const { voice } = this; if (!await voice.say([line, koEn('?나를 누르고 있으면 전의 모습이 보여.', '?Press and hold me to see how I was.')], signal)) return;
    voice.reply([{ label: koEn('잘 어울려', 'It suits you'), run: async () => {
      voice.touch = false; voice.gladly(-1); voice.spark(voice.body, { ...voice.body, w: 700 * voice.unit, h: 500 * voice.unit }, 80, 900); const told = await ownLook({ act: 'wear', id, dim }); if (!told) return void this.#last(koEn('어, 방금 건 못 적었어. 이따 다시 물어볼게.', 'I could not keep it just now. I will ask again later.'), undefined, 'still');
      wear(told.now!.look); void this.#last(koEn('다행이다. 그럼 이러고 다닐게.', 'Good. Then this is how I will go about.'), undefined, 'glad');
    } }, { label: koEn('전이 나았어', 'You were better before'), run: async () => {
      void ownLook({ act: 'pass', id }); const now = this.again(); voice.touch = false; voice.quietly(); voice.become(voice.was, BACK); await wait(BACK - 600, now); if (!now.aborted) await this.#last(koEn('ㅋㅋ 그치? 나도 좀 어색했어.', 'Haha, right? It felt odd to me too.'), now);
    } }], { label: dim ? koEn('다시 밝게', 'Bright again') : koEn('조금만 더 어둡게', 'A little darker'), plain: true, run: () => { const now = this.again(), next = { ...look, dim: !dim }; voice.quietly(); voice.show(voice.was, next, 1); void this.#judge(id, next, !dim, now, dim ? koEn('그럼 다시 이만큼.', 'Then this much again.') : koEn('이 정도?', 'Like this?')); } });
  }

  // --- asked how it looks -------------------------------------------------------------------
  async begin(signal: AbortSignal) {
    const { voice } = this; voice.night = 'look'; voice.mood('calm'); voice.tabIndex = -1; voice.focus({ preventScroll: true }); this.#sit(); const asked = ownLook({ act: 'state' }); await wait(1100, signal); const told = await asked; if (signal.aborted) return;
    if (!told) return void this.#last(koEn('어, 지금은 거울이 안 보이네. 이따 다시 물어봐 줘.', 'I cannot see myself just now. Ask me again later.'), signal, 'still');
    this.#told = told; wear(told.now?.look || null); if (told.past.length < 2) return this.#only(signal); this.#path(); await this.#tell(this.#past.length - 1, signal);
  }
  #ends(): Answer[] {
    const { offer, making, see } = this.#told;
    return [offer ? { label: koEn('하고 싶은 모습 있어?', 'Is there a look you want?'), run: () => { this.#still(); const signal = this.again(); this.voice.quietly(); void this.offer(offer, signal); } } : { label: making || see ? koEn('새 모습은 어떻게 돼 가?', 'How is the new look coming?') : koEn('다르게 생겨 보고 싶어?', 'Would you like to look different?'), run: () => { this.#still(); void this.#think(!making && !see); } }];
  }
  /** The path of its looks goes. */
  #still() { this.leave(); this.voice.times = null; }
  #bye() { return { label: koEn('응, 잘 봤어', 'Thanks, that is all'), plain: true, run: this.close }; }
  async #only(signal: AbortSignal) { const { voice } = this; if (await voice.say([koEn('이게 처음부터 지금까지의 나야.', 'This is me, from the first day until now.')], signal)) voice.reply(this.#ends(), this.#bye()); }
  async #think(begin: boolean) {
    const { voice } = this, signal = this.again(); voice.quietly(); voice.mood('seeking'); await wait(320, signal); const made = newLook(begin);
    if (!await voice.say([koEn('음… 거울 보면서 생각 좀 해 볼게.', 'Hm. Let me think, in front of the mirror.'), koEn('?2분쯤 걸려. 다른 거 하고 있어도 돼.', '?It takes about two minutes. You can go on with something else.')], signal)) return;
    voice.reply([], { label: koEn('다 되면 불러 줘', 'Call me when you have it'), plain: true, run: this.close }); const told = await made; if (signal.aborted) return; voice.quietly(); if (told?.offer) { await wait(400, signal); return this.offer(told.offer, signal); }
    await this.#last(told?.failed === 'no-ai' ? koEn('이건 연결된 AI가 있어야 생각할 수 있어. 설정에서 이어 줘.', 'I need a connected AI to think of this. You can connect one in Settings.') : told?.failed === 'little' ? koEn('아직 내 취향을 잘 모르겠어. 그림을 조금 더 보고 나서 할래.', 'I do not know my own taste yet. Let me see a few more pictures first.') : koEn('마음에 드는 게 안 나오네. 이따 다시 해 볼게.', 'Nothing I like comes out. I will try again later.'), signal, 'still');
  }

  // --- the looks it had -----------------------------------------------------------------------
  /** They lie on the path of light; drawn along it, one turns into the next under the hand. */
  #path() {
    const { voice } = this, { past } = this.#told, last = past.length - 1, { signal } = this.#life, day = (at?: number) => new Date(at || 0).toLocaleDateString(getLocale(), { month: 'short', day: 'numeric' });
    this.#past = past.map(({ look }) => look); this.#head = this.#aim = last;
    voice.times = { names: past.map(({ at }, n) => n === last ? koEn('지금', 'Now') : n ? day(at) : koEn('처음', 'First')), on: last, go: to => { this.#aim = to; this.#run(); }, looks: this.#past };
    const to = (event: PointerEvent) => { const { x } = voice.onLayer(new DOMRect(event.clientX, event.clientY, 1, 1)); this.#aim = Math.min(last, Math.max(0, (x - voice.offsetWidth / 2) / (GAP * voice.unit) + last / 2)); this.#run(); };
    voice.addEventListener('pointerdown', event => {
      const { y } = voice.onLayer(new DOMRect(event.clientX, event.clientY, 1, 1)); if (event.button || (event.composedPath()[0] as Element).closest?.('button') || y < voice.offsetHeight - 250 * voice.unit) return;
      const drag = new AbortController(), end = () => { drag.abort(); this.#aim = Math.round(this.#aim); this.#run(); }; to(event); window.addEventListener('pointermove', to, { signal: drag.signal }); window.addEventListener('pointerup', end, { signal: drag.signal }); window.addEventListener('pointercancel', end, { signal: drag.signal }); signal.addEventListener('abort', () => drag.abort(), { signal: drag.signal });
    }, { signal });
    voice.addEventListener('keydown', event => { const by = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0; if (by) { event.preventDefault(); this.#aim = Math.min(last, Math.max(0, Math.round(this.#aim) + by)); this.#run(); } }, { signal });
  }
  #run() {
    if (this.#at >= 0) { this.#at = -1; this.again(); this.voice.quietly(); } cancelAnimationFrame(this.#frame); let before = performance.now();
    const step = (now: number) => {
      if (this.#life.signal.aborted) return; const far = this.#aim - this.#head, by = Math.min(60, now - before); before = now; this.#head = Math.abs(far) < .004 || this.voice.still ? this.#aim : this.#head + Math.sign(far) * Math.min(Math.abs(far) * (1 - Math.exp(-by / 190)), by / 900);
      const from = Math.min(this.#past.length - 2, Math.floor(this.#head)); this.voice.show(this.#past[from], this.#past[from + 1], this.#head - from); this.voice.times = { ...this.voice.times!, on: this.#head };
      if (this.#head !== this.#aim) this.#frame = requestAnimationFrame(step); else if (Number.isInteger(this.#head)) void this.#tell(this.#head);
    }; this.#frame = requestAnimationFrame(step);
  }
  async #tell(at: number, signal = this.again()) {
    this.#at = at; const { voice } = this, { past } = this.#told, last = past.length - 1, { id, line } = past[at], words = id ? line! : at < last ? koEn('이게 처음 만났을 때의 나.', 'This is me when we first met.') : koEn('돌고 돌아 처음 모습이네.', 'All the way round, and back to the first.');
    if (!await voice.say([words], signal)) return; if (at === last) return voice.reply(this.#ends(), this.#bye());
    voice.reply([{ label: id ? koEn('이 모습으로 돌아가기', 'Go back to this look') : koEn('처음 모습으로 돌아가기', 'Go back to the first look'), run: async () => {
      this.#still(); const told = await ownLook({ act: 'wear', id }); if (!told) return void this.#last(koEn('어, 방금 건 못 적었어. 이따 다시 말해 줘.', 'I could not keep it just now. Tell me again later.'), undefined, 'still');
      voice.gladly(-1); wear(told.now?.look || null); void this.#last(id ? koEn('오랜만이다, 이 모습.', 'It has been a while, this one.') : koEn('그래, 처음처럼.', 'All right, as at the start.'), undefined, 'glad');
    } }], this.#bye());
  }
}
