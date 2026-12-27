// "넌 뭘 좋아해?": the star's own taste. It says what it has a weakness for; a picture held up to it with the hand (or pressed) gets a word
// of its own, the person says theirs, and the picture goes to where it belongs: theirs, both, or the star's. The second part is the game of
// a day on which it takes the other side of everything.
import { koEn } from '../../../shared/i18n.js';
import { mediaFile, thumbnail } from '../../data/reminique.js';
import { be, find, share, tastes } from '../../data/star-voice.ts';
import type { Taste, Tasted, Way } from '../../data/star-voice.ts';
import { wait } from './voice.ts';
import type { Shown, StarVoice } from './voice.ts';

/** Where the pictures wait, where one is held up and where the star is, on a page of 1920 by 1080. */
const PLACES: [number, number][] = [[290, 160], [505, 140], [715, 170], [205, 385], [400, 365], [595, 390], [785, 400], [300, 605], [510, 590], [705, 620]];
const HELD = [1030, 330], STAR = { x: 1400, y: 325, r: .62 }, SIZE = 180, REACH = 430;
/** The middle of each side and how wide its pictures may spread. */
const SIDES = { you: [430, 470], both: [1000, 330], me: [1610, 470] } as const;
type Side = keyof typeof SIDES;

/** They ask what it likes itself. */
export const askTaste = (text: string) => /(?:^|\s)(?:너는?|너도|넌|네가|니가|레미는?|레미니크는?)\s*(?:요즘\s*)?(?:뭘|뭐|무엇을|무얼|어떤\s*(?:걸|거|그림|작품|표현|스타일))[가을를이]?\s*(?:제일\s*|가장\s*)?(?:좋아|마음에\s*들)|(?:^|\s)(?:네|니|너의|레미(?:니크)?의?)\s*취향(?:은|이|\s*(?:뭐|알려|말해|보여|어때|[?？]|$))|what (?:do|are) you (?:like|into)\b|(?:what(?:'s| is)|tell me|show (?:me )?) ?your (?:own )?taste/i.test(text);
/** What they ask it to be like for today, in words; '' is itself again. */
export function forToday(text: string): Way | '' | undefined {
  if (/반대(?:는|는?\s*이제)?\s*그만|(?:이제|다시)\s*(?:원래대로|평소대로|네\s*맘대로)|back to normal|be yourself again/i.test(text)) return '';
  if (/(?:무조건|오늘은?|하루).{0,14}반대(?:만|로|\s*해)|반대만\s*(?:해|골라)|disagree with (?:me|everything)|take the other side/i.test(text)) return 'against';
  if (/(?:무조건|오늘은?|하루).{0,14}(?:오케이|찬성|내\s*편|좋다고|맞다고)(?:만|\s*해|\s*들어)|agree with (?:me on )?everything|be on my side today/i.test(text)) return 'with';
  return undefined;
}

export class StarTaste {
  #taste!: Taste; #shown = new Map<string, Shown>(); #home = new Map<string, readonly [number, number]>(); #sides: Record<Side, string[]> = { you: [], both: [], me: [] };
  /** The picture that is held up to it. */
  #up = ''; #hand = false;
  readonly voice: StarVoice; readonly again: () => AbortSignal; readonly close: () => void;
  constructor(voice: StarVoice, again: () => AbortSignal, close: () => void) { this.voice = voice; this.again = again; this.close = close; }

  // --- asked what it likes ------------------------------------------------------------
  #x(x: number) { const { voice } = this, u = voice.unit; return x * u + (voice.offsetWidth - 1920 * u) / 2; }
  #sit(ms = 420) { const { voice } = this, u = voice.unit; voice.sit({ x: this.#x(STAR.x), y: STAR.y * u, r: STAR.r, w: Math.max(620 * u, 330) }, ms); }
  async begin(signal: AbortSignal) {
    const { voice } = this; voice.night = 'taste'; voice.mood('calm'); voice.tabIndex = -1; voice.focus({ preventScroll: true }); this.#sit(900);
    const taste = await this.#ask(signal, koEn('나? 음… 잠깐만, 생각 좀 해 볼게.', 'Me? Hm, let me think for a moment.')); if (!taste) return;
    this.#taste = taste; const own = (side: Side) => taste.shared[side].filter(id => !waiting.includes(id)), waiting = this.#ten();
    for (const [at, id] of waiting.entries()) { this.#home.set(id, PLACES[at]); void this.#bring(id, signal); }
    for (const side of Object.keys(SIDES) as Side[]) { this.#sides[side] = own(side); for (const id of own(side)) void this.#bring(id, signal, 'on'); } this.#settle();
    if (!await voice.pour([...taste.likes.map(row => row.text), ...waiting.length ? [koEn('?그림 하나 끌어서 나한테 보여 줘 봐.', '?Take one of these and show it to me.')] : []], signal, 2300)) return;
    const look = (line: number) => { const mine = taste.likes[line]?.pictures; if (!mine || this.#hand) return; voice.look(line); for (const [id, shown] of this.#shown) if (!this.#placed(id)) voice.turn(shown, mine.includes(id) ? 'near' : 'off'); };
    voice.keys = { look, press: look, leave: () => { voice.look(-1); this.#rest(); } }; this.#bye();
  }
  /** What it likes, or a line on why it cannot say, after which it goes. */
  async #ask(signal: AbortSignal, thinking: string) {
    const { voice } = this, asked = tastes(); await wait(1100, signal); let taste = await Promise.race([asked, wait(300, signal)]); if (signal.aborted) return;
    if (!taste) { voice.mood('seeking'); if (!await voice.say([thinking], signal)) return; this.#bye(koEn('나중에 들을래', 'Tell me later')); taste = await asked; if (signal.aborted) return; voice.mood('calm'); }
    if (typeof taste !== 'string') return taste;
    voice.mood('still'); const line = { little: koEn('아직 본 그림이 적어서 잘 모르겠어. 조금 더 만들면 말해 줄게.', 'I have seen too few pictures to know. Make a few more and I will tell you.'), paused: koEn('지난 그림은 보지 말라고 해 둬서, 고를 게 없어.', 'I was told not to look at earlier pictures, so I have nothing to choose from.'), lost: koEn('어, 지금은 말이 잘 안 나오네. 이따 다시 물어봐 줘.', 'I cannot find the words just now. Ask me again later.') }[taste];
    if (await voice.say([line], signal)) { await wait(2600, signal); if (!signal.aborted) this.close(); } return undefined;
  }
  /** Ten it was not asked of yet, those that show what it likes first. */
  #ten() {
    const { likes, pictures, shared } = this.#taste, known = new Set(Object.values(shared).flat()), left = pictures.map(row => row.id).filter(id => !known.has(id)), shows = likes.flatMap(row => row.pictures.slice(0, 2)).filter(id => left.includes(id));
    return [...new Set([...shows, ...left])].slice(0, PLACES.length).sort((a, b) => left.indexOf(a) - left.indexOf(b));
  }
  async #bring(id: string, signal: AbortSignal, state: 'far' | 'on' = 'far') {
    const { voice } = this, u = voice.unit, shown = await voice.bring(thumbnail(id), { x: this.#x(960), y: 540 * u, w: SIZE * u, h: SIZE * u }, signal, state); if (!shown || signal.aborted) return;
    this.#shown.set(id, shown); const row = this.#taste.pictures.find(one => one.id === id);
    if (row) shown.take = { label: koEn('레미에게 보여 주기', 'Show it to Remi'), run: event => event ? this.#grab(row, shown, event) : void this.#hold(row, shown) };
    this.#stand(id);
  }
  #stand(id: string) { const shown = this.#shown.get(id), home = this.#home.get(id), u = this.voice.unit; if (shown && home) this.voice.put(shown, this.#x(home[0]), home[1] * u, this.#placed(id) ? .8 : 1); }
  #placed(id: string) { return Object.values(this.#sides).some(row => row.includes(id)); }
  #bye(label = koEn('응, 잘 들었어', 'Thanks, that is all')) { this.voice.reply([], { label, plain: true, run: this.close }); }
  /** Everything stands where it belongs. */
  #rest() { for (const [id, shown] of this.#shown) if (id !== this.#up) this.voice.turn(shown, this.#placed(id) ? 'on' : this.#past.has(id) ? 'off' : 'far'); }
  readonly #past = new Set<string>();
  /** The one that is held up goes back. */
  free() { if (!this.#up) return false; const id = this.#up; this.#up = ''; this.again(); this.voice.quietly(); this.voice.mood('calm'); this.#stand(id); this.#rest(); this.#sit(); this.#bye(); return true; }

  /** Taken with the hand it follows, and the star leans to it; let go near the star, or only pressed, it is held up. */
  #grab(row: Tasted, shown: Shown, event: PointerEvent) {
    if (this.#hand || this.#up === row.id) return; const { voice } = this, u = voice.unit, image = event.currentTarget as HTMLElement, life = new AbortController(), { signal } = life, home = this.#x(STAR.x);
    const here = ({ clientX, clientY }: PointerEvent) => voice.onLayer(new DOMRect(clientX, clientY, 1, 1)), from = here(event); let moved = false, at = { x: shown.spot!.x, y: shown.spot!.y };
    this.free(); this.again(); voice.quietly(); this.#hand = true; this.#rest(); voice.mood('seeking'); image.setPointerCapture(event.pointerId);
    image.addEventListener('pointermove', event => {
      at = here(event); if (!moved && Math.hypot(at.x - from.x, at.y - from.y) < 8) return; moved = true; const far = Math.hypot(at.x - home, at.y - STAR.y * u) / u, near = 1 - Math.min(1, far / 900);
      voice.turn(shown, 'near'); voice.put(shown, at.x, at.y, 1.15 + .55 * near, true); voice.go({ x: home - near * 60 * u, y: STAR.y * u, r: STAR.r + .08 * near }, 260); if (near > .25 && Math.random() < near * .5) voice.spark(voice.body, { ...at, w: 120 * u, h: 120 * u }, 1, 700);
    }, { signal });
    const end = (taken: boolean) => {
      life.abort(); this.#hand = false; shown.held = false;
      if (taken && (!moved || Math.hypot(at.x - home, at.y - STAR.y * u) < REACH * u)) return void this.#hold(row, shown);
      voice.mood('calm'); this.#stand(row.id); this.#rest(); this.#sit(); this.#bye();
    };
    image.addEventListener('pointerup', event => { at = here(event); end(true); }, { signal }); image.addEventListener('pointercancel', () => end(false), { signal });
  }
  async #hold(row: Tasted, shown: Shown) {
    if (this.#up === row.id) return; this.free(); const { voice } = this, signal = this.again(), u = voice.unit, spot = row.spot && find(row.id, row.spot, signal);
    voice.quietly(); this.#up = row.id; this.#rest(); voice.turn(shown, 'near'); voice.put(shown, this.#x(HELD[0]), HELD[1] * u, 1.75); void voice.sharpen(shown, mediaFile(row.id)); this.#sit(300); voice.mood('looking'); await wait(700, signal); if (signal.aborted) return;
    voice.mood(row.like ? 'glad' : 'still'); voice.spark(voice.body, { ...shown.at(.5, .5), w: 260 * u, h: 260 * u }, row.like ? 80 : 24, 800);
    if (!await voice.say([row.first, row.then], signal)) return; if (spot) void spot.then(at => { if (at && !signal.aborted && this.#up === row.id && voice.lines.length) voice.link(shown.at(at.x, at.y)); });
    voice.reply([{ label: koEn('나도 좋아', 'I like it too'), run: () => void this.#answer(row, true) }, { label: koEn('난 별로', 'Not for me'), run: () => void this.#answer(row, false) }].map((one, at) => at || row.like ? one : { ...one, label: koEn('난 좋은데?', 'I do like it') }), null);
  }
  async #answer(row: Tasted, yours: boolean) {
    const { voice } = this, signal = this.again(), { id, like } = row, saved = share(id, yours), side: Side | undefined = like && yours ? 'both' : like ? 'me' : yours ? 'you' : undefined;
    for (const list of Object.values(this.#sides)) { const at = list.indexOf(id); if (at >= 0) list.splice(at, 1); }
    if (side) this.#sides[side].unshift(id); else this.#past.add(id); voice.reply([], null); this.#up = ''; this.#settle(); this.#stand(id); this.#rest(); voice.mood(like === yours ? 'warm' : 'calm'); if (side === 'both') voice.gladly(-1);
    const line = side === 'both' ? koEn('이건 둘 다 좋아하네ㅋㅋ', 'We both like this one, haha.') : side === 'me' ? koEn('괜찮아. 이건 나만 좋아할게ㅋㅋ', 'Fine. I will like this one alone, haha.') : side === 'you' ? koEn('알았어. 이건 네 거.', 'Okay. This one is yours.') : koEn('그럼 이건 그냥 넘기자ㅋㅋ', 'Then let us just pass on it, haha.');
    const kept = await saved; if (signal.aborted) return; const { meet, part } = kept || {};
    if (!await voice.say([kept ? line : koEn('어, 방금 건 못 적었어.', 'I could not write that down.'), ...meet ? [koEn(`[${meet}], 여기선 둘이 잘 맞네.`, `With [${meet}] we always agree.`)] : part ? [koEn(`[${part}], 여기선 꼭 갈리네ㅋㅋ`, `With [${part}] we never agree, haha.`)] : []], signal)) return;
    this.#sit(); voice.mood('calm'); this.#bye();
  }
  /** The pictures of each side stand in a row over its name. */
  #settle() {
    const { voice } = this;
    for (const side of Object.keys(SIDES) as Side[]) { const [middle, wide] = SIDES[side], list = this.#sides[side] = this.#sides[side].slice(0, 7), gap = Math.min(168, wide / Math.max(1, list.length - 1)); list.forEach((id, at) => { this.#home.set(id, [middle + (at - (list.length - 1) / 2) * gap, 862]); this.#stand(id); }); }
    voice.sides = Object.values(this.#sides).some(list => list.length) ? (Object.keys(SIDES) as Side[]).map(side => ({ name: { you: koEn('너', 'You'), both: koEn('둘 다', 'Both'), me: koEn('레미', 'Remi') }[side], count: this.#sides[side].length, x: this.#x(SIDES[side][0]) })) : null;
  }

  // --- a day of the other side --------------------------------------------------------------
  async day(way: Way | '', signal: AbortSignal) {
    const { voice } = this, u = voice.unit; voice.night = 'game'; voice.tabIndex = -1; voice.focus({ preventScroll: true }); voice.sit({ x: voice.offsetWidth / 2, y: 245 * u, r: .46, w: Math.max(760 * u, 330) }, 800);
    const kept = be(way); await wait(900, signal); if (!await kept) { if (await voice.say([koEn('어, 지금은 안 되겠어. 이따 다시 말해 줘.', 'I cannot do that just now. Tell me again later.')], signal)) { await wait(1800, signal); if (!signal.aborted) this.close(); } return; }
    if (way !== 'against') return void this.#last(way ? koEn('알았어ㅋㅋ 오늘은 다 네 말이 맞아.', 'Okay, haha. Today you are right about everything.') : koEn('그래, 다시 내 맘대로 할게ㅋㅋ', 'Good, I will be myself again.'), signal);
    voice.way = true; voice.mood('against'); if (!await voice.say([koEn('좋아ㅋㅋ 후회하지 마.', 'Fine, haha. Do not regret it.')], signal)) return; await wait(500, signal);
    const taste = await tastes(); if (signal.aborted) return; if (typeof taste === 'string') return void this.close();
    const likes = taste.pictures.filter(row => row.like), not = taste.pictures.filter(row => !row.like), pairs = likes.slice(0, not.length).map((row, at) => at % 2 ? [not[at], row] : [row, not[at]]); if (!pairs.length) return void this.close(); await this.#duel(pairs, 0, signal);
  }
  async #last(line: string, signal: AbortSignal) { const { voice } = this; voice.mood('warm'); if (!await voice.say([line], signal)) return; await wait(1700, signal); if (!signal.aborted) this.close(); }
  async #duel(pairs: Tasted[][], at: number, signal = this.again()) {
    const { voice } = this, u = voice.unit, pair = pairs[at % pairs.length], names = [koEn('왼쪽', 'left'), koEn('오른쪽', 'right')]; voice.quietly(); voice.clear(); await wait(420, signal); if (signal.aborted) return;
    const shown = await Promise.all(pair.map(({ id }, side) => voice.bring(thumbnail(id), { x: this.#x(side ? 1040 : 540), y: 560 * u, w: 340 * u, h: 340 * u }, signal))); if (signal.aborted) return; const [a, b] = shown; if (!a || !b) return void this.close();
    pair.forEach(({ id }, side) => void voice.sharpen(shown[side]!, mediaFile(id)));
    const pick = async (mine: number) => {
      const signal = this.again(), other = 1 - mine, hers = pair[other], agree = pair[mine].like && !hers.like; for (const one of shown) one!.take = undefined; voice.turn(shown[mine]!, 'near'); await wait(400, signal); if (signal.aborted) return; voice.quietly();
      const lines = agree && at % 3 === 2 ? [koEn('…사실 나도 그쪽인데.', '... I am with you, really.'), koEn(`오늘은 반대니까 [${names[other]}]ㅋㅋ`, `But today it has to be the [${names[other]}] one.`)] : [hers.side, koEn(`난 [${names[other]}].`, `So the [${names[other]}] one for me.`)];
      if (!await voice.say(lines, signal, () => { voice.turn(shown[mine]!, 'on'); voice.turn(shown[other]!, 'near'); voice.link(shown[other]!.at(.5, .06)); })) return; await wait(1500, signal); if (signal.aborted) return;
      if (at % 3 < 2 && at + 1 < pairs.length) return void this.#duel(pairs, at + 1);
      voice.reply([{ label: koEn('이제 원래대로', 'Be yourself again'), run: () => void this.#over() }, { label: koEn('한 번 더', 'Once more'), run: () => void this.#duel(pairs, at + 1) }], { label: koEn('오늘은 계속 그렇게 해', 'Stay like this today'), plain: true, run: this.close });
    };
    [a, b].forEach((one, side) => { one.take = { label: names[side], run: () => void pick(side) }; });
    await voice.say([at % 3 ? koEn('그럼 이건?', 'And these?') : koEn('어느 쪽이 좋아?', 'Which one do you like?')], signal);
  }
  async #over() { const { voice } = this, signal = this.again(); voice.quietly(); voice.clear(); voice.way = false; await be(''); if (!signal.aborted) await this.#last(koEn('휴ㅋㅋ 반대도 은근 힘들다.', 'Phew, haha. Disagreeing is hard work.'), signal); }
}
