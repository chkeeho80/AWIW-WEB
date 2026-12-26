// The songs a music video can be made to: each as its own wave across the screen, heard while the pointer rests on it.
import { css, html } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Card, MvSong } from '../../data/director-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { readUiScale } from '../../../shared/ui-rect.js';
import { LEFT, WIDE, clock, drawWave, loudOf, pageOf, sung } from './mv-rules.ts';
import { DeskPart, deskStyles } from './part.ts';
import { soundOf } from './reel.ts';
import type { Heard } from './reel.ts';
import { shortStyles } from './short-styles.ts';
import { pulse } from './short-threads.ts';
import './since.ts';

const TOP = 84, HIGH = 100, FIRST = 230, FOOT = 938;
const TONES = [['--model-tone-5', '--model-tone-1'], ['--model-tone-8', '--model-tone-2'], ['--model-tone-3', '--model-tone-6'], ['--model-tone-4', '--model-tone-7']];
/** A song to choose: written here, or one the person brought. */
type Row = Pick<MvSong, 'card' | 'title' | 'about'>;
/** Four of them at most stand on the page, the one brought last among them. */
const MOST = 4, down = (count: number) => Math.min(236, (FOOT - FIRST) / count);

class MvSongs extends DeskPart {
  static properties = { over: { state: true }, picked: { state: true } };
  /** The song the pointer rests on, and the one that was pressed. */
  declare over: number;
  declare picked: number;
  static styles = [base, deskStyles, shortStyles, css`
    :host { position: absolute; z-index: var(--layer-canvas-tool); inset: 0; overflow: hidden; background: radial-gradient(60% 50% at 50% 60%, color-mix(in srgb, var(--canvas-sing) 6%, transparent), transparent 75%), var(--canvas-ground); user-select: none; }
    canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .song { position: absolute; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; transition: opacity .5s, transform .9s var(--ease-short); animation: arrive .8s var(--ease-short) both; animation-delay: calc(var(--i) * 110ms); }
    .song:disabled { cursor: default; } .song.gone { opacity: 0; }
    .song b { position: absolute; left: 0; top: 0; font-size: var(--font-size-short-end); letter-spacing: -.03em; line-height: 1.2; } .song span { position: absolute; left: 0; top: calc(var(--short) * 44); color: var(--canvas-soft); font-size: var(--font-size-short-lead); }
    .song em { position: absolute; right: 0; top: calc(var(--short) * 8); color: var(--canvas-soft); font-size: var(--font-size-short-lead); font-style: normal; font-variant-numeric: tabular-nums; transition: opacity .25s; }
    .song i { position: absolute; right: 0; top: calc(var(--short) * -2); padding: calc(var(--short) * 11) calc(var(--short) * 24); border-radius: var(--radius-pill); background: var(--canvas-accent); color: var(--canvas-on-accent); font-size: var(--font-size-short-lead); font-style: normal; font-weight: var(--weight-bold); opacity: 0; transform: translateY(6px); transition: opacity .3s, transform .3s var(--ease-short); }
    .song:enabled:is(:hover, :focus-visible) i { opacity: 1; transform: none; } .song:enabled:is(:hover, :focus-visible) em { opacity: 0; }
    .drop { position: absolute; display: flex; gap: calc(var(--short) * 24); color: var(--canvas-soft); font-size: var(--font-size-short-lead); } .drop button { padding: 0; border: 0; background: none; color: var(--canvas-ink); cursor: pointer; transition: color .2s; } .drop button:hover { color: var(--canvas-accent); }
    :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #frame = 0;
  #lit = [.5, .5, .5, .5];
  readonly #heard = new Map<string, Heard>();
  #leaveMoves?: () => void;
  constructor() { super(); this.over = this.picked = -1; }
  connectedCallback() { super.connectedCallback(); this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#leaveMoves?.(); cancelAnimationFrame(this.#frame); this.#frame = 0; this.#hush(); }
  get #songs(): Row[] {
    const { board } = this.desk, written = board?.short?.songs || [], own = (board?.nodes || []).filter(card => card.kind === 'audio' && card.mode === 'music' && (card.fileId || card.assetId) && !written.some(row => row.card === card.id));
    return [...written, ...own.slice(written.length - MOST).map(card => ({ card: card.id, title: card.title, about: sung('own') }))];
  }
  #card(row?: Row): Card | undefined { return row?.card ? this.desk.view.card(row.card) : undefined; }
  protected updated() {
    this.#frame ||= requestAnimationFrame(this.#draw);
    for (const row of this.#songs) { const card = this.#card(row), shown = card && this.desk.media(card); if (shown && !this.#heard.has(shown.key)) void soundOf(shown).then(heard => { if (heard) { this.#heard.set(shown.key, heard); this.requestUpdate(); } }); }
  }
  #hush() { const card = this.#card(this.#songs[this.over]); if (card && this.desk.songs.playing(card.id)) void this.desk.songs.toggle(card); }
  #rest(at: number) { if (this.picked >= 0 || at === this.over) return; this.#hush(); this.over = at; const card = this.#card(this.#songs[at]); if (card && this.desk.media(card)) void this.desk.songs.play(card); }
  #pick(at: number) { const card = this.#card(this.#songs[at]); if (!card || this.picked >= 0) return; this.#hush(); this.over = -1; this.picked = at; this.desk.boards.short({ do: 'song', nodeId: card.id }).catch(error => { this.picked = -1; this.desk.report(error); }); }

  #draw = (now: number) => {
    this.#frame = 0; const canvas = this.renderRoot.querySelector('canvas'), sharp = Math.min(2, devicePixelRatio * readUiScale(window)), width = Math.round(this.clientWidth * sharp), height = Math.round(this.clientHeight * sharp); if (!canvas || !this.isConnected || !width || !height) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const pen = canvas.getContext('2d')!, still = motionReduced(), { u, ox, oy } = pageOf(this.clientWidth, this.clientHeight), own = getComputedStyle(this), tone = (name: string) => own.getPropertyValue(name).trim(); pen.setTransform(sharp, 0, 0, sharp, 0, 0); pen.clearRect(0, 0, width, height);
    const songs = this.#songs, step = down(songs.length || 3), high = Math.min(HIGH, step - TOP - 14);
    for (let at = 0; at < (songs.length || 3); at += 1) {
      const card = this.#card(songs[at]), shown = card && this.desk.media(card), heard = shown && this.#heard.get(shown.key), wanted = this.picked >= 0 ? this.picked === at ? 1 : 0 : this.over === at ? 1 : .5; this.#lit[at] += (wanted - this.#lit[at]) * (still ? 1 : .14);
      const x = ox + LEFT * u, y = oy + (FIRST + at * step + TOP) * u, w = WIDE * u, h = high * u, colour = pen.createLinearGradient(x, 0, x + w, 0); colour.addColorStop(0, tone(TONES[at][0])); colour.addColorStop(1, tone(TONES[at][1])); pen.fillStyle = pen.strokeStyle = colour; pen.globalAlpha = this.#lit[at]; if (this.#lit[at] < .02) continue;
      if (heard) {
        drawWave(pen, loudOf({ wave: heard.peaks, seconds: heard.seconds }), [x, y, w, h], 0, heard.seconds);
        if (this.over === at) { const spot = x + this.desk.songs.time(card!.id) / heard.seconds * w; pen.globalAlpha = 1; pen.fillStyle = tone('--canvas-white'); pen.shadowColor = pen.fillStyle as string; pen.shadowBlur = 16 * u; pen.fillRect(spot, y, Math.max(1.5, 2 * u), h); pen.shadowBlur = 0; }
      } else {
        // A song not sung yet is a line; light runs along it while it is being sung.
        pen.globalAlpha *= .5; pen.lineWidth = Math.max(1, 1.4 * u); pen.beginPath(); pen.moveTo(x, y + h / 2); pen.lineTo(x + w, y + h / 2); pen.stroke();
        if (!still && (!card || this.desk.view.working(card))) for (let n = 0; n < 3; n += 1) pulse(pen, t => [x + w * t, y + h / 2 + Math.sin(t * 40 + now / 300) * h * .12 * Math.sin(Math.PI * t)], (now / 5200 + n / 3 + at * .21) % 1, { step: .008, width: 2.6 * u, alpha: .9 });
      }
    }
    pen.globalAlpha = 1; if (!still) this.#frame = requestAnimationFrame(this.#draw);
  };
  render() {
    const { desk } = this, { u, ox, oy } = pageOf(desk.surface.width, desk.surface.height), songs = this.#songs, asking = desk.boards.asks.running[0], thinking = !songs.length || Boolean(asking?.others), spot = (x: number, y: number) => `left:${ox + x * u}px;top:${oy + y * u}px`;
    return html`<canvas></canvas><div class="head" style=${spot(LEFT, 54)}><h1 class=${thinking ? 'shine' : ''}>${sung(thinking ? 'thinking' : 'which')}</h1><p>${thinking ? html`${desk.board?.short?.asked || asking?.text || desk.talk.starting}${asking ? html` <span class="ran"><awiw-canvas-since .from=${asking.at}></awiw-canvas-since></span>` : ''}` : sung('whichText')}</p></div>
      ${thinking ? '' : html`${repeat(songs, row => row.card || row.title, (row, at) => { const card = this.#card(row), shown = card && desk.media(card), heard = shown && this.#heard.get(shown.key), busy = card && desk.view.working(card);
        return html`<button type="button" class="song ${this.picked >= 0 && this.picked !== at ? 'gone' : ''}" ?disabled=${!shown || Boolean(asking)} style="${spot(LEFT, FIRST + at * down(songs.length))};width:${WIDE * u}px;height:${(down(songs.length) - 22) * u}px;--i:${at}" @pointerenter=${() => this.#rest(at)} @pointerleave=${() => { this.#hush(); this.over = -1; }} @focus=${(event: FocusEvent) => { if ((event.target as HTMLElement).matches(':focus-visible')) this.#rest(at); }} @click=${() => this.#pick(at)}>
          <b>${row.title}</b><span>${row.about}</span><em class=${busy ? 'shine' : ''}>${heard ? clock(heard.seconds) : sung(busy ? 'singing' : 'next')}</em><i>${sung('take')}</i></button>`; })}
        <div class="drop" style=${spot(LEFT, FOOT + 12)}><span>${sung('dropSong')}</span><button type="button" @click=${() => desk.bringOne('audio', card => desk.takeSong(card), true)}>${sung('fromFiles')}</button><button type="button" @click=${() => desk.bringOne('audio', card => desk.takeSong(card))}>${sung('fromLibrary')}</button></div>`}`;
  }
}
customElements.define('awiw-canvas-mv-songs', MvSongs);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-mv-songs': MvSongs } }
