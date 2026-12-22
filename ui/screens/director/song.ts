// A song that videos are cut to, as its timeline: its shape, its bars and parts, the lines where they are sung, and the cuts —
// each a block from where its video begins to where the next one does. The bar at the bottom of the screen plays the same song.
import { css, html, svg } from 'lit';
import type { Card, Song } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { ICON } from './icons.ts';
import { deskStyles, DeskPart } from './part.ts';
import { clock } from './rules.ts';
import { hold } from './surface.ts';
import { tr } from './words.ts';

const cents = (value: number) => Math.round(value * 100) / 100;
const outlines = new WeakMap<number[], string>();
/** The sound's outline, mirrored about its middle, on a field one unit wide for each measured slot. */
const outline = (wave: number[]) => {
  const known = outlines.get(wave);
  if (known) return known;
  const half = (value: number) => Math.max(.6, value * 28), top = wave.map((value, i) => `L${i + .5} ${32 - half(value)}`), low = wave.map((value, i) => `L${i + .5} ${32 + half(value)}`).reverse();
  const drawn = `M0 32${top.join('')}L${wave.length} 32${low.join('')}Z`;
  outlines.set(wave, drawn);
  return drawn;
};
type Hold = { what: 'line' | 'cut'; index: number; edge: 'from' | 'to' | 'move'; x: number; per: number; from: number; to: number; now?: { from: number; to: number } };

class SongPart extends DeskPart {
  #quiet?: () => void;
  connectedCallback() { super.connectedCallback(); this.#quiet = this.desk.songs.follow(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#quiet?.(); }
}

export class CanvasSong extends SongPart {
  static properties = { card: { attribute: false }, held: { state: true } };
  declare card: Card;
  /** A line, or the beginning of a cut, being dragged along the song. */
  declare held: Hold | null;
  #moved = false;
  static styles = [base, deskStyles, css`
    :host { display: flex; flex-direction: column; gap: 6px; padding: 8px 0 10px; }
    .head { display: flex; align-items: center; gap: 12px; padding: 0 10px; color: var(--canvas-soft); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .head button { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: var(--radius-50pct); background: var(--canvas-ink); color: var(--canvas-card); cursor: pointer; }
    .head button svg { width: 12px; height: 12px; }
    .head b { color: var(--canvas-ink); font-weight: var(--weight-medium); }
    .saying { margin-left: auto; max-width: 60%; color: var(--canvas-ink); font-size: var(--font-size-14); font-weight: var(--weight-medium); }
    .lane { position: relative; cursor: pointer; }
    .lane > div { position: relative; }
    .lane > div > * { position: absolute; overflow: hidden; white-space: nowrap; }
    .ruler { height: 16px; border-bottom: 1px solid var(--canvas-line); }
    .ruler span { height: 16px; padding-left: 4px; border-left: 1px solid var(--canvas-line); color: var(--canvas-soft); font-size: var(--font-size-11); line-height: 14px; }
    .parts { height: 18px; }
    .parts span { top: 2px; height: 14px; padding: 0 5px; border-left: 2px solid var(--canvas-accent); background: color-mix(in srgb, var(--canvas-accent) 10%, transparent); color: var(--canvas-soft); font-size: var(--font-size-10); line-height: 14px; }
    .wave { width: 100%; height: 64px; fill: var(--canvas-soft); stroke: none; }
    .wave path { opacity: .5; } .wave rect { opacity: .28; }
    .lines { height: 26px; }
    .lines span { top: 2px; height: 22px; padding: 0 5px; border-radius: var(--radius-4); background: color-mix(in srgb, var(--canvas-ink) 9%, transparent); font-size: var(--font-size-12); line-height: 22px; text-overflow: ellipsis; cursor: grab; }
    .lines .about { border: 1px dashed color-mix(in srgb, var(--canvas-ink) 34%, transparent); background: none; line-height: 20px; }
    .lines .now { background: color-mix(in srgb, var(--canvas-accent) 34%, transparent); font-weight: var(--weight-medium); }
    .lines .held { z-index: var(--layer-canvas-2); outline: 1.5px solid var(--canvas-accent); }
    .lines i, .cuts i { position: absolute; top: 0; bottom: 0; width: 8px; cursor: ew-resize; }
    i.from { left: 0; } i.to { right: 0; }
    .cuts { height: 40px; margin-top: 4px; }
    .cuts button { display: flex; flex-direction: column; justify-content: center; gap: 1px; height: 40px; padding: 0 7px; border: 1px dashed var(--canvas-line); border-left: 2px solid var(--canvas-soft); border-radius: var(--radius-canvas-cut); background: color-mix(in srgb, var(--canvas-ink) 4%, transparent); font-size: var(--font-size-11); line-height: 1.2; text-align: left; cursor: pointer; }
    .cuts small { color: var(--canvas-soft); font-size: var(--font-size-11); }
    .cuts .made { border-style: solid; background: color-mix(in srgb, var(--canvas-ink) 9%, transparent); }
    .cuts .sung { border-left-color: var(--canvas-accent); }
    .cuts .sung.made { background: color-mix(in srgb, var(--canvas-accent) 16%, transparent); }
    .cuts .now { background: color-mix(in srgb, var(--canvas-accent) 30%, transparent); }
    .cuts .picked { outline: 2px solid var(--canvas-accent); outline-offset: -2px; }
    .needle { position: absolute; inset: 0 auto 0 0; width: 2px; margin-left: -1px; background: var(--canvas-now); pointer-events: none; }
    .needle::before { content: ""; position: absolute; top: 0; left: -5px; border: 6px solid transparent; border-top-color: var(--canvas-now); }
  `];

