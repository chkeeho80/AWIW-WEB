// How it looks: the looks it has had and those it would like to have stand small; pressed, the large star itself turns into one. It is kept only when they say so.
import { html } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { ownLook } from '../../data/star-voice.ts';
import type { Look, Looks as Told } from '../../data/star-voice.ts';
import { starBody, wear } from '../../parts/star/body.ts';
import { newLook } from '../../parts/star/looks.ts';
import { acts, dated, large } from './nest.ts';
import type { Act, Nest } from './nest.ts';

type One = { id: number; look: Look | null; at?: number; line?: string; kind: 'first' | 'worn' | 'tried' | 'offer'; say?: string[] };
const MOST = 8, STILL = Array<number>(7).fill(0), same = (a: Look | null, b: Look | null) => JSON.stringify({ ...a, dim: undefined }) === JSON.stringify({ ...b, dim: undefined });
/** Its line over at most two rows, broken where it breathes. */
function rows(text: string) { const words = text.replace(/[[\]]/g, '').split(' '), half = Math.ceil(text.length / 2); if (text.length < 15 || words.length < 2) return [words.join(' ')]; let at = 1, sum = words[0].length; while (at < words.length - 1 && sum + words[at].length + 1 <= half) sum += words[at++].length + 1; return [words.slice(0, at).join(' '), words.slice(at).join(' ')]; }

