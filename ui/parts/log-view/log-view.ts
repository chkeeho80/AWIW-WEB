// Process output, as the screen's state calculation grouped and filtered it (see lines.ts for the line rules).
// A group is a row on one thread: seconds after start, a dot, its title; then its lines sunk into small marks
// (longer line, taller mark) in one column for every row. Only a closed group's last warnings and errors stay
// readable under it; an open group shows its lines as text. The count shows when the row is pointed at or open.
// The tools under the output say what the person wants (level, words, stream, copy, open all); the screen filters and copies.
// While the screen follows a start, new lines come out one after another, the last ones of the live group stay
// readable and the view keeps to the bottom unless the person scrolled up. Afterwards new lines read for a moment, then sink.
import { LitElement, css, html, type PropertyValues } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Phrase } from '../../text/phrase.ts';
import { base, emit, motionReduced } from '../base.ts';
import { controls } from '../controls.ts';
import type { MenuOption } from '../word-menu/word-menu.ts';
import '../word-menu/word-menu.ts';
import type { LogFilter, LogLine, Segment } from './lines.ts';

export type LogGroup = {
  kind: string; title: Phrase; offset: number; count: number; state: 'live' | 'bad' | '';
  open: boolean; lines: { line: LogLine; nodeLink: boolean }[]; hidden: number; pinned: string[];
};
/** What the screen's state calculation gives for the output (launcherView(...).log). */
export type LogState = {
  groups: LogGroup[]; follow: boolean; showExpandAll: boolean; allOpen: boolean; empty: Phrase | null;
  counts: { warning: number; error: number }; copy: string; canCopy: boolean;
  download: { href: string; name: string; path: string } | null;
};
export type LogLabels = {
  all: string; warnings: string; errors: string; find: string; copy: string; download: string;
  expandAll: string; collapseAll: string; nodeLink: string; output: string;
  seconds(value: number): string; lines(count: number): string; older(count: number): string;
};

const FRESH_MS = 2400, FRESH_MAX = 6, MARKS = 300, LIVE_KEEP = 9;
const LEVEL_CLASS: Record<string, string> = { error: 'error', warning: 'warning', success: 'success' };
const kindOf = (line: LogLine) => LEVEL_CLASS[line.level] ?? (line.stream === 'system' ? 'system' : '');
const tone = (segment: Segment) => (segment.color ? `c-${segment.color}` : '') + (segment.bold ? ' bold' : '');

export class LogView extends LitElement {
  static properties = {
    log: { attribute: false }, filter: { attribute: false }, streams: { attribute: false }, labels: { attribute: false },
    say: { attribute: false }, nodeHref: { attribute: 'node-href' }, dim: { type: Boolean, reflect: true }, running: { type: Boolean, reflect: true }, revealed: { state: true },
  };
  declare log: LogState;
  declare filter: LogFilter;
  /** The stream choices (all, stdout, stderr, system) in words. */
  declare streams: readonly MenuOption[];
  declare labels: LogLabels;
  declare say: (phrase: Phrase) => string;
  declare nodeHref: string;
  /** Nothing runs: the output and its dots go faint. */
  declare dim: boolean;
  /** The program runs: a light travels down the thread now and then. */
  declare running: boolean;
  declare revealed: number;
  #known = new Set<string>();
  #arrived = new Set<string>();
  #fresh = new Map<string, number>();
  #pending: string[] = [];
  #timer: ReturnType<typeof setInterval> | undefined;
  #freshTimer: ReturnType<typeof setTimeout> | undefined;
  #atBottom = true;
  #run: string | undefined = undefined;

  constructor() {
    super();
    this.log = { groups: [], follow: false, showExpandAll: false, allOpen: false, empty: null, counts: { warning: 0, error: 0 }, copy: '', canCopy: false, download: null };
    this.filter = { level: 'all', stream: 'all', query: '' };
    this.streams = []; this.nodeHref = ''; this.dim = false; this.running = false; this.revealed = 0;
    this.labels = { all: '', warnings: '', errors: '', find: '', copy: '', download: '', expandAll: '', collapseAll: '', nodeLink: '', output: '', seconds: String, lines: String, older: String };
    this.say = phrase => phrase.key;
  }

