// A joining card's edit panel, at the bottom of the canvas: its videos cut by hand to the frame and put in order. Below lie the videos in
// their order, each as long as the film uses of it; above, the picked one at its whole length with its start and its end. The screen
// shows the very frame the moved end stands on. What is chosen is the card's own "skip" and "keep", the same the AI sets.
import { css, html } from 'lit';
import type { PropertyValues } from 'lit';
import type { Card } from '../../data/director-types.ts';
import { base } from '../../parts/base.ts';
import { joinStale } from '../../../shared/director-joined.js';
import { readUiScale } from '../../../shared/ui-rect.js';
import { BottomPanel, deskStyles } from './part.ts';
import { hold } from './surface.ts';
import { makeThumbs, THUMBS, thumbsOf } from './thumbs.ts';
import { tr } from './words.ts';

/** The shortest a video is used for, in seconds. */
const LEAST = .5;
type Edge = 'in' | 'out';
/** Where the film's use of a video begins and ends, in frames (the end not included). */
type Span = { card: Card; url: string; fps: number; frames: number; first: number; end: number; seconds: number; guessed: boolean };
type Lift = { id: string; x: number; dx: number; to: number; moved: boolean };

export class CanvasTrimPanel extends BottomPanel {
  static styles = [base, deskStyles, BottomPanel.panel, css`
    :host { z-index: var(--layer-canvas-top); left: 72px; right: 0; bottom: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; height: clamp(340px, 52vh, 600px); border: 1px solid var(--canvas-line); border-width: 1px 0 0 1px; border-radius: var(--radius-18) 0 0 0; animation: rise .32s var(--ease-out); }
    header { display: flex; align-items: center; gap: 12px; padding: 14px 72px 8px 20px; font-size: var(--font-size-12); }
    b { font-weight: var(--weight-bold); } header b { font-size: var(--font-size-14); white-space: nowrap; }
    .soft { color: var(--canvas-soft); font-size: var(--font-size-12); font-variant-numeric: tabular-nums; }
    header .btn, .move { border: 0; background: var(--canvas-hover); }
    header .btn { height: 32px; padding: 0 13px; border-radius: var(--radius-10); }
    header .join, header .join:hover:not(:disabled) { background: var(--canvas-accent); color: var(--canvas-on-accent); font-weight: var(--weight-bold); }
    .join.stale::after { content: ''; width: 7px; height: 7px; border-radius: var(--radius-50pct); background: currentColor; animation: beat 1.6s ease-in-out infinite; }
    header .shut { width: 32px; padding: 0; background: transparent; color: var(--canvas-soft); font-size: var(--font-size-18); }
    .none { padding: 10px 20px; color: var(--canvas-soft); }
    .middle { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 22px; min-height: 0; padding: 4px 72px 6px 20px; }
    .screen { position: relative; height: clamp(140px, 24vh, 300px); margin-bottom: 7px; aspect-ratio: 16 / 9; overflow: hidden; border-radius: var(--radius-12); background: var(--canvas-black); }
    video { display: block; width: 100%; height: 100%; object-fit: contain; }
    .tag { position: absolute; left: 10px; top: 10px; padding: 3px 9px; border-radius: var(--radius-pill); background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-12); font-variant-numeric: tabular-nums; }
    .tag.in { background: var(--canvas-cut-in); color: var(--canvas-on-accent); } .tag.out { background: var(--canvas-cut-out); color: var(--canvas-on-accent); }
    .work { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
    .name { display: flex; align-items: baseline; gap: 12px; min-width: 0; } .name b { max-width: 40%; }
    .strip { position: relative; height: clamp(86px, 12vh, 140px); overflow: hidden; border-radius: var(--radius-10); background: var(--canvas-card); cursor: pointer; touch-action: none; }
    .thumbs { position: absolute; inset: 0 0 16px; display: flex; gap: 2px; pointer-events: none; }
    .thumbs img { flex: 1 1 0; min-width: 0; height: 100%; object-fit: cover; } .thumbs i { flex: 1 1 0; }
    canvas { position: absolute; left: 0; bottom: 0; width: 100%; height: 16px; pointer-events: none; }
    .shade, .kept { position: absolute; top: 0; bottom: 16px; pointer-events: none; } .shade { background: color-mix(in srgb, var(--canvas-ground) 74%, transparent); }
    .kept { border: solid var(--canvas-accent); border-width: 2px 0; }
    .hover { position: absolute; top: 0; bottom: 16px; left: var(--hover); width: 1px; background: var(--canvas-white); opacity: 0; pointer-events: none; } .strip:hover .hover { opacity: .55; }
    .in { --edge: var(--canvas-cut-in); } .out { --edge: var(--canvas-cut-out); }
    .edge { position: absolute; z-index: var(--layer-canvas-2); top: 0; bottom: 16px; display: flex; justify-content: center; width: 16px; margin-left: -8px; cursor: ew-resize; }
    .edge::before { content: ''; width: 4px; border-radius: var(--radius-2); background: var(--edge); transition: width var(--duration-fast); }
    .edge:hover::before, .edge.live::before { width: 6px; }
    .flag { position: absolute; top: 5px; padding: 2px 7px; border-radius: var(--radius-6); background: var(--edge); color: var(--canvas-on-accent); font-size: var(--font-size-11); font-weight: var(--weight-bold); white-space: nowrap; pointer-events: none; }
    .in .flag { left: 11px; } .out .flag { right: 11px; }
    .nudges { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; }
    .nudge { display: flex; align-items: center; gap: 6px; padding: 2px 4px 2px 8px; border-radius: var(--radius-12); color: var(--canvas-soft); font-size: var(--font-size-12); font-variant-numeric: tabular-nums; cursor: pointer; }
    .nudge.live { background: var(--canvas-hover); color: var(--canvas-ink); }
    .nudge i { width: 9px; height: 9px; border-radius: var(--radius-50pct); background: var(--edge); } .nudge span { min-width: 140px; }
    .step { width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--radius-9); background: var(--canvas-hover); color: var(--canvas-ink); font-size: var(--font-size-16); line-height: 1; cursor: pointer; }
    .step:hover { background: var(--canvas-accent-soft); color: var(--canvas-accent); }
    .end { margin-left: auto; }
    footer { padding: 6px 72px 14px 20px; }
    .order { display: flex; align-items: center; gap: 14px; min-height: 28px; margin-bottom: 6px; color: var(--canvas-soft); font-size: var(--font-size-12); }
    .order b { color: var(--canvas-ink); } .order em { color: var(--canvas-accent); font-style: normal; }
    .move { height: 26px; color: var(--canvas-ink); margin-left: 4px; padding: 0 11px; border-radius: var(--radius-8); cursor: pointer; } .move:disabled { opacity: .3; cursor: default; }
    .film { position: relative; display: flex; gap: 3px; height: clamp(64px, 9vh, 100px); }
    .clip { position: relative; min-width: 34px; overflow: hidden; border-radius: var(--radius-9); background: var(--canvas-card); box-shadow: var(--shadow-canvas-line); cursor: grab; touch-action: none; transition: transform .35s var(--ease-out); }
    .clip .thumbs { inset: 0; gap: 0; }
    .clip::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: var(--shadow-canvas-line); pointer-events: none; }
    .clip.on::after { border: 2px solid var(--canvas-accent); box-shadow: none; }
    .clip.lifted { z-index: var(--layer-canvas-3); opacity: .92; cursor: grabbing; transition: none; }
    .clip .cut { position: absolute; left: 7px; right: 7px; bottom: 5px; color: var(--canvas-white); font-size: var(--font-size-11); pointer-events: none; }
    .number, .left { position: absolute; top: 5px; left: 6px; min-width: 18px; padding: 0 5px; border-radius: var(--radius-9); background: var(--canvas-shade); color: var(--canvas-white); font-size: var(--font-size-11); line-height: 18px; text-align: center; font-variant-numeric: tabular-nums; pointer-events: none; }
    .on .number { background: var(--canvas-accent); color: var(--canvas-on-accent); } .left { left: auto; right: 6px; color: var(--canvas-cut-out); font-size: var(--font-size-10); }
    .needle { position: absolute; z-index: var(--layer-canvas-3); top: -6px; bottom: -6px; width: 2px; border-radius: var(--radius-2); background: var(--canvas-white); pointer-events: none; }
    @keyframes rise { from { transform: translateY(36px); opacity: 0; } }
    @keyframes beat { 50% { opacity: .3; } }
    :host-context([data-motion=reduced]), :host-context([data-motion=reduced]) * { animation: none; transition: none; }
  `];
  #pick = '';
  #edge: Edge = 'in';
  #facts: Awaited<ReturnType<typeof this.desk.boards.clipFacts>> = {};
  #asked = new Set<string>();
  #reading = false;
  #dragging = false;
  #lift: Lift | null = null;
  #playing: { index: number; frame: number } | null = null;
  #roomed = '';
  #shown = '';
  constructor() {
    super();
    this.addEventListener('pointermove', this.#move); this.addEventListener('pointerup', this.#up); this.addEventListener('pointercancel', this.#up);
  }
  disconnectedCallback() { super.disconnectedCallback(); cancelAnimationFrame(this.#playing?.frame || 0); }
  protected get live() { return !!this.desk.view.card(this.desk.trimming); }

  get #join() { return this.desk.view.card(this.desk.trimming)!; }
  get #spans(): Span[] {
    const { desk } = this, { view } = desk;
    return view.inputs(this.#join).filter(card => card.kind === 'video' && !card.ambience && view.live(card) && desk.media(card)?.kind === 'video').map(card => {
      // Its frames and rate as read from the file; until then what the engine made, else 24 a second.
      const own = view.result(card), read = this.#facts[card.id], length = own?.seconds || 5, made = own?.engine?.frames, rate = made ? Math.round(made / length) : 24;
      const fps = read?.fps || (rate >= 8 && rate <= 120 ? rate : 24), frames = read?.frames || made || Math.round(length * 24), first = hold(card.skip ?? Math.round(own?.lead || 0), 0, frames - 1);
      const end = card.keep ? Math.min(frames, first + Math.max(1, Math.round(card.keep * fps))) : frames;
      return { card, url: desk.media(card)!.url, fps, frames, first, end, seconds: (end - first) / fps, guessed: !read };
    });
  }
  #of(spans: Span[]) { return spans.find(row => row.card.id === this.#pick) || spans[0]; }
  get #video() { return this.renderRoot.querySelector('video'); }
  protected willUpdate() { const spans = this.live ? this.#spans : []; if (!spans.some(row => row.card.id === this.#pick)) { this.#pick = spans[0]?.card.id || ''; this.#edge = 'in'; } void this.#read(spans); }
  protected updated(changed: PropertyValues) {
    super.updated(changed);
    const { trimming, surface } = this.desk;
    if (this.#roomed !== trimming) { this.#roomed = trimming; surface.makeRoom(trimming, 12, surface.free); }
    this.#ticks(); if (!this.#playing) this.#showEdge();
  }
  async #read(spans: Span[]) {
    const fresh = spans.filter(row => !this.#asked.has(row.card.id));
    if (!fresh.length) return;
    fresh.forEach(row => this.#asked.add(row.card.id)); this.#reading = true;
    try { Object.assign(this.#facts, await this.desk.boards.clipFacts(fresh.map(row => row.card.id))); } catch (error) { this.desk.report(error); }
    this.#reading = false; this.requestUpdate();
    for (const { url } of fresh) { if (!this.isConnected) return; await makeThumbs(url, () => this.requestUpdate()); }
  }
  #close() { this.desk.trimming = ''; this.desk.paint(); }

  // --- the screen ----------------------------------------------------------
  #load(url: string, then: () => void) {
    const video = this.#video!;
    if (this.#shown === url && video.readyState >= 1) return then();
    if (this.#shown !== url) { this.#shown = url; video.src = url; }
    video.addEventListener('loadedmetadata', then, { once: true });
  }
  /** The frame the chosen end stands on: the first one used, or the last. */
  #showEdge() {
    const row = this.#of(this.#spans), video = this.#video;
    if (!row || !video) { this.#shown = ''; return; }
    const at = ((this.#edge === 'in' ? row.first : row.end - 1) + .5) / row.fps;
    video.muted = true; video.pause();
    this.#load(row.url, () => { if (!this.#playing && Math.abs(video.currentTime - at) > .001) video.currentTime = at; });
  }
  /** Every video from its start to its end as edited, one after the other: only to see it, nothing is joined. */
  #play(index = 0) {
    const row = this.#spans[index], video = this.#video;
    cancelAnimationFrame(this.#playing?.frame || 0);
    if (!row || !video) return this.#stop();
    const playing = this.#playing = { index, frame: 0 };
    video.muted = false; this.requestUpdate();
    this.#load(row.url, () => { if (this.#playing !== playing) return; video.currentTime = (row.first + .5) / row.fps; void video.play().catch(() => {}); playing.frame = requestAnimationFrame(this.#tick); });
  }
  #tick = () => {
    const playing = this.#playing, spans = this.#spans, row = playing && spans[playing.index], video = this.#video;
    if (!playing || !row || !video) return this.#stop();
    if (video.currentTime >= (row.end - .5) / row.fps && !video.seeking) return this.#play(playing.index + 1);
    playing.frame = requestAnimationFrame(this.#tick); this.requestUpdate();
  };
  #stop() { if (!this.#playing) return; cancelAnimationFrame(this.#playing.frame); this.#playing = null; this.requestUpdate(); }

  // --- changing it ---------------------------------------------------------
  #setEdge(edge: Edge, frame: number) {
    const row = this.#of(this.#spans), { card, fps, frames } = row, least = Math.max(1, Math.ceil(LEAST * fps)), lead = Math.round(this.desk.view.result(card)?.lead || 0);
    const first = edge === 'in' ? hold(Math.round(frame), 0, row.end - least) : row.first, end = edge === 'out' ? Math.min(frames, Math.max(Math.round(frame), first + least)) : row.end;
    if (first === lead && (card.skip === undefined || !lead)) delete card.skip; else card.skip = first;
    if (end >= frames) delete card.keep; else card.keep = Math.round((end - first) / fps * 1000) / 1000;
    this.#edge = edge; this.desk.boards.touch(); this.requestUpdate();
  }
  #nudge(edge: Edge, by: number) { this.#stop(); const row = this.#of(this.#spans); this.desk.boards.checkpoint(); this.#setEdge(edge, (edge === 'in' ? row.first : row.end) + by); }
  #reset() { this.#stop(); this.desk.edit(() => { for (const { card } of this.#spans) { delete card.skip; delete card.keep; } }); }
  #place(id: string, to: number) { const ids = this.#spans.map(row => row.card.id), at = ids.indexOf(id); if (at < 0 || to === at || !ids[to]) return; ids.splice(to, 0, ...ids.splice(at, 1)); this.desk.orderClips(this.#join, ids); }
  key(event: KeyboardEvent) {
    const by = { ',': -1, '<': -1, '.': 1, '>': 1 }[event.key], row = this.#of(this.#spans);
    if (event.key === 'Escape') this.#close(); else if (by && row) this.#nudge(this.#edge, by * (event.shiftKey ? Math.round(row.fps) : 1)); else return false;
    event.preventDefault();
    return true;
  }

  // --- the hands -----------------------------------------------------------
  #frameAt(event: PointerEvent) { const rect = this.renderRoot.querySelector('.strip')!.getBoundingClientRect(); return (event.clientX - rect.left) / rect.width * this.#of(this.#spans).frames; }
  /** An end taken by its handle stays until moved; a press elsewhere brings the nearer end to that frame. */
  #press(event: PointerEvent) {
    if (event.button) return;
    event.preventDefault(); this.#stop();
    const row = this.#of(this.#spans), frame = this.#frameAt(event), held = (event.composedPath()[0] as HTMLElement).dataset.edge as Edge | undefined;
    this.desk.boards.checkpoint(); this.#dragging = true; this.setPointerCapture(event.pointerId);
    if (held) { this.#edge = held; this.requestUpdate(); } else this.#setEdge(Math.abs(frame - row.first) <= Math.abs(frame - row.end) ? 'in' : 'out', frame);
  }
  #raise(event: PointerEvent, id: string, at: number) {
    if (event.button) return;
    event.preventDefault(); this.#stop(); this.setPointerCapture(event.pointerId); this.#lift = { id, x: event.clientX, dx: 0, to: at, moved: false };
  }
  #move = (event: PointerEvent) => {
    if (this.#dragging) return this.#setEdge(this.#edge, this.#frameAt(event));
    const lift = this.#lift;
    if (!lift) return;
    const across = event.clientX - lift.x;
    if (!lift.moved && Math.abs(across) <= 4) return;
    // It goes where its middle passes the middle of another, each measured where it stands at rest.
    const clips = [...this.renderRoot.querySelectorAll<HTMLElement>('.clip')], from = this.#spans.findIndex(row => row.card.id === lift.id), middle = (clip: HTMLElement) => clip.offsetLeft + clip.offsetWidth / 2;
    lift.moved = true; lift.dx = across / readUiScale(window);
    const now = middle(clips[from]) + lift.dx;
    lift.to = from; clips.forEach((clip, at) => { if (at > from && now > middle(clip)) lift.to = at; if (at < from && now < middle(clip)) lift.to = Math.min(lift.to, at); });
    this.requestUpdate();
  };
  #up = () => {
    const lift = this.#lift;
    if (this.#dragging) { this.#dragging = false; return this.desk.paint(); }
    if (!lift) return;
    this.#lift = null;
    if (lift.moved) this.#place(lift.id, lift.to); else if (this.#pick !== lift.id) { this.#pick = lift.id; this.#edge = 'in'; }
    this.requestUpdate();
  };

  // --- what is drawn -------------------------------------------------------
  #thumbs(url: string, count: number, from = 0, to = 1) { const list = thumbsOf(url); return html`<span class="thumbs">${Array.from({ length: count }, (_, at) => { const src = list[Math.min(THUMBS - 1, Math.floor((from + (to - from) * (at + .5) / count) * THUMBS))]; return src ? html`<img src=${src} alt="">` : html`<i></i>`; })}</span>`; }
  /** A line for every frame (every few when they are too close), longer at the whole seconds. */
  #ticks() {
    const canvas = this.renderRoot.querySelector('canvas'), row = this.#of(this.#spans), draw = canvas?.getContext('2d');
    if (!canvas || !row || !draw) return;
    const { frames, fps } = row, width = canvas.width = Math.max(1, canvas.clientWidth * 2);
    canvas.height = 32; draw.fillStyle = getComputedStyle(this).color; draw.font = '600 17px system-ui, sans-serif';
    for (let frame = 0; frame <= frames; frame += Math.max(1, Math.ceil(frames / width))) {
      const x = frame / frames * width, whole = frame % Math.round(fps) === 0;
      draw.globalAlpha = whole ? .6 : .2; draw.fillRect(x, whole ? 0 : 18, whole ? 2 : 1, whole ? 18 : 8);
      if (whole && frame) draw.fillText(Math.round(frame / fps) + tr('trimSecUnit'), x + 5, 30);
    }
  }
  #sec = (frames: number, fps: number) => (frames / fps).toFixed(2);
  /** One screen for both: the frame an end stands on, and the film as it plays. */
  #screen(spans: Span[], row: Span) {
    const playing = this.#playing, now = playing && spans[playing.index], time = this.#video?.currentTime || 0, start = this.#edge === 'in', sum = (rows: Span[]) => rows.reduce((all, item) => all + item.seconds, 0);
    const tag = now ? `${(sum(spans.slice(0, playing!.index)) + Math.max(0, time - now.first / now.fps)).toFixed(2)} / ${sum(spans).toFixed(2)}${tr('trimSecUnit')}` : tr(start ? 'trimAtIn' : 'trimAtOut', { n: start ? row.first + 1 : row.end });
    return html`<div><div class="screen"><video playsinline preload="auto"></video><span class="tag ${now ? '' : this.#edge}">${tag}</span></div>
      <span class="soft">${now ? tr('trimPlayingNote', { name: this.desk.view.titleOf(now.card), n: Math.max(now.first, Math.floor(time * now.fps)) + 1 }) : tr(start ? 'trimInNote' : 'trimOutNote')}</span></div>`;
  }
  #work(row: Span) {
    const { fps, frames, first, end } = row, part = (frame: number) => (frame / frames * 100).toFixed(3) + '%';
    const edge = (side: Edge, frame: number, flag: string) => html`<span class="edge ${side} ${this.#edge === side ? 'live' : ''}" data-edge=${side} style="left:${part(frame)}"><span class="flag">${tr(flag)}</span></span>`;
    const nudge = (side: Edge, words: string) => { const step = (mark: string, by: number) => html`<button type="button" class="step" aria-label=${by > 0 ? '+1' : '-1'} @click=${(event: Event) => { event.stopPropagation(); this.#nudge(side, by); }}>${mark}</button>`; return html`<span class="nudge ${side} ${this.#edge === side ? 'live' : ''}" @click=${() => { this.#stop(); this.#edge = side; this.requestUpdate(); }}><i></i>${step('‹', -1)}<span>${words}</span>${step('›', 1)}</span>`; };
    return html`<div class="work"><div class="name"><b class="cut">${this.desk.view.titleOf(row.card)}</b><span class="soft cut">${tr('trimMade', { sec: this.#sec(frames, fps), frames, use: this.#sec(end - first, fps), count: end - first })}${row.guessed ? ' · ' + tr('trimGuess') : ''}</span></div>
      <div class="strip" @pointerdown=${this.#press} @pointermove=${(event: PointerEvent) => { const strip = event.currentTarget as HTMLElement; strip.style.setProperty('--hover', ((event.clientX - strip.getBoundingClientRect().left) / readUiScale(window)) + 'px'); }}>${this.#thumbs(row.url, THUMBS)}<canvas></canvas>
        <span class="shade" style="left:0;width:${part(first)}"></span><span class="shade" style="left:${part(end)};right:0"></span><span class="kept" style="left:${part(first)};width:${part(end - first)}"></span><span class="hover"></span>${edge('in', first, 'trimInFlag')}${edge('out', end, 'trimOutFlag')}</div>
      <div class="nudges">${nudge('in', tr('trimIn', { sec: this.#sec(first, fps), n: first + 1 }))}${nudge('out', tr('trimOut', { sec: this.#sec(end, fps), n: end }))}<span class="soft end">${tr('trimKeys')}</span></div></div>`;
  }
  #film(spans: Span[]) {
    const { view } = this.desk, at = spans.findIndex(row => row.card.id === this.#pick), lift = this.#lift?.moved ? this.#lift : null, from = lift ? spans.findIndex(row => row.card.id === lift.id) : -1, unit = tr('trimSecUnit'), playing = this.#playing;
    const wide = lift ? this.renderRoot.querySelectorAll<HTMLElement>('.clip')[from].offsetWidth + 3 : 0;
    const shift = (index: number) => !lift ? '' : index === from ? `translate(${lift.dx}px, -6px)` : index > from && index <= lift.to ? `translateX(-${wide}px)` : index < from && index >= lift.to ? `translateX(${wide}px)` : '';
    const move = (words: string, by: number) => html`<button type="button" class="move" ?disabled=${!spans[at + by]} @click=${() => { this.#stop(); this.#place(this.#pick, at + by); }}>${words}</button>`;
    return html`<footer><div class="order"><b>${tr('trimOrderTitle')}</b>${spans.length > 1 ? html`<span><em>${tr('trimPlace', { n: at + 1, of: spans.length })}</em> ${move('‹ ' + tr('trimEarlier'), -1)}${move(tr('trimLater') + ' ›', 1)}</span>` : ''}<span class="end">${tr('trimOrder')}</span></div>
      <div class="film">${spans.map((row, index) => { const { card, fps, frames, first, end } = row, left = frames - end + first; return html`<span class="clip ${index === at ? 'on' : ''} ${index === from ? 'lifted' : ''}" style="flex:${row.seconds} 1 0;transform:${shift(index)}" @pointerdown=${(event: PointerEvent) => this.#raise(event, card.id, index)}>${this.#thumbs(row.url, 4, first / frames, end / frames)}
        <span class="number">${index + 1}</span><span class="cut">${view.titleOf(card)} · ${row.seconds.toFixed(2)}${unit}</span>${left ? html`<span class="left">−${this.#sec(left, fps)}${unit}</span>` : ''}
        ${playing?.index === index ? html`<i class="needle" style="left:${hold(((this.#video?.currentTime || 0) - first / fps) / row.seconds, 0, 1) * 100}%"></i>` : ''}</span>`; })}</div></footer>`;
  }
  render() {
    const { desk } = this, join = this.#join, spans = this.#spans, row = this.#of(spans), busy = desk.view.working(join), none = !spans.length;
    const stale = !busy && joinStale(desk.view.result(join), spans.map(({ card }) => ({ id: card.id, key: desk.media(card)?.key, skip: card.skip, keep: card.keep })));
    return html`<header><b>${tr('trimTitle')}</b><span class="soft cut">${none ? '' : tr('trimSum', { n: spans.length, sec: spans.reduce((sum, item) => sum + item.seconds, 0).toFixed(2), frames: spans.reduce((sum, item) => sum + item.end - item.first, 0) })}${this.#reading ? ' · ' + tr('trimReading') : ''}</span><span class="grow"></span>
        <button type="button" class="btn" ?disabled=${none} @click=${() => this.#playing ? this.#stop() : this.#play()}>${this.#playing ? '■ ' + tr('trimStop') : '▶ ' + tr('trimPlay')}</button><button type="button" class="btn" title=${tr('trimResetHint')} ?disabled=${none} @click=${() => this.#reset()}>${tr('trimReset')}</button>
        <button type="button" class="btn join ${stale ? 'stale' : ''}" title=${tr('trimJoinHint')} ?disabled=${busy || none} @click=${() => { this.#stop(); desk.go(desk.make(join)); }}>${tr(busy ? 'trimJoining' : 'trimJoin')}</button><button type="button" class="btn shut" title=${tr('trimClose')} aria-label=${tr('trimClose')} @click=${() => this.#close()}>×</button></header>
      ${row ? html`<div class="middle">${this.#screen(spans, row)}${this.#work(row)}</div>${this.#film(spans)}` : html`<p class="none">${tr('trimEmpty')}</p>`}`;
  }
}
customElements.define('awiw-canvas-trim-panel', CanvasTrimPanel);
