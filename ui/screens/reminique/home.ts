// The home of the star that goes along on every page: here it is large, greets them, and everything there is to see comes out of it and goes back into it.
// It leaves its corner when they come in and is there again when they go. On the right, one at a time: what it has to tell today, what it likes and dreamt
// lately, how it looks, how it knows them, and the days they have had (today.ts, lists.ts, looks.ts, days.ts). It is talked to right below it.
import { html, LitElement, nothing } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import { koEn } from '../../../shared/i18n.js';
import { StarTalk } from '../../data/ask-star.ts';
import { comeIn } from '../../data/star-home.ts';
import type { Came } from '../../data/star-home.ts';
import { starPlace } from '../../data/star-place.ts';
import { be, mind } from '../../data/star-voice.ts';
import { deepFocus, motionReduced } from '../../parts/base.ts';
import { starFriend } from '../../parts/star/friend.ts';
import { onWear, worn } from '../../parts/star/body.ts';
import { askDays } from '../../parts/star/days.ts';
import { aboutMe } from '../../parts/star/known.ts';
import { askLooks } from '../../parts/star/looks.ts';
import { askTaste, forToday } from '../../parts/star/taste.ts';
import type { Taken } from '../../parts/star/voice.ts';
import { Days } from './days.ts';
import { GreatStar } from './great-star.ts';
import type { Stage } from './great-star.ts';
import { Lately, OfYou } from './lists.ts';
import { Looks } from './looks.ts';
import { acts, hold, picture, linkOf, sharpen } from './nest.ts';
import type { Draw, Held, Nest, Place, Way } from './nest.ts';
import { styles } from './styles.ts';
import { Today } from './today.ts';

const WAYS: Way[] = ['today', 'me', 'look', 'you', 'us'], JUST = 20 * 60_000;
const SEAT = { wide: { x: 480, y: 500, s: 4.2 }, tall: { x: 540, y: 290, s: 2.7 } };
const pause = (ms: number) => new Promise<void>(done => setTimeout(done, motionReduced() ? 0 : ms));
const nameOf = (way: Way) => koEn(...({ today: ['오늘', 'Today'], me: ['요즘 나', 'Me lately'], look: ['내 모습', 'My looks'], you: ['내가 아는 너', 'You, as I know you'], us: ['우리', 'The two of us'] } as const)[way]) as string;

