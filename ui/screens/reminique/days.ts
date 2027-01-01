// The two of them: a light for every day, in order, those with something to tell brighter and its dreams violet. The one that is pointed at tells its day.
import { html, nothing } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { daysGone } from '../../data/star-voice.ts';
import type { Day } from '../../data/star-voice.ts';
import { acts, daysAgo, hold, large, makeIt, picture, plain, small } from './nest.ts';
import type { Act, Held, Nest } from './nest.ts';

/** As many lights stand on the path at once, this far apart. */
const AROUND = 28, GAP = 29;

export class Days {
  readonly #nest: Nest; #days: Day[] = []; #on?: Day; #line = 0; #held?: Held; #from = 0; #wait = 0;
  constructor(nest: Nest) { this.#nest = nest; }
  async enter() {
    const nest = this.#nest, { star } = nest; this.#on = undefined; let slow = 0;
    if (!this.#days.length) {
      const empty = nest.show(null); star.lively = true; slow = window.setTimeout(() => { if (nest.here('us')) nest.say(koEn('잠깐만, 하나씩 떠올려 볼게.', 'One moment, let me think back.'), 0); }, 1200); let gone = await daysGone(nest.signal, true); if (typeof gone !== 'string' && gone.more && !gone.days.some(day => day.lines.length)) gone = await daysGone(nest.signal); clearTimeout(slow); star.lively = false; await empty; if (nest.signal.aborted) return;
      if (typeof gone === 'string') { if (nest.here('us')) nest.say(gone === 'paused' ? koEn('지난 일은 보지 말라고 해 둬서, 떠올릴 게 없어.', 'I was told not to look back, so there is nothing to tell.') : koEn('어, 지금은 지난 일이 잘 안 떠오르네. 이따 다시 와 줘.', 'I cannot think back just now. Come again later.'), 0); return; }
      this.#days = gone.days; this.#from = Math.max(0, this.#days.length - AROUND); if (gone.more) void this.#remember();
    }
    if (!nest.here('us')) return; const met = this.#days.find(day => day.first), count = met ? daysAgo(new Date(met.day + 'T12:00').getTime()) + 1 : 2; nest.say(!met ? koEn('이런 날들이 있었지.', 'We had days like these.') : count > 1 ? koEn(`우리 만난 지 벌써 ${count}일째야.`, `This is our day ${count} already.`) : koEn('이제 막 만났네.', 'We have only just met.'));
    await nest.show(this.#draw); const told = this.#days.filter(day => day.lines.length && day.pictures.length && !day.now).at(-1) || this.#days.at(-1); if (told && nest.here('us') && !this.#on) this.#look(told);
  }
  /** Older days come back to it while the newer ones are looked at. */
  async #remember() { for (let more: true | undefined = true; more;) { const gone = await daysGone(this.#nest.signal); if (typeof gone === 'string' || this.#nest.signal.aborted) return; const before = this.#days.length, { day, dream } = this.#on || {}; this.#days = gone.days; this.#from += gone.days.length - before; if (day) this.#on = gone.days.find(one => one.day === day && one.dream === dream); more = gone.more; if (this.#nest.here('us')) this.#nest.redraw(); } }
  #look(day: Day) { if (this.#on === day) return; this.#on = day; this.#line = 0; this.#nest.fresh(); this.#nest.redraw(); this.#hold(); }
  #hold() {
    const day = this.#on!, id = day.of[this.#line] || day.pictures[0]; clearTimeout(this.#wait); if (this.#held?.id === id) return; if (this.#held) { this.#nest.away('.pic'); this.#held = undefined; this.#nest.redraw(); }
    this.#wait = window.setTimeout(async () => { const held = await hold(id); if (this.#on !== day || !this.#nest.here('us')) return; this.#held = held; this.#nest.redraw(); }, 190);
  }
  #name(day: Day) { const at = new Date(day.day + 'T12:00'), date = at.toLocaleDateString(koEn('ko', 'en'), { ...at.getFullYear() === new Date().getFullYear() || Date.now() - at.getTime() < 90 * 86_400_000 ? {} : { year: 'numeric' }, month: 'long', day: 'numeric' }); return day.now ? koEn('오늘', 'Today') : day.dream ? koEn(date + ' 밤, 꿈', date + ', a dream') : day.first ? koEn(date + ' · 처음 만난 날', date + ' · the day we met') : date; }
  #lines(day: Day) { const own = [...day.lines.map(plain), ...day.told.map(({ short }) => koEn(`네가 그랬지. “${short}”`, `You told me: “${short}”`))]; return own.length ? own : [day.now ? koEn('오늘은 이제부터야.', 'Today is still ahead of us.') : day.first ? koEn('네가 처음 나를 부른 날.', 'The day you first called me.') : koEn('이날은 조용했어.', 'It was a quiet day.')]; }
  #step(by: number) { const to = this.#days[this.#days.indexOf(this.#on!) + by]; if (!to) return; const at = this.#days.indexOf(to); this.#from = Math.max(0, Math.min(at, Math.max(this.#from, at - AROUND + 1))); this.#look(to); void this.#nest.settled().then(() => this.#nest.focus('.day[aria-pressed=true]')); }
  #keys = (event: KeyboardEvent) => { const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; if (by) { event.preventDefault(); event.stopPropagation(); this.#step(by); } };
  #draw = () => {
    const nest = this.#nest, day = this.#on, near = this.#days.slice(this.#from, this.#from + AROUND), lines = day ? this.#lines(day) : [], start = (AROUND - near.length) * GAP / 2;
    const rows: Act[] = day ? [...day.make ? [{ label: koEn('그거 만들어 보자', 'Let us make that'), go: true, run: () => makeIt(day.make!) }] : [], ...lines.length > 1 ? [{ label: koEn('이날 얘기 더 해 줘', 'Tell me more of that day'), run: () => { this.#line = (this.#line + 1) % lines.length; nest.fresh(); nest.redraw(); this.#hold(); } }] : []] : [];
    return html`${this.#held && day ? picture(nest, this.#held) : nothing}${day ? html`${small(this.#name(day), nest.place([1010, 560], [150, 1060]))}${large([lines[Math.min(this.#line, lines.length - 1)]], nest.place([1010, 592, 890], [150, 1092, 820]))}` : nothing}
      <div class="o at days" style=${nest.place([1000, 760, AROUND * GAP, 150], [130, 1230, AROUND * GAP, 130])} @keydown=${this.#keys}>${near.map((one, n) => html`<button type="button" class="day" ?data-much=${Boolean(one.lines.length || one.told.length)} ?data-dreamt=${Boolean(one.dream)} aria-pressed=${one === day} aria-label=${this.#name(one)} style="--n:${(start + n * GAP).toFixed(1)};--y:${(62 + Math.sin((this.#from + n) * .42) * 26 + (this.#from + n) * 37 % 9).toFixed(1)}" @pointerenter=${() => this.#look(one)} @focus=${() => this.#look(one)} @click=${() => this.#look(one)}><i></i></button>`)}</div>
      ${acts([...rows, ...this.#from > 0 ? [{ label: koEn('더 예전으로', 'Further back'), run: () => { this.#from = Math.max(0, this.#from - AROUND); this.#look(this.#days[this.#from + Math.min(AROUND, this.#days.length) - 1]); } }] : [], ...this.#from + AROUND < this.#days.length ? [{ label: koEn('요즘으로', 'Back to now'), run: () => { this.#from = this.#days.length - AROUND; this.#look(this.#days.at(-1)!); } }] : []], nest.place([1010, 930], [150, 1385]))}`;
  };
}