  // Columns of every row: seconds (right-aligned) · the dot on the thread · title · marks · count.
  // The row height comes from the screen (--log-row), which knows how much room the page has.
  static styles = [base, controls, css`
    :host { display: flex; flex-direction: column; min-height: 0; --row: var(--log-row, 40px); }
    .scroll {
      flex: 0 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: none;
      mask-image: linear-gradient(var(--color-ink) 0, var(--color-ink) calc(100% - 36px), transparent);
      transition: opacity var(--duration-slow);
    }
    .scroll:focus-visible { outline: 0; }
    :host([dim]) .scroll { opacity: .4; }
    .inner { position: relative; display: grid; grid-template-columns: 56px 40px max-content minmax(0, 1fr) auto; align-content: start; padding: 6px 0 56px; }
    .thread { position: absolute; left: 75px; top: calc(6px + var(--row) / 2); width: 1px; height: var(--thread, 0px); background: linear-gradient(var(--color-line-strong), var(--color-line)); }
    .thread::after { content: ''; position: absolute; left: -2px; top: 0; width: 5px; height: 38px; border-radius: var(--radius-4); opacity: 0; background: linear-gradient(transparent, var(--color-accent)); }
    :host([running]) .thread::after { animation: run 7s linear infinite; }
    section, .row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; }
    .row { align-items: center; height: var(--row); width: 100%; text-align: start; white-space: nowrap; }
    .offset { font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-faint); text-align: right; }
    .dot { position: relative; justify-self: start; margin-left: 15px; width: 9px; height: 9px; border-radius: 50%; background: var(--color-accent); transition: background var(--duration-slow), outline-color var(--duration-slow); }
    section[data-state=live] .dot { outline: 5px solid color-mix(in srgb, var(--color-accent) 18%, transparent); animation: beat 1s ease-in-out infinite; }
    section[data-state=bad] .dot { background: var(--color-danger); }
    :host([dim]) .dot { background: var(--color-raised-3); outline: 0; animation: none; }
    .title { padding-right: 28px; font-size: var(--font-size-16); font-weight: var(--weight-medium); color: var(--color-ink); transition: color var(--duration-fast); }
    section[data-state=bad] .title { color: var(--color-danger); }
    .row:hover .title { color: var(--color-accent); }
    .count { padding: 0 8px 0 16px; font-size: var(--font-size-12); color: var(--color-ink-faint); opacity: 0; transition: opacity var(--duration-fast); }
    .row:is(:hover, [aria-expanded=true]) .count { opacity: 1; }
    /* Newest marks at the right; when they do not fit, the oldest go off the left edge. Marks stand on 74% of the row. */
    .marks { display: flex; flex-direction: row-reverse; justify-content: safe flex-end; align-items: flex-end; gap: 2px; align-self: start;
      height: calc(var(--row) * .74); overflow: hidden; min-width: 0; }
    .marks i { flex: none; width: 4px; height: calc(5px + var(--long) * (var(--row) * .5 - 5px)); background: var(--color-ink-subtle); }
    .marks i.warning { background: var(--color-progress); }
    .marks i.error { background: var(--color-danger); }
    .marks i.success { background: var(--color-accent); }
    .marks i.system { background: var(--color-ink-muted); }
    .lines { grid-column: 3 / -1; min-width: 0; padding: 0 12px 8px 0; }
    .line { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font: var(--font-size-12) var(--font-family-mono); line-height: 21px; color: var(--color-ink-muted); user-select: text; }
    .line.pinned { margin-bottom: 3px; }
    .line.in { animation: arrive .35s ease-out; }
    .line.warning { color: var(--color-progress); }
    .line.error { color: var(--color-danger); }
    .line.success { color: var(--color-accent); }
    .line.system { color: var(--color-ink); }
    .line a { color: var(--color-ink); text-decoration: underline; text-underline-offset: 3px; margin-left: var(--spacing-8); }
    .c-red { color: var(--color-danger); } .c-green { color: var(--color-accent); } .c-yellow { color: var(--color-progress); }
    .c-blue, .c-magenta, .c-cyan { color: var(--color-info); } .c-muted { color: var(--color-ink-faint); } .bold { font-weight: var(--weight-bold); }
    .all { position: absolute; left: 96px; bottom: 24px; font-size: var(--font-size-13); }
    .empty { grid-column: 3 / -1; margin: 8px 0 0; font-size: var(--font-size-14); color: var(--color-ink-muted); }

    .tools { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 26px; min-height: 40px; padding: 4px 0 0 96px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .tools > span { display: flex; align-items: center; gap: 22px; }
    .tools .word { font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    .tools .word[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
    .find {
      width: 170px; height: 32px; padding: 0 var(--spacing-12); border: 0; border-radius: var(--radius-8); outline: 0;
      background: var(--color-line); color: var(--color-ink); font: var(--font-size-13) var(--font-family-mono);
      transition: width var(--duration-base) var(--ease-out), background var(--duration-fast);
    }
    .find:is(:focus, :not(:placeholder-shown)) { width: 240px; background: var(--color-line-strong); box-shadow: var(--shadow-ring-accent); }
    .find::placeholder { color: var(--color-ink-faint); font-family: var(--font-family-ui); }
    a.word { text-decoration: none; }
    a.word[aria-disabled=true] { opacity: .45; pointer-events: none; }
    @media (max-width: 1400px) {
      .tools { gap: 4px 16px; padding-left: 0; }
      .tools > span { gap: 14px; }
      .find { width: 112px; }
      .find:is(:focus, :not(:placeholder-shown)) { width: 150px; }
    }
    @keyframes beat { 50% { outline-width: 9px; outline-color: transparent; } }
    @keyframes run { 0% { top: 0; opacity: 0; } 6% { opacity: .9; } 38% { opacity: .9; } 46%, 100% { top: calc(100% - 38px); opacity: 0; } }
    @keyframes arrive { from { opacity: 0; filter: blur(3px); } }
  `];