  get #song(): Song { return this.desk.songOf(this.card)!; }
  #note(song: Song) {
    const count = song.lines?.length || 0;
    if (song.timing === 'partly measured') return tr('songPartly', { count, about: song.lines!.filter(line => line.about).length });
    if (song.timing === 'measured') return song.notSung?.length ? tr('songCutShort', { count: song.notSung.length }) : tr('songTimed', { count });
    return tr(song.timing === 'no lyrics' ? 'songNoWords' : 'songNotTimed');
  }
  /** Pressed: a line or a cut's beginning is taken up; anywhere else the song goes there. (Decided when the press ends.) */
  #down(event: PointerEvent) {
    if (event.button !== 0) return;
    const lane = event.currentTarget as HTMLElement, target = event.target as HTMLElement, line = target.closest<HTMLElement>('[data-line]'), cut = target.closest<HTMLElement>('[data-cut]'), edge = target.matches('i') ? target.className as 'from' | 'to' : 'move';
    event.stopPropagation(); event.preventDefault(); this.#moved = false; lane.setPointerCapture(event.pointerId);
    const song = this.#song, x = event.clientX, per = song.seconds / lane.getBoundingClientRect().width;
    if (line) { const index = Number(line.dataset.line), { from, to } = song.lines![index]; this.held = { what: 'line', index, edge, x, per, from, to }; }
    else if (cut && edge === 'from') { const index = Number(cut.dataset.cut), cuts = this.desk.view.cutsOf(this.card); this.held = { what: 'cut', index, edge, x, per, from: cuts[index].at!, to: cuts[index + 1]?.at ?? song.seconds }; }
  }
  #move(event: PointerEvent) {
    const held = this.held;
    if (!held || !this.#moved && Math.abs(event.clientX - held.x) < 3) return;
    this.#moved = true;
    const shift = (event.clientX - held.x) * held.per, song = this.#song;
    let { from, to } = held;
    if (held.what === 'cut') from = hold(from + shift, this.desk.view.cutsOf(this.card)[held.index - 1].at! + 2, to - 2);
    else {
      const before = song.lines![held.index - 1], after = song.lines![held.index + 1], low = before ? before.from + .1 : 0, high = after ? after.to - .1 : song.seconds, length = to - from;
      if (held.edge === 'move') { from = hold(from + shift, low, high - length); to = Math.min(high, from + length); } else if (held.edge === 'from') from = hold(from + shift, low, to - .2); else to = hold(to + shift, from + .2, high);
    }
    this.held = { ...held, now: { from: cents(from), to: cents(to) } };
  }
  #up(event: PointerEvent) {
    const held = this.held, { desk, card } = this, now = held?.now, moved = this.#moved, song = this.#song, lane = event.currentTarget as HTMLElement;
    this.held = null; this.#moved = false;
    if (!lane.hasPointerCapture(event.pointerId) || event.type === 'pointercancel') return;
    const pressed = this.renderRoot instanceof ShadowRoot ? this.renderRoot.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-cut]') : null, cuts = desk.view.cutsOf(card);
    if (!moved) {
      // A block picks its cut, and the song goes to where that cut begins; anywhere else it plays from there.
      const cut = pressed && cuts[Number(pressed.dataset.cut)];
      if (cut) { desk.songs.seek(card, cut.at!); return desk.pick([cut.id]); }
      const { left, width } = lane.getBoundingClientRect();
      return void desk.songs.play(card, hold((event.clientX - left) / width * song.seconds, 0, song.seconds - .05));
    }
    if (!held || !now) return;
    if (held.what === 'line') return desk.go(desk.boards.setLine(card.id, held.index, now.from, now.to));
    // A cut that begins elsewhere is as long as the stretch to the next one; so is the cut before it.
    const cut = cuts[held.index], before = cuts[held.index - 1], whole = (value: number) => hold(Math.ceil(value - .001), 2, 15);
    desk.edit(() => { cut.at = now.from; cut.seconds = whole(held.to - now.from); before.seconds = whole(now.from - before.at!); });
  }
  render() {
    const { card, desk, held } = this, song = this.#song, total = song.seconds, wave = song.wave || [], time = desk.songs.time(card.id), on = desk.songs.playing(card.id), cuts = desk.view.cutsOf(card), step = total <= 45 ? 5 : total <= 150 ? 10 : 20;
    const span = (from: number, to: number) => `left:${hold(from / total, 0, 1) * 100}%;width:${hold((to - from) / total, 0, 1) * 100}%`;
    const saying = time > 0 ? (song.lines || []).findIndex(line => time >= line.from - .05 && time < line.to) : -1, playing = on ? cuts.filter(cut => cut.at! <= time + .02).at(-1) : null;
    const begins = cuts.map((cut, i) => held?.what === 'cut' && held.index === i && held.now ? held.now.from : cut.at!);
    return html`<div class="head"><button type="button" aria-label=${tr('songPlay')} @click=${() => desk.songs.toggle(card)}>${on ? ICON.pause : ICON.play}</button><b>${clock(time)} / ${clock(total)}</b>${song.bpm ? html`<span>${song.bpm} bpm</span>` : ''}
        <span>${this.#note(song)}</span>${song.unheard ? html`<span>${tr('songUnheard')}</span>` : ''}<span>${tr('songCuts', { count: cuts.length })}</span><span class="saying cut">${song.lines?.[saying]?.text || ''}</span></div>
      <div class="lane" data-free @pointerdown=${this.#down} @pointermove=${this.#move} @pointerup=${this.#up} @pointercancel=${this.#up}>
        <div class="ruler">${Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => html`<span style="left:${i * step / total * 100}%">${clock(i * step)}</span>`)}</div>
        <div class="parts">${(song.parts || []).map(part => html`<span style=${span(part.from, part.to)}>${part.name}</span>`)}</div>
        <svg class="wave" viewBox="0 0 ${wave.length || 1} 64" preserveAspectRatio="none" aria-hidden="true">${(song.bars || []).map(bar => this.#bar(bar / total * (wave.length || 1), (wave.length || 1) / card.w))}${wave.length ? this.#shape(outline(wave)) : ''}</svg>
        <div class="lines">${(song.lines || []).map((line, i) => { const mine = held?.what === 'line' && held.index === i && held.now, { from, to } = mine || line;
          return html`<span data-line=${i} class="${line.about ? 'about' : ''} ${i === saying ? 'now' : ''} ${mine ? 'held' : ''}" style=${span(from, to)} title="${clock(line.from)} ${line.text}${line.about ? ' · ' + tr('songAbout') : ''} — ${tr('songLineHint')}">${line.text}<i class="from"></i><i class="to"></i></span>`; })}</div>
        <div class="cuts">${cuts.map((cut, i) => { const until = begins[i + 1] ?? total;
          return html`<button type="button" data-cut=${i} class="${desk.view.made(cut) ? 'made' : ''} ${cut.sing ? 'sung' : ''} ${playing === cut ? 'now' : ''} ${desk.picked.has(cut.id) ? 'picked' : ''}" style=${span(begins[i], until)} title="${clock(begins[i])}–${clock(until)} ${desk.view.titleOf(cut)}">
            ${i ? html`<i class="from"></i>` : ''}<b>${cut.title.split(' ')[0] || i + 1}</b><small>${clock(begins[i])}${cut.sing ? ' ♪' : ''}</small></button>`; })}</div>
        <div class="needle" style="left:${Math.min(1, time / total) * 100}%"></div></div>`;
  }
  #bar(x: number, width: number) { return svg`<rect x=${x} width=${width} height="64"/>`; }
  #shape(d: string) { return svg`<path d=${d}/>`; }
}