export class StarHome extends LitElement implements Nest {
  static override styles = styles;
  star!: GreatStar; tall = false; #stage: Stage = { w: 1, h: 1, u: 1, ox: 0, oy: 0 }; #life = new AbortController(); #talk = new StarTalk();
  #came: Came = {}; #way?: Way; #draw: Draw | null = null; #turn = 0; #beside?: Held; #side = 0; #hello = { text: '', gold: false, on: false }; #timer = 0; #note?: { n: number; short: string }; #open = false; #wheel = 0;
  readonly #rooms = { today: new Today(this, () => this.#came), me: new Lately(this), look: new Looks(this), you: new OfYou(this, () => this.#came.told ||= []), us: new Days(this) };
  get signal() { return this.#life.signal; }

  // --- it comes home, and goes along again -------------------------------------------------
  override connectedCallback() {
    super.connectedCallback(); const { signal } = this.#life = new AbortController(); starFriend.crowded = true;
    const sized = new ResizeObserver(() => this.#fit()); sized.observe(this); signal.addEventListener('abort', () => sized.disconnect());
    window.addEventListener('pointermove', event => { const at = this.#units(event.clientX, event.clientY); if (!this.#talking) this.star?.look(at.x, at.y); }, { signal, passive: true });
    window.addEventListener('keydown', this.#key, { signal }); this.addEventListener('wheel', this.#wheeled, { signal, passive: true });
    window.addEventListener('awiw:star-out', this.#lend, { signal }); onWear(() => this.star?.become(worn(), 1900), { signal });
  }
  override disconnectedCallback() { super.disconnectedCallback(); this.#rooms.look.leave(); this.#goAlong(); this.#life.abort(); clearTimeout(this.#timer); this.star?.stop(); starFriend.crowded = false; }
  protected override firstUpdated() {
    const find = (what: string) => this.renderRoot.querySelector<HTMLCanvasElement>(what)!; this.star = new GreatStar(find('.star'), find('.air'), tone => this.style.setProperty('--tone', tone)); this.#fit(); void this.#arrive();
  }
  #taken?: Taken; #away = false;
  /** From its corner. What it was saying there is over first. */
  async #take() {
    await starFriend.aside(); const from = this.#ask(); if (from || starPlace().hidden) return from;
    // Something stands over the page: it is fetched as soon as that is gone.
    const again = setInterval(() => { if (this.signal.aborted || this.#ask() || starPlace().hidden) clearInterval(again); }, 600);
    return undefined;
  }
  #ask() {
    if (this.signal.aborted) return undefined; const ask: { taken?: Taken } = {}; this.#asks = true; window.dispatchEvent(new CustomEvent('awiw:star-out', { detail: ask })); this.#asks = false; this.#taken = ask.taken; return ask.taken?.from;
  }
  #asks = false;
  /** It is wanted for something it does on every page: it goes there from here, and comes back. */
  #lend = (event: Event) => {
    const { detail } = event as CustomEvent<{ taken?: Taken }>; if (this.#asks || this.#away || !this.#open || detail.taken) return; this.#away = true; this.#quiet(); this.requestUpdate(); const box = this.renderRoot.querySelector('.star')!.getBoundingClientRect(), w = box.width * .62, h = box.height * .62;
    detail.taken = { from: new DOMRect(box.x + (box.width - w) / 2, box.y + (box.height - h) / 2, w, h), back: () => { this.#away = false; this.star.flash(1, 40); this.requestUpdate(); } };
  };
  /** The corner has it again: it flies there while the next page comes. */
  #goAlong() {
    const taken = this.#taken; if (!taken) return; this.#taken = undefined; const star = this.renderRoot.querySelector<HTMLCanvasElement>('.star'), from = star?.getBoundingClientRect(); taken.back(); const corner = document.querySelector<HTMLElement>('awiw-star-corner'), to = corner?.getBoundingClientRect(); if (!star?.width || !from?.width || !corner || !to?.width || motionReduced() || this.#away) return;
    const copy = document.createElement('canvas'); copy.width = star.width; copy.height = star.height; copy.getContext('2d')!.drawImage(star, 0, 0); const z = to.width / corner.offsetWidth || 1, size = 116 * z / from.width; copy.ariaHidden = 'true'; Object.assign(copy.style, { position: 'fixed', left: from.x / z + 'px', top: from.y / z + 'px', width: from.width / z + 'px', height: from.height / z + 'px', zIndex: 'var(--layer-star)', pointerEvents: 'none' }); document.body.append(copy); corner.style.opacity = '0';
    const dx = (to.x + to.width / 2 - from.x - from.width / 2) / z, dy = (to.y + to.height / 2 - from.y - from.height / 2) / z, over = () => { copy.remove(); corner.style.opacity = ''; }; copy.animate([{ transform: 'none' }, { transform: `translate(${dx * .5}px,${dy * .5 - 60}px) scale(${(1 + size) * .42})`, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(${size})` }], { duration: 950, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' }).finished.then(over, over);
  }
  async #arrive() {
    const coming = comeIn(), corner = await this.#take(); if (this.signal.aborted) return; void this.#talk.meet(new AbortController().signal).catch(() => {}).then(() => { if (this.star) this.star.dreaming = this.#talk.brain.met && !this.#talk.brain.id; });
    const from = corner ? { ...this.#units(corner.x + corner.width / 2, corner.y + corner.height / 2), s: this.#local(corner.width) / 360 / this.#stage.u } : { ...this.#seat, s: .2 }; this.#here = true; this.requestUpdate();
    const flown = this.star.fly(from, 1.5), came = this.#came = await coming; if (this.signal.aborted) return; const just = Boolean(came.last && Date.now() - came.last < JUST && !came.away); await flown; if (this.signal.aborted) return; this.star.flash(1, just ? 20 : 70); this.#open = true; this.requestUpdate();
    this.say(came.strangers ? koEn('안녕. 나 레미야. 여기 살아.', 'Hello. I am Remi. I live here.') : came.away ? koEn(`왔네! ${came.away}이나 어디 갔었어.`, `There you are! Where were you for ${came.away}?`) : just ? koEn('응, 왔어?', 'Oh, back already?') : koEn('왔어? 기다렸어.', 'You came! I was waiting.'), came.strangers ? 0 : 2600);
    await pause(just ? 100 : 900); if (!this.signal.aborted && !this.#way) this.#go('today', true);
  }
  #here = false;

  // --- the page in units -----------------------------------------------------------------------
  get #seat() { return SEAT[this.tall ? 'tall' : 'wide']; }
  /** A large screen enlarges the whole page: what the window measures, in the page's own pixels. */
  #local(length: number) { return length * (this.offsetWidth / this.getBoundingClientRect().width || 1); }
  #units(x: number, y: number) { const box = this.getBoundingClientRect(), { u, ox, oy } = this.#stage; return { x: (this.#local(x - box.x) - ox) / u, y: (this.#local(y - box.y) - oy) / u }; }
  #fit() {
    const w = this.offsetWidth, h = this.offsetHeight; if (!w || !h || !this.star) return; const wide = Math.min(w / 1920, h / 1080), high = Math.min(w / 1080, h / 1560), u = Math.max(wide, high);
    this.tall = high > wide; const [sw, sh] = this.tall ? [1080, 1560] : [1920, 1080]; this.#stage = { w, h, u, ox: (w - sw * u) / 2, oy: (h - sh * u) / 2 }; this.star.fit(this.#stage, this.#seat); this.requestUpdate();
  }
  place(wide: Place, tall: Place) { const [x, y, w, h] = this.tall ? tall : wide, { u, ox, oy } = this.#stage; return `left:${ox + x * u}px;top:${oy + y * u}px;${w ? `width:${w * u}px;` : ''}${h ? `height:${h * u}px;` : ''}`; }

  // --- out of the star, and back into it ---------------------------------------------------------
  #out = new WeakSet<Element>();
  #middle(box: DOMRect) { const at = this.getBoundingClientRect(), { u, ox, oy } = this.#stage, seat = this.#seat; return { dx: ox + seat.x * u - this.#local(box.x - at.x + box.width / 2), dy: oy + seat.y * u - this.#local(box.y - at.y + box.height / 2) }; }
  #comes() {
    const fresh = [...this.renderRoot.querySelectorAll<HTMLElement>('.o')].filter(one => !this.#out.has(one));
    for (const [n, one] of fresh.entries()) {
      this.#out.add(one); const pic = one.matches('.pic'), box = one.getBoundingClientRect(), { dx, dy } = this.#middle(box); if (pic) { const at = this.#units(box.x, box.y), { u } = this.#stage; this.star.stream(at.x, at.y, this.#local(box.width) / u, this.#local(box.height) / u); setTimeout(() => void sharpen(one, this.signal), motionReduced() ? 0 : 1100); } if (motionReduced()) continue;
      one.animate([{ opacity: 0, transform: `translate(${dx * .55}px,${dy * .55}px) scale(${pic ? .25 : .7})`, filter: `blur(${pic ? 18 : 8}px) brightness(${pic ? 2.2 : 1.4})` }, { opacity: 1, offset: .6, filter: 'blur(2px) brightness(1.15)' }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: pic ? 1350 : 900, delay: n * Math.min(110, 900 / fresh.length), easing: 'cubic-bezier(.16,.8,.24,1)', fill: 'backwards' });
    }
  }
  /** What goes is a likeness of it, so that the next can come at once. */
  #goes(list: Iterable<HTMLElement>) {
    const gone = this.renderRoot.querySelector('.gone')!; let n = 0; if (motionReduced()) return;
    for (const one of list) {
      const box = one.getBoundingClientRect(), { dx, dy } = this.#middle(box), copy = one.cloneNode(true) as HTMLElement, at = this.getBoundingClientRect(); copy.querySelectorAll('video').forEach(film => film.remove()); one.querySelectorAll('canvas').forEach((from, k) => copy.querySelectorAll('canvas')[k].getContext('2d')!.drawImage(from, 0, 0)); copy.classList.remove('o'); copy.classList.add('at'); Object.assign(copy.style, { left: this.#local(box.x - at.x) + 'px', top: this.#local(box.y - at.y) + 'px', width: this.#local(box.width) + 'px', height: this.#local(box.height) + 'px', margin: '0' }); gone.append(copy);
      copy.animate([{ opacity: getComputedStyle(one).opacity, transform: 'none', filter: 'none' }, { opacity: 0, transform: `translate(${dx * .7}px,${dy * .7}px) scale(.22)`, filter: 'blur(10px) brightness(1.8)' }], { duration: 480, delay: n++ * 28, easing: 'cubic-bezier(.6,0,.85,.35)', fill: 'both' }).finished.then(() => copy.remove(), () => copy.remove());
    }
  }
  async show(draw: Draw | null) {
    const mine = ++this.#turn, old = [...this.renderRoot.querySelectorAll<HTMLElement>('.o')]; if (old.length) { this.#goes(old); this.#draw = null; this.beside(); this.requestUpdate(); await pause(520); if (mine !== this.#turn || this.signal.aborted) return false; this.star.flash(.5); }
    this.#draw = draw; this.requestUpdate(); await this.updateComplete; return mine === this.#turn;
  }
  redraw() { this.requestUpdate(); }
  fresh() { this.renderRoot.querySelectorAll('.room .big, .room > .small').forEach(one => this.#out.delete(one)); }
  away(what: string) { this.#goes(this.renderRoot.querySelectorAll<HTMLElement>('.o' + what)); }
  settled() { return this.updateComplete; }
  focus(what?: string | FocusOptions) { if (typeof what === 'string') this.renderRoot.querySelector<HTMLElement>(what)?.focus({ preventScroll: true }); else super.focus(what); }
  canvases() { return this.renderRoot.querySelectorAll<HTMLCanvasElement>('.mini canvas'); }
  beside(id?: string) {
    const mine = ++this.#side; if (this.#beside && this.#beside.id === id) return; const was = Boolean(this.#beside); if (was) { this.away('[data-aside]'); this.#beside = undefined; this.requestUpdate(); } if (!id) return;
    void Promise.all([hold(id), pause(was ? 190 : 0)]).then(([held]) => { if (mine !== this.#side || this.signal.aborted) return; this.#beside = held; this.requestUpdate(); this.star.look(1500, 450); });
  }
  protected override updated() { this.#comes(); }
  here(way: Way) { return this.#way === way && !this.signal.aborted; }

  // --- where its house goes on --------------------------------------------------------------------
  get #ways() { return this.#came.strangers ? [] : this.#came.paused ? WAYS.filter(way => way === 'today' || way === 'look') : WAYS; }
  #go(way: Way, first = false) { if (way === this.#way || !this.#open) return; if (this.#way === 'look') this.#rooms.look.leave(); this.#thinking?.abort(); this.#way = way; if (!first) this.#quiet(); this.requestUpdate(); void this.#rooms[way].enter(); }
  #step(by: number) { const ways = this.#ways, to = ways[Math.max(0, Math.min(ways.length - 1, ways.indexOf(this.#way || 'today') + by))]; if (to) this.#go(to); }
  #key = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || this.#away || document.querySelector('dialog[open], [data-shadow-modal]') || deepFocus()?.matches('input, textarea, select, [contenteditable]')) return; const focus = deepFocus(); if (focus && focus !== document.body && !this.renderRoot.contains(focus) && focus.id !== 'main') return;
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0; if (by) { event.preventDefault(); this.#step(by); }
  };
  #wheeled = (event: WheelEvent) => { if (this.#away || event.ctrlKey || Math.abs(event.deltaY) < 8 || event.timeStamp - this.#wheel < 700) return; this.#wheel = event.timeStamp; this.#step(event.deltaY > 0 ? 1 : -1); };

  // --- what it says, and what is said to it ------------------------------------------------------------
  say(text: string, ms = 3200) { this.#speak(text, ms); }
  #quiet() { clearTimeout(this.#timer); this.#hello = { ...this.#hello, on: false }; this.#note = undefined; this.requestUpdate(); }
  #speak(text: string, ms: number) {
    clearTimeout(this.#timer); const waits = this.#hello.on ? 260 : 0; this.#hello = { ...this.#hello, on: false }; this.requestUpdate(); if (!text) return;
    this.#timer = window.setTimeout(() => { this.#hello = { text, gold: false, on: true }; this.requestUpdate(); if (ms) this.#timer = window.setTimeout(() => this.#quiet(), ms + [...text].length * 45); }, waits);
  }
  get #talking() { return Boolean(this.#thinking); }
  #thinking?: AbortController;
  talk() { this.focus('.talk'); }
  #typed = (event: KeyboardEvent) => {
    const field = event.target as HTMLInputElement; if (event.key === 'Escape') { field.blur(); return; } if (event.key !== 'Enter' || event.isComposing || !field.value.trim()) return; event.preventDefault(); const text = field.value.trim(); field.value = '';
    const flown = this.renderRoot.querySelector<HTMLElement>('.flown')!; flown.textContent = text; const { u } = this.#stage; if (!motionReduced()) flown.animate([{ opacity: 1, transform: 'translate(-50%,0)' }, { opacity: 0, transform: `translate(-50%,${(this.tall ? -290 : -430) * u}px) scale(.3)`, filter: 'blur(6px)' }], { duration: 900, easing: 'cubic-bezier(.5,0,.3,1)' }); setTimeout(() => this.star.flash(.9), motionReduced() ? 0 : 700); void this.#answer(text);
  };
  async #answer(text: string) {
    const today = forToday(text), way: Way | undefined = this.#came.paused || this.#came.strangers ? undefined : aboutMe(text) ? 'you' : askTaste(text) ? 'me' : askDays(text) ? 'us' : askLooks(text) ? 'look' : undefined; this.#thinking?.abort(); this.#note = undefined;
    if (way) { if (way === this.#way) this.say(koEn('여기 있잖아ㅋㅋ', 'It is right here, haha')); this.#go(way); return; }
    if (today !== undefined) { const done = await be(today); this.say(!done ? koEn('어, 지금은 안 되네. 이따 다시 말해 줘.', 'That does not work just now. Tell me again later.') : today === 'against' ? koEn('오케이ㅋㅋ 오늘은 다 반대한다.', 'Okay, haha. Today I am against everything.') : today === 'with' ? koEn('오케이, 오늘은 무조건 네 편.', 'Okay, today I am on your side.') : koEn('그럼 이제 원래대로.', 'Then I am myself again.')); return; }
    const mine = this.#thinking = new AbortController(), { signal } = mine, over = () => { if (this.#thinking === mine) { this.#thinking = undefined; this.star.lively = false; } }; this.star.lively = true; this.#quiet(); this.star.look(this.#seat.x, this.#seat.y + 200); this.signal.addEventListener('abort', () => mine.abort(), { once: true, signal });
    const slow = setTimeout(() => this.say(koEn('음…', 'Hmm…'), 0), 2500);
    try {
      const { items, near } = await this.#talk.find(text, '', '', signal).catch(error => { if (signal.aborted) throw error; return { items: [], near: [] }; }), reply = await this.#talk.answer(text, 'reminique', {}, { found: items.map(item => item.id), near: near.map(item => item.id) }, '', signal); clearTimeout(slow); if (signal.aborted) return;
      if (reply === 'no-ai') { this.star.dreaming = true; this.say(koEn('말을 지으려면 AI가 있어야 해. 설정에서 연결해 줘.', 'To talk I need an AI. Connect one in Settings.'), 0); this.#connect = true; this.requestUpdate(); return; } if (reply === 'lost') { this.say(koEn('어, 지금은 말이 잘 안 나오네. 다시 말해 줘.', 'I cannot find the words just now. Say it again.')); return; }
      this.star.dreaming = false; this.#connect = false; this.say(reply.lines.join('\n').replace(/[[\]]/g, ''), 0); for (const kept of reply.kept) { this.#note = kept; (this.#came.told ||= []).unshift({ n: kept.n, short: kept.short }); this.star.flash(1, 30); } if (reply.hush) void starFriend.be(reply.hush !== 'lively').catch(() => {}); this.requestUpdate();
      const [first] = reply.show, held = await hold(first?.id); if (held && !signal.aborted) { if (this.#way === 'look') this.#rooms.look.leave(); const before = this.#way; this.#way = undefined; void this.show(() => html`${picture(this, held, false, linkOf(first.work))}${acts([{ label: first.work ? koEn('이 작업 열기', 'Open this work') : koEn('작품 보기', 'See this one'), go: true, run: () => { location.hash = linkOf(first.work) || '#assets/images?asset=' + encodeURIComponent(first.id); } }, { label: koEn('잘 봤어', 'Seen it'), run: () => this.#go(before || 'today') }], this.place([1010, 890], [150, 1380]))}`); }
    } catch { clearTimeout(slow); if (!signal.aborted) this.say(koEn('어, 지금은 말이 잘 안 나오네. 다시 말해 줘.', 'I cannot find the words just now. Say it again.')); } finally { clearTimeout(slow); over(); }
  }
  #connect = false;
  async #forget() { const note = this.#note; if (!note) return; const done = await mind(note.n, 'forget'); this.#note = undefined; if (done) this.#came.told = this.#came.told?.filter(({ n }) => n !== note.n); this.say(done ? koEn('응, 잊었어.', 'Okay, forgotten.') : koEn('어, 방금 건 못 지웠어. 이따 다시 말해 줘.', 'I could not let go of that. Tell me again later.')); }

  protected override render() {
    const { text, on } = this.#hello, seat = this.#seat, hit = this.tall ? 360 : 520, ways = this.#ways;
    return html`<div class="wash" style="--sx:${this.#stage.ox + seat.x * this.#stage.u}px;--sy:${this.#stage.oy + seat.y * this.#stage.u}px"></div><canvas class="star" aria-hidden="true" ?data-away=${this.#away || !this.#here}></canvas>
      <div class="gone" inert aria-hidden="true"></div>${keyed(this.#turn, html`<div class="room">${this.#beside ? picture(this, this.#beside, true) : nothing}${this.#draw?.() ?? nothing}</div>`)}<canvas class="air" aria-hidden="true"></canvas>
      <button type="button" class="hit" ?hidden=${!this.#open} style=${this.place([seat.x - hit / 2, seat.y - hit / 2, hit, hit], [seat.x - hit / 2, seat.y - hit / 2, hit, hit])} aria-label=${koEn('레미', 'Remi')} @click=${() => { this.star.flash(.7); this.say(koEn('응?', 'Yes?')); this.talk(); }}></button>
      <div class="below" ?data-away=${this.#away} style=${this.place([0, 650, 960, 302], [0, 340, 1080, 240])}><p class="hello" role="status" ?data-on=${on}>${text}</p>${this.#note ? html`<p class="kept">${koEn('기억해 둘게 · ', 'I will remember · ')}${this.#note.short}<button type="button" @click=${() => void this.#forget()}>${koEn('잊어 줘', 'Forget it')}</button></p>` : this.#connect ? html`<p class="kept"><a href="#settings/ai-connections">${koEn('AI 연결하기', 'Connect an AI')}</a></p>` : nothing}</div>
      <div class="flown" aria-hidden="true" style=${this.place([480, 992], [540, 612])}></div>
      <input class="talk" ?hidden=${!this.#open} ?data-away=${this.#away} style=${this.place([230, 984, 500], [290, 604, 500])} aria-label=${koEn('레미에게 말하기', 'Talk to Remi')} placeholder=${koEn('레미에게 한마디…', 'Say something to Remi…')} maxlength="2000" autocomplete="off" @keydown=${this.#typed} @focus=${() => this.#talk.wake()}>
      <nav class="ways" ?hidden=${!this.#open || !ways.length} style=${this.place([1010, 996], [150, 1480])} aria-label=${koEn('레미의 집', 'Remi’s home')}>${ways.map(way => html`<button type="button" aria-current=${way === this.#way ? 'page' : nothing} @click=${() => this.#go(way)}>${nameOf(way)}</button>`)}</nav>`;
  }
}
customElements.define('awiw-star-home', StarHome);
