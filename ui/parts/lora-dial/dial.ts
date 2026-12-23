// Add LoRAs, as a dial around the model in use. The model stands in the middle and only the LoRAs made for its family turn on an arc
// above it, as pictures; the wheel, the arrow keys or a press at the side turns the arc, and pressing the middle one adds it. "All" shows
// every family, and there the ComfyUI files the library does not know stand at the end as name plates.
import { css, html, nothing, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { styleMap } from 'lit/directives/style-map.js';
import { modelStem, normalizeName, validName } from '../../../shared/composer-lora-assets.js';
import { koEn } from '../../../shared/i18n.js';
import type { createLoraSource } from '../../data/create-loras.ts';
import { isAbort } from '../../data/live.ts';
import { AskWindow, askFrame } from '../ask-window.ts';
import { base, motionReduced } from '../base.ts';

export type LoraSource = ReturnType<typeof createLoraSource>;
export type LoraDetails = Awaited<ReturnType<LoraSource['baseModel']>>;
type Shown = Awaited<ReturnType<LoraSource['loraPage']>>['items'][number];
/** Read again whenever it is needed: the screen behind goes on changing while the dial is open. */
export type LoraRequest = {
  source: LoraSource;
  /** The names ComfyUI has. */
  files: string[];
  selected: string[];
  /** False when it could not be added. */
  add(name: string, details: LoraDetails): boolean;
  /** The model in use, when the library may not know its name. */
  label?: string;
  /** Closes after one: a row's file is being swapped. */
  single?: boolean;
};
type Row = { key: string; title: string; sub: string; image: string; shown?: Shown; file: string };

const MOST = 1200;
const same = (name: string) => normalizeName(name).toLowerCase();
const tail = (name: string) => same(name).split('/').pop()!;
const tone = (text: string) => `var(--dial-tone-${[...text].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 8 + 1})`;

class LoraDial extends AskWindow<void> {
  static properties = Object.fromEntries(['rows', 'rot', 'target', 'width', 'height', 'label', 'family', 'all', 'fits', 'loading', 'error', 'notice', 'adding', 'added'].map(name => [name, { state: true }]));
  declare rows: Row[];
  /** Where the arc stands, and where it is turning to. */
  declare rot: number;
  declare target: number;
  declare width: number;
  declare height: number;
  declare label: string;
  declare family: string;
  declare all: boolean;
  /** How many are made for the model's family. */
  declare fits: number | null;
  declare loading: boolean;
  declare error: string;
  declare notice: string;
  declare adding: string;
  /** What went in while this window is open: file to title. */
  declare added: Map<string, string>;
  request!: () => LoraRequest;
  protected readonly none = undefined;
  #items: Shown[] = [];
  #total = 0;
  #query = '';
  /** The file name ComfyUI gave each library record. */
  #verified = new Map<string, string>();
  #listing = new AbortController();
  #timer = 0;
  #frame = 0;
  /** The keyboard is on a card: it moves along to the middle one, or a card leaving the arc would take it away. */
  #onCards = false;
  #size = new ResizeObserver(() => { this.width = this.dialog.clientWidth; this.height = this.dialog.clientHeight; });

  constructor() {
    super();
    this.rows = []; this.rot = this.target = this.width = this.height = 0; this.label = this.family = this.error = this.notice = this.adding = '';
    this.all = false; this.fits = null; this.loading = true; this.added = new Map();
  }

  static styles = [base, askFrame, css`
    dialog { --ask-width: 1320px; height: min(800px, calc(100dvh - 96px)); overflow: hidden; }
    dialog[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto auto auto; }
    button { padding: 0; border: 0; border-radius: var(--radius-pill); background: none; color: inherit; font: inherit; cursor: pointer; }
    header { position: relative; z-index: var(--dial-front); display: flex; align-items: center; gap: 14px; padding: 30px 36px 0; }
    input { width: 260px; height: 40px; padding: 0 16px; border: 1px solid transparent; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 7%, transparent); color: inherit; font: inherit; }
    input:focus { outline: 0; border-color: color-mix(in srgb, var(--color-accent) 60%, transparent); }
    .scope { height: 40px; padding: 0 14px; color: var(--color-ink-muted); transition: color var(--duration-fast), background var(--duration-fast); }
    .scope + .scope { margin-left: -12px; }
    .scope:hover, .scope[aria-pressed=true] { color: var(--color-ink); }
    .scope[aria-pressed=true] { background: color-mix(in srgb, var(--color-ink) 9%, transparent); }
    .done { height: 40px; margin-left: auto; padding: 0 22px; background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-medium); }
    /* The arc lies behind everything and has no edge of its own: it fades out at the sides and under the words. */
    .ring { position: absolute; inset: 0; overflow: hidden; mask: linear-gradient(to right, transparent, var(--color-ink) 10%, var(--color-ink) 90%, transparent) intersect, linear-gradient(to bottom, var(--color-ink) 60%, transparent 88%); }
    .card { position: absolute; left: 0; top: 0; border-radius: var(--radius-14); will-change: transform; }
    .face { position: absolute; inset: 0; display: grid; place-items: end start; overflow: hidden; border-radius: inherit; background: color-mix(in srgb, var(--tone) 26%, var(--color-raised-1)); filter: brightness(.5) saturate(.75); transition: filter var(--duration-base); }
    .card[aria-current=true] .face, .card:hover .face { filter: none; }
    b { padding: 12px; color: color-mix(in srgb, var(--tone) 70%, var(--color-ink)); font-size: var(--font-size-13); font-weight: var(--weight-medium); line-height: 1.35; text-align: left; overflow-wrap: anywhere; }
    img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
    .plate .face { place-items: center; background: color-mix(in srgb, var(--color-ink) 6%, transparent); }
    .plate b { color: var(--color-ink-muted); text-align: center; }
    .in { position: absolute; right: 10px; top: 10px; width: 26px; height: 26px; border-radius: var(--radius-50pct); background: var(--color-accent); transform: scale(0); transition: transform var(--duration-base) var(--ease-dial); }
    .in::before { content: ''; position: absolute; left: 9px; top: 5px; width: 6px; height: 11px; border: solid var(--color-on-accent); border-width: 0 2.5px 2.5px 0; transform: rotate(45deg); }
    .has .in { transform: none; }
    .empty { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: var(--color-ink-muted); font-size: var(--font-size-15); }
    .side { position: absolute; z-index: var(--dial-front); left: 26px; width: 54px; height: 54px; background: color-mix(in srgb, var(--color-ink) 6%, transparent); transition: background var(--duration-fast); }
    .side:hover { background: color-mix(in srgb, var(--color-ink) 14%, transparent); }
    .side::before { content: ''; position: absolute; left: 50%; top: 50%; width: 11px; height: 11px; border: solid; border-width: 0 0 2px 2px; transform: translate(-30%, -50%) rotate(45deg); }
    .side.next { left: auto; right: 26px; }
    .side.next::before { transform: translate(-70%, -50%) rotate(225deg); }
    .words, .model { position: relative; z-index: var(--dial-front); display: grid; justify-items: center; align-content: start; padding: 6px 24px 0; text-align: center; }
    .words { grid-row: 3; gap: 4px; min-height: 118px; }
    strong { max-width: min(760px, 100%); overflow: hidden; font-size: var(--font-size-22); font-weight: var(--weight-medium); line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
    small { min-height: 18px; color: var(--color-ink-muted); font-size: var(--font-size-13); }
    .add { height: 38px; margin-top: 8px; padding: 0 20px; background: color-mix(in srgb, var(--color-ink) 10%, transparent); font-weight: var(--weight-medium); transition: background var(--duration-fast), color var(--duration-fast); }
    .add:hover:enabled { background: var(--color-accent); color: var(--color-on-accent); }
    .add:disabled { cursor: default; }
    .add.has { background: none; color: var(--color-accent); }
    .words p { max-width: min(760px, 100%); margin: 2px 0 0; color: var(--color-ink-muted); font-size: var(--font-size-13); overflow-wrap: anywhere; }
    .words [role=alert] { color: var(--color-danger); }
    .model { grid-row: 4; gap: 2px; }
    .model strong { color: color-mix(in srgb, var(--color-ink) 55%, transparent); font-size: var(--font-size-30); }
    .model span { min-height: 16px; color: var(--color-ink-subtle); font-size: var(--font-size-12); }
    footer { position: relative; z-index: var(--dial-front); grid-row: 5; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; min-height: 62px; padding: 10px 36px 24px; }
    footer span { display: inline-flex; align-items: center; height: 30px; padding: 0 14px; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-accent) 16%, transparent); font-size: var(--font-size-13); animation: pop var(--duration-base) var(--ease-dial); }
    :focus-visible { outline-color: color-mix(in srgb, var(--color-ink) 60%, transparent); }
    @keyframes pop { from { opacity: 0; transform: scale(.6); } }
    @media (max-height: 760px) {
      dialog { height: calc(100dvh - 56px); }
      header { padding-top: 22px; }
      .words { min-height: 98px; }
      .words strong { font-size: var(--font-size-18); }
      .model strong { font-size: var(--font-size-22); }
      footer { min-height: 50px; padding-bottom: 14px; }
    }
  `];

  protected updated(changed: PropertyValues) {
    super.updated(changed);
    if (this.#onCards) this.renderRoot.querySelector<HTMLElement>('.card[aria-current=true]')?.focus({ preventScroll: true });
  }

  get #fit() { return !this.all && Boolean(this.family); }
  #has = (row: Row) => {
    const name = row.shown ? this.#verified.get(row.shown.asset.id) : row.file;
    return name !== undefined && (this.added.has(same(name)) || this.request().selected.some(other => same(other) === same(name)));
  };

  render() {
    const { rows, height, family } = this, at = Math.round(this.target), row = rows[at], has = row && this.#has(row), busy = Boolean(this.adding);
    const tall = Math.min(height * .43, 400), top = Math.min(112, height * .135);
    const scope = (all: boolean, text: string) => html`<button type="button" class="scope" aria-pressed=${this.all === all} @click=${() => { if (this.all !== all) { this.all = all; void this.#load(); } }}>${text}</button>`;
    const side = (by: number, text: string) => html`<button type="button" class=${by < 0 ? 'side' : 'side next'} style="top:${top + tall / 2 - 27}px" aria-label=${text} @click=${() => this.#go(at + by)}></button>`;
    return html`<dialog aria-label=${koEn('LoRA 추가', 'Add LoRAs')} @wheel=${(event: WheelEvent) => { event.preventDefault(); this.#go(at + (event.deltaY + event.deltaX > 0 ? 1 : -1)); }}
        @focusin=${(event: Event) => { this.#onCards = (event.target as Element).matches('.card'); }} @keydown=${this.#key} @click=${(event: Event) => { if (event.target === event.currentTarget) this.leave(); }}>
      <header><input type="search" autofocus autocomplete="off" placeholder=${koEn('이름으로 찾기', 'Find by name')} aria-label=${koEn('이름으로 찾기', 'Find by name')} @input=${this.#type}>
        ${family ? html`${scope(false, koEn(`${family}에 맞는 것`, `Made for ${family}`) + (this.fits === null ? '' : ' ' + this.fits))}${scope(true, koEn('전체', 'All'))}` : nothing}
        <button type="button" class="done" @click=${this.leave}>${koEn('완료', 'Done')}</button></header>
      <section class="ring" aria-busy=${this.loading}>${this.#cards(tall, top)}${rows.length ? nothing : html`<p class="empty" role="status">${this.#empty()}</p>`}</section>
      ${side(-1, koEn('이전', 'Previous'))}${side(1, koEn('다음', 'Next'))}
      <section class="words"><strong>${row?.title}</strong><small>${row?.sub}</small>
        ${row ? html`<button type="button" class=${has ? 'add has' : 'add'} ?disabled=${busy || has} @click=${() => this.#add(row)}>${this.#word(row, this.adding === row.key)}</button>` : nothing}
        ${this.error ? html`<p role="alert">${this.error}</p>` : nothing}${this.notice ? html`<p role="status">${this.notice}</p>` : nothing}</section>
      <section class="model"><small>${family ? koEn(`${family} 계열`, `${family} family`) : koEn('계열을 알 수 없어 모든 LoRA를 보여 줘요', 'Family not known, so every LoRA is shown')}</small>
        <strong>${this.label || koEn('쓰는 모델', 'Model in use')}</strong><span>${rows.length ? koEn(`${Math.max(this.#total, rows.length)}개 중 ${at + 1}번째`, `${at + 1} of ${Math.max(this.#total, rows.length)}`) : nothing}</span></section>
      <footer>${this.added.size ? html`<small>${koEn('방금 넣은 것', 'Added now')}</small>${repeat(this.added, ([name]) => name, ([, title]) => html`<span>${title}</span>`)}`
        : html`<small>${koEn('휠로 돌리고, 가운데 그림을 누르면 들어가요.', 'Turn with the wheel. Press the picture in the middle to add it.')}</small>`}</footer>
    </dialog>`;
  }
  #word(row: Row, busy = false) {
    return this.#has(row) ? koEn('넣었어요', 'Added') : busy ? koEn('확인 중…', 'Checking…') : koEn('눌러서 넣기', 'Press to add');
  }
  #empty() {
    if (this.loading) return koEn('LoRA를 불러오고 있어요…', 'Loading LoRAs…');
    if (this.error) return koEn('LoRA를 불러오지 못했어요. 다른 이름으로 찾아보세요.', 'LoRAs could not be loaded. Try another search.');
    if (this.#query) return koEn('이름에 맞는 LoRA가 없어요.', 'No LoRAs match this search.');
    return this.#fit ? koEn(`${this.family}에 맞는 LoRA가 없어요. 전체를 누르면 다른 것도 보여요.`, `No LoRAs made for ${this.family}. Press All to see the others.`) : koEn('LoRA를 찾지 못했어요.', 'No LoRAs found.');
  }
  /** Only the cards near the window are drawn, each on its place of the arc. */
  #cards(tall: number, top: number) {
    const { rows, rot, width } = this;
    if (!width) return nothing;
    const wide = tall * .74, radius = Math.max(width * 1.1, 1200), step = wide * 1.14 / radius;
    const reach = Math.ceil((width / 2 + wide) / (wide * 1.14)) + 1, centre = Math.round(rot), first = Math.max(0, centre - reach);
    return repeat(rows.slice(first, centre + reach + 1), row => row.key, (row, offset) => {
      const index = first + offset, middle = index === centre, angle = (index - rot) * step, near = Math.max(0, 1 - Math.abs(index - rot));
      const x = width / 2 + radius * Math.sin(angle) - wide / 2, y = top + tall * .08 + radius * (1 - Math.cos(angle));
      return html`<button type="button" class="card ${row.shown ? '' : 'plate'} ${this.#has(row) ? 'has' : ''}" aria-current=${middle} tabindex=${middle ? 0 : -1} aria-label=${middle ? row.title + ' · ' + this.#word(row) : row.title}
        style=${styleMap({ width: wide + 'px', height: tall + 'px', zIndex: String(100 - Math.abs(index - centre)), transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${angle.toFixed(4)}rad) scale(${(1 + near * .16).toFixed(3)})` })}
        @click=${() => { if (index === Math.round(this.target)) void this.#add(row); else this.#go(index); }}>
        <span class="face" style="--tone:${tone(row.title)}"><b>${row.title}</b>${row.image ? html`<img src=${row.image} alt="" loading="lazy" draggable="false" @error=${(event: Event) => { (event.target as HTMLElement).hidden = true; }}>` : nothing}</span><i class="in"></i></button>`;
    });
  }

  #go(next: number) {
    this.target = Math.max(0, Math.min(this.rows.length - 1, next)); this.notice = this.error = '';
    if (!this.#frame) this.#frame = requestAnimationFrame(this.#turn);
  }
  #turn = () => {
    const left = this.target - this.rot, there = motionReduced() || Math.abs(left) < .002;
    this.rot = there ? this.target : this.rot + left * .2;
    this.#frame = there ? 0 : requestAnimationFrame(this.#turn);
  };
  #key = (event: KeyboardEvent) => {
    const at = Math.round(this.target), next = ({ ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: this.rows.length - 1 } as Record<string, number>)[event.key];
    if (next === undefined || event.target instanceof HTMLInputElement) return;
    event.preventDefault(); this.#go(next);
  };
  #type = (event: Event) => {
    this.#query = (event.target as HTMLInputElement).value.trim(); this.notice = '';
    clearTimeout(this.#timer); this.#listing.abort();
    this.#timer = window.setTimeout(() => this.#load(), 220);
  };

  /** Puts the rows together again; the screen calls it when its own list of files has arrived. */
  gather() {
    const known = new Set(this.#items.map(({ asset }) => tail(asset.file))), word = same(this.#query);
    const plain = this.loading || this.#fit ? [] : [...new Set(this.request().files)].filter(name => validName(name) && !known.has(tail(name)) && same(name).includes(word)).sort((a, b) => a.localeCompare(b));
    this.rows = [...this.#items.map(shown => ({ key: shown.asset.id, title: shown.displayName || koEn('이름 없는 LoRA', 'Unnamed LoRA'), sub: [shown.version, shown.base].filter(Boolean).join(' · '), image: shown.previewUrl, shown, file: shown.asset.file })),
      ...plain.map(file => ({ key: 'file:' + file, title: modelStem(file), sub: koEn('ComfyUI 파일 · 자산 기록 없음', 'ComfyUI file · no library record'), image: '', file }))];
  }
  async #load() {
    this.#listing.abort();
    const { signal } = this.#listing = new AbortController(), fit = this.#fit;
    this.loading = true; this.error = ''; this.#items = []; this.#total = this.rot = this.target = 0; this.gather();
    try {
      for (let offset = 0, more = true; more;) {
        const page = await this.request().source.loraPage(this.#query, fit ? this.family : '', offset, signal);
        this.#items = [...this.#items, ...page.items]; this.#total = page.total;
        if (fit && !this.#query) this.fits = page.total;
        if (!offset) this.rot = this.target = Math.max(0, Math.min(3, page.items.length - 1));
        offset = page.next; more = offset > 0 && offset < MOST;
        this.gather();
      }
    } catch (error) { if (!isAbort(error)) this.error = (error as Error).message; }
    if (signal.aborted) return;
    this.loading = false; this.gather();
  }
  async #add(row: Row) {
    if (this.adding || this.#has(row)) return;
    this.adding = row.key; this.error = this.notice = '';
    try {
      let name = row.file, details: LoraDetails;
      if (row.shown) {
        ({ name, details } = await this.request().source.transferLora(row.shown.asset));
        if (!this.isConnected) return;
        this.#verified.set(row.shown.asset.id, name);
      }
      const { add, single } = this.request();
      if (this.#has(row)) this.notice = koEn(`${row.title}은 이미 들어 있어요.`, `${row.title} is already added.`);
      else if (!add(name, details)) this.error = koEn('넣지 못했어요. 넣을 수 있는 개수와 현재 작업을 확인하세요.', 'It could not be added. Check how many fit and the current work.');
      else { this.added = new Map(this.added).set(same(name), row.title); if (single) this.leave(); }
    } catch (error) { if (!isAbort(error)) this.error = (error as Error).message; } finally { this.adding = ''; }
  }
  async begin() {
    await this.updateComplete;
    if (!this.isConnected) return;
    this.#size.observe(this.dialog);
    const { source, label } = this.request(), model = await source.baseModel().catch(() => undefined);
    if (!this.isConnected) return;
    this.label = label || model?.displayName || ''; this.family = model?.base || '';
    if (!this.#timer) void this.#load();
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    this.#listing.abort(); this.#size.disconnect(); clearTimeout(this.#timer); cancelAnimationFrame(this.#frame);
  }
}
customElements.define('awiw-lora-dial', LoraDial);

/** Opens the dial; the screen keeps the element to close it, or to say that its own files changed. */
export function openLoraDial(request: () => LoraRequest) {
  const view = new LoraDial();
  view.request = request;
  void view.ask(request().source.signal);
  if (view.isConnected) void view.begin();
  return view;
}
