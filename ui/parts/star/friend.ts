// When the star speaks first, and what the person can answer. Its moments: they are back after days away, they stopped writing and
// something made before (or something they told it) is like it, two results came out of the same words, the same is made again and again, nobody has touched anything for a
// while and something is on its mind, and it was asked to be quiet and is called. In a pause it may also say how they always make works like this one, or want to make one by its own taste. What it knows of the person and what it likes itself are told when they ask (known.ts, taste.ts). It never speaks
// into writing: as soon as they go on with anything it steps aside. It also speaks up when what they choose goes against what they told it. Every
// time it is passed over it waits twice as long. The talk is talk.ts, the days gone by days.ts, the star itself and its light voice.ts.
import { getLocale, koEn } from '../../../shared/i18n.js';
import { be, compare, find, greet, learn, mind as keepInMind, mull, notice, ownLook, remember, StarMind, stuck, tell } from '../../data/star-voice.ts';
import type { Always, Chosen, Habit, Played, Way, Wish } from '../../data/star-voice.ts';
import { smallPicture, StarTalk } from '../../data/ask-star.ts';
import { mediaFile, thumbnail } from '../../data/reminique.js';
import { starPlace } from '../../data/star-place.ts';
import { starIsHere } from '../../data/star-presence.ts';
import { deepFocus } from '../base.ts';
import { isField, StarHost } from './host.ts';
import type { Field, Making } from './host.ts';
import { askDays, StarDays } from './days.ts';
import { aboutMe, StarKnown } from './known.ts';
import { askLooks, dress, newLook, StarLooks } from './looks.ts';
import { address } from '../work-words.ts';
import { besideWords, StarTalking } from './talk.ts';
import { askTaste, forToday, StarTaste } from './taste.ts';
import { phraseBox, StarVoice, wait } from './voice.ts';
import type { Answer, Box, Seat, Shown, Taken } from './voice.ts';

/** Writing has stopped this long; after it spoke, or had nothing to say, it leaves them be this long. */
const PAUSE = 2500, REST = 180_000, NOTHING = 45_000, UNANSWERED = 45_000, IDLE = 30_000, AGAIN = 6 * 3_600_000, SETTLED = 1400, HUSHED = 3_600_000;
/** Hands off this long it may say what is on its mind, and asks itself again after a while. Made this often from the same words in a short time, something is not right. */
const STILL = 60_000, MULLING = 1_800_000, OFTEN = 3, SOON = 20 * 60_000;
const HERE = ['input', 'textarea', 'select', '[contenteditable]:not([contenteditable=false])'].join();

/** The page is in front of the person and nothing else has it; called, it comes also while something plays or a notice is passing. */
function open(called = false) {
  return starIsHere() && document.hasFocus() && !document.hidden && !document.fullscreenElement && !document.querySelector('[data-shadow-modal], [data-alone], dialog[open], :popover-open' + (called ? ':not(awiw-notices)' : '')) && (called || ![...document.querySelectorAll('video, audio')].some(media => !(media as HTMLMediaElement).paused && !(media as HTMLMediaElement).muted));
}
/** A picture as it is looked at: made small. */
async function pictured(src: string) { const image = new Image(); image.src = src; try { await image.decode(); return smallPicture(image); } catch { return undefined; } }

