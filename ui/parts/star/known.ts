// "레미가 아는 너": what the star knows of the person, told by itself on the night. The words in blue are what it means; pointed at, the
// pictures it has that from come near, and pressed, the person says yes or no to it. Each time of the year is told on its own.
import { koEn } from '../../../shared/i18n.js';
import { mediaFile, thumbnail } from '../../data/reminique.js';
import { knows, learn } from '../../data/star-voice.ts';
import type { KnownLine, Season } from '../../data/star-voice.ts';
import { wait } from './voice.ts';
import type { Shown, StarVoice } from './voice.ts';

/** Where pictures it thinks of stand: beside the words, on a page of 1920 by 1080. */
const PLACES = [[120, 150, 330], [1480, 140, 310], [190, 590, 250], [1500, 560, 300]];
const MOODS = { now: 'sure', spring: 'warm', summer: 'glad', autumn: 'warm', winter: 'calm' } as const;
const named = ({ season, last }: Season) => {
  const [ko, en] = { now: ['지금', 'Now'], spring: ['봄', 'Spring'], summer: ['여름', 'Summer'], autumn: ['가을', 'Autumn'], winter: ['겨울', 'Winter'] }[season];
  return last ? koEn('지난' + ko, 'Last ' + en.toLowerCase()) : koEn(ko, en);
};
/** They ask what it knows of them. */
export const aboutMe = (text: string) => /(?:^|\s)(?:나|날|저)(?:에 ?대해서?|를|)\s*(?:뭘|뭐|무엇을|무얼|얼마나|어떻게|잘)\s*(?:알|기억)|(?:내가|나는|난|나)\s*(?:뭘|뭐를?|무엇을|어떤\s*(?:걸|거|그림))\s*(?:제일\s*|가장\s*)?좋아(?:해|하는|할까|하지)|what do you know (?:about|of) me|how well do you know me|what (?:am i|do i) like\b/i.test(text);

