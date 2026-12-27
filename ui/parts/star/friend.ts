// When the star speaks first, and what the person can answer. It has four moments: they are back after days away, they stopped writing and
// something made before is like it, two results came out of the same words, and it was asked to be quiet and is called. What it knows of the
// person is told only when they ask (known.ts). It never speaks
// into writing: as soon as they go on with anything it steps aside. The star itself and its light are voice.ts.
import { koEn } from '../../../shared/i18n.js';
import { compare, find, greet, learn, remember, StarMind, tell } from '../../data/star-voice.ts';
import { smallPicture } from '../../data/ask-star.ts';
import { mediaFile, thumbnail } from '../../data/reminique.js';
import { deepFocus } from '../base.ts';
import { StarHost } from './host.ts';
import { StarKnown } from './known.ts';
import { phraseBox, StarVoice, wait } from './voice.ts';
import type { Answer, Box, Seat, Shown, Taken } from './voice.ts';

/** Writing has stopped this long; after it spoke, or had nothing to say, it leaves them be this long. */
const PAUSE = 2500, REST = 180_000, NOTHING = 45_000, UNANSWERED = 45_000, AGAIN = 6 * 3_600_000;
const HERE = ['input', 'textarea', 'select', '[contenteditable]:not([contenteditable=false])'].join();

/** The page is in front of the person and nothing else has it. */
function open() {
  return document.hasFocus() && !document.hidden && !document.fullscreenElement && !document.body.hasAttribute('data-shadow-modal') && !document.querySelector('dialog[open], :popover-open') && ![...document.querySelectorAll('video, audio')].some(media => !(media as HTMLMediaElement).paused && !(media as HTMLMediaElement).muted);
}
/** A picture as it is looked at: made small. */
async function pictured(src: string) { const image = new Image(); image.src = src; try { await image.decode(); return smallPicture(image); } catch { return undefined; } }
const address = ({ kind, id }: { kind: string; id: string }) => kind === 'canvas' ? '#director/canvas?board=' + encodeURIComponent(id) : `#${kind === 'edit' ? 'edit/video' : 'composer/' + kind}?work=${encodeURIComponent(id)}`;

