// The words of one film beside its picture: title and description written in place, who can see it, the small print as one sentence, and
// how it was seen. What was changed waits here (also while other films are looked at) until it is sent.
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { koEn as L } from '../../../shared/i18n.js';
import { dailyViews, filmDetail, type ChannelFilm } from '../../data/youtube.ts';
import { failureOf, isAbort } from '../../data/live.ts';
import type { YoutubeFeature } from '../../data/settings-types.ts';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import '../../parts/word-menu/word-menu.ts';
import { CATEGORIES, changes, draftOf, lacksAi, missing, newDraft, tagsIn, upload, type Draft } from './draft.ts';
import { isBusy, send, sending, type Sending } from './sending.ts';
import { categoryName, dayOf, momentOf, number, privacyName, whyOf } from './words.ts';

/** The film on show: one of the channel, or a library video that is not there yet. */
export type Shown = { id: string; title: string; film: ChannelFilm | null };
/** What was changed and not sent yet, by film. */
const waiting = new Map<string, Draft>();

export class ChannelFilmPage extends LitElement {
  static properties = { shown: { attribute: false }, channelId: {}, films: { attribute: false }, can: { attribute: false }, was: { state: true }, draft: { state: true }, days: { state: true }, problem: { state: true }, tagging: { state: true }, now: { state: true } };
  declare shown: Shown;
  declare channelId: string;
  declare films: readonly ChannelFilm[];
  declare can: Partial<Record<YoutubeFeature, boolean>>;
  /** As YouTube has it; null until it was read, and for a film that is not there. */
  declare private was: Draft | null;
  declare private draft: Draft | null;
  declare private days: number[];
  declare private problem: string;
  declare private tagging: boolean;
  declare private now: Sending | null;
  #reads = new AbortController();
  #stop?: () => void;

