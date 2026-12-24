// Which story a short is to tell, before its cuts: out of the one line that was asked run three threads of light, each a story from
// how it begins to how it ends. The chosen one straightens out, and its cuts open from it (short.ts).
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Ask, ShortStory } from '../../data/director-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import { STORIES } from '../../../shared/canvas-short.js';
import { DeskPart, deskStyles } from './part.ts';
import { HEADLINE } from './short-rules.ts';
import { shortStyles } from './short-styles.ts';
import { pulse } from './short-threads.ts';
import { words } from './short.ts';
import type { Point } from './surface.ts';
import './since.ts';

const TONES = ['--canvas-warm', '--canvas-voice', '--canvas-accent'];
/** In the units of a 1920 by 1080 screen: where the threads begin, where their stories stand, where they end, and where the cuts will open. */
const FROM = [132, 494], ROWS = [250, 494, 738], WORDS = 444, END = 1262, RIGHT = 1790, OPEN = 394, BEND = 270, STEPS = 120;
const soft = (t: number) => { const v = Math.min(1, Math.max(0, t)); return v * v * (3 - 2 * v); }, out = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

export class CanvasStories extends DeskPart {
  static properties = { pointed: { state: true }, picked: { state: true } };
  /** The story the pointer rests on; the one just pressed, until its request is there. */
  declare pointed: number;
  declare picked: number;
  static styles = [base, deskStyles, shortStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-tool); inset: 0; overflow: hidden; background: var(--canvas-ground); user-select: none; }
    canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .head .asked { display: flex; } .asked .what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .head i { color: var(--c); font-style: normal; }
    .story { position: absolute; width: calc(var(--short) * 1380); height: calc(var(--short) * 226); padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; word-break: keep-all; cursor: pointer; transition: opacity .5s; }
    .story > * { position: absolute; display: block; animation: come .9s var(--ease-short) both; animation-delay: var(--d); }
    .no { left: 0; top: calc(var(--short) * 32); color: var(--c); font-size: var(--font-size-short-text); }
    b { left: calc(var(--short) * 34); top: calc(var(--short) * 16); max-width: calc(var(--short) * 820); overflow: hidden; font-size: var(--font-size-short-story); font-weight: var(--weight-bold); letter-spacing: -.035em; line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; transform-origin: 0 100%; transition: transform .6s var(--ease-short); }
    .how { left: calc(var(--short) * 34); top: calc(var(--short) * 104); width: calc(var(--short) * 700); color: color-mix(in srgb, var(--canvas-ink) 78%, transparent); font-size: var(--font-size-short-how); line-height: 1.5; text-wrap: pretty; animation-delay: calc(var(--d) + .22s); transition: color .3s; }
    .end { left: calc(var(--short) * 880); top: calc(var(--short) * 86); width: calc(var(--short) * 490); color: var(--c); font-size: var(--font-size-short-end); font-weight: var(--weight-bold); letter-spacing: -.02em; line-height: 1.4; text-wrap: balance; transform: translateY(-50%); animation: light 1.2s var(--ease-short) both; animation-delay: calc(var(--d) + .75s); transition: text-shadow .4s; }
    .story.on b { transform: scale(1.07); } .story.on .how { color: var(--canvas-ink); } .story.on .end { text-shadow: 0 0 calc(var(--short) * 34) color-mix(in srgb, var(--c) 55%, transparent); }
    .story.off { opacity: .3; } .story.gone { opacity: 0; pointer-events: none; } .story:disabled { cursor: default; }
    .story.think :is(.how, .end) { animation: breathe 1s ease-in-out infinite alternate; }
    .at { position: absolute; animation: come .6s var(--ease-short) 1.3s both; } .at, .at .shine { font-size: var(--font-size-short-lead); }
    @keyframes come { from { opacity: 0; translate: calc(var(--short) * -26) 0; filter: blur(8px); } }
    @keyframes light { from { opacity: 0; filter: blur(14px) brightness(2); } }
    @keyframes breathe { from { opacity: .65; } to { opacity: .2; } }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #frame = 0;
  #born = 0;
  #phase = '';
  #lit = [1, 1, 1];
  #leaveMoves?: () => void;
  constructor() { super(); this.pointed = this.picked = -1; }
  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); cancelAnimationFrame(this.#frame); this.#frame = 0; }

  get #stories(): ShortStory[] { return this.desk.board?.short?.stories || []; }
  get #asking(): Ask | undefined { return this.desk.boards.asks.running[0]; }
  /** The story that is being cut up, or -1. */
  get #chosen() { const { pick } = this.#asking || {}; return typeof pick === 'number' ? pick : this.picked; }
  get #thinking() { return !this.#stories.length || Boolean(this.#asking?.others); }
  protected willUpdate() {
    if (this.#asking) this.picked = -1;
    const phase = this.#thinking ? 'think' : this.#chosen >= 0 ? 'chosen' : 'pick'; if (phase === this.#phase) return;
    // (The threads that came out while it was being thought up are those the stories then stand on.)
    if (!(phase === 'pick' && this.#phase === 'think')) this.#born = performance.now(); this.#phase = phase; if (phase !== 'pick') this.pointed = -1;
  }
  protected updated() { this.#frame ||= requestAnimationFrame(this.#draw); }
  async #pick(at: number) {
    if (this.#phase !== 'pick' || this.#asking) return; const { desk } = this, row = this.renderRoot.querySelectorAll('.story')[at]?.querySelector('b')?.getBoundingClientRect(); this.picked = at;
    desk.boards.short({ do: 'pick', story: at }).catch(error => { this.picked = -1; desk.report(error); });
    await this.updateComplete; const head = this.renderRoot.querySelector('.head'), to = head?.getBoundingClientRect(), scale = readUiScale(window);
    if (row && to && !motionReduced()) head!.animate([{ opacity: 0, transform: `translate(${(row.left - to.left) / scale}px, ${(row.top - to.top) / scale}px)` }, { opacity: 1, transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  }

  #draw = (now: number) => {
    this.#frame = 0; const canvas = this.renderRoot.querySelector('canvas'), sharp = Math.min(2, devicePixelRatio * readUiScale(window)), width = Math.round(this.clientWidth * sharp), height = Math.round(this.clientHeight * sharp); if (!canvas || !this.isConnected || !width || !height) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const pen = canvas.getContext('2d')!, still = motionReduced(), u = Math.min(this.clientWidth / 1920, this.clientHeight / 1080), ox = (this.clientWidth - 1920 * u) / 2, oy = (this.clientHeight - 1080 * u) / 2, age = still ? 9 : (now - this.#born) / 1000, thick = Math.max(.8, u), own = getComputedStyle(this), chosen = this.#chosen, flat = this.#phase === 'chosen' ? out((age - .25) / 1.3) : 0;
    pen.setTransform(sharp, 0, 0, sharp, 0, 0); pen.clearRect(0, 0, width, height); pen.lineCap = 'butt'; pen.globalCompositeOperation = 'lighter';
    // The threads stand still: only the light moves on them.
    const way = (at: number) => (t: number): Point => { const x = FROM[0] + (END + (RIGHT - END) * flat - FROM[0]) * t, y = FROM[1] + (ROWS[at] - FROM[1]) * soft((x - FROM[0]) / BEND); return [ox + x * u, oy + (y + (OPEN - y) * flat) * u]; };
    for (let at = 0; at < STORIES; at += 1) {
      const wanted = this.#phase === 'chosen' ? at === chosen ? 1.5 : 0 : this.pointed < 0 ? 1 : this.pointed === at ? 1.5 : .22, lit = this.#lit[at] += (wanted - this.#lit[at]) * (still ? 1 : .12); if (lit < .02) continue;
      const place = way(at), colour = own.getPropertyValue(TONES[at]).trim(), grown = this.#phase === 'chosen' ? 1 : out((age - at * .16) / 1.5), wide = thick * (1.6 + Math.max(0, lit - 1) * 2), quick = this.#phase === 'chosen' ? .33 : this.#phase === 'think' ? .24 : .11;
      pen.strokeStyle = pen.fillStyle = colour; pen.globalAlpha = Math.min(1, lit * .8) * .42; pen.lineWidth = wide; pen.beginPath(); pen.moveTo(...place(0)); for (let step = 1; step <= STEPS; step += 1) pen.lineTo(...place(grown * step / STEPS)); pen.stroke();
      if (!still) for (let light = 0; light < 3; light += 1) pulse(pen, place, (now / 1000 * quick + at * .29 + light / 3) % 1, { step: .013, width: wide * 1.7, alpha: Math.min(1, lit * .8), most: grown });
      if (flat) continue; const [x, y] = place(grown); pen.globalAlpha = Math.min(1, lit * .9); pen.shadowColor = colour; pen.shadowBlur = 24 * u; pen.beginPath(); pen.arc(x, y, 5.5 * u * (lit > 1.2 ? 1.4 : 1), 0, 7); pen.fill(); pen.shadowBlur = 0;
    }
    if (this.#phase !== 'chosen') { const [x, y] = way(1)(0), glow = pen.createRadialGradient(x, y, 0, x, y, 60 * u), warm = own.getPropertyValue(TONES[0]).trim(); glow.addColorStop(0, own.getPropertyValue('--canvas-white').trim()); glow.addColorStop(.12, `color-mix(in srgb, ${warm} 50%, transparent)`); glow.addColorStop(1, 'transparent'); pen.globalAlpha = .85; pen.fillStyle = glow; pen.fillRect(x - 60 * u, y - 60 * u, 120 * u, 120 * u); }
    if (!still) this.#frame = requestAnimationFrame(this.#draw);
  };

  render() {
    const { desk } = this, asking = this.#asking, chosen = this.#chosen, thinking = this.#thinking, u = Math.min(desk.surface.width / 1920, desk.surface.height / 1080), ox = (desk.surface.width - 1920 * u) / 2, oy = (desk.surface.height - 1080 * u) / 2, spot = (x: number, y: number) => `left:${ox + x * u}px;top:${oy + y * u}px`;
    const since = asking ? html` <span class="ran"><awiw-canvas-since .from=${asking.at}></awiw-canvas-since></span>` : '', one = this.#stories[chosen], asked = desk.board?.short?.asked || asking?.text || desk.talk.starting;
    // (Which of them was meant is known only when its number was said.)
    const meant = asking && !thinking && !one ? Number(/[1-3]/.exec(asking.text)?.[0] || 0) - 1 : -2;
    return html`<canvas></canvas>
      ${one ? html`<div class="head" style="${spot(130, HEADLINE - 30)};--c:var(${TONES[chosen]})"><h1>${one.title}</h1><p>${one.story} <i>${one.end}</i></p></div><div class="at" style=${spot(130, OPEN + 34)}><span class="shine">${words('writing')}</span>${since}</div>`
        : html`<div class="head" style=${spot(130, HEADLINE - 30)}><h1 class=${thinking ? 'shine' : ''}>${words(thinking ? 'thinking' : 'whichStory')}</h1><p class="asked"><span class="what">${asked}</span>${thinking ? since : ''}</p></div>`}
      ${thinking ? '' : repeat(this.#stories, row => row.title + row.story + row.end, (row, at) => html`<button type="button" class="story ${one ? 'gone' : this.pointed === at ? 'on' : this.pointed >= 0 ? 'off' : ''} ${meant === at || meant === -1 ? 'think' : ''}" ?disabled=${Boolean(one || asking)}
        style="${spot(WORDS - 34, ROWS[at] - 86)};--c:var(${TONES[at]});--d:${at * .16}s"
        @pointerenter=${() => { this.pointed = at; }} @pointerleave=${() => { this.pointed = -1; }} @focus=${() => { this.pointed = at; }} @blur=${() => { this.pointed = -1; }} @click=${() => void this.#pick(at)}><span class="no">${at + 1}</span><b>${row.title}</b><span class="how">${row.story}</span><span class="end">${row.end}</span></button>`)}`;
  }
}
customElements.define('awiw-canvas-stories', CanvasStories);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-stories': CanvasStories } }