class StarFriend {
  readonly mind = new StarMind();
  #voice?: StarVoice; #run?: AbortController; #asking?: AbortController; #timer = 0; #wait = 0; #greeted = 0; #still = Promise.resolve();
  /** The words it has already looked at, so that each is spoken of once. */
  #seen = '';
  async start() {
    await this.mind.meet(); this.#dim();
    for (const type of ['input', 'pointerdown', 'hashchange', 'blur'] as const) window.addEventListener(type, this.#aside, { capture: true, passive: true });
    window.addEventListener('keydown', event => { if (event.key === 'Escape' && this.speaking) { event.preventDefault(); event.stopImmediatePropagation(); if (!this.#known?.free()) void this.#leave(); } }, true);
    window.addEventListener('focus', () => void this.#hello());
    window.addEventListener('awiw:languagechange', () => void this.#leave(true));
    await wait(1800, new AbortController().signal); await this.#hello();
  }
  get speaking() { return Boolean(this.#voice); }
  /** Something it wants to bring up would be heard now. */
  get heard() { return !this.mind.quiet && !this.speaking && Date.now() >= this.#wait; }
  /** It steps aside for something else the star is wanted for. */
  aside() { return this.#leave(true); }
  /** Whether it speaks first, set somewhere else. */
  async be(quiet: boolean) { await this.mind.turn(quiet); this.#dim(); }
  async look() { await this.mind.meet(); this.#dim(); }
  #dim() { window.dispatchEvent(new CustomEvent('awiw:star-quiet', { detail: { quiet: this.mind.quiet } })); }
  /** They went on with something: it steps aside at once. */
  #aside = (event: Event) => { if (event.type === 'blur' && (event.target !== window || this.#known)) return; this.#asking?.abort(); if (this.#voice && !event.composedPath().includes(this.#voice)) void this.#leave(true); };

  // --- the star comes and goes -------------------------------------------------
  async #out(host: StarHost | null | undefined = [...StarHost.here].find(host => host.free)) {
    await this.#still; if (this.#voice || !open()) return;
    // The corner hands the star over only when it is not busy with something itself.
    const ask: { taken?: Taken } = {}; window.dispatchEvent(new CustomEvent('awiw:star-out', { detail: ask })); if (!ask.taken) return;
    const voice = new StarVoice(); voice.taken = ask.taken; document.body.append(voice); await voice.updateComplete;
    this.#voice = voice; this.#run = new AbortController(); this.#timer = 0; host?.speak(true); this.#host = host; return { voice, signal: this.#run.signal };
  }
  #host?: StarHost | null; #known?: StarKnown;
  #leave(fast = false) {
    const voice = this.#voice, host = this.#host; if (!voice) return this.#still; clearTimeout(this.#timer);
    this.#run?.abort(); this.#voice = this.#host = this.#known = undefined; this.#wait = Math.max(this.#wait, Date.now() + REST); host?.speak(false);
    return this.#still = voice.leave(fast).then(() => { voice.remove(); voice.taken.back(); this.#dim(); });
  }
  #seat(voice: StarVoice, room?: Box): Seat {
    const u = voice.unit, W = voice.offsetWidth, w = Math.max(470 * u, 330), fits = room && room.w > 300 * u;
    return { x: fits ? room.x + room.w / 2 : W - w / 2 - 60 * u, y: voice.offsetHeight * .23, r: .52, w: fits ? Math.min(w, room.w - 24 * u) : w };
  }
  /** What can be answered. Unanswered, it goes back by itself. */
  #reply(voice: StarVoice, signal: AbortSignal, answers: Answer[], hush: 'quiet' | 'lively' | '' = 'quiet') {
    voice.reply(answers, !hush ? null : hush === 'quiet' ? { label: koEn('조용히 있어 줘', 'Stay quiet for now'), run: () => void this.#quiet() } : { label: koEn('이제 먼저 말 걸어도 돼', 'You can speak up again'), run: () => void this.#lively(), lively: true });
    const expire = () => { this.#timer = window.setTimeout(() => { if (signal.aborted) return; if (voice.matches(':hover') || voice.shadowRoot!.activeElement) expire(); else void this.#leave(); }, UNANSWERED); }; clearTimeout(this.#timer); expire();
  }
  /** One more line, and it goes. `then` is done as the last words fade. */
  async #end(line: string | string[], { mood = 'glad', stay = 1500, answers = [] as Answer[] }: { mood?: 'glad' | 'warm' | 'still'; stay?: number; answers?: Answer[] } = {}) {
    const voice = this.#voice!, signal = this.#again(); voice.quietly(); voice.mood(mood); await wait(420, signal);
    if (!await voice.say([line].flat(), signal)) return; if (answers.length) voice.reply(answers, null);
    await wait(answers.length ? stay * 4 : stay, signal); if (!signal.aborted) await this.#leave();
  }
  /** An answer begins the next thing it says; what it was saying ends. */
  #again() { clearTimeout(this.#timer); this.#run?.abort(); return (this.#run = new AbortController()).signal; }

  // --- back after days away ---------------------------------------------------------
  async #hello() {
    if (this.mind.quiet || Date.now() - this.#greeted < AGAIN) return; this.#greeted = Date.now();
    const said = await greet(new AbortController().signal); if (!said || deepFocus()?.matches(HERE)) return;
    const on = await this.#out(); if (!on) return; const { voice, signal } = on, u = voice.unit, W = voice.offsetWidth, H = voice.offsetHeight, wide = said.picture ? .64 : .5;
    voice.night = 'greet'; voice.mood('warm'); voice.sit({ x: W * wide, y: H * .326, r: .74, w: Math.max(620 * u, 330) }, 900); await wait(1300, signal);
    if (!await voice.say([said.first], signal)) return; await wait(500, signal);
    const picture = said.picture && !signal.aborted ? await voice.bring(thumbnail(said.picture), { x: W * .245, y: H * .23, w: 440 * u, h: 440 * u }, signal) : undefined; if (picture) { void voice.sharpen(picture, mediaFile(said.picture!)); await wait(700, signal); }
    if (!await voice.say([said.then], signal, () => { if (picture) voice.link(picture.at(.5, .5)); })) return;
    this.#reply(voice, signal, [{ label: said.on, run: () => { location.hash = address(said.work); void this.#leave(); } }, { label: said.later, run: () => { if (picture) voice.turn(picture, 'away'); void this.#end(said.bye, { mood: 'warm' }); } }]);
  }

  // --- in a pause of writing ----------------------------------------------------------
  /** Words were written on a screen it can see. */
  wrote(host: StarHost) { clearTimeout(this.#pausing); this.#asking?.abort(); if (this.speaking) void this.#leave(true); this.#pausing = window.setTimeout(() => void this.#paused(host), PAUSE); }
  #pausing = 0;
  async #paused(host: StarHost) {
    const words = host.words().trim(), here = () => host.free && host.words().trim() === words; if ([...words].length < 8 || words === this.#seen || !here()) return;
    const { signal } = this.#asking = new AbortController();
    if (this.mind.quiet) { this.#seen = words; return this.mind.note(words, host.canvas(), signal); }
    if (Date.now() < this.#wait) return; const said = await remember(words, host.canvas(), signal); if (signal.aborted) return;
    this.#seen = words; if (!said) { this.#wait = Date.now() + NOTHING; return; }
    if (!here()) return; const spot = said.spot ? find(said.picture, said.spot, signal) : undefined, on = await this.#out(host); if (!on) return;
    const { voice, signal: run } = on, seat = () => { const { room } = host.place(); voice.sit(this.#seat(voice, room && voice.onLayer(room))); };
    voice.mood('seeking'); if (host.aside) voice.sit(this.#seat(voice)); else seat(); await wait(620, run); if (host.aside) seat(); const place = host.place(), stage = place.picture && voice.onLayer(place.picture);
    const picture = stage ? await voice.bring(thumbnail(said.picture), stage, run) : undefined; if (picture) void voice.sharpen(picture, mediaFile(said.picture)); await wait(350, run);
    const field = host.marks().words, meant = () => {
      const phrase = said.mark && field instanceof HTMLTextAreaElement ? phraseBox(field, said.mark) : undefined;
      if (phrase) { const box = voice.onLayer(phrase); voice.link({ x: box.x + box.w / 2, y: box.y }, box); }
      if (picture) void Promise.resolve(spot).then(at => { if (!run.aborted && voice.lines.length) voice.link(picture.at(at?.x ?? .5, at?.y ?? .5)); });
    };
    if (!await voice.say([said.first, said.then], run, meant)) return;
    const idea = said.first + ' ' + said.then, { knows } = said;
    this.#reply(voice, run, [{ label: said.answer, run: () => {
      const done = host.change({ what: 'words', from: '', to: said.add }); if (picture) voice.turn(picture, 'away'); if (!done) return void this.#leave(); this.#seen = host.words().trim();
      if (field instanceof HTMLTextAreaElement) requestAnimationFrame(() => { const box = phraseBox(field, said.add); if (box) { const to = voice.onLayer(box); voice.spark({ x: voice.seat.x, y: voice.seat.y }, { x: to.x + to.w / 2, y: to.y + to.h / 2, w: to.w, h: to.h }, 50, 800); } });
      void learn({ about: 'idea', line: idea, answer: 'taken' }); void this.#end(koEn('좋아, 써 뒀어.', 'Done, it is in.'), { answers: [{ label: koEn('되돌리기', 'Undo'), run: () => { done.undo(); this.#seen = host.words().trim(); void this.#leave(); } }] });
    } }, { label: koEn('이번엔 괜찮아', 'Not this time'), run: () => { void learn({ about: 'idea', line: idea, answer: 'passed' }); if (picture) voice.turn(picture, 'away'); void this.#leave(); } },
    ...knows ? [{ label: koEn('나 그런 적 없는데?', 'That is not me'), run: () => { void learn({ about: 'known', line: knows, answer: 'no' }); if (picture) voice.turn(picture, 'away'); void this.#end(koEn('어, 그래? 그럼 그 생각은 버릴게.', 'Oh, really? Then I will drop that thought.'), { mood: 'still' }); } }] : []]);
  }

  // --- two results --------------------------------------------------------------------------
  /** Two pictures came out of the same words; `choose` puts one of them up on the screen. */
  async made(host: StarHost, before: string, now: string, choose: (side: 'left' | 'right') => void) {
    if (this.mind.quiet || Date.now() < this.#wait || this.speaking) return; this.#asking?.abort(); clearTimeout(this.#pausing);
    const { signal } = this.#asking = new AbortController(), words = host.words(), [left, right] = await Promise.all([before, now].map(pictured)); if (signal.aborted || !left || !right) return; const said = await compare(words, [left, right], signal); if (signal.aborted || !said || !host.free) { if (!said) this.#wait = Date.now() + NOTHING; return; }
    const best = said.prefer === 'left' ? left : right, spot = said.spot ? find(best, said.spot, signal) : undefined, on = await this.#out(host); if (!on) return;
    const { voice, signal: run } = on, u = voice.unit, H = voice.offsetHeight, W = voice.offsetWidth, room = { x: 214 * u, y: 150 * u, right: W - 550 * u }, size = Math.min((room.right - room.x - 20 * u) / 2, H * .56);
    const boxes = [0, 1].map(at => ({ x: room.x + at * (size + 20 * u), y: room.y, w: size, h: size })); host.speak('both');
    const [a, b] = await Promise.all([voice.bring(before, boxes[0], run), voice.bring(now, boxes[1], run)]); if (!a || !b) return void this.#leave(true);
    voice.mood('looking'); for (const [shown, x, y, ms] of [[a, .5, .3, 560], [a, .62, .6, 620], [b, .5, .34, 560], [b, .52, .55, 700]] as [Shown, number, number, number][]) { if (run.aborted) return; voice.go({ ...shown.at(x, y), r: .24 }, ms * .55); await wait(ms, run); }
    voice.mood('sure'); voice.sit({ x: W - 330 * u, y: H * .23, r: .52, w: Math.max(440 * u, 320) }); await wait(700, run); const liked = said.prefer === 'left' ? a : b, other = liked === a ? b : a;
    if (!await voice.say([said.first, said.then], run, () => void Promise.resolve(spot).then(at => { if (!run.aborted && voice.lines.length) voice.link(liked.at(at?.x ?? .5, at?.y ?? .5)); }))) return;
    const at = await Promise.race([spot, wait(50, run)]), favourite = said.first + ' ' + said.then, answer = async (same: boolean) => {
      const chosen = same ? liked : other; voice.turn(chosen, 'on'); voice.turn(chosen === a ? b : a, 'dim'); choose(chosen === a ? 'left' : 'right'); voice.agree(same ? [liked.at(at?.x ?? .5, at?.y ?? .5)] : [liked.at(at?.x ?? .5, at?.y ?? .5), other.at(.5, .5)]);
      void learn({ about: 'choice', line: favourite, answer: same ? 'same' : 'other' });
      if (same || !said.whys.length) return void this.#end(same ? said.agree : said.differ, { mood: same ? 'glad' : 'warm', stay: 2200 });
      const now = this.#again(); voice.quietly(); voice.mood('warm'); await wait(420, now); if (!await voice.say([said.differ, koEn('뭐가 좋았어?', 'What did you like in it?')], now)) return;
      this.#reply(voice, now, [...said.whys.map(why => ({ label: why, run: () => { void learn({ about: 'choice', line: favourite, answer: 'other', why }); voice.gladly(-1); void this.#end([koEn(`${why}, 그렇구나.`, `${why[0].toUpperCase()}${why.slice(1)}, I see.`), koEn('기억할게.', 'I will remember.')], { stay: 1900 }); } })), { label: koEn('그냥 느낌', 'Just a feeling'), run: () => void this.#end(koEn('ㅋㅋ 그것도 이유지.', 'Haha, that is a reason too.')) }], '');
    }, sides = [koEn('왼쪽', 'left'), koEn('오른쪽', 'right')], mine = liked === a ? 0 : 1;
    this.#reply(voice, run, [{ label: koEn(`나도 ${sides[mine]}`, `Me too, the ${sides[mine]}`), run: () => void answer(true) }, { label: koEn(`난 ${sides[1 - mine]}인데?`, `I like the ${sides[1 - mine]} one`), run: () => void answer(false) }]);
  }

  // --- asked what it knows of them -----------------------------------------------------------
  async about() {
    await this.#leave(true); for (let at = 0; at < 20 && [...StarHost.here].some(host => host.open); at += 1) await wait(60, new AbortController().signal);
    const on = await this.#out(null); if (!on) return; const { voice, signal } = on;
    this.#known = new StarKnown(voice, () => this.#again(), () => void this.#leave()); await this.#known.begin(signal);
  }

  // --- quiet, and called --------------------------------------------------------------------
  #save(quiet: boolean) { void this.mind.turn(quiet).catch(() => this.mind.meet().then(() => this.#dim())); }
  async #quiet() { this.#save(true); if (this.#host?.speaking !== 'both') this.#voice!.pictures.forEach(shown => { shown.state = 'away'; }); await this.#end(koEn('알았어. 뒤에서 보고 있을게.', 'Okay. I will be watching from back here.'), { mood: 'still', stay: 900 }); }
  async #lively() { this.#save(false); await this.#end(koEn('진짜? 할 말 엄청 많았는데ㅋㅋ', 'Really? I had so much to say, haha.')); this.#wait = 0; }
  /** Pressed while it is quiet. `ask`: what pressing it does otherwise. */
  async called(ask: () => void) {
    if (!this.mind.quiet) return false; const on = await this.#out(); if (!on) return false; const { voice, signal } = on, { notes } = this.mind, count = notes.length;
    voice.mood('warm'); voice.sit(this.#seat(voice)); await wait(650, signal);
    const back = () => void this.#leave(), question = { label: koEn('물어볼 게 있어', 'I have a question'), run: () => void this.#leave(true).then(ask) };
    if (!await voice.say([koEn('응, 여기 있어.', 'Yes, I am here.'), ...count ? [koEn(`보면서 ${['', '하나', '두 가지', '세 가지'][count]} 적어 뒀는데, 들어 볼래?`, `I kept ${['', 'one thing', 'two things', 'three things'][count]} while watching. Want to hear?`)] : []], signal)) return true;
    this.#reply(voice, signal, count ? [{ label: koEn('응, 들려줘', 'Yes, tell me'), run: async () => {
      const run = this.#again(); voice.quietly(); voice.mood('seeking'); const said = await tell(notes, run); if (run.aborted) return; if (!said) return void this.#end(koEn('어, 지금은 말이 잘 안 나오네. 이따 다시 불러 줘.', 'I cannot find the words just now. Call me again later.'), { mood: 'still' });
      this.mind.notes = []; voice.mood('warm'); if (await voice.say(said.lines, run)) this.#reply(voice, run, [{ label: koEn('고마워', 'Thanks'), run: back }, question], 'lively');
    } }, question] : [question, { label: koEn('아니야', 'Never mind'), run: back }], 'lively');
    return true;
  }
  /** Something else it wants to bring up (a dream, a question, an idea). False when this is not the time. */
  async bringUp(line: string, answer: Answer, passed: () => void) {
    if (!this.heard) return false; const on = await this.#out(); if (!on) return false; const { voice, signal } = on;
    voice.mood('seeking'); voice.sit(this.#seat(voice)); await wait(620, signal); if (!await voice.say([line], signal)) return true;
    this.#reply(voice, signal, [{ label: answer.label, run: () => void this.#leave(true).then(answer.run) }, { label: koEn('지금은 괜찮아', 'Not now'), run: () => { passed(); void this.#leave(); } }]); return true;
  }
}
export const starFriend = new StarFriend();