  constructor() { super(); this.was = null; this.draft = null; this.days = []; this.problem = ''; this.tagging = false; this.now = null; this.films = []; this.can = {}; }
  connectedCallback() {
    super.connectedCallback();
    this.#stop = sending.subscribe(now => { const ended = now?.state === 'done' && this.now?.state !== 'done' && now.film === this.shown?.id; this.now = now; if (ended && !now.left.length) { waiting.delete(now.film); if (this.shown.film) void this.#read(); } });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#stop?.(); this.#reads.abort(); }

  static styles = [base, controls, css`
    :host { display: flex; flex-direction: column; justify-content: safe center; overflow: hidden auto; scrollbar-width: none; max-width: 860px; padding: 40px 0 40px 72px; font-size: var(--font-size-16); }
    :host > * { flex: none; }
    h2, .about { outline: 0; caret-color: var(--color-accent); overflow-wrap: anywhere; }
    h2 { margin: 0 0 20px; font-size: var(--font-size-channel-title); font-weight: var(--weight-medium); line-height: 1.22; letter-spacing: -.025em; }
    :host([wide]) { padding-left: 52px; } :host([wide]) h2 { font-size: var(--font-size-channel-title-wide); }
    .about { flex: 0 1 auto; min-height: 60px; margin: 0 0 20px; padding-bottom: 14px; overflow: hidden auto; scrollbar-width: thin; scrollbar-color: var(--color-scrollbar) transparent; white-space: pre-wrap; line-height: 1.7; color: color-mix(in srgb, var(--color-ink) 82%, transparent);
      mask: linear-gradient(var(--color-ink) calc(100% - 26px), transparent); }
    :is(h2, .about):empty::before { content: attr(data-empty); color: var(--color-ink-faint); }
    .who { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 24px; margin-bottom: 12px; font-size: var(--font-size-20); }
    .who button { color: var(--color-ink-subtle); transition: color var(--duration-fast); }
    .who button:is(:hover, [aria-pressed=true]) { color: var(--color-ink); } .who button[aria-pressed=true] { font-weight: var(--weight-medium); }
    .who button:disabled { opacity: 1; } .who button:disabled:not([aria-pressed=true]) { display: none; }
    input { border: 0; outline: 0; padding: 0; background: none; color: var(--color-accent); font: inherit; color-scheme: dark; }
    .print { margin-bottom: 34px; color: var(--color-ink-subtle); } .print > button { color: var(--color-ink); font-weight: var(--weight-medium); } .print > button:hover { color: var(--color-accent); }
    .print input { display: block; width: 100%; margin-top: 10px; } .print input::placeholder { color: var(--color-ink-faint); }
    .seen { display: flex; align-items: baseline; gap: 18px; color: var(--color-ink-muted); } .seen b { margin-right: 4px; font-size: var(--font-size-24); font-weight: var(--weight-medium); color: var(--color-ink); }
    svg { display: block; width: 100%; height: 56px; margin-top: 12px; overflow: visible; } path { fill: none; stroke: var(--color-ink-subtle); stroke-width: 1.4; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
    .end { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-top: 30px; color: var(--color-ink-muted); }
    .end a, .end .primary { height: 46px; } .end a { display: inline-flex; align-items: center; padding: 0 24px; border-radius: var(--radius-pill); background: var(--color-raised-2); color: var(--color-ink); text-decoration: none; transition: background var(--duration-fast); } .end a:hover { background: var(--color-raised-3); }
    .bad { color: var(--color-danger); } .more { color: var(--color-accent); }
    @media (max-height: 820px) { :host { padding-block: 22px; } h2, :host([wide]) h2 { font-size: var(--font-size-24); margin-bottom: 12px; } .about { font-size: var(--font-size-15); } svg { display: none; } .print { margin-bottom: 20px; } .end { margin-top: 18px; } .who { font-size: var(--font-size-18); } }
  `];

  /** Made afresh for each film. */
  protected willUpdate() {
    if (this.hasUpdated) return;
    const { id, title, film } = this.shown;
    this.draft = film ? null : waiting.get(id) ?? newDraft(title, this.films);
    if (film) void this.#read();
  }
  protected updated(changed: PropertyValues) {
    // Written in place: the words are put there first and when YouTube's answer comes, never while writing.
    if (changed.has('was')) {
      const put = (selector: string, words: string) => { const place = this.renderRoot.querySelector<HTMLElement>(selector)!; if (place.textContent !== words) place.textContent = words; place.scrollTop = 0; };
      put('h2', this.draft?.title ?? this.shown.title); put('.about', this.draft?.description ?? this.shown.film?.description ?? '');
    }
  }
  async #read() {
    const { id, film } = this.shown, { signal } = this.#reads;
    const from = film!.videoPublishedAt ?? film!.publishedAt;
    if (this.can.analytics && from) void dailyViews(id, from, signal).then(days => { this.days = days; }, () => { /* The number above the line is there without it. */ });
    try { const was = draftOf(await filmDetail(id, signal)); this.draft = waiting.get(id) ?? was; this.was = was; this.problem = ''; }
    catch (error) { if (!isAbort(error)) this.problem = whyOf(failureOf(error).code) || L('이 영상의 자세한 내용을 읽지 못했어요.', 'The details of this video could not be read.'); }
  }
  #set(next: Partial<Draft>) { if (!this.draft) return; this.draft = { ...this.draft, ...next }; waiting.set(this.shown.id, this.draft); }
  #steps() {
    const { shown, was, draft } = this;
    return !draft ? [] : !shown.film ? [upload(shown.id, this.channelId, draft)] : was ? changes(shown.id, was, draft) : [];
  }

  render() {
    const { shown, draft, was } = this, { film } = shown, mine = this.now?.film === shown.id ? this.now : null, sent = mine?.state === 'done' && !film;
    const may = film ? this.can.manage : this.can.upload, open = Boolean(draft && may && !(mine && isBusy()) && !sent), choices = ['public', 'unlisted', 'private', ...(!film || was && ['private', 'scheduled'].includes(was.privacy) ? ['scheduled'] : [])] as Draft['privacy'][];
    const when = film?.videoPublishedAt ?? film?.publishedAt, most = Math.max(1, ...this.days), words = (selector: 'title' | 'description', most: number) => (event: Event) => {
      const place = event.currentTarget as HTMLElement; if (!place.textContent?.trim()) place.textContent = '';
      this.#set({ [selector]: (place.textContent ?? '').slice(0, most) });
    };
    return html`<h2 contenteditable=${open ? 'plaintext-only' : 'false'} role="textbox" aria-label=${L('제목', 'Title')} spellcheck="false" data-empty=${L('제목을 적어 주세요', 'Write a title')}
        @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) event.preventDefault(); }} @input=${words('title', 200)}></h2>
      <div class="about" contenteditable=${open ? 'plaintext-only' : 'false'} role="textbox" aria-multiline="true" aria-label=${L('설명', 'Description')} spellcheck="false" data-empty=${open ? L('무엇을 만든 작품인지 적어 주세요', 'Say what this is') : ''} @input=${words('description', 6000)}></div>
      ${!draft ? nothing : html`<div class="who" role="group" aria-label=${L('누가 볼 수 있나', 'Who can see it')}>${choices.map(id => html`<button type="button" data-privacy=${id} aria-pressed=${String(draft.privacy === id)} ?disabled=${!open} @click=${() => this.#set({ privacy: id })}>${privacyName(id)}</button>`)}
          ${draft.privacy === 'scheduled' ? html`<input type="datetime-local" aria-label=${L('공개되는 때', 'Goes public')} .value=${draft.time} ?disabled=${!open} @input=${(event: Event) => this.#set({ time: (event.target as HTMLInputElement).value })}>` : nothing}</div>
        <div class="print">${[
          film || !open ? categoryName(draft.category) : this.#word(draft.category, CATEGORIES.map(id => [id, categoryName(id)]), category => this.#set({ category })),
          this.#word(draft.ai === null ? '' : draft.ai ? 'yes' : 'no', [['yes', L('AI로 만든 작품', 'made with AI')], ['no', L('AI 표시 없음', 'no AI label')]], value => this.#set({ ai: value === 'yes' }), open, L('AI 표시는 YouTube에서 확인', 'AI label: see YouTube')),
          this.#word(draft.kids ? 'yes' : 'no', [['no', L('아동용 아님', 'not for kids')], ['yes', L('아동용', 'made for kids')]], value => this.#set({ kids: value === 'yes' }), open),
          html`<button type="button" data-tags aria-expanded=${String(this.tagging)} @click=${() => { this.tagging = !this.tagging; }}>${draft.tags.length ? L(`태그 ${draft.tags.length}개`, `${draft.tags.length} tags`) : L('태그 없음', 'no tags')}</button>`,
        ].filter(Boolean).map((part, index) => html`${index ? ', ' : ''}${part}`)}
          ${this.tagging ? html`<input data-tag-words .value=${draft.tags.join(', ')} ?disabled=${!open} placeholder=${L('쉼표로 나눠 적어요', 'Separate them with commas')} aria-label=${L('태그', 'Tags')} @change=${(event: Event) => this.#set({ tags: tagsIn((event.target as HTMLInputElement).value) })}>` : nothing}</div>`}
      ${film ? html`<div class="seen"><span><b>${number(film.viewCount)}</b>${L('번 봄', 'views')}</span><span>${L('좋아요', 'Likes')} ${number(film.likeCount)}</span>${film.publishAt ? html`<span>${L(`${momentOf(film.publishAt)} 공개 예정`, `goes public ${momentOf(film.publishAt)}`)}</span>` : when ? html`<span>${dayOf(when)}</span>` : nothing}</div>
        ${this.days.length > 2 ? html`<svg viewBox="0 0 100 92" preserveAspectRatio="none" role="img" aria-label=${L('날마다 본 횟수', 'Views each day')}><path d=${'M' + this.days.map((views, index) => `${(index / (this.days.length - 1) * 100).toFixed(2)} ${(88 - views / most * 84).toFixed(1)}`).join('L')}></path></svg>` : nothing}` : nothing}
      <div class="end">${this.#end(mine, Boolean(may))}</div>`;
  }
  #word(value: string, options: string[][], pick: (value: string) => void, open = true, unknown = '') {
    const label = options.find(([id]) => id === value)?.[1] ?? unknown;
    return open ? html`<awiw-word-menu .value=${value} .label=${label} .options=${options.map(([id, name]) => ({ id: id!, label: name! }))} @awiw-pick=${(event: CustomEvent<{ value: string }>) => pick(event.detail.value)}></awiw-word-menu>` : label;
  }
  /** The one thing to press, and how the last sending went. */
  #end(mine: Sending | null, may: boolean) {
    const { shown, draft } = this, { film } = shown, watch = (id: string) => html`<a href=${`https://www.youtube.com/watch?v=${encodeURIComponent(id)}`} target="_blank" rel="noopener noreferrer">${L('YouTube에서 보기', 'See it on YouTube')}</a>`;
    const settings = html`<a href="#settings/youtube">${L('설정의 YouTube', 'YouTube in Settings')}</a>`;
    if (this.problem) return html`<span class="bad" role="alert">${this.problem}</span><button type="button" class="word" @click=${() => void this.#read()}>${L('다시 읽기', 'Read again')}</button>`;
    if (mine?.state === 'asking') return html`<span role="status">${L('보낼 내용을 확인하는 중…', 'Checking what will be sent…')}</span>`;
    if (mine?.state === 'review') return html`<button type="button" class="primary" data-review @click=${() => this.dispatchEvent(new CustomEvent('review'))}>${L('보낼 내용 보기', 'See what will be sent')}</button><span role="status">${L('아직 보내지 않았어요.', 'Nothing was sent yet.')}</span>`;
    if (mine?.state === 'sending') {
      const { bytesSent = 0, totalBytes = 0 } = mine.job ?? {};
      return html`<span role="status">${film ? L('YouTube에 보내는 중…', 'Sending to YouTube…') : totalBytes && bytesSent ? L(`올리는 중 ${Math.floor(bytesSent / totalBytes * 100)}%`, `Uploading ${Math.floor(bytesSent / totalBytes * 100)}%`) : L('올리는 중…', 'Uploading…')}</span><span>${L('다른 화면으로 가도 계속돼요.', 'It goes on when you leave this page.')}</span>`;
    }
    if (mine?.state === 'done' && !film) return html`<span role="status">${L('올렸어요.', 'Uploaded.')}</span>${mine.job?.result?.videoId ? watch(mine.job.result.videoId) : nothing}`;
    const ended = mine?.state === 'failed' ? html`<span class="bad" role="alert">${whyOf(mine.code) || L('YouTube가 받지 않았어요. 바뀐 것은 없어요.', 'YouTube did not take it. Nothing was changed.')}</span>`
      : mine?.state === 'unsure' ? html`<span class="bad" role="alert">${L('보냈지만 답을 받지 못했어요. 다시 보내기 전에 YouTube에서 확인해 주세요.', 'It was sent, but no answer came. Look on YouTube before sending again.')} ${whyOf(mine.code)}</span>` : nothing;
    const steps = this.#steps();
    if (film && !steps.length) return html`${watch(shown.id)}${mine?.state === 'done' ? html`<span role="status">${L('바꿨어요.', 'Changed.')}</span>` : may ? ended : html`<span>${L('글을 고치려면 콘텐츠 관리를 허용해 주세요:', 'To change its words, allow managing content:')}</span>${settings}`}`;
    if (!may) return html`<span>${L('올리려면 영상 올리기를 허용해 주세요:', 'To upload, allow uploading videos:')}</span>${settings}`;
    const lacks = draft && missing(draft), other = !mine && isBusy();
    const why = other ? L('먼저 보낸 것이 끝나야 해요.', 'What was sent before has to finish first.') : lacks === 'title' ? L('제목을 적어 주세요.', 'Write a title.') : lacks === 'signs' ? L('YouTube는 < 와 > 를 받지 않아요.', 'YouTube does not take < and >.')
      : lacks === 'long' ? L('제목은 100자, 설명은 5,000바이트까지예요.', 'A title takes 100 letters, a description 5,000 bytes.') : lacks === 'tags' ? L('태그가 너무 길어요.', 'The tags are too long.') : lacks === 'time' ? L('앞으로 올 시각을 골라 주세요.', 'Choose a time to come.')
      : lacksAi(steps, draft!) ? L('AI로 만든 작품인지도 골라 주세요. YouTube가 지금 표시를 알려 주지 않아서 함께 보내야 해요.', 'Choose the AI label too: YouTube does not tell the present one, so it has to be sent along.') : '';
    const label = film ? L('바꾼 것 보내기', 'Send the changes') : { public: L('공개로 올리기', 'Upload as public'), unlisted: L('일부 공개로 올리기', 'Upload as unlisted'), private: L('비공개로 올리기', 'Upload as private'), scheduled: L('예약해서 올리기', 'Upload with a release time') }[draft!.privacy];
    return html`<button type="button" class="primary" data-send ?disabled=${Boolean(why)} @click=${() => send(shown.id, steps)}>${label}</button>
      ${film ? html`<button type="button" class="quiet" data-undo @click=${() => { waiting.delete(shown.id); this.draft = this.was; this.was = { ...this.was! }; }}>${L('되돌리기', 'Undo')}</button>` : nothing}${why ? html`<span>${why}</span>` : ended}`;
  }
}
customElements.define('awiw-channel-film', ChannelFilmPage);
