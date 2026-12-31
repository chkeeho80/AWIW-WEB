// An AI at work on the board, seen as a hand with its name: it thinks where it was asked, draws the cards it lays down and joins
// their wires, stands by what is being made, asks leave in front of the card, and leaves its answer there until it is read.
// How it gets about is in ai-steps.ts.
import { css, html } from 'lit';
import { aiName } from '../../data/director-ai.ts';
import type { Ask } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { askStyles, doingOf, leaveOf, offersOf, quietOf, toneOf, whoOf } from './asking.ts';
import { Steps } from './ai-steps.ts';
import { DeskPart, deskStyles } from './part.ts';
import { isBusy, needsPerson } from './talk.ts';
import { tr } from './words.ts';
import './since.ts';

/** How long the words it was asked with are shown first, how long a look at its answer takes, and how long the answer stays after. */
const WORDS = 1500, LOOK = 400, READ = 1000;

export class CanvasAiHand extends DeskPart {
  static properties = { item: { attribute: false }, starting: { state: true } };
  declare item: Ask;
  /** Just asked: it takes the words with it. */
  declare starting: boolean;
  static styles = [base, deskStyles, askStyles, css`
    :host { --f: max(.68px, var(--short)); position: absolute; z-index: var(--layer-canvas-bar); inset: 0; overflow: hidden; pointer-events: none; }
    @container style(--motion:full) { :host { animation: come .3s both; } }
    .hand { position: absolute; left: 0; top: 0; will-change: transform; }
    .arrow { width: calc(var(--f) * 30); height: calc(var(--f) * 34); overflow: visible; fill: var(--tone); stroke: var(--canvas-ground); stroke-width: 1.6; transform-origin: 2px 2px; filter: drop-shadow(var(--shadow-hand-arrow)); }
    .tag { position: absolute; left: calc(var(--f) * 24); top: calc(var(--f) * 28); translate: var(--nudge, 0px 0px); overflow: hidden; border-radius: var(--radius-hand); background: var(--tone); color: var(--canvas-on-hand); box-shadow: var(--shadow-hand); font-size: var(--font-size-hand); word-break: keep-all; overflow-wrap: anywhere; pointer-events: auto; transition: width .45s var(--ease-board), height .45s var(--ease-board), background .3s; }
    :host([left]) .tag { left: auto; right: calc(var(--f) * -6); border-radius: var(--radius-hand-left); }
    :host([up]) .tag { top: auto; bottom: calc(100% + var(--f) * 3); } :host([up][edge]) .tag { bottom: calc(100% + var(--f) * 34); }
    :host([edge]) .tag { cursor: pointer; }
    .in { width: max-content; max-width: calc(var(--f) * 420); padding: calc(var(--f) * 7) calc(var(--f) * 15) calc(var(--f) * 8); font-weight: var(--weight-bold); line-height: 1.42; }
    .cut2 { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; font-weight: var(--weight-medium); }
    .now { white-space: nowrap; } awiw-canvas-since { margin-left: calc(var(--f) * 7); font-weight: var(--weight-medium); }
    .more { display: none; } .tag:hover .more, .tag:focus-within .more { display: block; } .more p { margin-bottom: calc(var(--f) * 5); }
    button { height: calc(var(--f) * 34); padding: 0 calc(var(--f) * 15); border: 0; border-radius: var(--radius-pill); background: var(--canvas-hand-press); color: inherit; font-size: var(--font-size-hand-small); font-weight: var(--weight-bold); white-space: nowrap; cursor: pointer; transition: background .2s, filter .2s; } button:hover { background: var(--canvas-hand-press-lit); }
    .more button { height: calc(var(--f) * 28); margin: calc(var(--f) * 5) 0 calc(var(--f) * 2) calc(var(--f) * -5); }
    .talk { background: var(--canvas-panel); color: var(--canvas-ink); } .talk .in { padding: calc(var(--f) * 12) calc(var(--f) * 18) calc(var(--f) * 13); }
    .say { max-height: calc(var(--f) * 260); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; white-space: pre-wrap; user-select: text; } .bad { color: var(--canvas-bad); }
    .talk .close { position: absolute; top: calc(var(--f) * 7); right: calc(var(--f) * 7); display: grid; place-items: center; width: calc(var(--f) * 28); height: calc(var(--f) * 28); padding: 0; background: none; color: var(--canvas-soft); } .talk .close:hover { color: var(--canvas-ink); } .close svg { width: calc(var(--f) * 12); fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; } .talk .say { padding-right: calc(var(--f) * 22); }
    .talk .row { gap: calc(var(--f) * 7); margin: calc(var(--f) * 9) 0 0 calc(var(--f) * -6); } .talk button { background: var(--canvas-field-lit); } .talk button:hover { background: var(--canvas-hover-lit); } .talk .btn { height: calc(var(--f) * 34); padding: 0 calc(var(--f) * 15); border: 0; border-radius: var(--radius-pill); font-size: var(--font-size-hand-small); font-weight: var(--weight-bold); } .talk button.lead { background: var(--tone); color: var(--canvas-on-hand); } .talk button.lead:hover { filter: brightness(1.1); }
    .talk .ask { gap: calc(var(--f) * 4); margin-top: calc(var(--f) * 6); padding: 0; border: 0; color: inherit; font-size: inherit; line-height: inherit; } .talk .ask ul { padding: 0; list-style: none; color: var(--canvas-soft); font-weight: var(--weight-medium); }
    .offer { width: calc(var(--f) * 380); margin-top: calc(var(--f) * 10); } .talk .offer button { height: auto; padding: 0; border-radius: var(--radius-10); }
    .sketch { position: absolute; left: 0; top: 0; border: 1.5px solid var(--tone); border-radius: var(--radius-10); }
    @keyframes come { from { opacity: 0; } }
    :host-context([data-motion=reduced]), :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  readonly #steps = new Steps(this);
  readonly #size = new ResizeObserver(() => this.#fit());
  #timer?: ReturnType<typeof setTimeout>;
  #looked = 0;
  get #tag() { return this.renderRoot.querySelector<HTMLElement>('.tag')!; }

  protected boardMoved() { this.#steps.moved(); }
  connectedCallback() {
    super.connectedCallback(); this.starting = Date.now() - Date.parse(this.item.at) < WORDS * 2 && isBusy(this.item); document.addEventListener('visibilitychange', this.#unseen);
    if (this.starting) this.#timer = setTimeout(() => { this.starting = false; }, WORDS);
    if (!this.desk.ai.providers) void this.desk.ai.load().then(() => this.requestUpdate());
  }
  disconnectedCallback() { super.disconnectedCallback(); clearTimeout(this.#timer); document.removeEventListener('visibilitychange', this.#unseen); this.#size.disconnect(); this.#steps.finish(); }
  #unseen = () => { if (document.hidden) this.#steps.finish(); };
  protected firstUpdated() { this.#size.observe(this.renderRoot.querySelector('.in')!); }
  protected updated() { if (this.hidden) this.#steps.finish(); this.#steps.look(); }
  /** The tag is as large as what stands in it, and grows to it. */
  #fit() { const inside = this.renderRoot.querySelector<HTMLElement>('.in')!; if (!inside.offsetWidth) return; this.#tag.style.width = inside.offsetWidth + 'px'; this.#tag.style.height = inside.offsetHeight + 'px'; this.#steps.sized([inside.offsetWidth, inside.offsetHeight]); }

  /** It is done and stands where its answer belongs. */
  get #ended() { return !isBusy(this.item) && !needsPerson(this.item); }
  #enter = () => { clearTimeout(this.#timer); this.starting = false; this.#looked = performance.now(); this.#steps.held(true); };
  #leave = () => { this.#steps.held(false); if (this.#ended && !this.#steps.acting && performance.now() - this.#looked > LOOK) this.#timer = setTimeout(() => { if (!this.#tag?.matches(':hover')) this.desk.talk.heard(this.item); }, READ); };
  /** At the edge of the screen a press only brings what it is at into sight; its buttons work there too. */
  #press = (event: Event) => { if (this.hasAttribute('edge') && !(event.target as Element).closest('button')) { event.stopPropagation(); this.#steps.bring(); } };
  #goOn = () => { const { talk } = this.desk, { item } = this; talk.heard(item); talk.open(item.cardIds, this.#steps.at, item.status === 'done' ? '' : item.text); };

  #answer() {
    const { desk, item } = this, { talk } = desk, bad = item.error || (item.status === 'failed' ? tr('aiFailed') : '');
    return html`<div class="say" role="status">${item.status === 'stopped' ? tr('aiStopped') : item.say || (bad ? '' : tr('aiAnswered'))}${bad ? html`<p class="bad">${bad}</p>` : ''}</div><button type="button" class="close" aria-label=${tr('close')} title=${tr('close')} @click=${() => talk.heard(item)}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5 10.5 10.5M10.5 1.5 1.5 10.5"/></svg></button>${offersOf(item, id => { talk.heard(item); desk.go(talk.take(item, id)); })}
      <div class="row">${talk.canRestore(item) ? html`<button type="button" @click=${() => { talk.heard(item); talk.restore(item); }}>${tr('aiRestore')}</button>` : ''}<button type="button" @click=${this.#goOn}>${tr(item.status === 'done' ? 'aiGoOn' : 'aiAgain')}</button></div>`;
  }
  #doing() {
    const { desk, item } = this;
    return html`<div class="more">${item.say ? html`<p class="cut2">${item.say}</p>` : ''}</div><span class="now">${doingOf(item)}<awiw-canvas-since .from=${item.at}></awiw-canvas-since></span><div class="more"><button type="button" @click=${() => desk.go(desk.boards.answerAsk(item.id, false))}>${tr('aiStop')}</button></div>`;
  }
  render() {
    const { desk, item } = this, { acting, early } = this.#steps, quiet = acting || this.#ended && early || desk.talk.turns().some(row => row.id === item.id), talks = !quiet && !this.starting && (this.#ended || needsPerson(item));
    return html`<div class="hand" style="--tone:${toneOf(item)}"><svg class="arrow" viewBox="0 0 30 34" aria-hidden="true"><path d="M2.5 2.5 L26 12.2 Q28.4 13.4 25.9 14.6 L16.6 18.2 Q15.3 18.8 14.8 20.1 L11.2 29.6 Q10 32 8.9 29.4 Z"/></svg>
      <div class="tag ${talks ? 'talk' : ''}" title=${talks ? '' : whoOf(desk, item)} @pointerenter=${this.#enter} @pointerleave=${this.#leave} @click=${{ handleEvent: this.#press, capture: true }}><div class="in">${this.starting ? html`<p class="cut2">${item.text}</p>` : quiet ? aiName(item.provider)
        : item.quiet ? quietOf(desk, item) : item.status === 'waiting' ? html`${item.say ? html`<div class="say">${item.say}</div>` : ''}${leaveOf(desk, item, go => { if (go) this.#steps.carry(); })}` : this.#ended ? this.#answer() : this.#doing()}</div></div></div>
      ${this.#steps.sketching ? html`<div class="sketch" style="--tone:${toneOf(item)}"></div>` : ''}`;
  }
}
customElements.define('awiw-canvas-ai-hand', CanvasAiHand);