class StarFriend {
  readonly mind = new StarMind();
  #voice?: StarVoice; #run?: AbortController; #asking?: AbortController; #timer = 0; #wait = 0; #greeted = 0; #still = Promise.resolve();
  /** How often in a row it was passed over. */
  #passed = 0;
  /** The words it has already looked at, so that each is spoken of once. */
  #seen = '';
  /** When something was last written or pressed, or it was opened. */
  #used = Date.now();
  async start() {
    void dress(); await this.mind.meet(); this.#dim();
    for (const type of ['input', 'pointerdown', 'hashchange', 'blur'] as const) window.addEventListener(type, this.#aside, { capture: true, passive: true });
    window.addEventListener('keydown', event => { if (event.key === 'Escape' && !event.isComposing && this.speaking) { event.preventDefault(); event.stopImmediatePropagation(); if (!this.#scene?.free()) void this.#leave(); } }, true);
    for (const type of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(type, this.#watch, { capture: true, passive: true });
    window.addEventListener('focus', () => void this.#hello());
    window.addEventListener('awiw:languagechange', () => void this.#leave(true));
    await wait(1800, new AbortController().signal); await this.#hello(); void this.#mulling();
  }
  get speaking() { return Boolean(this.#voice); }
  /** Pictures stand where it would speak. */
  crowded = false;
  /** Something it says by itself would be heard now. */
  get #heard() { return !this.crowded && !this.mind.quiet && !this.speaking && !this.#resting; }
  get #resting() { return Date.now() < Math.max(this.#wait, this.#hushed); }
  /** It steps aside for something else the star is wanted for. */
  aside() { return this.#leave(true); }
  /** Whether it speaks first, set somewhere else. */
  async be(quiet: boolean) { await this.mind.turn(quiet); this.#dim(); }
  #dim() { window.dispatchEvent(new CustomEvent('awiw:star-quiet', { detail: { quiet: this.mind.quiet } })); }
  /** They went on with something: it steps aside at once. */
  #aside = (event: Event) => { if (event.type === 'input' || event.type === 'pointerdown') this.#used = Date.now(); if (event.type === 'blur' && (event.target !== window || this.#scene)) return; if ((this.#making || this.#scene instanceof StarTalking && this.#scene.thinking) && (event.type === 'blur' || event.type === 'pointerdown')) return; this.#asking?.abort(); if (this.#voice && !event.composedPath().includes(this.#voice)) void this.#leave(true); };

  // --- the star comes and goes -------------------------------------------------
  async #out(host: StarHost | null | undefined = [...StarHost.here].find(host => host.free), called = false) {
    await this.#still; if (this.#voice || !open(called)) return;
    // The corner hands the star over only when it is not busy with something itself.
    const ask: { taken?: Taken } = {}; window.dispatchEvent(new CustomEvent('awiw:star-out', { detail: ask })); if (!ask.taken) return;
    const voice = new StarVoice(); voice.taken = ask.taken; document.body.append(voice); await voice.updateComplete;
    this.#voice = voice; this.#run = new AbortController(); this.#timer = 0; host?.speak(true); this.#host = host; return { voice, signal: this.#run.signal };
  }
  /** What the whole night belongs to. */
  #host?: StarHost | null; #scene?: StarKnown | StarTaste | StarLooks | StarDays | StarTalking;
  /** Pictures it was told to make are on their way: it waits for them, also when another window is looked at. */
  #making = false;
  /** What was only tried goes back when it leaves. */
  #undo?: () => void;
  #leave(fast = false) {
    const voice = this.#voice, host = this.#host; if (!voice) return this.#still; clearTimeout(this.#timer);
    this.#run?.abort(); const thinking = this.#scene instanceof StarLooks; if (this.#scene instanceof StarLooks) this.#scene.leave(); this.#voice = this.#host = this.#scene = undefined; this.#undo?.(); this.#undo = undefined; this.#making = false; this.#wait = Math.max(this.#wait, Date.now() + REST * 2 ** Math.min(5, this.#passed)); host?.speak(false);
    return this.#still = voice.leave(fast).then(() => { voice.remove(); voice.taken.back(); this.#dim(); if (thinking) void this.#mirror(); }); // (Told to call once it has a new look, it does.)
  }
  #seat(voice: StarVoice, room?: Box): Seat {
    const u = voice.unit, W = voice.offsetWidth, w = Math.max(470 * u, 330), fits = room && room.w > 300 * u;
    return { x: fits ? room.x + room.w / 2 : W - w / 2 - 60 * u, y: voice.offsetHeight * .23, r: .52, w: fits ? Math.min(w, room.w - 24 * u) : w };
  }
  /** What can be answered. Unanswered, it goes back by itself. */
  #reply(voice: StarVoice, signal: AbortSignal, answers: Answer[], hush: 'quiet' | 'lively' | '' | Answer = 'quiet') {
    // Passed over until one of them is pressed.
    if (hush === 'quiet') { this.#passed += 1; answers = answers.map(answer => answer.plain ? answer : { ...answer, run: () => { this.#passed = 0; answer.run(); } }); }
    voice.reply(answers, !hush ? null : typeof hush === 'object' ? hush : hush === 'quiet' ? { label: koEn('조용히 있어 줘', 'Stay quiet for now'), run: () => void this.#quiet() } : { label: koEn('이제 먼저 말 걸어도 돼', 'You can speak up again'), run: () => void this.#lively(), lively: true });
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
    if (this.mind.quiet || Date.now() - this.#greeted < AGAIN) return; this.#greeted = Date.now(); void this.#mirror();
    const said = await greet(new AbortController().signal); if (!said || deepFocus()?.matches(HERE)) return;
    const on = await this.#out(); if (!on) return; const { voice, signal } = on, u = voice.unit, W = voice.offsetWidth, H = voice.offsetHeight, wide = said.picture ? .64 : .5;
    voice.night = 'greet'; voice.mood('warm'); voice.sit({ x: W * wide, y: H * .326, r: .74, w: Math.max(620 * u, 330) }, 900); await wait(1300, signal);
    if (!await voice.say([said.first], signal)) return; await wait(500, signal);
    const picture = said.picture && !signal.aborted ? await voice.bring(thumbnail(said.picture), { x: W * .245, y: H * .23, w: 440 * u, h: 440 * u }, signal) : undefined; if (picture) { void voice.sharpen(picture, mediaFile(said.picture!)); await wait(700, signal); }
    if (!await voice.say([said.then], signal, () => { if (picture) voice.link(picture.at(.5, .5)); })) return;
    this.#reply(voice, signal, [{ label: said.on, run: () => { location.hash = address(said.work); void this.#leave(); } }, { label: said.later, plain: true, run: () => { if (picture) voice.turn(picture, 'away'); void this.#end(said.bye, { mood: 'warm' }); } }]);
  }

  // --- how it would like to look -------------------------------------------------------
  #mirroring = false;
  /** When its taste has moved on it thinks of a look by itself. Nothing is said before it has one, and it waits until nothing is being done here. */
  async #mirror() {
    if (this.#mirroring) return; this.#mirroring = true;
    try {
      let told = await ownLook({ act: 'state' }); if (told && (told.due || told.making || told.see)) told = await newLook(told.due); if (!told?.offer?.rested) return;
      const never = new AbortController().signal; while (!this.#heard || !open() || Date.now() - this.#used < IDLE) { if (this.mind.quiet) return; await wait(5000, never); }
      const { offer } = await ownLook({ act: 'state' }) || {}; if (!offer?.rested) return; await this.#looking((scene, signal) => scene.offer(offer, signal));
    } finally { this.#mirroring = false; }
  }
  #looking(begin: (scene: StarLooks, signal: AbortSignal) => Promise<void>) {
    return this.#night((voice, again, close) => { const scene = new StarLooks(voice, again, close, (answers, later) => this.#reply(voice, this.#run!.signal, answers, later)); return { scene, begin: signal => begin(scene, signal) }; });
  }
  /** Asked how it looks. */
  looks() { return this.#looking((scene, signal) => scene.begin(signal)); }

  // --- in a pause of writing ----------------------------------------------------------
  /** Words were written on a screen it can see. */
  wrote(host: StarHost) { clearTimeout(this.#pausing); this.#asking?.abort(); if (this.speaking) void this.#leave(true); this.#pausing = window.setTimeout(() => void this.#paused(host), PAUSE); }
  #pausing = 0;
  async #paused(host: StarHost) {
    const words = host.words().trim(), here = () => host.free && host.words().trim() === words; if ([...words].length < 8 || words === this.#seen || !here()) return;
    const { signal } = this.#asking = new AbortController();
    if (this.mind.quiet) { this.#seen = words; return this.mind.note(words, host.canvas(), signal); }
    if (this.#resting) return; const said = await remember(words, host.canvas(), Boolean(host.make), host.habitual?.(), signal); if (signal.aborted) return;
    this.#seen = words; if (!said) { this.#wait = Date.now() + NOTHING; return; }
    if (!here()) return; if ('changes' in said) return this.#wish(host, words, said); if ('habit' in said) return this.#always(host, said); const spot = said.picture && said.spot ? find(said.picture, said.spot, signal) : undefined, on = await this.#out(host); if (!on) return;
    const { voice, signal: run } = on, seat = () => { const { room } = host.place(); voice.sit(this.#seat(voice, room && voice.onLayer(room))); };
    voice.mood('seeking'); seat(); await wait(620, run); seat(); const place = host.place(), stage = place.picture && voice.onLayer(place.picture);
    const picture = stage && said.picture ? await voice.bring(thumbnail(said.picture), stage, run) : undefined; if (picture) void voice.sharpen(picture, mediaFile(said.picture!)); await wait(350, run);
    const field = host.marks().words, meant = () => {
      const phrase = said.mark && isField(field) ? phraseBox(field, said.mark) : undefined;
      if (phrase) { const box = voice.onLayer(phrase); voice.link({ x: box.x + box.w / 2, y: box.y }, box); }
      if (picture) void Promise.resolve(spot).then(at => { if (!run.aborted && voice.lines.length) voice.link(picture.at(at?.x ?? .5, at?.y ?? .5)); });
    };
    if (!await voice.say([said.first, said.then], run, meant)) return;
    const idea = said.first + ' ' + said.then, { knows } = said;
    this.#reply(voice, run, [{ label: said.answer, run: () => {
      const done = host.change({ what: 'words', from: '', to: said.add }); if (picture) voice.turn(picture, 'away'); if (!done) return void this.#leave(); this.#seen = host.words().trim();
      if (isField(field)) requestAnimationFrame(() => { const box = phraseBox(field, said.add); if (box) { const to = voice.onLayer(box); voice.spark({ x: voice.seat.x, y: voice.seat.y }, { x: to.x + to.w / 2, y: to.y + to.h / 2, w: to.w, h: to.h }, 50, 800); } });
      void learn({ about: 'idea', line: idea, answer: 'taken' }); void this.#end(koEn('좋아, 써 뒀어.', 'Done, it is in.'), { answers: [{ label: koEn('되돌리기', 'Undo'), run: () => { done.undo(); this.#seen = host.words().trim(); void this.#leave(); } }] });
    } }, { label: koEn('이번엔 괜찮아', 'Not this time'), plain: true, run: () => { void learn({ about: 'idea', line: idea, answer: 'passed' }); if (picture) voice.turn(picture, 'away'); void this.#leave(); } },
    ...knows ? [{ label: koEn('나 그런 적 없는데?', 'That is not me'), run: () => { void learn({ about: 'known', line: knows, answer: 'no' }); if (picture) voice.turn(picture, 'away'); void this.#end(koEn('어, 그래? 그럼 그 생각은 버릴게.', 'Oh, really? Then I will drop that thought.'), { mood: 'still' }); } }] : []]);
  }

  // --- as they always do ------------------------------------------------------------------
  /** Their works like this one rise, all of one kind, and it asks whether this one shall be so too. */
  async #always(host: StarHost, { habit, first, then, answer }: Always) {
    const settle = host.settle?.(habit); if (!settle) return; const on = await this.#out(host); if (!on) return; const { voice, signal } = on;
    const sit = () => { const { room } = host.place(); voice.sit(this.#seat(voice, room && voice.onLayer(room))); }; voice.mood('seeking'); sit(); await wait(620, signal); sit();
    const sky = host.sky?.(), pictures = await (sky ? this.#rising(voice, habit, voice.onLayer(sky), signal) : this.#beside(voice, habit, host, signal)); if (!await voice.say([first, then], signal)) return;
    const line = habit.what + ':' + habit.value, away = () => { voice.string([]); for (const picture of pictures) voice.turn(picture, 'away'); };
    this.#reply(voice, signal, [{ label: answer, run: async () => {
      voice.string([]); const done = await settle(); if (voice !== this.#voice) return; if (!done) { away(); return void this.#leave(); } void learn({ about: 'habit', line, answer: 'taken' });
      await new Promise(requestAnimationFrame); const box = host.kept?.()?.getBoundingClientRect(), to = box && voice.onLayer(box); if (to) { for (const picture of pictures) voice.put(picture, to.x + to.w / 2, to.y + to.h / 2, to.h / picture.box.h); setTimeout(away, voice.still ? 0 : 620); } else away();
      void this.#end(done.text, { answers: [{ label: koEn('되돌리기', 'Undo'), run: () => { done.undo(); void this.#leave(); } }] });
    } }, { label: koEn('이번엔 다르게', 'Not this time'), run: () => { void learn({ about: 'habit', line, answer: 'passed' }); away(); void this.#end(koEn('그래, 이번엔 새롭게.', 'Sure, something new this time.')); } }]);
  }
  /** Five of them at most in a bow, the one in the middle larger, on one thread of light. */
  async #rising(voice: StarVoice, { pictures }: Habit, sky: Box, signal: AbortSignal) {
    const rows = pictures.slice(0, 5), middle = (rows.length - 1) / 2, u = Math.min(voice.unit, sky.h / 306, sky.w / (170 * (rows.length + .4))), x = sky.x + sky.w / 2, y = sky.y + sky.h / 2 - 12 * u;
    const day = new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en', { month: 'long', day: 'numeric' }), risen = await Promise.all(rows.map(async ({ id, at }, n) => {
      await wait((rows.length - n) * 130, signal); const big = n === middle, w = (big ? 168 : 150) * u, h = (big ? 260 : 224) * u, off = n - middle, shown = await voice.bring(thumbnail(id), { x: x + off * 170 * u - w / 2, y: y + (off / 2) ** 2 * 46 * u - h / 2, w, h }, signal);
      if (shown) { shown.day = day.format(at); void voice.sharpen(shown, thumbnail(id) + '?size=1024'); } return shown;
    })), shown = risen.filter((row): row is Shown => Boolean(row)); if (!signal.aborted) voice.string([...shown].reverse().map(row => { const { x, y } = row.at(.5, 0); return { x, y: y - 8 * u }; })); return shown;
  }
  /** Where there is work on the screen the newest of them stands beside it. */
  async #beside(voice: StarVoice, { pictures: [newest] }: Habit, host: StarHost, signal: AbortSignal) {
    const { picture } = host.place(), shown = picture && newest ? await voice.bring(thumbnail(newest.id), voice.onLayer(picture), signal) : undefined; if (shown) void voice.sharpen(shown, mediaFile(newest.id)); return shown ? [shown] : [];
  }

  // --- one by its own taste ---------------------------------------------------------------
  async #wish(host: StarHost, words: string, said: Wish) {
    const on = await this.#out(host); if (!on) return; const { voice, signal } = on, { room } = host.place(), field = host.marks().words, area = isField(field) ? field : undefined;
    voice.mood('seeking'); voice.sit(this.#seat(voice, room && voice.onLayer(room))); await wait(620, signal);
    if (!await voice.say([said.first, said.then], signal, () => { const phrase = said.mark && area && phraseBox(area, said.mark); if (phrase) { const box = voice.onLayer(phrase); voice.link({ x: box.x + box.w / 2, y: box.y }, box); } })) return;
    this.#reply(voice, signal, [{ label: koEn('해 봐', 'Go on'), run: () => void this.#try(host, words, said, area) }, { label: koEn('아니, 이대로', 'No, as it is'), plain: true, run: () => { void learn({ about: 'idea', line: said.first + ' ' + said.then, answer: 'passed' }); void this.#end(koEn('그래ㅋㅋ 이건 네 거니까.', 'Sure, haha. This one is yours.')); } }]);
  }
  /** Theirs is made as well when it is not there yet; then both lie side by side. Until they choose hers, their words come back. */
  async #try(host: StarHost, words: string, said: Wish, area?: Field) {
    const voice = this.#voice!, signal = this.#again(), changed: { undo: () => void }[] = [], undo = () => { for (const done of changed.splice(0).reverse()) done.undo(); this.#seen = host.words().trim(); }; this.#undo = undo;
    const lost = () => { this.#making = false; undo(); void this.#end(koEn('어, 이번엔 안 되네. 글은 돌려놨어.', 'It did not work this time. Your words are back.'), { mood: 'still' }); };
    if (host.words().trim() !== words) return void this.#leave(); voice.quietly(); voice.mood('sure'); this.#making = true;
    const theirs: Making | undefined = host.latest?.(host.words()) || await host.make?.(); if (signal.aborted) return; if (!theirs) return lost();
    for (const { from, to } of said.changes) {
      const box = area && phraseBox(area, from); if (box) { const { x, y, w, h } = voice.onLayer(box); voice.spark(voice.body, { x: x + w / 2, y: y + h / 2, w, h }, 46, 620); await wait(520, signal); if (signal.aborted) return; }
      const done = host.change({ what: 'words', from, to }); if (!done) return lost(); changed.push(done); await wait(380, signal); if (signal.aborted) return;
    }
    this.#seen = host.words().trim(); const hers = await host.make?.(); if (signal.aborted) return; if (!hers) return lost();
    voice.mood('looking'); void voice.say([koEn('?만드는 중이야. 조금만.', '?I am making it. Just a moment.')], signal); const [left, right] = await Promise.all([theirs.ready(signal), hers.ready(signal)]); if (signal.aborted) return; if (!left || !right) return lost();
    this.#making = false; const pair = await this.#side(host, left, right, signal); if (!pair) return; const [a, b] = pair, small = said.spot ? await pictured(right) : undefined, spot = small ? find(small, said.spot!, signal) : undefined; voice.mood('warm');
    if (!await voice.say([koEn('오른쪽이 내 거.', 'The right one is mine.'), said.why], signal, () => void Promise.resolve(spot).then(at => { if (!signal.aborted && voice.lines.length) voice.link(b.at(at?.x ?? .5, at?.y ?? .5)); }))) return;
    const answer = (mine: boolean) => {
      voice.turn(mine ? b : a, 'on'); voice.turn(mine ? a : b, 'dim'); if (mine) { this.#undo = undefined; voice.gladly(-1); } else undo(); host.show?.((mine ? hers : theirs).id);
      void learn({ about: 'idea', line: said.why, answer: mine ? 'taken' : 'passed' }); void this.#end(mine ? [said.taken] : [said.kept, koEn('글은 네 걸로 돌려놨어.', 'Your words are back as they were.')], { mood: mine ? 'glad' : 'warm', stay: 2200 });
    };
    this.#reply(voice, signal, [{ label: koEn('오, 좋은데?', 'Oh, I like it'), run: () => answer(true) }, { label: koEn('난 원래 게 좋아', 'I prefer mine'), run: () => answer(false) }], '');
  }
  /** Two pictures in place of the one on the screen, and the star beside them. */
  async #side(host: StarHost, left: string, right: string, signal: AbortSignal) {
    const voice = this.#voice!, u = voice.unit, H = voice.offsetHeight, W = voice.offsetWidth, room = { x: 214 * u, y: 150 * u, right: W - 550 * u }, size = Math.min((room.right - room.x - 20 * u) / 2, H * .56);
    const boxes = [0, 1].map(at => ({ x: room.x + at * (size + 20 * u), y: room.y, w: size, h: size })); host.speak('both'); voice.sit({ x: W - 330 * u, y: H * .23, r: .52, w: Math.max(440 * u, 320) });
    const [a, b] = await Promise.all([voice.bring(left, boxes[0], signal), voice.bring(right, boxes[1], signal)]); if (signal.aborted) return; if (!a || !b) return void this.#leave(true); return [a, b] as const;
  }

  // --- two results --------------------------------------------------------------------------
  /** Two pictures came out of the same words; `choose` puts one of them up on the screen. */
  async made(host: StarHost, before: string, now: string, choose: (side: 'left' | 'right') => void) {
    const written = host.words().trim(), tries = this.#tries = this.#tries?.words === written && Date.now() - this.#tries.since < SOON ? { ...this.#tries, times: this.#tries.times + 1 } : { words: written, times: 2, since: Date.now() };
    if (tries.times >= OFTEN && !tries.asked && written && this.#heard) return this.#stuck(host, tries);
    if (this.mind.quiet || this.#resting || this.speaking) return; this.#asking?.abort(); clearTimeout(this.#pausing);
    const { signal } = this.#asking = new AbortController(), words = host.words(), [left, right] = await Promise.all([before, now].map(pictured)); if (signal.aborted || !left || !right) return; const said = await compare(words, [left, right], signal); if (signal.aborted || !said || !host.free) { if (!said) this.#wait = Date.now() + NOTHING; return; }
    const best = 'way' in said ? '' : said.prefer === 'left' ? left : right, spot = 'spot' in said && said.spot ? find(best, said.spot, signal) : undefined, on = await this.#out(host); if (!on) return;
    const { voice, signal: run } = on, pair = await this.#side(host, before, now, run); if (!pair) return; const [a, b] = pair; if ('way' in said) return this.#play(said, pair, choose, run);
    voice.mood('looking'); for (const [shown, x, y, ms] of [[a, .5, .3, 560], [a, .62, .6, 620], [b, .5, .34, 560], [b, .52, .55, 700]] as [Shown, number, number, number][]) { if (run.aborted) return; voice.go({ ...shown.at(x, y), r: .24 }, ms * .55); await wait(ms, run); }
    voice.mood('sure'); voice.sit(voice.seat); await wait(700, run); const liked = said.prefer === 'left' ? a : b, other = liked === a ? b : a;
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

  /** How often the same words were made of late. */
  #tries?: { words: string; times: number; since: number; asked?: true };
  /** None of what came from these words is right, and not for the first time. */
  async refused(host: StarHost, times: number) { const words = host.words().trim(); if (words && this.#heard && !this.speaking) await this.#stuck(host, { words, times }); }
  /** The same again and again: it asks what it is about it. */
  async #stuck(host: StarHost, tries: { words: string; times: number; asked?: true }) {
    this.#asking?.abort(); clearTimeout(this.#pausing); tries.asked = true; const { signal } = this.#asking = new AbortController(), said = await stuck(tries.words, tries.times, this.#chosen(host), signal);
    if (!said || signal.aborted || !host.free || host.words().trim() !== tries.words) return; const on = await this.#out(host); if (!on) return;
    const { voice, signal: run } = on, { room } = host.place(), field = host.marks().words, meant = /\[(.+?)\]/.exec(said.then)?.[1]; voice.mood('looking'); voice.sit(this.#seat(voice, room && voice.onLayer(room))); await wait(620, run);
    if (!await voice.say([said.first, said.then], run, () => { const phrase = meant && isField(field) && phraseBox(field, meant); if (phrase) { const box = voice.onLayer(phrase); voice.link({ x: box.x + box.w / 2, y: box.y }, box); } })) return;
    this.#reply(voice, run, [...said.replies.map(label => ({ label, run: () => void this.talk(label) })), { label: koEn('그냥 더 보려고', 'Just looking for more'), plain: true, run: () => void this.#leave() }]);
  }

  // --- something on its mind -----------------------------------------------------------------
  /** Nobody has touched anything for a while, and nothing is on its way: it may say what it thought of meanwhile. The server lets it twice a day at most. */
  async #mulling() {
    const never = new AbortController().signal;
    for (;;) {
      await wait(5000, never); if (Date.now() - this.#used < STILL || !this.#heard || !open() || starPlace().hidden || [...StarHost.here].some(host => !host.free)) continue;
      const { signal } = this.#asking = new AbortController(), said = await mull(signal); if (said && !signal.aborted && this.#heard) await this.#mull(said); await wait(MULLING, never);
    }
  }
  async #mull({ first, then, go, pictures }: { first: string; then: string; go: string; pictures: string[] }) {
    const on = await this.#out(); if (!on) return; const { voice, signal } = on; voice.mood('seeking'); voice.sit(this.#seat(voice)); await wait(620, signal); if (signal.aborted) return;
    const places = besideWords(voice, pictures.length); voice.back = Boolean(places); const shown = await Promise.all(places ? pictures.map((id, at) => voice.bring(thumbnail(id), places[at], signal)) : []); if (signal.aborted) return;
    for (const [at, picture] of shown.entries()) if (picture) void voice.sharpen(picture, mediaFile(pictures[at])); voice.mood('warm');
    if (!await voice.say([first, then], signal, () => { const last = shown.at(-1); if (last) voice.link(last.at(.92, .5)); })) return;
    this.#reply(voice, signal, [{ label: go, run: () => void this.talk(go) }, { label: koEn('지금은 괜찮아', 'Not now'), plain: true, run: () => void this.#leave() }]);
  }

  /** For today it takes the other side, or theirs: they choose first. */
  async #play({ way, prefer, sides }: Played, [a, b]: readonly [Shown, Shown], choose: (side: 'left' | 'right') => void, run: AbortSignal) {
    const voice = this.#voice!, names = { left: koEn('왼쪽', 'left'), right: koEn('오른쪽', 'right') }, both = { left: a, right: b }; voice.way = way === 'against'; voice.mood(way === 'against' ? 'against' : 'warm'); await wait(500, run);
    if (!await voice.say([koEn('어느 쪽이 좋아?', 'Which one do you like?')], run)) return;
    const pick = async (yours: 'left' | 'right') => {
      const now = this.#again(), other = yours === 'left' ? 'right' : 'left', mine = way === 'with' ? yours : other; choose(yours); voice.quietly(); voice.turn(both[yours], 'near'); await wait(420, now);
      if (!await voice.say([way === 'with' ? koEn(`그치, 나도 [${names[mine]}].`, `Right, the [${names[mine]}] one for me too.`) : prefer === yours ? koEn(`사실 나도 그쪽인데, 오늘은 [${names[mine]}]ㅋㅋ`, `I am with you, really, but today it is the [${names[mine]}] one.`) : koEn(`아니, 난 [${names[mine]}]ㅋㅋ`, `No, the [${names[mine]}] one for me.`), sides[mine]], now, () => { voice.turn(both[mine], 'near'); voice.link(both[mine].at(.5, .5)); })) return;
      this.#reply(voice, now, [{ label: koEn('ㅋㅋ 알았어', 'Haha, okay'), run: () => void this.#leave() }, { label: koEn('이제 원래대로', 'Be yourself again'), run: () => { voice.way = false; void be(''); void this.#end(koEn('그래, 다시 내 맘대로 할게ㅋㅋ', 'Good, I will be myself again.')); } }], '');
    };
    this.#reply(voice, run, (['left', 'right'] as const).map(side => ({ label: names[side], run: () => void pick(side) })));
  }

  // --- what they choose goes against what they told it --------------------------------------
  #before?: { host: StarHost; work: string; chosen: Chosen; back?: () => void }; #settling = 0;
  /** Pairs it has looked at, so that each is spoken of once. */
  #known = new Set<string>();
  #chosen(host: StarHost): Chosen { const { model, size, seconds } = host.values(); return { ...(model ? { model } : {}), ...(size ? { size } : {}), ...(seconds ? { seconds: Math.round(seconds * 10) / 10 } : {}) }; }
  /** A press may change what the work is made with: how it was before it is kept until the hands are still. */
  #watch = () => {
    if (this.#voice || this.mind.quiet) return; const host = [...StarHost.here].find(host => host.free); if (!host || !host.settled) return;
    const work = host.work()?.id || ''; if (this.#before?.host !== host || this.#before.work !== work) this.#before = { host, work, chosen: this.#chosen(host), back: host.settled() };
    clearTimeout(this.#settling); this.#settling = window.setTimeout(() => void this.#settle(), SETTLED);
  };
  async #settle() {
    const was = this.#before; this.#before = undefined; if (!was || this.speaking || this.#resting || !was.host.free || (was.host.work()?.id || '') !== was.work) return;
    const now = this.#chosen(was.host), keys = (['model', 'size', 'seconds'] as const).filter(key => was.chosen[key] !== now[key] && was.chosen[key] !== undefined && now[key] !== undefined); if (!keys.length) return;
    const only = (all: Chosen) => Object.fromEntries(keys.map(key => [key, all[key]])) as Chosen, before = only(was.chosen), after = only(now), pair = JSON.stringify([was.work, before, after]); if (this.#known.has(pair)) return; this.#known.add(pair);
    const { signal } = this.#asking = new AbortController(), said = await notice(was.host.making, before, after, signal), same = () => was.host.free && JSON.stringify(only(this.#chosen(was.host))) === JSON.stringify(after); if (!said || signal.aborted || !same()) return;
    const on = await this.#out(was.host); if (!on) return; const { voice, signal: run } = on, { room } = was.host.place(); voice.mood('against'); voice.sit(this.#seat(voice, room && voice.onLayer(room)), 460); await wait(620, run);
    // (The light goes to the very value where it stands on its own.)
    const { values } = was.host.marks(), place = ([...values?.querySelectorAll('button') || []].find(button => Object.values(after).some(value => button.textContent!.includes(String(value)))) || values)?.getBoundingClientRect(), box = place?.width ? voice.onLayer(place) : undefined;
    if (!await voice.say([said.first, '*' + said.then], run, () => { if (box) voice.link({ x: box.x + box.w / 2, y: box.y - 6 }, undefined, 0); })) return;
    this.#reply(voice, run, [{ label: said.back, run: () => { was.back?.(); void this.#end(koEn('그치.', 'Right.'), { stay: 1000 }); } }, { label: said.once, run: () => void this.#end(koEn('알았어, 이번만.', 'Okay, just this once.'), { mood: 'warm', stay: 1000 }) },
      { label: said.now, run: () => { const kept = keepInMind(said.n, 'changed', said.text); void kept.then(done => this.#end(done ? koEn('오, 바뀌었네. 그렇게 고쳐 둘게.', 'Oh, it changed. I will remember it that way.') : koEn('어, 방금 건 못 고쳤어. 이따 다시 말해 줘.', 'I could not change that. Tell me again later.'))); } }]);
  }

  // --- talked to ---------------------------------------------------------------------------
  readonly #talk = new StarTalk();
  /** Called on any screen. `first`: their answer to what it has just said. */
  async talk(first = '') {
    await this.#leave(true); const host = [...StarHost.here].find(host => host.on), on = await this.#out(host || null, true); if (!on) return; const { voice, signal } = on;
    const seat = () => { const { room } = host?.place() || {}, seat = this.#seat(voice, room && voice.onLayer(room)); voice.sit({ ...seat, w: Math.max(seat.w, 330) }); };
    const scene = this.#scene = new StarTalking({ voice, host, talk: this.#talk, again: () => this.#again(), close: () => void this.#leave(), seat, hears: text => this.hears(text), quiet: () => this.mind.quiet, days: () => void this.days(),
      later: how => { if (how === 'now') this.#hushed = Date.now() + HUSHED; else this.#save(how === 'until'); } }); await scene.begin(signal, first);
  }
  #hushed = 0;
  /** The days they have had. */
  days(dream = false) { return this.#night((voice, again, close) => { const scene = new StarDays(voice, again, close, { known: () => void this.about(), taste: () => void this.taste() }); return { scene, begin: signal => scene.begin(signal, dream) }; }); }

  // --- asked what it knows of them -----------------------------------------------------------
  about() { return this.#night((voice, again, close) => { const scene = new StarKnown(voice, again, close); return { scene, begin: signal => scene.begin(signal) }; }); }
  /** What it likes itself. */
  taste() { return this.#night((voice, again, close) => { const scene = new StarTaste(voice, again, close); return { scene, begin: signal => scene.begin(signal) }; }); }
  /** How it is asked to be for today. */
  day(way: Way | '') { return this.#night((voice, again, close) => { const scene = new StarTaste(voice, again, close); return { scene, begin: signal => scene.day(way, signal) }; }); }
  /** Something said to it that it answers by itself, wherever it was written. */
  hears(text: string) {
    const way = forToday(text); return way !== undefined ? () => void this.day(way) : aboutMe(text) ? () => void this.about() : askTaste(text) ? () => void this.taste() : askDays(text) ? () => void this.days(/꿈|dream/i.test(text)) : askLooks(text) ? () => void this.looks() : undefined;
  }
  async #night(set: (voice: StarVoice, again: () => AbortSignal, close: () => void) => { scene: StarKnown | StarTaste | StarLooks | StarDays; begin: (signal: AbortSignal) => Promise<void> }) {
    await this.#leave(true); const on = await this.#out(null, true); if (!on) return; const { voice, signal } = on;
    const { scene, begin } = set(voice, () => this.#again(), () => void this.#leave()); this.#scene = scene; await begin(signal);
  }

  // --- quiet, and called --------------------------------------------------------------------
  #save(quiet: boolean) { void this.mind.turn(quiet).catch(() => this.mind.meet().then(() => this.#dim())); }
  async #quiet() { this.#save(true); if (this.#host?.speaking !== 'both') this.#voice!.pictures.forEach(shown => { shown.state = 'away'; }); await this.#end(koEn('알았어. 뒤에서 보고 있을게.', 'Okay. I will be watching from back here.'), { mood: 'still', stay: 900 }); }
  async #lively() { this.#save(false); await this.#end(koEn('진짜? 할 말 엄청 많았는데ㅋㅋ', 'Really? I had so much to say, haha.')); this.#wait = 0; }
  /** Pressed while it is quiet and has kept notes. `ask`: what pressing it does otherwise. */
  async called(ask: () => void) {
    if (!this.mind.quiet || !this.mind.notes.length) return false; const on = await this.#out(undefined, true); if (!on) return false; const { voice, signal } = on, { notes } = this.mind, count = notes.length;
    voice.mood('warm'); voice.sit(this.#seat(voice)); await wait(650, signal);
    const back = () => void this.#leave(), question = { label: koEn('물어볼 게 있어', 'I have a question'), run: () => void this.#leave(true).then(ask) };
    if (!await voice.say([koEn('응, 여기 있어.', 'Yes, I am here.'), koEn(`보면서 ${['', '하나', '두 가지', '세 가지'][count]} 적어 뒀는데, 들어 볼래?`, `I kept ${['', 'one thing', 'two things', 'three things'][count]} while watching. Want to hear?`)], signal)) return true;
    this.#reply(voice, signal, [{ label: koEn('응, 들려줘', 'Yes, tell me'), run: async () => {
      const run = this.#again(); voice.quietly(); voice.mood('seeking'); const said = await tell(notes, run); if (run.aborted) return; if (!said) return void this.#end(koEn('어, 지금은 말이 잘 안 나오네. 이따 다시 불러 줘.', 'I cannot find the words just now. Call me again later.'), { mood: 'still' });
      this.mind.notes = []; voice.mood('warm'); if (await voice.say(said.lines, run)) this.#reply(voice, run, [{ label: koEn('고마워', 'Thanks'), run: back }, question], 'lively');
    } }, question], 'lively');
    return true;
  }
}
export const starFriend = new StarFriend();
