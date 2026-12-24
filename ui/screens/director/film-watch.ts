// Watching the film: the cuts play one after another (joined or not) on one line of time, and what the AI is not sure of is marked on
// that line. Where something is wrong the person presses that spot of the picture and says it: the cut under that moment is found for
// them, and only that cut is made again. An earlier take can be held against the new one, and brought back.
import { css, html } from 'lit';
import type { Card, Shown } from '../../data/director-types.ts';
import { base, emit } from '../../parts/base.ts';
import { cutName } from '../../parts/cut-name.ts';
import { filmTimeLeft, lookCards, storyOf } from './film-rules.ts';
import { FilmPage, filmStyles, sayLine, since } from './film-parts.ts';
import { clock } from './rules.ts';
import { cutNo, FilmClock } from './sound-rules.ts';
import type { Row } from './sound-rules.ts';
import { hold } from './surface.ts';
import { tr } from './words.ts';

/** One turn of the wheel or press of an arrow, in seconds. */
const STEP = 1 / 12, LONG = 110;
/** Something about a moment of a cut: the AI's mark (`ai`), or what the person points at (with its spot on the picture, 0 to 1). */
type Pin = { id: string; at: number; text: string; tone?: 'warn' | 'soft'; ai?: boolean; x?: number; y?: number; sent?: boolean; key?: string };