  render() {
    const { log, filter, labels } = this;
    const level = (id: LogFilter['level'], text: string) => html`<button type="button" class="word" aria-pressed=${filter.level === id ? 'true' : 'false'}
      @click=${() => this.#filter({ level: id })}>${text}</button>`;
    return html`<div class="scroll" tabindex="0" role="log" aria-live="off" aria-label=${labels.output} @scroll=${this.#scrolled}>
        <div class="inner">
          ${log.groups.length > 1 ? html`<i class="thread" aria-hidden="true"></i>` : ''}
          ${repeat(log.groups, group => group.kind, group => this.#group(group))}
          ${log.empty ? html`<p class="empty">${this.say(log.empty)}</p>` : ''}
          ${log.showExpandAll ? html`<button type="button" class="quiet all" @click=${() => emit(this, 'awiw-toggle-all', {})}>${log.allOpen ? labels.collapseAll : labels.expandAll}</button>` : ''}
        </div>
      </div>
      <div class="tools">
        <span>${level('all', labels.all)}${level('warning', `${labels.warnings} ${log.counts.warning}`)}${level('error', `${labels.errors} ${log.counts.error}`)}</span>
        <span><input class="find" .value=${filter.query} placeholder=${labels.find} aria-label=${labels.find} spellcheck="false"
            @input=${(event: Event) => this.#filter({ query: (event.target as HTMLInputElement).value })}>
          <awiw-word-menu quiet .value=${filter.stream} .label=${this.streams.find(item => item.id === filter.stream)?.label ?? ''} .options=${this.streams}
            @awiw-pick=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.#filter({ stream: event.detail.value }); }}></awiw-word-menu></span>
        <span><button type="button" class="word" ?disabled=${!log.canCopy} @click=${() => emit(this, 'awiw-copy', { text: log.copy })}>${labels.copy}</button>
          <a class="word" href=${log.download?.href ?? ''} download=${log.download?.name ?? ''} title=${log.download?.path || labels.download}
            aria-disabled=${log.download ? 'false' : 'true'}>${labels.download}</a></span>
      </div>`;
  }

