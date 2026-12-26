// The line under a short, the same from its stories to its film: say what should change, and the one thing to press next.
import { css, html } from 'lit';
import { choosingStory, isSong, nextOfShort, shortProgress } from '../../../shared/canvas-short.js';
import { base } from '../../parts/base.ts';
import { ICON } from './icons.ts';
import { DeskPart, deskStyles } from './part.ts';
import { sung } from './mv-rules.ts';
import type { CanvasMv } from './mv.ts';
import { words } from './short.ts';
import { isBusy } from './talk.ts';
import { askStyles, leaveOf } from './asking.ts';

class ShortBar extends DeskPart {
  static styles = [base, deskStyles, askStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-tool); left: 50%; bottom: calc(var(--short) * 38); display: flex; flex-direction: column; align-items: center; gap: 10px; max-width: calc(100% - 32px); transform: translateX(-50%); --tall: max(44px, calc(var(--short) * 62)); animation: rise .5s var(--ease-short) both; }
    .line { display: flex; align-items: center; gap: calc(var(--short) * 18); height: var(--tall); padding: 0 calc(var(--short) * 9) 0 calc(var(--short) * 26); border-radius: var(--radius-pill); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-line), var(--shadow-canvas-panel); }
    input { width: max(300px, calc(var(--short) * 520)); min-width: 0; padding: 0; border: 0; background: none; font-size: var(--font-size-short-text); text-overflow: ellipsis; }
    input:focus-visible { outline: none; } input::placeholder { color: var(--canvas-soft); opacity: 1; }
    button { border: 0; background: none; cursor: pointer; }
    .cards { padding: 6px 2px; color: var(--canvas-soft); font-size: var(--font-size-short-small); white-space: nowrap; transition: color .2s; } .cards:hover { color: var(--canvas-ink); }
    .toggle { display: flex; align-items: center; gap: 9px; padding: 6px 2px; color: var(--canvas-soft); font-size: var(--font-size-short-small); white-space: nowrap; transition: color .2s; }
    .toggle::before { content: ''; width: 30px; height: 18px; flex: none; border-radius: var(--radius-pill); background: radial-gradient(circle at 9px 9px, var(--canvas-ground) 6px, transparent 6.6px) no-repeat, var(--canvas-soft); transition: background-color .2s, background-position .25s var(--ease-short); }
    .toggle[aria-checked=true] { color: var(--canvas-ink); } .toggle[aria-checked=true]::before { background-color: var(--canvas-accent); background-position: 12px 0; }
    .next { position: relative; display: flex; align-items: center; gap: 8px; height: calc(var(--tall) - max(12px, var(--short) * 16)); padding: 0 calc(var(--short) * 26); overflow: hidden; border-radius: var(--radius-pill); background: var(--canvas-accent); color: var(--canvas-on-accent); font-size: var(--font-size-short-text); font-weight: var(--weight-bold); white-space: nowrap; font-variant-numeric: tabular-nums; transition: background .3s, transform .2s, color .3s; }
    .next:hover:not(:disabled) { transform: translateY(-1px); } .next:disabled { cursor: default; }
    .next.busy, .next.quiet, .next:disabled { background: var(--canvas-hover); color: var(--canvas-ink); } .next.waits { background: color-mix(in srgb, var(--canvas-warm) 18%, transparent); color: var(--canvas-warm); }
    .next i { position: absolute; inset: 0 auto 0 0; width: calc(var(--done) * 100%); background: color-mix(in srgb, var(--canvas-accent) 34%, transparent); transition: width .8s var(--ease-short); }
    .next span { position: relative; } .next svg { position: relative; width: 14px; height: 14px; }
    .said { display: flex; align-items: flex-start; gap: 10px; max-width: min(100%, max(720px, var(--short) * 1100)); max-height: 7.2em; padding: 11px 14px 11px 18px; overflow: auto; scrollbar-width: none; border-radius: var(--radius-18); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-line), var(--shadow-canvas-float); font-size: var(--font-size-short-text); line-height: 1.5; white-space: pre-wrap; user-select: text; animation: rise .4s var(--ease-short) both; }
    .said.waits { flex-direction: column; max-height: none; } .said .ask { border: 0; padding: 0; } .said .ask button { position: static; }
    .said.bad { color: var(--canvas-bad); } .said button { position: sticky; top: 0; flex: none; padding: 0 4px; color: var(--canvas-soft); font-size: var(--font-size-18); line-height: 1.2; } .said button:hover { color: var(--canvas-ink); }
    .hear { display: grid; place-items: center; width: calc(var(--tall) - max(12px, var(--short) * 16)); aspect-ratio: 1; flex: none; margin-left: calc(var(--short) * -16); padding: 0; border-radius: var(--radius-50pct); background: var(--canvas-hover); transition: background .2s; } .hear:hover { background: color-mix(in srgb, var(--canvas-ink) 18%, transparent); }
    .answers { white-space: nowrap; color: var(--canvas-accent); font-size: var(--font-size-short-small); font-weight: var(--weight-medium); animation: beat 1.8s ease-in-out infinite; }
    @keyframes rise { from { opacity: 0; translate: 0 14px; } }
    @keyframes beat { 50% { opacity: .45; } }
    :host-context([data-motion=reduced]), :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  /** What was said before this was opened is not said again; nor what was put away. */
  #since = Date.now();
  #heard = '';
  #leaveMoves?: () => void;
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); }
  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate()); void this.desk.ai.load().catch(() => {}); }
  #say = () => {
    const field = this.renderRoot.querySelector('input')!, said = field.value.trim(), { desk } = this; if (!said) return field.focus();
    field.value = ''; this.#heard = desk.boards.asks.items.at(-1)?.id || '';
    void desk.talk.ask(said, [...desk.picked]).catch(error => { field.value ||= said; desk.report(error); });
  };
  /** What the AI said last, or what stopped the making. */
  #said() {
    const { desk } = this, short = desk.board!.short!, last = desk.boards.asks.items.at(-1), waits = desk.boards.asks.running.find(item => item.status === 'waiting'), key = short.trouble ? 'trouble:' + short.trouble : last?.id || '';
    const text = short.trouble || last && Date.parse(last.at) + (last.took || 0) * 1000 > this.#since - 5000 && (last.error || last.say) || '';
    // (What would take a card away waits for a yes.)
    if (waits) return html`<div class="said waits"><span>${waits.say}</span>${leaveOf(desk, waits)}</div>`;
    if (!text || key === this.#heard || desk.boards.asks.running.length) return '';
    return html`<div class="said ${short.trouble || last?.error ? 'bad' : ''}"><span>${text}</span><button type="button" aria-label=${words('close')} @click=${() => { this.#heard = key; this.requestUpdate(); }}>×</button></div>`;
  }
  #button(label: unknown, act: (() => unknown) | null, cls = '', done = 0) { return html`<button type="button" class="next ${cls}" style="--done:${done}" ?disabled=${!act} @click=${act}>${done ? html`<i></i>` : ''}<span>${label}</span>${cls === 'busy' ? ICON.stop : ''}</button>`; }
  /** The one thing to press while a music video is no cards yet: its songs, then its cuts. */
  #nextOnSong(): unknown {
    const { desk } = this, board = desk.board!, short = board.short!, writing = desk.boards.asks.running.find(isBusy), step = board.state?.short?.step, ask = (body: Parameters<typeof desk.boards.short>[0]) => () => desk.go(desk.boards.short(body)), halt = writing ? () => desk.go(desk.boards.answerAsk(writing.id, false)) : ask({ do: 'stop' });
    if (!short.song) return writing ? this.#button(words('stop'), halt, 'busy') : html`${short.songs && !step && short.songs.some(row => { const card = row.card && desk.view.card(row.card); return card && !desk.media(card); }) ? this.#button(sung('goOn'), ask({ do: 'sing' })) : ''}${this.#button(sung('others'), ask({ do: 'others' }), 'quiet')}`;
    if (step === 'measure' || writing) return this.#button(sung(!writing ? 'listening' : short.cuts.length ? 'rewriting' : 'writing'), halt, 'busy');
    if (!short.cuts.length) return this.#button(sung('cutAgain'), ask({ do: 'song', nodeId: short.song }));
    return this.#button(sung('make'), () => { this.#heard = desk.boards.asks.items.at(-1)?.id || ''; desk.go(desk.boards.short({ do: 'lay', make: true })); });
  }
  #next() {
    const { desk } = this, board = desk.board!, short = board.short!, { asks } = desk.boards, writing = asks.running.find(isBusy), now = board.state?.short, stop = () => desk.go(desk.boards.short({ do: 'stop' }));
    if (isSong(short) && !short.laid) return this.#nextOnSong();
    if (choosingStory(short)) return writing ? this.#button(words('stop'), () => desk.go(desk.boards.answerAsk(writing.id, false)), 'busy') : this.#button(words('others'), () => desk.go(desk.boards.short({ do: 'others' })), 'quiet');
    if (!short.laid) return writing ? this.#button(words(writing.status === 'checking' ? 'reading' : 'rewriting'), () => desk.go(desk.boards.answerAsk(writing.id, false)), 'busy') : this.#button(words('lay'), short.cuts.length && !desk.laying ? () => { this.#heard = desk.boards.asks.items.at(-1)?.id || ''; desk.go(desk.layShort()); } : null);
    if (now?.step === 'words' || now?.step === 'looks') return this.#button(words(now.step), stop, 'busy');
    const next = nextOfShort(board), { all, made } = shortProgress(board), card = desk.view.card(now?.nodeId);
    if (now) return this.#button(now.step === 'again' ? words('again') : card?.id === short.film ? words('film') : card?.kind === 'video' ? words('cuts', { n: Math.min(all, made + 1), of: all }) : words('materials'), stop, 'busy', (made + .02) / (all + 1));
    if (next?.wait) return this.#button(words(desk.view.card(next.wait[0])?.kind === 'character' ? 'face' : 'place'), null, 'waits');
    if (!next && short.film && desk.view.card(short.film) && made) return this.#button(isSong(short) ? sung('watch') : words('play'), () => { desk.playing = desk.playing ? '' : short.film!; desk.paint(); });
    return this.#button(words(board.takes && Object.keys(board.takes).length ? 'goOn' : 'make'), all && next ? () => desk.go(desk.boards.short({ do: 'make' })) : null);
  }
  render() {
    const { desk } = this, short = desk.board?.short, asking = desk.boards.asks.running.find(isBusy), mv = isSong(short), first = !short || asking?.others || !mv && asking?.pick !== undefined && !short.cuts.length ? asking : undefined;
    // (Nothing can be said while stories or cuts are being written.)
    if (!short || first) return first ? this.#button(words('stop'), () => desk.go(desk.boards.answerAsk(first.id, false)), 'busy') : '';
    const answers = short.laid && desk.boards.asks.running.some(isBusy), sings = mv && short.laid, plan = mv && desk.planning && short.cuts.length ? (this.getRootNode() as ShadowRoot).querySelector<CanvasMv>('awiw-canvas-mv') : null, hint = mv && !short.laid ? sung(short.song ? 'say' : 'saySong') : words(choosingStory(short) ? 'sayStory' : !short.laid ? 'sayPlan' : desk.board!.state?.short ? 'sayMaking' : 'sayLaid');
    return html`${this.#said()}<div class="line">${plan ? html`<button type="button" class="hear" aria-label=${sung(plan.playing ? 'hush' : 'hear')} title=${sung(plan.playing ? 'hush' : 'hear')} @click=${() => plan.hear()}>${plan.playing ? ICON.pause : ICON.play}</button>` : ''}<input maxlength="1200" placeholder=${hint} aria-label=${hint} ?disabled=${!short.laid && desk.boards.asks.running.length > 0} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); this.#say(); } }}>
      ${answers ? html`<span class="answers">${words('answering')}</span>` : ''}
      ${sings ? html`<button type="button" class="cards" @click=${() => { desk.asCards = !desk.asCards; desk.toFit = desk.asCards ? {} : null; desk.paint(); }}>${sung(desk.asCards ? 'back' : 'cards')}</button>` : ''}${short.laid ? html`<button type="button" class="toggle" role="switch" aria-checked=${short.again ? 'true' : 'false'} title=${words('retryHint')} @click=${() => desk.go(desk.boards.short({ do: 'set', again: !short.again }))}>${words('retry')}</button>` : ''}${this.#next()}</div>`;
  }
}
customElements.define('awiw-canvas-short-bar', ShortBar);
