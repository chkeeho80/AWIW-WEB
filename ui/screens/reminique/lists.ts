// What it says one under the other: of itself lately (what it likes, dreamt and saw), and how it knows the person. The line that is looked at is lit and
// brings its picture; what it knows can be agreed with, corrected, or taken from it.
import { html, nothing } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import type { Came } from '../../data/star-home.ts';
import { viewed } from '../../data/star-home.ts';
import { daysGone, knows, learn, mind, tastes } from '../../data/star-voice.ts';
import type { Season } from '../../data/star-voice.ts';
import { starFriend } from '../../parts/star/friend.ts';
import { plain, width } from './nest.ts';
import type { Act, Nest, Way } from './nest.ts';

type Row = { text: string; picture?: string; gold?: boolean; known?: { n: number; yes?: string }; told?: number; gone?: boolean };
/** A few at a time; `next` fetches those after the last. */
type Group = { head: string; pages: Row[][]; at: number; next?: () => Promise<Row[]>; more?: Act };
const parts = <T>(rows: T[], size: number) => Array.from({ length: Math.ceil(rows.length / size) }, (_, at) => rows.slice(at * size, at * size + size));

abstract class List {
  protected readonly nest: Nest; protected groups: (Group | undefined)[] = []; readonly #way: Way; #lit?: Row; #open?: Row; #read = false; #busy = false;
  constructor(nest: Nest, way: Way) { this.nest = nest; this.#way = way; }
  protected abstract read(): Promise<void>[];
  protected abstract pressed(row: Row): void;
  protected abstract said: string; protected abstract empty: string;
  async enter() {
    const { nest } = this; this.#lit = this.#open = undefined; nest.say(this.said); void nest.show(this.#draw);
    if (!this.#read) { nest.star.lively = true; const all = this.read().map(one => one.then(() => this.#came())); await Promise.allSettled(all); nest.star.lively = false; if (nest.signal.aborted) return; this.#read = this.groups.some(group => group?.pages.length); if (!this.#read && nest.here(this.#way)) { nest.say(this.empty, 0); return; } }
    this.#came();
  }
  #came() { if (!this.nest.here(this.#way)) return; this.nest.redraw(); setTimeout(() => this.#first(), 650); }
  #first() { if (this.#lit || !this.nest.here(this.#way)) return; const row = this.groups.flatMap(group => group?.pages[group.at] || []).find(row => row.picture); if (row) this.#look(row); }
  #look(row: Row) { if (this.#lit === row || this.#open) return; this.#lit = row; this.nest.beside(row.picture); this.nest.redraw(); }
  protected drop(row: Row) { this.#open = undefined; row.gone = true; this.nest.redraw(); setTimeout(() => { for (const group of this.groups) if (group) group.pages = group.pages.map(page => page.filter(one => one !== row)).filter(page => page.length); this.#lit = undefined; this.nest.beside(); this.nest.redraw(); }, 800); }
  protected answers(row: Row, rows: Act[]) { this.#look(row); this.#open = row; this.#acts = rows; this.nest.redraw(); }
  protected shut() { this.#open = undefined; this.nest.redraw(); }
  #acts: Act[] = [];
  async #turn(group: Group) {
    if (this.#busy) return; this.#busy = true;
    try { if (group.next && group.at === group.pages.length - 1) { this.nest.star.lively = true; const rows = await group.next(); this.nest.star.lively = false; if (rows.length) group.pages.push(rows); } group.at = (group.at + 1) % Math.max(1, group.pages.length); this.#lit = this.#open = undefined; this.#came(); } finally { this.#busy = false; }
  }
  #draw = () => {
    const { nest } = this; return html`<div class="at says" style=${nest.place([930, 120, 800], [150, 690, 780])}>${this.groups.map(group => group?.pages.length ? html`<h2 class="o">${group.head}${group.pages.length > 1 || group.next ? html`<button type="button" @click=${() => void this.#turn(group)}>${koEn('더 들려줘', 'Tell me more')}</button>` : nothing}${group.more ? html`<button type="button" @click=${group.more.run}>${group.more.label}</button>` : nothing}</h2>
      ${group.pages[group.at].map(row => html`<button type="button" class="o say" ?data-lit=${this.#lit === row} ?data-gold=${row.gold} ?data-gone=${row.gone} ?data-long=${width(row.text) > 17} @pointerenter=${() => this.#look(row)} @focus=${() => this.#look(row)} @click=${() => this.pressed(row)}>${row.text}</button>${this.#open === row ? html`<div class="o acts">${this.#acts.map(({ label, run, go }) => html`<button type="button" ?data-go=${go} @click=${run}>${label}</button>`)}</div>` : nothing}`)}` : nothing)}</div>`;
  };
}

export class Lately extends List {
  protected said: string = koEn('요즘 이런 것만 보여ㅋㅋ', 'This is all I see lately, haha'); protected empty: string = koEn('아직 나도 나를 잘 모르겠어. 더 보여 줘.', 'I do not know myself well yet. Show me more.');
  constructor(nest: Nest) { super(nest, 'me'); }
  protected read() {
    const { signal } = this.nest;
    return [
      tastes().then(taste => { if (typeof taste !== 'string') this.groups[0] = { head: koEn('좋아하는 것', 'What I like'), at: 0, pages: [taste.likes.map(({ text, pictures }) => ({ text: plain(text), picture: pictures[0] }))], more: { label: koEn('같이 골라 보자', 'Let us pick together'), run: () => void starFriend.taste() } }; }),
      daysGone(signal, true).then(async known => { const gone = typeof known !== 'string' && known.more && !known.days.some(day => day.dream) ? await daysGone(signal) : known; if (typeof gone === 'string') return; const nights = gone.days.filter(day => day.dream && day.lines.length).reverse().map(day => ({ text: plain(day.lines[0]), picture: day.of[0] || day.pictures[0] })); if (nights.length) this.groups[1] = { head: koEn('꿈', 'Dreams'), at: 0, pages: parts(nights, 2) }; }),
      viewed(0, signal).then(({ items, more }) => { if (!items.length) return; let from = more; const [first, ...rest] = parts(items, 3); this.groups[2] = { head: koEn('본 것', 'What I saw'), at: 0, pages: [first, ...rest], ...(from ? { next: async () => { if (!from) return []; const page = await viewed(from, signal); from = page.more; const [now = [], ...later] = parts(page.items, 3); if (later.length) queueMicrotask(() => this.groups[2]!.pages.push(...later)); return now; } } : {}) }; }),
    ];
  }
  protected pressed(row: Row) { this.nest.star.flash(.5); this.nest.say(koEn('너는 어때? 말해 봐.', 'What about you? Tell me.')); this.nest.talk(); void row; }
}

const NAMES: Record<Season['season'], [string, string]> = { now: ['보다 보니 알게 된 것', 'What I have noticed'], spring: ['봄의 너', 'You in spring'], summer: ['여름의 너', 'You in summer'], autumn: ['가을의 너', 'You in autumn'], winter: ['겨울의 너', 'You in winter'] };
export class OfYou extends List {
  protected said: string = koEn('틀린 거 있으면 말해 줘.', 'Tell me if I have something wrong.'); protected empty: string = koEn('아직은 너를 잘 몰라. 천천히 알려 줘.', 'I do not know you well yet. Tell me slowly.'); readonly #told: () => NonNullable<Came['told']>;
  constructor(nest: Nest, told: () => NonNullable<Came['told']>) { super(nest, 'you'); this.#told = told; }
  override enter() { const told = this.#told(); this.groups[4] = told.length ? { head: koEn('네가 해 준 말', 'What you told me'), at: 0, pages: parts(told.map(({ n, short }) => ({ text: short, told: n, gold: true })), 4) } : undefined; return super.enter(); }
  protected read() { return [knows().then(seasons => { if (typeof seasons !== 'string') seasons.slice(0, 2).forEach((season, at) => { this.groups[at] = { head: koEn(...NAMES[season.season]), at: 0, pages: parts(season.lines.map(({ n, text, yes, pictures }) => ({ text: plain(text), picture: pictures[0], known: { n, yes } })), at ? 2 : 4) }; }); })]; }
  protected pressed(row: Row) {
    const { nest } = this, { known, told } = row, close = { label: koEn('닫기', 'Close'), run: () => this.shut() };
    if (known) { const answer = (yes: boolean) => { void learn({ about: 'known', line: known.n, answer: yes ? 'yes' : 'no' }).then(kept => { if (!kept) nest.say(koEn('어, 방금 건 못 적었어. 이따 다시 말해 줘.', 'I could not write that down. Tell me again later.')); }); if (yes) { nest.star.flash(1, 30); nest.say(koEn('역시ㅋㅋ', 'I knew it, haha')); this.shut(); } else { nest.say(koEn('어, 아니야? 그럼 그 생각은 버릴게.', 'Oh, it is not? Then I will drop it.')); this.drop(row); } }; this.answers(row, [{ label: known.yes || koEn('맞아ㅋㅋ', 'That is me'), go: true, run: () => answer(true) }, { label: koEn('그건 아니야', 'That is not so'), run: () => answer(false) }, close]); return; }
    const let_go = async (act: 'no-more' | 'forget') => { if (!await mind(told!, act)) { nest.say(koEn('어, 방금 건 못 고쳤어. 이따 다시 말해 줘.', 'I could not change that. Tell me again later.')); return; } const rows = this.#told(), at = rows.findIndex(({ n }) => n === told); if (at >= 0) rows.splice(at, 1); nest.say(act === 'forget' ? koEn('응, 잊을게.', 'Okay, forgotten.') : koEn('바뀌었구나. 이제 그렇게 안 볼게.', 'So it changed. I will not think so any more.')); this.drop(row); };
    this.answers(row, [{ label: koEn('맞아ㅋㅋ', 'That is right'), go: true, run: () => { nest.star.flash(1, 30); nest.say(koEn('역시ㅋㅋ', 'I knew it, haha')); this.shut(); } }, { label: koEn('이제 아니야', 'Not any more'), run: () => void let_go('no-more') }, { label: koEn('잊어 줘', 'Forget it'), run: () => void let_go('forget') }, close]);
  }
}