  #group(group: LogGroup) {
    const shown = group.lines.filter(item => this.#known.has(item.line.key));
    const live = group.state === 'live' ? new Set(shown.slice(-LIVE_KEEP).map(item => item.line.key)) : null;
    const pinned = new Set(group.pinned);
    const asText = (key: string) => group.open || pinned.has(key) || this.#fresh.has(key) || Boolean(live?.has(key));
    const text = shown.filter(item => asText(item.line.key));
    const marks = group.open ? [] : shown.filter(item => !asText(item.line.key)).slice(-MARKS).reverse();
    return html`<section data-state=${group.state}>
      <button type="button" class="row" aria-expanded=${group.open ? 'true' : 'false'} @click=${() => emit(this, 'awiw-toggle-group', { id: group.kind })}>
        <span class="offset">${group.kind === 'after' ? '' : this.labels.seconds(group.offset)}</span><i class="dot" aria-hidden="true"></i>
        <span class="title">${this.say(group.title)}</span>
        <span class="marks" aria-hidden="true">${marks.map(({ line }) =>
          html`<i class=${kindOf(line)} style="--long:${Math.min(1, line.text.length / 110).toFixed(3)}"></i>`)}</span>
        <span class="count">${group.hidden ? this.labels.older(group.hidden) : this.labels.lines(group.count)}</span>
      </button>
      ${text.length ? html`<div class="lines">${repeat(text, item => item.line.key, item => this.#line(item, pinned.has(item.line.key)))}</div>` : ''}
    </section>`;
  }

  #line({ line, nodeLink }: LogGroup['lines'][number], pinned: boolean) {
    return html`<div class="line ${kindOf(line)}${pinned ? ' pinned' : ''}${this.#arrived.has(line.key) ? ' in' : ''}" title=${line.text}>${line.segments.map(segment =>
      html`<span class=${tone(segment)}>${segment.text}</span>`)}${nodeLink && this.nodeHref ? html`<a href=${this.nodeHref}>${this.labels.nodeLink}</a>` : ''}</div>`;
  }

  #filter(change: Partial<LogFilter>) { emit(this, 'awiw-filter', { ...this.filter, ...change }); }

  #scrolled(event: Event) {
    const box = event.target as HTMLElement;
    this.#atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 24;
  }

  // Which lines are shown: while following a start, new lines join a queue that comes out a sixth at a time every
  // 0.1 s; otherwise they all show at once and, after the first paint, read as text for 2.4 s (six at most).
  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('log')) return;
    // Another run on show: its lines are not news.
    const run = this.log.download?.href ?? '';
    if (run !== this.#run) { this.#run = run; this.#known.clear(); this.#fresh.clear(); this.#arrived.clear(); this.#pending = []; }
    const first = this.#known.size === 0, now = Date.now(), slow = this.log.follow && !motionReduced();
    this.#arrived.clear();
    for (const group of this.log.groups) for (const { line } of group.lines) {
      if (this.#known.has(line.key) || this.#pending.includes(line.key)) continue;
      if (slow) this.#pending.push(line.key);
      else {
        this.#known.add(line.key);
        if (!first) { this.#arrived.add(line.key); if (!this.log.follow) this.#fresh.set(line.key, now + FRESH_MS); }
      }
    }
    if (!slow && this.#pending.length) { for (const key of this.#pending) this.#known.add(key); this.#pending = []; }
    for (const [key, until] of this.#fresh) if (until <= now) this.#fresh.delete(key);
    while (this.#fresh.size > FRESH_MAX) this.#fresh.delete(this.#fresh.keys().next().value!);
    if (this.#fresh.size && !this.#freshTimer) this.#freshTimer = setTimeout(() => { this.#freshTimer = undefined; this.requestUpdate('log'); }, FRESH_MS + 50);
    if (this.#pending.length && !this.#timer) this.#timer = setInterval(() => this.#reveal(), 100);
  }

  #reveal() {
    for (const key of this.#pending.splice(0, Math.ceil(this.#pending.length / 6))) { this.#known.add(key); this.#arrived.add(key); }
    if (!this.#pending.length) { clearInterval(this.#timer); this.#timer = undefined; }
    this.revealed++;
  }

  protected updated() {
    const box = this.renderRoot.querySelector<HTMLElement>('.scroll'), inner = box?.firstElementChild as HTMLElement | null;
    const sections = inner?.querySelectorAll('section');
    // The thread runs from the first dot to the last.
    if (sections?.length) inner!.style.setProperty('--thread', `${sections[sections.length - 1].offsetTop - sections[0].offsetTop}px`);
    if (box && this.log.follow && this.#atBottom) box.scrollTop = box.scrollHeight;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearInterval(this.#timer); this.#timer = undefined;
    clearTimeout(this.#freshTimer); this.#freshTimer = undefined;
  }
}
customElements.define('awiw-log-view', LogView);
declare global {
  interface HTMLElementTagNameMap { 'awiw-log-view': LogView }
  interface HTMLElementEventMap {
    'awiw-filter': CustomEvent<LogFilter>; 'awiw-copy': CustomEvent<{ text: string }>;
    'awiw-toggle-group': CustomEvent<{ id: string }>; 'awiw-toggle-all': CustomEvent<Record<string, never>>;
  }
}