export class Looks {
  readonly #nest: Nest; #told?: Told; #all: One[] = []; #line: string[] = []; #acts: Act[] = []; #thinking = false; #timer = 0; #trying = false;
  constructor(nest: Nest) { this.#nest = nest; }
  async enter() {
    const nest = this.#nest; nest.say(koEn('이게 처음부터 지금까지의 나야.', 'This is me, from the first day until now.')); const empty = nest.show(null); await this.#read(); await empty; if (!nest.here('look')) return;
    this.#rest(); await nest.show(this.#draw); this.#move();
  }
  /** What was only tried goes back. */
  leave() { clearInterval(this.#timer); if (this.#trying) { this.#trying = false; this.#nest.star.become(this.#told?.now?.look || null, 1900); } }
  async #read(told?: Told) {
    this.#told = told ||= await ownLook({ act: 'state' }) || this.#told; if (!told) { this.#all = [{ id: 0, look: null, kind: 'first' }]; return; }
    const worn = new Map<number, One>(); for (const { id, look, at, line } of told.past) if (id) worn.set(id, { id, look, at, line, kind: 'worn' });
    const tried = (told.tried || []).map(one => ({ ...one, kind: 'tried' as const })).reverse(), offer: One[] = told.offer ? [{ id: told.offer.id, look: told.offer.look, kind: 'offer', say: told.offer.say }] : [];
    this.#all = [{ id: 0, look: null, kind: 'first' } as One, ...[...worn.values(), ...tried, ...offer].slice(1 - MOST)];
  }
  get #now() { return this.#told?.now?.id || 0; }
  #say(line: string[], list: Act[]) { this.#line = line; this.#acts = list; this.#nest.redraw(); }
  #think: Act = { label: koEn('다르게 생겨 보고 싶어?', 'Would you like to look different?'), go: true, run: () => void this.#thinkUp() };
  #rest() {
    this.#trying = false; if (this.#thinking) return this.#say([koEn('거울 보면서 생각하는 중이야.', 'I am thinking in front of the mirror.')], []);
    const first = this.#all[0], offer = this.#all.find(one => one.kind === 'offer'), show: Act[] = offer ? [{ label: koEn('떠올린 모습 볼래', 'Show me what you thought of'), go: true, run: () => this.#try(offer) }] : [];
    if (this.#now) this.#say([koEn('지금은 이 모습이야.', 'This is how I look now.')], [...show.length ? show : [{ ...this.#think, label: koEn('또 다르게 생겨 보고 싶어?', 'Would you like another look?') }], { label: koEn('처음 모습도 보고 싶어', 'Show me the first one too'), run: () => this.#try(first) }]);
    else this.#say([koEn('난 아직 처음 모습 그대로야.', 'I still look as I did at first.')], show.length ? show : [this.#think]);
  }
  #try(one: One) {
    const nest = this.#nest, { star } = nest; if (this.#thinking) return; if (one.id === this.#now) { star.become(one.look, 1900); return this.#rest(); } this.#trying = true; star.become(one.look); nest.say(one.id ? koEn('…어때? 좀 낯설지.', '…Well? A little strange, is it not?') : koEn('이게 처음 만났을 때의 나.', 'This is me when we first met.'));
    const back: Act = { label: one.kind === 'first' || one.kind === 'worn' ? koEn('지금 모습이 좋아', 'I like you as you are now') : koEn('전이 나았어', 'You looked better before'), run: () => void this.#pass(one) }, keep: Act = { label: one.kind === 'first' || one.kind === 'worn' ? koEn('이때로 돌아가자', 'Go back to this one') : koEn('잘 어울려', 'It suits you'), go: true, run: () => void this.#keep(one) };
    this.#say(one.say ? one.say.slice(0, 2).map(line => line.replace(/[[\]]/g, '')) : rows(one.line || koEn('이땐 둥글둥글했지ㅋㅋ', 'I was all round back then, haha')), [keep, back]);
  }
  async #keep(one: One) {
    const nest = this.#nest, told = await ownLook({ act: 'wear', id: one.id, ...(one.kind === 'offer' || one.kind === 'tried' ? { dim: false } : {}) }); if (!told) { nest.say(koEn('어, 지금은 안 갈아입어지네. 이따 다시 해 볼게.', 'I cannot change just now. I will try again later.')); return; }
    wear(told.now?.look || null); this.#trying = false; await this.#read(told); nest.star.flash(1, 80); nest.say(one.id ? koEn('다행이다. 그럼 이러고 다닐게.', 'I am glad. Then I will go about like this.') : koEn('오랜만이다, 이 모습.', 'It has been a while, this look.')); if (nest.here('look')) this.#rest();
  }
  async #pass(one: One) {
    const nest = this.#nest; nest.star.become(this.#told?.now?.look || null, 1900); nest.say(one.kind === 'first' || one.kind === 'worn' ? koEn('나도ㅋㅋ', 'Me too, haha') : koEn('ㅋㅋ 그치? 나도 좀 어색했어.', 'Haha, right? It felt odd to me too.')); if (one.kind === 'offer') await this.#read(await ownLook({ act: 'pass', id: one.id })); if (nest.here('look')) this.#rest();
  }
  async #thinkUp() {
    const nest = this.#nest; if (this.#thinking) return; this.#thinking = true; nest.star.lively = true; nest.say(koEn('음… 거울 보면서 생각 좀 해 볼게. 한두 분만.', 'Hmm… let me think in front of the mirror. A minute or two.'), 0); this.#rest(); const told = await newLook(true); this.#thinking = false; nest.star.lively = false; if (nest.signal.aborted) return; await this.#read(told); if (!nest.here('look')) return;
    const offer = this.#all.find(one => one.kind === 'offer'); nest.redraw(); if (offer) { this.#try(offer); return; }
    nest.say(told?.failed === 'no-ai' ? koEn('모습을 그리려면 연결된 AI가 있어야 해.', 'To draw a new look I need a connected AI.') : told?.failed === 'little' ? koEn('아직 내가 뭘 좋아하는지 잘 모르겠어. 더 보여 줘.', 'I do not know what I like yet. Show me more.') : koEn('마음에 드는 게 안 떠올랐어. 다음에 다시 해 볼게.', 'Nothing came that I liked. I will try again another time.')); this.#rest();
  }
  /** The small ones move as well, more slowly drawn than the large one. */
  #move() {
    clearInterval(this.#timer); let time = 0; const draws = new Map<HTMLCanvasElement, { look: Look | null; draw: ReturnType<typeof starBody> }>();
    this.#timer = window.setInterval(() => { if (!this.#nest.here('look') || this.#nest.signal.aborted) return clearInterval(this.#timer); if (document.hidden) return; time += .05; for (const canvas of this.#nest.canvases()) { const look = this.#all[Number(canvas.dataset.at)]?.look ?? null; let one = draws.get(canvas); if (!one || !same(one.look, look)) { const pen = canvas.getContext('2d')!; pen.setTransform(1.5, 0, 0, 1.5, 270, 165); draws.set(canvas, one = { look, draw: starBody(pen, () => ({ from: look, to: look, at: 1 })) }); } one.draw(time, 0, 0, 0, 1, 0, STILL, 0); } }, 50);
  }
  #note({ id, kind, at }: One) { return id === this.#now ? kind === 'worn' && at ? koEn(`${dated(at)}부터`, `Since ${dated(at)}`) : koEn('지금 모습', 'As I am now') : kind === 'first' ? koEn('처음 만났을 때', 'When we first met') : kind === 'worn' ? koEn('입어 봤던 모습', 'Worn before') : kind === 'offer' ? koEn('새로 지어 본 모습', 'Newly thought up') : dated(at!) + koEn(' · 안 입어 봄', ' · never worn'); }
  #draw = () => {
    const nest = this.#nest, few = this.#all.length <= 3, step = few ? 285 : 215, across = few ? 3 : 4, two = this.#line.length > 1;
    return html`${large(this.#line, nest.place([1010, 200, 880], [150, 690, 860]))}${acts(this.#acts, nest.place([1010, two ? 390 : 315], [150, two ? 870 : 800]))}
      ${this.#all.map((one, at) => html`<button type="button" class="o at mini" ?data-less=${!few} aria-pressed=${one.id === this.#now} style=${nest.place([980 + at % across * step, (few ? 545 : 490) + Math.floor(at / across) * 225], [130 + at % across * step, 960 + Math.floor(at / across) * 225])} @click=${() => this.#try(one)}><canvas data-at=${at} width="540" height="330" aria-hidden="true"></canvas><b>${one.id ? one.kind === 'worn' ? one.id === this.#now ? koEn('지금의 나', 'Me now') : koEn('그때의 나', 'Me back then') : one.kind === 'offer' ? koEn('방금 떠올린 것', 'Just thought of') : koEn('해 보고 싶던 나', 'Me as I wished') : koEn('처음의 나', 'Me at first')}</b><span class="small">${this.#note(one)}</span></button>`)}`;
  };
}