export class FilmWatch extends FilmPage {
  #clock!: FilmClock;
  #marks: Pin[] = [];
  #pins: Pin[] = [];
  #open: Pin | null = null;
  #at = 0;
  #cut = -1;
  #shownCut = -1;
  /** The file on screen, or on its way there. */
  #url = '';
  #playing = false;
  /** Played to the end: the next play begins again. */
  #ended = false;
  #frame = 0;
  /** An earlier take, held against the cut it belongs to. */
  #held: { of: string; media: Shown } | null = null;
  #hover = -1;
  #told: { words: string; waits: boolean } | null = null;
  #whole = false;
  #videos!: [HTMLVideoElement, HTMLVideoElement];
  static styles = [base, filmStyles, css`
    :host { position: absolute; inset: 0; }
    .light { position: absolute; inset: -80px; background: center / cover no-repeat; filter: blur(70px) brightness(.32) saturate(1.2); opacity: .9; pointer-events: none; }
    aside { position: absolute; z-index: var(--layer-canvas-2); left: var(--side); top: 44px; display: flex; flex-direction: column; align-items: stretch; width: min(360px, calc(50% - var(--wide) / 2 - 110px)); max-height: calc(var(--high) - 4px); }
    aside > * { flex: none; }
    .title { display: block; max-width: 100%; font-size: var(--font-size-film-title); letter-spacing: -.02em; line-height: 1.35; text-align: left; overflow-wrap: anywhere; } .title:hover { opacity: .8; }
    .where { margin-top: 10px; color: var(--film-dim); font-size: var(--font-size-15); line-height: 1.7; } .where.busy { color: var(--film-soft); }
    .cuts { flex: 0 1 auto; min-height: 90px; margin: 26px -14px 0; overflow-y: auto; }
    .cuts button { display: flex; align-items: baseline; gap: 14px; width: 100%; padding: 9px 14px; border-radius: var(--radius-12); color: var(--film-dim); text-align: left; transition: background var(--duration-fast), color var(--duration-base); }
    .cuts button:disabled { cursor: default; } .cuts .made { color: var(--film-read); } .cuts .made:hover { background: var(--film-field); } .cuts .made:hover, .cuts .here, .cuts .making { color: var(--film-ink); }
    .cuts i { flex: 0 0 18px; font-size: var(--font-size-14); font-style: normal; font-variant-numeric: tabular-nums; } .cuts .here i { color: var(--film-amber); }
    .cuts .marked i::after { content: ''; display: inline-block; width: 6px; height: 6px; margin-left: 3px; border-radius: var(--radius-50pct); background: var(--film-amber); vertical-align: top; }
    .cuts span { min-width: 0; } .cuts b { font-size: var(--font-size-film-name); font-weight: var(--weight-medium); }
    em { display: block; margin-top: 5px; color: var(--film-read); font-size: var(--font-size-15); font-style: normal; line-height: 1.6; } em.off { color: var(--film-amber); font-size: var(--font-size-14); }
    .how { margin-top: 28px; color: var(--film-dim); font-size: var(--font-size-14); line-height: 1.9; }
    .talk { max-width: 440px; margin-top: 26px; } .talk .say { height: 48px; background: var(--film-field); box-shadow: none; } .talk input { font-size: var(--font-size-15); }
    .told { display: inline-block; margin-bottom: 12px; padding: 9px 16px; border-radius: var(--radius-18); background: var(--film-ink); color: var(--film-on-ink); font-size: var(--font-size-15); }
    .answer { margin-bottom: 14px; color: var(--film-read); font-size: var(--font-size-15); line-height: 1.7; }
    .long { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; cursor: pointer; } .long.whole { display: block; } .answer.whole { max-height: calc(var(--high) * .3); overflow-y: auto; }
    .screen { position: absolute; left: 50%; top: 26px; width: var(--wide); height: var(--high); margin-left: calc(var(--wide) / -2); overflow: hidden; border-radius: var(--radius-14); background: var(--film-frame) center / cover; box-shadow: var(--shadow-film-screen); cursor: crosshair; }
    .screen.empty { cursor: default; } .screen.empty::after { content: ''; position: absolute; inset: 0; background: color-mix(in srgb, var(--film-ground) 62%, transparent); backdrop-filter: blur(3px); }
    video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; } video.on { opacity: 1; }
    .ring { position: absolute; width: 54px; height: 54px; transform: translate(-50%, -50%); border: 2px solid; border-radius: var(--radius-50pct); color: var(--film-ink); pointer-events: none; }
    .ring::after { content: ''; position: absolute; inset: -2px; border: 2px solid; border-radius: var(--radius-50pct); animation: ping 1.4s ease-out infinite; }
    .warn { --tone: var(--film-amber); } .soft { --tone: var(--film-soft); }
    .note { position: absolute; z-index: var(--layer-canvas-marquee); left: calc(50% + var(--wide) / 2 + 46px); width: min(500px, calc(50% - var(--wide) / 2 - 90px)); animation: rise .5s var(--ease-out) both; }
    .who { margin-bottom: 8px; color: var(--tone, var(--film-dim)); font-size: var(--font-size-13); }
    .note .mark { font-size: var(--font-size-21); font-weight: var(--weight-medium); line-height: 1.55; text-shadow: var(--shadow-film-words); } .note .mark.long { -webkit-line-clamp: 4; font-size: var(--font-size-film-text); font-weight: var(--weight-regular); }
    .note .told { margin: 0; padding: 10px 18px; border-radius: var(--radius-22); font-size: var(--font-size-film-text); }
    .sent, .busy { color: var(--film-soft); font-size: var(--font-size-15); } .sent { margin-top: 10px; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; } .chip { padding: 8px 14px; border-radius: var(--radius-pill); background: var(--film-field); font-size: var(--font-size-14); }
    small { display: block; margin-top: 10px; color: var(--film-dim); font-size: var(--font-size-13); }
    .takes { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin-top: 22px; color: var(--film-dim); font-size: var(--font-size-14); } .takes span span { display: inline-flex; align-items: center; gap: 8px; } .takes .back { font-size: var(--font-size-13); } .takes .back:hover { text-decoration: underline; }
    .line { position: absolute; z-index: var(--layer-canvas-tool); left: 50%; top: calc(var(--high) + 54px); width: min(1100px, calc(100% - 340px)); height: 50px; transform: translateX(-50%); }
    .bar { position: absolute; inset: 0; cursor: pointer; }
    .bar i { position: absolute; top: 24px; height: 3px; border-radius: var(--radius-2); background: var(--film-hair); } .bar i.made { background: var(--film-dim); }
    .bar i.working { top: 22px; height: 7px; border-radius: var(--radius-4); background: linear-gradient(100deg, var(--film-soft) 30%, var(--film-ink) 50%, var(--film-soft) 70%) 0 0 / 220% 100%; animation: shine 1.2s linear infinite; }
    .needle { position: absolute; left: var(--at, 0%); top: 13px; width: 3px; height: 25px; margin-left: -1px; border-radius: var(--radius-2); background: var(--film-ink); pointer-events: none; }
    .pin { position: absolute; top: 5px; width: 13px; height: 13px; margin-left: -6px; border-radius: var(--radius-50pct); background: var(--tone, var(--film-ink)); transition: transform var(--duration-fast), opacity var(--duration-base); } .pin:hover { transform: scale(1.5); } .pin.sent { opacity: .45; margin-top: 0; }
    .time { position: absolute; left: calc(100% + 18px); top: 15px; color: var(--film-dim); font-size: var(--font-size-14); font-variant-numeric: tabular-nums; white-space: nowrap; }
    .play { position: absolute; left: -60px; top: 6px; width: 40px; height: 40px; border-radius: var(--radius-50pct); background: var(--film-field); font-size: var(--font-size-14); } .play:hover { background: var(--film-field-lit); }
    .tip { position: absolute; z-index: var(--layer-canvas-bar); left: clamp(230px, calc(50% + (var(--mid) - 50%) * var(--share)), calc(100% - 230px)); top: calc(var(--high) + 48px); display: flex; align-items: flex-end; gap: 16px; width: 440px; padding: 14px 16px 14px 14px; transform: translate(-50%, -100%); border-radius: var(--radius-16); background: var(--film-panel); box-shadow: var(--shadow-film-panel); backdrop-filter: blur(16px); pointer-events: none; transition: left var(--duration-fast) var(--ease-out); }
    .tip img { flex: none; width: 96px; aspect-ratio: 9 / 16; border-radius: var(--radius-10); object-fit: cover; } .tip b { font-size: var(--font-size-18); } .tip em { margin-top: 4px; color: var(--film-soft); font-size: var(--font-size-14); }
    .tip p { display: -webkit-box; margin-top: 8px; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 5; color: var(--film-read); font-size: var(--font-size-15); line-height: 1.65; }
    @media (max-height: 800px) { .cuts { margin-top: 16px; } .cuts button { padding: 6px 14px; } .cuts b { font-size: var(--font-size-film-text); } .how { display: none; } }
    @keyframes ping { to { transform: scale(1.7); opacity: 0; } }
  `];
  /** The window's size came or changed: the picture is measured by it. */
  #sized?: () => void;
  connectedCallback() { super.connectedCallback(); this.#sized = this.desk.followMoves(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#sized?.(); cancelAnimationFrame(this.#frame); this.#playing = false; }

  // --- what there is to watch ----------------------------------------------
  protected willUpdate() {
    const { desk } = this, { view, surface } = desk, rows = (this.#clock = new FilmClock(desk, view.soundJoin())).rows, middle = (row: Row) => row.at + row.seconds / 2;
    // What the AI marked: a cut its own look found off, or one made before something it is made from was changed.
    this.#marks = rows.flatMap((row): Pin[] => {
      const check = view.result(row.card)?.check;
      if (!row.made) return [];
      if (check?.ok === false && check.by !== 'person') return [{ ai: true, tone: 'warn', id: row.id, at: middle(row), text: check.note || tr('filmOff') }];
      return view.outdated(row.card).length ? [{ ai: true, tone: 'soft', id: row.id, at: middle(row), text: tr('filmBehind') }] : [];
    });
    // A cut made again is a new file: what was said about the old one has been answered.
    this.#pins = this.#pins.filter(pin => { const row = this.#clock.row(pin.id); return row && (!pin.sent || desk.media(row.card)?.key === pin.key); });
    if (this.#open && !(this.#open.ai ? view.card(this.#open.id) : this.#pins.includes(this.#open))) this.#open = null;
    const [w, h] = rows.find(row => row.card.size?.[0])?.card.size || [9, 16], room = Math.max(320, surface.width - 860);
    let high = Math.max(240, Math.min(Math.max(900, h * 1.4), surface.height - 176)), wide = high * w / h;
    if (wide > room) { wide = room; high = wide * h / w; }
    this.style.setProperty('--wide', Math.round(wide) + 'px'); this.style.setProperty('--high', Math.round(high) + 'px');
    if (this.#told && !this.#told.waits && !this.#busy) this.#told = null; else if (this.#told?.waits && this.#busy) this.#told.waits = false;
  }
  protected firstUpdated() {
    this.#videos = [...this.renderRoot.querySelectorAll('video')] as [HTMLVideoElement, HTMLVideoElement];
  }
  protected updated() {
    const row = this.#clock.rows[this.#cut], note = this.renderRoot.querySelector<HTMLElement>('.note');
    // A long film's cuts scroll in their own place: the one on screen stays in sight.
    const cuts = this.renderRoot.querySelector('.cuts'), here = cuts?.children[this.#cut];
    if (here && this.#cut !== this.#shownCut) { this.#shownCut = this.#cut; const box = cuts.getBoundingClientRect(), at = here.getBoundingClientRect(); cuts.scrollTop += Math.min(0, at.top - box.top) + Math.max(0, at.bottom - box.bottom); }
    if (this.#clock.rows.some(item => item.made) && (!row?.made || this.#url !== this.#source(row).url)) this.#seek(this.#at);
    this.#show();
    // The note stands beside the spot, and never runs under the line of time.
    if (note && this.#open) note.style.top = Math.max(20, Math.min(hold(this.#open.y ?? .4, .08, .7) * this.clientHeight, this.clientHeight - 130 - note.offsetHeight)) + 'px';
  }
  get #busy() { return Boolean(this.desk.board!.state?.active || this.desk.boards.asks.running.length); }

  // --- playing -------------------------------------------------------------
  #source(row: Row): Shown { return this.#held?.of === row.id ? this.#held.media : this.desk.media(row.card)!; }
  #load(video: HTMLVideoElement, row: Row, into: number, then?: () => void) {
    const { url } = this.#source(row), set = () => { if (video.dataset.url !== url) return; video.currentTime = hold(row.before + into, 0, (video.duration || 999) - .04); then?.(); };
    if (video.dataset.url !== url) { video.dataset.url = url; video.src = url; }
    if (video.readyState > 0) set(); else video.addEventListener('loadedmetadata', set, { once: true });
  }
  /** To a second of the film; a cut not made yet is passed over. The next video is loaded behind the one on screen, then takes its place. */
  #seek(seconds: number) {
    const { rows, total } = this.#clock, wanted = rows.findIndex(row => seconds < row.at + row.seconds), here = wanted < 0 ? rows.length - 1 : wanted, row = rows.slice(here).find(item => item.made) || rows.slice(0, here).reverse().find(item => item.made), index = row ? rows.indexOf(row) : -1;
    if (!row) return;
    const into = index === here ? hold(Math.min(total - .05, seconds) - row.at, 0, row.seconds - .04) : 0, [now, other] = this.#videos;
    this.#at = row.at + into;
    const { url } = this.#source(row);
    if (index === this.#cut && this.#url === url) { if (now.dataset.url === url) now.currentTime = row.before + into; }
    else {
      this.#cut = index; this.#url = url; this.requestUpdate();
      this.#load(other, row, into, () => {
        if (this.#cut !== index || this.#url !== url || !this.isConnected) return;
        other.classList.add('on'); now.classList.remove('on'); now.pause(); this.#videos = [other, now];
        if (this.#playing) void other.play().catch(() => {});
        const after = rows[index + 1];
        if (after?.made) this.#load(now, after, 0);
      });
    }
    this.#show();
  }
  #play(on: boolean) {
    const { rows } = this.#clock, first = rows.find(row => row.made);
    if (on && this.#ended && first && !rows[this.#cut + 1]?.made) this.#seek(first.at);
    this.#ended = false; this.#playing = on && Boolean(first); cancelAnimationFrame(this.#frame);
    if (this.#playing) { this.#close(); void this.#videos[0].play().catch(() => {}); this.#frame = requestAnimationFrame(this.#tick); } else this.#videos[0].pause();
    this.requestUpdate();
  }
  #tick = () => {
    const { rows } = this.#clock, row = rows[this.#cut], [video] = this.#videos;
    if (!this.#playing || !this.isConnected) return;
    // (While the next cut's file is still loading, the video on screen is the one before it: its clock says nothing about this cut.)
    if (row?.made && video.dataset.url === this.#source(row).url && video.readyState > 0) {
      const into = Math.max(0, video.currentTime - row.before);
      this.#at = row.at + into;
      if (into >= row.seconds - .06 || video.ended) {
        if (rows[this.#cut + 1]?.made) this.#seek(rows[this.#cut + 1].at);
        else { this.#at = row.at + row.seconds - .05; this.#play(false); this.#ended = true; return; }
      }
    }
    this.#show(); this.#frame = requestAnimationFrame(this.#tick);
  };
  #show() {
    const { total } = this.#clock;
    this.style.setProperty('--at', this.#at / (total || 1) * 100 + '%'); this.renderRoot.querySelector('.time')!.textContent = `${clock(this.#at)} / ${clock(total)}`;
  }
  /** How long a file really is is known once it is read. */
  #measured(event: Event) {
    const video = event.target as HTMLVideoElement, media = this.#clock.rows.map(row => row.made ? this.desk.media(row.card) : null).find(item => item?.url === video.dataset.url), { lengths } = this.desk;
    if (media && Math.abs((lengths.get(media.key) || 0) - video.duration) > .05) { lengths.set(media.key, video.duration); this.desk.paint(); }
  }
  #nudge(way: number) { this.#play(false); this.#close(); this.#seek(this.#at + way * STEP); }
  key(event: KeyboardEvent) {
    if (event.key === ' ') this.#play(!this.#playing); else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') this.#nudge(event.key === 'ArrowRight' ? 1 : -1); else if (event.key === 'Escape') return this.#close(); else return;
    event.preventDefault();
  }

  // --- pointing at something -----------------------------------------------
  /** The note goes; a spot nothing was said about goes with it. */
  #close() { this.#open = null; this.#pins = this.#pins.filter(pin => pin.sent); this.requestUpdate(); }
  #openPin(pin: Pin) { this.#play(false); this.#open = pin; this.#whole = false; this.#seek(pin.at); }
  async #point(event: MouseEvent) {
    const row = this.#clock.rows[this.#cut], box = (event.currentTarget as Element).getBoundingClientRect();
    if (!row?.made) return;
    this.#close();
    const pin: Pin = { id: row.id, at: this.#at, x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height, text: '' };
    this.#pins.push(pin); this.#openPin(pin);
    await this.updateComplete; this.renderRoot.querySelector<HTMLInputElement>('.note input')?.focus();
  }
  async #send(words: string) {
    const pin = this.#open, row = this.#clock.row(pin?.id);
    if (!pin || !row) return;
    Object.assign(pin, { text: words, sent: true, key: this.desk.media(row.card)?.key }); this.requestUpdate();
    try { await this.desk.talk.ask(tr('filmPointText', { title: row.card.title, at: (pin.at - row.at).toFixed(1), x: Math.round(pin.x! * 100), y: Math.round(pin.y! * 100), words }), [row.id]); }
    catch (error) { pin.sent = false; this.requestUpdate(); this.desk.report(error); }
  }
  #hold(take: Card | null) { const media = take && this.desk.media(take); this.#held = media && this.#open ? { of: this.#open.id, media } : null; this.#seek(this.#at); }
  #tell(words: string) { this.#told = { words, waits: true }; this.requestUpdate(); void this.desk.talk.ask(words).catch(error => { this.#told = null; this.requestUpdate(); this.desk.report(error); }); }

  // --- what is drawn -------------------------------------------------------
  #said(text: string, name: string) { return html`<p class="${name} ${text.length > LONG ? 'long' : ''} ${this.#whole ? 'whole' : ''}" @click=${() => { this.#whole = !this.#whole; this.requestUpdate(); }}>${text}</p>`; }
  #left() {
    const { desk } = this, board = desk.board!, { rows } = this.#clock, story = storyOf(desk), busy = this.#busy, made = rows.filter(row => row.made), now = this.doing, active = board.state?.active, unnamed = !board.name || /^(?:Canvas|캔버스|Film|영화)\s*\d*$/i.test(board.name);
    const left = active ? filmTimeLeft(rows.map(row => ({ made: row.made && !desk.view.working(row.card), took: desk.view.result(row.card)?.took, since: active.nodeId === row.id ? active.startedAt : '' }))) : null;
    const where = busy ? tr('filmMaking', { made: made.length, all: rows.length }) + (left ? ' · ' + tr('filmLeft', { n: Math.max(1, Math.ceil(left / 60)) }) : '') : tr('filmMeta', { seconds: Math.round(made.reduce((sum, row) => sum + row.seconds, 0)), made: made.length, all: rows.length });
    const last = [...desk.boards.asks.items].sort((a, b) => a.at.localeCompare(b.at)).at(-1)?.say || '';
    return html`<aside><button type="button" class="title" title=${tr('filmBoards')} @click=${() => { this.#play(false); emit(this, 'film-shelf', true); }}>${unnamed && story.title || board.name || tr('canvas')}</button>
      <p class="where ${busy ? 'busy' : ''}">${where}</p>${now?.text ? html`<p class="where busy">${now.text}${since(now.since)}</p>` : ''}
      <div class="cuts">${rows.map((row, index) => this.#cutLine(row, index, now?.cut === row.id ? now.since : undefined, story.of(row.card)))}</div>
      ${!busy && made.length ? html`<p class="how">${tr('filmHint')}</p>` : ''}
      <div class="talk">${this.#told ? html`<p class="told">${this.#told.words}</p>` : busy ? '' : html`${last ? this.#said(last, 'answer') : ''}${sayLine(tr('filmTell'), words => this.#tell(words))}<awiw-film-ai .desk=${desk}></awiw-film-ai>`}</div></aside>`;
  }
  /** Every cut by its name: the ones made bright (press one to go there), the one being made alive with its sentence and clock, the rest dim. */
  #cutLine(row: Row, index: number, began: string | undefined, text?: string) {
    const { view } = this.desk, mark = this.#marks.find(item => item.id === row.id), making = began !== undefined || !this.doing?.cut && view.working(row.card), takes = view.takesOf(row.card).length, here = index === this.#cut && row.made;
    return html`<button type="button" class="${row.made ? 'made' : ''} ${here ? 'here' : ''} ${making ? 'making' : ''} ${mark ? 'marked' : ''}" ?disabled=${!row.made} @click=${() => { this.#close(); this.#ended = false; if (mark && here) this.#openPin(mark); else this.#seek(row.at + .01); }}><i>${index + 1}</i><span><b class=${making ? 'shine' : ''}>${cutName(row.card.title)}</b>
      ${making ? html`${since(began)}${takes ? html`<em>${tr('filmCutAgain', { n: takes + 1 })}</em>` : ''}${text ? html`<em>${text}</em>` : ''}` : mark ? html`<em class="off">${tr(mark.tone === 'soft' ? 'filmCutBehind' : 'filmCutOff')}</em>` : ''}</span></button>`;
  }
  #note(pin: Pin) {
    const { desk } = this, card = desk.view.card(pin.id)!, check = desk.view.result(card)?.check, takes = desk.view.takesOf(card), act = (words: string, does: () => void, name = '') => html`<button type="button" class="pill ${name}" @click=${does}>${tr(words)}</button>`;
    return html`<div class="note"><p class="who ${pin.tone === 'warn' ? 'warn' : ''}">${clock(pin.at)} · ${card.title}${pin.ai ? ' · ' + tr('filmAiMark') : ''}</p>
      ${pin.ai ? this.#said(pin.text, 'mark') : pin.sent ? html`<p class="told">${pin.text}</p><p class="sent">${tr('filmSent')}</p>` : html`${sayLine(tr('filmSay'), words => void this.#send(words), 400)}
        <div class="chips">${['filmChipFace', 'filmChipHand', 'filmChipGone', 'filmChipOther'].map(key => html`<button type="button" class="chip quiet" @click=${() => void this.#send(tr(key))}>${tr(key)}</button>`)}</div><small>${tr('filmSayHint')}</small>`}
      <div class="pills">${desk.view.working(card) ? html`<span class="busy">${tr('filmWorking')}</span>` : html`${act('filmAgain', () => desk.go(desk.make(card)), 'go')}${check?.ok === false && check.by !== 'person' ? act('filmOk', () => { this.#close(); desk.go(desk.pass(card.id)); }) : ''}
        ${act('filmStory', () => { this.#close(); desk.go(desk.talk.ask(tr('filmStoryText', { title: card.title }), [card.id])); })}`}</div>
      ${takes.length ? html`<div class="takes"><span>${tr('filmTakes', { count: takes.length })}</span><span>${takes.map((take, at) => html`<span><button type="button" class="chip quiet" @pointerdown=${() => this.#hold(take)} @pointerup=${() => this.#hold(null)} @pointercancel=${() => this.#hold(null)} @pointerleave=${() => { if (this.#held) this.#hold(null); }}>${tr('filmTakeHold', { n: at + 1 })}</button><button type="button" class="back quiet" @click=${() => { this.#held = null; this.#close(); desk.go(desk.useTake(take.id)); }}>${tr('filmTakeBack')}</button></span>`)}</span></div>` : ''}</div>`;
  }
  /** The cut under the pointer: its line from the cut list and the picture it starts from. Nothing is made for it; it says what is coming. */
  #tip(row: Row) {
    const { view } = this.desk, number = cutNo(row.card), from = this.#sources(row.card), start = from.find(card => cutNo(card) === number) || from.find(card => /부분|part|장소|place/i.test(card.title)) || from[0], shown = start && this.desk.media(start), text = storyOf(this.desk).of(row.card);
    return html`<div class="tip" style="--mid:${(row.at + row.seconds / 2) / this.#clock.total * 100}%;--share:${Math.min(1100, this.clientWidth - 340) / this.clientWidth}">${shown ? html`<img src=${shown.thumb || shown.url} alt="">` : ''}<div><b>${row.card.title}</b>${row.made ? '' : html`<em>${tr(view.working(row.card) ? 'filmCutMaking' : 'filmCutWaiting')}</em>`}${text ? html`<p>${text}</p>` : ''}</div></div>`;
  }
  /** The pictures a cut is made from (not the things and clothes in it). */
  #sources(card: Card) { const { desk } = this; return desk.view.inputs(card).filter(row => row.kind === 'image' && desk.view.live(row) && !row.prop && !row.worn && desk.media(row)); }
  #rowAt(event: MouseEvent) { const box = (event.currentTarget as Element).getBoundingClientRect(); return (event.clientX - box.left) / box.width * this.#clock.total; }
  render() {
    const { desk } = this, { rows, total } = this.#clock, part = (seconds: number) => seconds / (total || 1) * 100 + '%', pins = [...this.#marks, ...this.#pins], open = this.#open, empty = !rows.some(row => row.made);
    const placed = desk.board!.nodes.find(card => card.kind === 'image' && desk.view.live(card) && /^(장소|Place)/i.test(card.title || '') && desk.media(card)) || lookCards(desk).find(card => desk.media(card)) || rows.flatMap(row => this.#sources(row.card))[0], place = placed ? desk.media(placed) : null;
    const behind = empty ? place?.url : '', url = (from?: string) => from ? `background-image:url("${from}")` : '';
    return html`<div class="light" style=${url(place?.thumb || place?.url)} @click=${this.#close}></div>${this.#left()}
      <div class="screen ${empty ? 'empty' : ''}" style=${url(behind)} @click=${this.#point} @wheel=${(event: WheelEvent) => { event.preventDefault(); this.#nudge(Math.sign(event.deltaY)); }}>
        <video playsinline preload="auto" @loadedmetadata=${this.#measured}></video><video playsinline preload="auto" @loadedmetadata=${this.#measured}></video>${open?.x !== undefined ? html`<div class="ring" style="left:${open.x * 100}%;top:${open.y! * 100}%"></div>` : ''}</div>
      ${open ? this.#note(open) : ''}${this.#hover >= 0 && !open && rows[this.#hover] ? this.#tip(rows[this.#hover]) : ''}
      <div class="line"><button type="button" class="play" @click=${() => this.#play(!this.#playing)}>${this.#playing ? 'Ⅱ' : '▶'}</button>
        <div class="bar" @click=${(event: MouseEvent) => { this.#close(); this.#seek(this.#rowAt(event)); }} @pointermove=${(event: PointerEvent) => { const at = this.#rowAt(event), index = rows.findIndex(row => at < row.at + row.seconds); if (index !== this.#hover) { this.#hover = index; this.requestUpdate(); } }} @pointerleave=${() => { this.#hover = -1; this.requestUpdate(); }}>
          ${rows.map(row => html`<i class="${row.made ? 'made' : ''} ${desk.view.working(row.card) ? 'working' : ''}" style="left:${part(row.at)};width:calc(${part(row.seconds)} - 3px)"></i>`)}
          ${pins.map(pin => html`<button type="button" class="pin ${pin.tone || ''} ${pin.sent ? 'sent' : ''}" style="left:${part(pin.at)}" title=${pin.text} @click=${(event: Event) => { event.stopPropagation(); this.#openPin(pin); }}></button>`)}<span class="needle"></span></div><span class="time"></span></div>`;
  }
}
customElements.define('awiw-film-watch', FilmWatch);
