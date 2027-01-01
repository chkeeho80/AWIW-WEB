// Today: the one thing it has to tell, large, with what can be said back to it. Where there is nothing yet, it says that, and waits.
import { html, nothing } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { replied, tellToday } from '../../data/star-home.ts';
import type { Came, Story } from '../../data/star-home.ts';
import { acts, dated, daysAgo, hold, large, linkOf, makeIt, picture, small } from './nest.ts';
import type { Act, Held, Nest } from './nest.ts';

export class Today {
  readonly #nest: Nest; readonly #came: () => Came; #told?: { story: Story; held?: Held }; #busy = false;
  constructor(nest: Nest, came: () => Came) { this.#nest = nest; this.#came = came; }
  async enter() {
    const nest = this.#nest, { strangers, paused } = this.#came();
    if (paused) return nest.show(() => html`${large([koEn('지난 일은 기억하지 말라고 해서', 'You asked me not to remember,'), koEn('꺼낼 얘기가 없어.', 'so I have nothing to tell.')], nest.place([1010, 400], [150, 760]))}${acts([{ label: koEn('다시 기억해도 돼', 'You may remember again'), go: true, run: () => { location.hash = '#settings/general?open=reminique'; } }, { label: koEn('그냥 얘기하자', 'Let us just talk'), run: () => nest.talk() }], nest.place([1010, 600], [150, 960]))}`);
    if (strangers) return nest.show(() => html`${large([koEn('아직 너를 잘 몰라.', 'I do not know you yet.'), koEn('뭐든 하나 만들어서 보여 줘.', 'Make something and show me.')], nest.place([1010, 400], [150, 760]))}${acts([{ label: koEn('그림 만들러 가기', 'Make a picture'), go: true, run: () => { location.hash = '#composer/image'; } }, { label: koEn('먼저 얘기부터 하자', 'Let us talk first'), run: () => nest.talk() }], nest.place([1010, 590], [150, 960]))}`);
    if (this.#told) return nest.show(this.#draw); return this.#tell(false);
  }
  async #tell(another: boolean) {
    const nest = this.#nest, { star } = nest; if (this.#busy) return; this.#busy = true; star.lively = true;
    try {
      const empty = nest.show(null), slow = setTimeout(() => { if (nest.here('today')) nest.say(koEn('잠깐, 뭐였더라…', 'Wait, what was it…'), 0); }, 2200), story = await tellToday(another, nest.signal), held = await hold(story?.pictures[0]); clearTimeout(slow); await empty;
      if (nest.signal.aborted) return; if (story) this.#told = { story, held }; if (!nest.here('today')) return;
      if (!story) { nest.say(koEn('지금은 꺼낼 얘기가 없네. 그냥 같이 있자.', 'Nothing to tell just now. Let us just sit here.')); return; }
      nest.say(story.lines.length ? '' : koEn('나 이거 보고 있었어.', 'I was looking at this one.')); await nest.show(this.#draw);
    } finally { this.#busy = false; star.lively = false; }
  }
  #label({ kind, at }: Story) {
    if (kind === 'dream') return daysAgo(at) < 2 ? koEn('어젯밤 꿈', 'Last night’s dream') : koEn(dated(at) + ' 꿈', 'A dream · ' + dated(at));
    if (kind === 'plan') return koEn('같이 하자고 한 것', 'What we said we would do'); if (kind === 'work') return koEn('예전에 만든 것 · ', 'Made before · ') + dated(at);
    return at > (this.#came().last || 0) ? koEn('네가 없는 동안 본 것', 'What I saw while you were away') : koEn('보고 마음에 남은 것', 'What stayed with me');
  }
  #draw = () => {
    const nest = this.#nest, { story, held } = this.#told!, { make, work, replies } = story, tall = nest.tall;
    const back = (at: number): Act[] => replies[at] ? [{ label: replies[at].label, run: () => { nest.star.flash(.5); nest.say(replies[at].back); void replied(story.id, at); } }] : [];
    const rows: Act[] = [...make ? [{ label: koEn('그거 만들어 보자', 'Let us make that'), go: true, run: () => makeIt(make) }] : work && story.kind === 'work' ? [{ label: koEn('그 작업 열기', 'Open that work'), go: true, run: () => { location.hash = linkOf(work)!; } }] : [], ...make || work ? back(1) : [...back(0), ...back(1)], { label: koEn('다른 얘기 해 줘', 'Tell me something else'), run: () => void this.#tell(true) }];
    return html`${held ? picture(nest, held, false, linkOf(work)) : nothing}${small(this.#label(story), nest.place([1010, 676], [150, 1170]))}${story.lines.length ? large(story.lines, nest.place([1010, 706, 890], [150, 1200, 860])) : nothing}${acts(rows, nest.place([1010, story.lines.length ? 890 : 730], [150, story.lines.length ? 1380 : 1230, tall ? 860 : undefined]))}`;
  };
}
