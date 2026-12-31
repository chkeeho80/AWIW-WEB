// "우리 지나온 날": the days the two have had, on one path of light. A day tells what was made, what they told it (gold) and what it thought;
// the night between two days tells its dream. Pointed at, a word brings its picture near; a told thing can be let go of or taken back.
import { html } from 'lit';
import { getLocale, koEn } from '../../../shared/i18n.js';
import { mediaFile, thumbnail } from '../../data/reminique.js';
import { daysGone, mind } from '../../data/star-voice.ts';
import type { Day, Told } from '../../data/star-voice.ts';
import { wait } from './voice.ts';
import type { Shown, StarVoice } from './voice.ts';

/** As many stand on the path at once. */
const AROUND = 7, PLACES = [[130, 190, 340, 480], [1450, 190, 340, 480]], NIGHT = [[300, 240, 440, 560], [1180, 240, 440, 560]];
export const askDays = (text: string) => /우리\s*(?:가\s*)?(?:지나온|지난|처음 만난|그동안)|(?:요즘|어젯밤|무슨|어떤)\s*꿈|꿈\s*(?:꿨|꾼)|our days|days we (?:had|spent)|what did you dream|(?:when|how) did we meet/i.test(text);

export class StarDays {
  #days: Day[] = []; #at = 0; #held = -1; #moving = false; #turned = 0; #shown = new Map<string, Shown>(); #told = new Map<number, Told>(); #of: string[] = [];
  readonly voice: StarVoice; readonly again: () => AbortSignal; readonly close: () => void; readonly nights: { known: () => void; taste: () => void };
  constructor(voice: StarVoice, again: () => AbortSignal, close: () => void, nights: { known: () => void; taste: () => void }) {
    this.voice = voice; this.again = again; this.close = close; this.nights = nights;
    voice.addEventListener('wheel', event => { if (this.#moving || event.timeStamp - this.#turned < 500 || !this.voice.times) return; this.#turned = event.timeStamp; const to = this.#at + (event.deltaY > 0 ? 1 : -1); if (this.#days[to]) void this.#tell(to); }, { passive: true });
    voice.addEventListener('pointerdown', event => { if (!(event.composedPath()[0] as Element).closest?.('.key, .low button')) this.free(); });
  }
  /** `dream`: they asked for what it dreamt. */
  async begin(signal: AbortSignal, dream: boolean) {
    const { voice } = this, u = voice.unit; voice.night = 'days'; voice.mood('warm'); voice.tabIndex = -1; voice.focus({ preventScroll: true });
    voice.sit({ x: voice.offsetWidth / 2, y: voice.offsetHeight * .23, r: .62, w: Math.max(900 * u, 330) }, 900); const asked = daysGone(signal); await wait(1000, signal); if (signal.aborted) return;
    let days = await Promise.race([asked, wait(300, signal)]); if (signal.aborted) return;
    if (!days) { voice.mood('seeking'); if (!await voice.say([koEn('잠깐만, 하나씩 떠올려 볼게.', 'One moment, let me think back.')], signal)) return; voice.reply([], { label: koEn('나중에 들을래', 'Tell me later'), plain: true, run: this.close }); days = await asked; if (signal.aborted) return; }
    if (typeof days === 'string') { voice.quietly(); voice.mood('still'); if (await voice.say([days === 'paused' ? koEn('지난 일은 보지 말라고 해 둬서, 떠올릴 게 없어.', 'I was told not to look back, so there is nothing to tell.') : koEn('어, 지금은 말이 잘 안 나오네. 이따 다시 물어봐 줘.', 'I cannot find the words just now. Ask me again later.')], signal)) { await wait(2600, signal); if (!signal.aborted) this.close(); } return; }
    const { days: list, more } = days, last = dream ? list.map(day => Boolean(day.dream)).lastIndexOf(true) : -1; this.#days = list; const told = this.#tell(last < 0 ? list.length - 1 : last, signal); if (more) void this.#remember(); await told;
  }
  /** The older days come back to it while the newer are told: the path grows at its far end. */
  async #remember() {
    for (let more: true | undefined = true; more;) {
      const days = await daysGone(new AbortController().signal), { voice } = this; if (typeof days === 'string' || !voice.times) return; more = days.more;
      const now = this.#days[this.#at], at = days.days.findIndex(day => day.day === now.day && day.dream === now.dream); if (at < 0) return; this.#days = days.days; this.#at = at; this.#path();
    }
  }
  /** The days around the one that is told, as they stand on the path. */
  #path() {
    const from = Math.max(0, Math.min(this.#days.length - AROUND, this.#at - (AROUND >> 1))), near = this.#days.slice(from, from + AROUND);
    this.voice.times = { names: near.map((day, n) => this.#name(day, this.#days[from + n - 1]?.day === day.day)), nights: near.map(day => Boolean(day.dream)), on: this.#at - from, go: to => { if (from + to !== this.#at || !this.voice.keys) void this.#tell(from + to); } };
  }
  free() { if (this.#held < 0) return false; this.#held = -1; this.#unlook(); this.#rest(); return true; }
  /** A dream says its date when the day itself does not stand before it. */
  #name(day: Day, dated: boolean): string {
    if (day.now) return koEn('오늘', 'Today'); if (day.dream) return dated ? koEn('그날 밤 꿈', 'That night’s dream') : koEn(`${this.#name({ ...day, dream: undefined }, true)} 꿈`, `Dream, ${this.#name({ ...day, dream: undefined }, true)}`); if (day.first) return koEn('처음 만난 날', 'The day we met');
    const at = new Date(day.day + 'T12:00'); return at.toLocaleDateString(getLocale() === 'ko' ? 'ko' : 'en', { ...at.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }, month: 'long', day: 'numeric' });
  }
  /** Its lines; what was told comes after what it says itself, each on its own. */
  #lines(day: Day) {
    this.#told.clear(); this.#of = [...day.of]; const told = day.told.slice(-3), own = [...day.lines];
    if (day.now) own.push(told.length ? koEn('오늘 네가 해 준 말.', 'What you told me today.') : day.made?.length ? koEn(`오늘은 ${day.made.length > 1 ? '이것저것 만들었지.' : '하나 만들었지.'}`, 'We made something today.') : koEn('오늘은 이제부터야.', 'Today is still ahead of us.'));
    else if (day.first && !own.length) own.push(koEn('네가 처음 나를 부른 날.', 'The day you first called me.')); else if (told.length && !own.length) own.push(koEn('이날 네가 해 준 말.', 'What you told me that day.'));
    for (const row of told) { this.#told.set(own.length, row); own.push(`*[${row.short}]`); } return own;
  }
  async #tell(at: number, signal = this.again()) {
    const { voice } = this, day = this.#days[at], u = voice.unit; this.#at = at; this.#held = -1; this.#moving = true; this.#path();
    voice.quietly(); voice.clear(); this.#shown.clear(); voice.night = day.dream ? 'dream' : 'days'; voice.mood(day.dream ? 'seeking' : day.now ? 'glad' : 'warm'); await wait(380, signal); if (signal.aborted) { this.#moving = false; return; }
    const side = (voice.offsetWidth - 1920 * u) / 2;
    for (const [place, id] of day.pictures.slice(0, 2).entries()) { const [x, y, w, h] = (day.dream ? NIGHT : PLACES)[place]; void voice.bring(thumbnail(id), { x: x * u + side * (day.dream ? 1 : x < 960 ? .5 : 1.5), y: y * u, w: w * u, h: h * u }, signal, 'far').then(shown => { if (shown && !signal.aborted) this.#shown.set(id, shown); }); }
    const told = await voice.pour(this.#lines(day), signal, 1500); this.#moving = false; if (!told) return;
    voice.keys = { look: line => { if (this.#held < 0) this.#look(line); }, leave: () => { if (this.#held < 0) this.#unlook(); }, press: line => this.#press(line) }; this.#rest();
  }
  /** What can be said to the day as a whole. */
  #rest() {
    const { voice } = this, day = this.#days[this.#at], { make } = day; voice.foot = html`<button type="button" @click=${() => { this.close(); this.nights.known(); }}>${koEn('나에 대해 뭘 알아?', 'What do you know about me?')}</button><button type="button" @click=${() => { this.close(); this.nights.taste(); }}>${koEn('넌 뭘 좋아해?', 'What do you like?')}</button>`;
    voice.reply(day.dream ? [...make ? [{ label: koEn('그거 만들어 보자', 'Let us make that'), run: () => void this.#make(make) }] : [], { label: koEn('ㅋㅋ 이상한 꿈', 'Haha, a strange dream'), run: () => void this.#strange() }] : [], { label: koEn('응, 잘 들었어', 'Thanks, that is all'), plain: true, run: this.close });
  }
  #look(line: number) {
    const { voice } = this, id = this.#of[line]; voice.look(line); if (!id || !this.#shown.has(id)) return;
    for (const [key, shown] of this.#shown) { const mine = key === id; voice.turn(shown, mine ? 'near' : 'off'); if (mine) { void voice.sharpen(shown, mediaFile(id)); voice.link(shown.at(shown.box.x < voice.offsetWidth / 2 ? .92 : .08, .5), undefined, line); } }
  }
  #unlook() { this.voice.look(-1); for (const shown of this.#shown.values()) this.voice.turn(shown, 'far'); }
  #press(line: number) {
    const told = this.#told.get(line); if (!told) return; if (this.#held === line) return void this.free(); this.#held = line; this.#look(line);
    this.voice.reply([{ label: koEn('맞아', 'That is right'), run: () => { this.voice.gladly(line); this.voice.mood('glad'); this.free(); } }, { label: koEn('이제 아니야', 'Not any more'), run: () => void this.#drop(line, told, 'no-more') }, { label: koEn('잊어 줘', 'Forget it'), run: () => void this.#drop(line, told, 'forget') }], null);
  }
  async #drop(line: number, told: Told, act: 'no-more' | 'forget') {
    const { voice } = this, signal = this.again(), done = mind(told.n, act); voice.reply([], null); await voice.fall(line, signal); if (signal.aborted) return; voice.quietly(); voice.mood('still'); await wait(350, signal); const kept = await done;
    if (kept) this.#days = this.#days.map(day => ({ ...day, told: day.told.filter(row => row !== told) }));
    if (!await voice.say([!kept ? koEn('어, 방금 건 못 고쳤어. 이따 다시 말해 줘.', 'I could not change that. Tell me again later.') : act === 'forget' ? koEn('응, 잊을게.', 'Okay, forgotten.') : koEn('바뀌었구나. 이제 그렇게 안 볼게.', 'So it changed. I will not think so any more.')], signal)) return; await wait(1200, signal); if (!signal.aborted) await this.#tell(this.#at, signal);
  }
  async #strange() { const { voice } = this, signal = this.again(); voice.quietly(); await wait(350, signal); if (await voice.say([koEn('그치ㅋㅋ 근데 예뻤어.', 'Right? It was pretty, though.')], signal)) { await wait(1300, signal); if (!signal.aborted) await this.#tell(this.#at, signal); } }
  async #make(words: string) {
    const { voice } = this, signal = this.again(); voice.quietly(); voice.mood('glad'); await wait(350, signal); if (!await voice.say([koEn('좋아! 글은 내가 옮겨 적어 뒀어.', 'Great! I have written it down for you.')], signal)) return;
    this.close(); location.hash = '#composer/image?newWork=1&idea=' + encodeURIComponent(words);
  }
}