/** The player that stays in view however far the board is moved: play, back to the start, the clock, the line being sung. */
export class CanvasTransport extends SongPart {
  static styles = [base, deskStyles, css`
    :host { display: flex; align-items: center; gap: 10px; max-width: calc(100% - 28px); padding: 7px 14px 7px 8px; border: 1px solid var(--canvas-line); border-radius: var(--radius-pill); background: var(--canvas-panel); box-shadow: var(--shadow-canvas-float); color: var(--canvas-soft); white-space: nowrap; }
    .lead { width: 34px; height: 34px; padding: 0; border-radius: var(--radius-50pct); }
    b { color: var(--canvas-ink); font-weight: var(--weight-medium); font-variant-numeric: tabular-nums; }
    .name { max-width: 220px; }
    .line { color: var(--canvas-ink); font-size: var(--font-size-15); font-weight: var(--weight-medium); }
  `];
  render() {
    const { songs } = this.desk, card = songs.active, song = card && this.desk.songOf(card);
    this.hidden = !song;
    if (!song) return '';
    const time = songs.time(card.id), on = songs.playing(card.id), line = time > 0 ? song.lines?.find(row => time >= row.from - .05 && time < row.to) : undefined;
    return html`<button type="button" class="btn plain square" aria-label=${tr('songStart')} title=${tr('songStart')} @click=${() => on ? songs.play(card, 0) : songs.seek(card, 0)}>⏮</button>
      <button type="button" class="btn lead" aria-label=${tr('songPlay')} @click=${() => songs.toggle(card)}>${on ? ICON.pause : ICON.play}</button>
      <b>${clock(time)} / ${clock(song.seconds)}</b><span class="name cut">${this.desk.view.titleOf(card)}</span><span class="line cut">${line?.text || ''}</span>`;
  }
}
customElements.define('awiw-canvas-song', CanvasSong);
customElements.define('awiw-canvas-transport', CanvasTransport);
declare global { interface HTMLElementTagNameMap { 'awiw-canvas-song': CanvasSong; 'awiw-canvas-transport': CanvasTransport } }