export class StarKnown {
  /** The oldest first, as they stand on the path. */
  #seasons: Season[] = []; #at = 0; #held = -1; #sure = new Set<number>(); #moving = false; #turned = 0;
  #shown = new Map<string, Shown>();
  readonly voice: StarVoice; readonly again: () => AbortSignal; readonly close: () => void;
  constructor(voice: StarVoice, again: () => AbortSignal, close: () => void) {
    this.voice = voice; this.again = again; this.close = close;
    voice.addEventListener('wheel', event => { if (this.#moving || event.timeStamp - this.#turned < 500 || !this.voice.times) return; this.#turned = event.timeStamp; const to = this.#at + (event.deltaY > 0 ? 1 : -1); if (this.#seasons[to]) void this.#tell(to); }, { passive: true });
    // A pressed word stays until it is answered, pressed again, or somewhere else is pressed.
    voice.addEventListener('pointerdown', event => { if (!(event.composedPath()[0] as Element).closest?.('.key, .low button')) this.free(); });
  }
  get #lines() { return this.#seasons[this.#at]?.lines || []; }
  async begin(signal: AbortSignal) {
    const { voice } = this, u = voice.unit; voice.night = 'known'; voice.mood('calm'); voice.tabIndex = -1; voice.focus({ preventScroll: true });
    voice.sit({ x: voice.offsetWidth / 2, y: voice.offsetHeight * .198, r: .56, w: Math.max(920 * u, 330) }, 900);
    const asked = knows(); await wait(1200, signal); if (signal.aborted) return;
    // (The first time it has to think back over all of it.)
    let known = await Promise.race([asked, wait(300, signal)]); if (signal.aborted) return;
    if (!known) { voice.mood('seeking'); if (!await voice.say([koEn('잠깐만, 네 그림들 하나씩 떠올려 볼게.', 'One moment, let me think back over your pictures.')], signal)) return; this.#bye(koEn('나중에 들을래', 'Tell me later')); known = await asked; if (signal.aborted) return; }
    if (typeof known === 'string') return void this.#short(signal, { little: koEn('아직은 잘 모르겠어. 그림이 조금 더 쌓이면 말해 줄게.', 'I do not know you well yet. Once you have made a few more I will tell you.'), paused: koEn('지난 그림은 보지 말라고 해 둬서, 아는 게 없어.', 'I was told not to look at earlier pictures, so I know nothing.'), lost: koEn('어, 지금은 말이 잘 안 나오네. 이따 다시 물어봐 줘.', 'I cannot find the words just now. Ask me again later.') }[known]);
    this.#seasons = known.reverse(); await this.#tell(this.#seasons.length - 1, signal);
  }
  /** Lets go of a word that is held. */
  free() { if (this.#held < 0) return false; this.#held = -1; this.#unlook(); return true; }
  #bye(label = koEn('응, 잘 들었어', 'Thanks, that is all')) { this.voice.reply([], { label, plain: true, run: this.close }); }
  async #short(signal: AbortSignal, line: string) { this.voice.mood('still'); if (!await this.voice.say([line], signal)) return; await wait(2600, signal); if (!signal.aborted) this.close(); }

  async #tell(at: number, signal = this.again()) {
    const { voice } = this, season = this.#seasons[at]; this.#at = at; this.#held = -1; this.#moving = true;
    if (this.#seasons.length > 1) voice.times = { names: this.#seasons.map(named), on: at, go: to => { if (to !== this.#at || !voice.keys) void this.#tell(to); } };
    voice.quietly(); voice.clear(); voice.mood(MOODS[season.season]); this.#shown.clear(); await wait(380, signal); if (signal.aborted) { this.#moving = false; return; }
    const u = voice.unit, side = (voice.offsetWidth - 1920 * u) / 2, own = season.lines.map(line => line.pictures[0]), all = [...new Set([...own, ...season.lines.map(line => line.pictures[1])])].filter(Boolean).slice(0, PLACES.length);
    for (const [place, id] of all.entries()) { const [x, y, wide] = PLACES[place]; void voice.bring(thumbnail(id), { x: x * u + side * (x < 960 ? .5 : 1.5), y: y * u, w: wide * u, h: wide * u }, signal, 'far').then(shown => { if (shown && !signal.aborted) this.#shown.set(id, shown); }); }
    const told = await voice.pour(season.lines.map(({ text, guess }) => (guess ? '?' : '') + text), signal); this.#moving = false; if (!told) return;
    voice.keys = { look: line => { if (this.#held < 0) this.#look(line); }, leave: () => { if (this.#held < 0) this.#unlook(); }, press: line => this.#press(line) }; this.#bye();
  }
  #look(line: number) {
    const { voice } = this, { pictures } = this.#lines[line]; voice.look(line);
    for (const [id, shown] of this.#shown) { const mine = pictures.includes(id), left = shown.box.x < voice.offsetWidth / 2; voice.turn(shown, mine ? 'near' : 'off'); if (mine) void voice.sharpen(shown, mediaFile(id)); if (mine) voice.link(shown.at(left ? .92 : .08, .5), undefined, line); }
  }
  #unlook() { this.voice.look(-1); for (const shown of this.#shown.values()) this.voice.turn(shown, 'far'); this.#bye(); }
  #press(at: number) {
    if (this.#held === at) return void this.free(); this.#held = at; this.#look(at); const line = this.#lines[at];
    this.voice.reply([...this.#sure.has(line.n) ? [] : [{ label: line.yes || koEn('맞아ㅋㅋ', 'That is right'), run: () => void this.#yes(at, line) }], { label: koEn('그건 아니야', 'That is not so'), run: () => void this.#no(at, line) }], null);
  }
  async #yes(at: number, line: KnownLine) {
    const { voice } = this, signal = this.again(); voice.reply([], null); voice.gladly(at); voice.mood('glad'); this.#sure.add(line.n);
    const kept = await learn({ about: 'known', line: line.n, answer: 'yes' }); await wait(800, signal); if (signal.aborted) return; if (!kept) return this.#lost(signal);
    this.#held = -1; this.#unlook(); if (!line.guess) return voice.mood(MOODS[this.#seasons[this.#at].season]);
    const known = await knows(); if (typeof known !== 'string' && !signal.aborted) { const id = this.#seasons[this.#at].id; this.#seasons = known.reverse(); await this.#tell(Math.max(0, this.#seasons.findIndex(row => row.id === id)), signal); }
  }
  /** It does not hold on to it. */
  async #no(at: number, line: KnownLine) {
    const { voice } = this, signal = this.again(), saved = learn({ about: 'known', line: line.n, answer: 'no' }); voice.reply([], null); await voice.fall(at, signal); if (signal.aborted) return;
    voice.quietly(); voice.mood('still'); for (const shown of this.#shown.values()) voice.turn(shown, 'far'); await wait(450, signal);
    if (!await saved) return this.#lost(signal); const season = this.#seasons[this.#at]; season.lines = season.lines.filter(row => row !== line);
    if (!await voice.say([koEn('어, 아니야?', 'Oh, it is not?'), koEn('내가 넘겨짚었네. 그럼 그땐 왜 그랬어?', 'I jumped to that. So why was it like that?')], signal)) return;
    const end = async (said: string, why?: 'work' | 'was') => {
      const next = this.again(), kept = why && learn({ about: 'known', line: line.n, answer: why }); voice.quietly(); await wait(320, next);
      if (kept && !await kept) return this.#lost(next); if (!await voice.say([said], next)) return; await wait(1100, next); if (next.aborted) return;
      this.#seasons = this.#seasons.filter(row => row.lines.length); if (!this.#seasons.length) return this.close();
      await this.#tell(Math.min(this.#at, this.#seasons.length - 1), next);
    };
    voice.reply([{ label: koEn('그때 작업 때문에', 'It was for a job'), run: () => void end(koEn('아, 일이었구나. 취향으로는 안 볼게.', 'Ah, it was work. I will not take it for your taste.'), 'work') },
      { label: koEn('예전엔 그랬는데 이젠 아니야', 'It was once, not any more'), run: () => void end(koEn('바뀌었구나. 그것도 기억해 둘게.', 'So it changed. I will remember that too.'), 'was') }, { label: koEn('그냥', 'No reason'), run: () => void end(koEn('ㅋㅋ 알았어. 잊을게.', 'Haha, okay. I will forget it.')) }], null);
  }
  async #lost(signal: AbortSignal) { const { voice } = this; voice.quietly(); voice.mood('still'); if (!await voice.say([koEn('어, 방금 건 못 적었어. 이따 다시 말해 줘.', 'I could not write that down. Tell me again later.')], signal)) return; await wait(1600, signal); if (!signal.aborted) await this.#tell(this.#at, signal); }
}
