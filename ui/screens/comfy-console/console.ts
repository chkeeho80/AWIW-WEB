// The console screen (#comfy/console): one line in the middle of the page; what was said rises above it and older lines
// sink into the dark. It draws what consoleView() works out from the environment's terminal value (ui/data) and keeps
// only its own memory: an action on its way, the typed text of each session, which cards the person folded, whether
// new output is followed, and the place in the command history.
import { getLocale } from '../../../shared/i18n.js';
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { selectedSession, showSession, terminalAction, terminalOf, type TerminalValue } from '../../data/comfy-terminal.ts';
import { failureOf } from '../../data/live.ts';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { toClipboard } from '../../parts/clipboard.ts';
import type { ConsoleContext } from './index.ts';
import { consoleStyles } from './styles.ts';
import { tr } from './text.ts';
import { cardsOf, consoleView, DIAGNOSTICS, diagnostic, environmentPython, folderEnd, historyStep, type Card, type ConsoleView } from './view.ts';

/** What was typed in each session's line, kept while the page lives (old: per environment, per session). */
const drafts = new Map<string, string>();

export class ComfyConsole extends LitElement {
  static properties = {
    context: { attribute: false }, value: { state: true }, busy: { state: true }, failure: { state: true },
    follow: { state: true }, aboutOpen: { state: true }, typed: { state: true }, folds: { state: true },
  };
  static styles = [base, controls, consoleStyles];
  declare context: ConsoleContext;
  declare value: TerminalValue;
  declare busy: boolean;
  /** The last action's failure (a read failure comes with the value). */
  declare failure: string;
  declare follow: boolean;
  declare aboutOpen: boolean;
  /** The line's text, so the "use ComfyUI's Python" hint follows typing. */
  declare typed: string;
  /** Cards the person opened or folded, by session/record. */
  declare folds: ReadonlyMap<string, boolean>;
  private stop: (() => void) | null = null;
  private shownSession = '';
  private historyIndex: number | null = null;
  private pendingInput = '';
  private readonly onVisible = () => { if (!document.hidden) this.live?.nudge(); };

  constructor() {
    super();
    this.value = { reply: null, sessionId: '', output: '', cursor: null, error: null };
    this.busy = false; this.failure = ''; this.follow = true; this.aboutOpen = false; this.typed = ''; this.folds = new Map();
  }
  private get environmentId() { return this.context.environment()?.id ?? ''; }
  private get live() { return this.environmentId ? terminalOf(this.environmentId) : null; }
  private draftKey(sessionId: string) { return `${this.environmentId}/${sessionId}`; }

  connectedCallback() {
    super.connectedCallback();
    this.stop = this.live?.subscribe(value => { this.value = value; }) ?? null;
    if (this.live) this.value = this.live.get();
    document.addEventListener('visibilitychange', this.onVisible);
  }
  disconnectedCallback() {
    this.keepDraft();
    this.stop?.(); this.stop = null;
    document.removeEventListener('visibilitychange', this.onVisible);
    super.disconnectedCallback();
  }

  private get input() { return this.renderRoot.querySelector<HTMLInputElement>('.field input'); }
  private keepDraft() { if (this.shownSession && this.input) drafts.set(this.draftKey(this.shownSession), this.input.value); }

  protected willUpdate(changed: PropertyValues<this>) {
    // Another session on show: its own typed text comes back; the history place starts over.
    if (changed.has('value') && this.value.sessionId !== this.shownSession) {
      this.keepDraft();
      this.shownSession = this.value.sessionId;
      this.typed = drafts.get(this.draftKey(this.shownSession)) ?? '';
      this.historyIndex = null; this.pendingInput = '';
      this.lineText = this.typed;
    }
  }
  private lineText: string | null = null;
  protected updated() {
    const input = this.input;
    if (input && this.lineText !== null) { input.value = this.lineText; this.lineText = null; }
    if (this.follow) { const flow = this.renderRoot.querySelector('.flow'); if (flow) flow.scrollTop = flow.scrollHeight; }
  }

  private async act(request: Parameters<typeof terminalAction>[1]) {
    if (this.busy || !this.environmentId) return false;
    this.busy = true; this.failure = '';
    try { await terminalAction(this.environmentId, request); return true; }
    catch (error) { this.failure = failureOf(error).message || tr('error'); return false; }
    finally { this.busy = false; }
  }
  private setLine(text: string) {
    const input = this.input; if (!input) return;
    input.value = text; this.typed = text; this.historyIndex = null; input.focus();
  }
  private insert(text: string) { if (selectedSession(this.value)?.canCommand && !this.busy) this.setLine(text); }

  private async submit(event: SubmitEvent) {
    event.preventDefault();
    const input = this.input, session = selectedSession(this.value), reply = Boolean(session?.canInput);
    if (!input) return;
    const text = input.value;
    if ((!reply && !text.trim()) || this.busy || !(reply || session?.canCommand)) return;
    input.value = ''; this.typed = ''; this.historyIndex = null; this.pendingInput = '';
    drafts.set(this.draftKey(this.shownSession), '');
    const ok = await this.act(reply ? { action: 'input', text } : { action: 'command', command: text });
    if (!ok) { input.value = text; this.typed = text; }
    input.focus();
  }
  private keydown(event: KeyboardEvent) {
    const session = selectedSession(this.value);
    if (!session?.canCommand || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') || !session.history?.length) return;
    event.preventDefault();
    const input = event.target as HTMLInputElement;
    if (this.historyIndex === null) this.pendingInput = input.value;
    const step = historyStep(session.history, this.historyIndex, this.pendingInput, event.key);
    this.historyIndex = step.index; input.value = step.text; this.typed = step.text;
  }
  /** Scrolling up from the newest line stops following it. */
  private scrolled(event: Event) {
    const flow = event.target as HTMLElement;
    if (flow.scrollHeight - flow.clientHeight - flow.scrollTop > 32) this.follow = false;
  }
  private followAgain() { this.follow = true; }
  private toggleCard(card: Extract<Card, { kind: 'record' }>) {
    if (card.record.status === 'running') return;
    this.folds = new Map(this.folds).set(`${this.value.sessionId}/${card.key}`, card.shut);
  }
  private async copy() {
    if (await toClipboard(this.value.output)) this.context.toast(tr('copied'), { kind: 'success' });
    else { this.failure = tr('error'); this.context.toast(tr('error'), { kind: 'error' }); }
  }
  private select(id: string) {
    if (this.busy || !this.value.reply?.sessions.some(item => item.id === id)) return;
    this.keepDraft(); this.failure = '';
    showSession(this.environmentId, id);
  }

  private tabs(view: ConsoleView) {
    const environment = this.context.environment();
    const where = [environment?.name, view.shell, folderEnd(view.session?.cwd)].filter(Boolean).join(' · ');
    return html`<nav class="tabs" aria-label=${tr('sessions')}>
      <div class="tab-list">${view.sessions.map(item => html`<button type="button" class="tab" data-state=${item.status} aria-pressed=${String(item.id === this.value.sessionId)}
        title=${tr(item.status) + (item.currentCommand ? ` · ${item.currentCommand}` : '')} ?disabled=${this.busy} @click=${() => this.select(item.id)}>
        <i aria-hidden="true"></i><strong>${item.title}</strong><small>${tr(item.status)}</small></button>`)}</div>
      ${view.removed.length ? html`<details class="removed"><summary>${tr('removedSessions', { count: view.removed.length })}</summary>
        <div>${view.removed.map(item => html`<div class="removed-row"><span>${item.title}</span><button type="button" aria-label=${tr('restoreSessionNamed', { name: item.title })}
          ?disabled=${this.busy} @click=${() => void this.act({ action: 'restore-session', sessionId: item.id })}>${tr('restoreSession')}</button></div>`)}</div></details>` : nothing}
      <span class="where" title=${[view.session?.cwd, environment?.python].filter(Boolean).join('\n')}>${where}</span>
    </nav>`;
  }
  private card(card: Card) {
    if (card.kind === 'dropped') return html`<p class="records-notice">${tr('recordsDropped', { count: card.count })}</p>`;
    if (card.kind === 'legacy') return html`<details class="legacy" title=${tr('legacyHelp')}><summary>${tr('legacyOutput')}</summary><pre>${card.output}</pre></details>`;
    const { record } = card, exitKnown = Number.isSafeInteger(record.exitCode);
    const exit = record.status === 'running' ? '' : exitKnown ? tr('commandExit', { code: record.exitCode as number }) : tr(`record_${record.status}`);
    const duration = Number.isFinite(record.durationMs) && (record.durationMs as number) >= 0 ? tr('commandDuration', { seconds: ((record.durationMs as number) / 1000).toFixed(1) }) : '';
    return html`<article class="record" data-state=${record.status} data-shut=${String(card.shut)}>
      <header @click=${() => this.toggleCard(card)}><code title=${[record.cwd, record.command].filter(Boolean).join('\n')}>${record.command}</code>
        ${['running', 'interrupted'].includes(record.status) ? html`<span class="state">${tr(`record_${record.status}`)}</span>` : nothing}</header>
      ${record.output ? html`<pre>${record.output}</pre>` : nothing}
      <footer>${exit ? html`<span class="exit" data-code=${exitKnown ? String(record.exitCode) : 'unknown'} title=${record.status !== 'running' && record.exitCode == null ? tr('unknownExit') : ''}>${exit}</span>` : nothing}
        ${duration ? html`<span>${duration}</span>` : nothing}${record.outputTruncated ? html`<span>${tr('recordTruncated')}</span>` : nothing}</footer>
    </article>`;
  }
  private flow(view: ConsoleView) {
    const session = view.session, notice = view.notices.map(key => tr(key)).join(' ');
    const divider = [session?.createdAt ? new Date(session.createdAt).toLocaleString(getLocale()) : '', view.shell, session?.cwd].filter(Boolean).join(' · ');
    return html`<div class="flow" @scroll=${this.scrolled}><div class="pad"></div>
      ${notice ? html`<p class="notice">${notice}</p>` : nothing}
      <div class="divider">${divider}</div>
      ${view.structured ? html`<div class="records">${cardsOf(session, this.folds).map(card => this.card(card))}</div>` : nothing}
      <details class="transcript" ?open=${!view.structured}><summary ?hidden=${!view.structured}>${tr('fullTranscript')}</summary>
        <pre tabindex="0" role="log" aria-live="off" aria-label=${tr('output')}>${this.value.output}</pre></details>
    </div>`;
  }
  private line(view: ConsoleView) {
    const replying = view.mode === 'reply', session = view.session;
    const python = session?.canCommand ? environmentPython(this.typed, view.shell) : '';
    const error = this.failure || this.value.error?.message || '';
    return html`<div class="bottom">
      <h2 class="hello">${tr('hello')}</h2><p class="hello-sub">${tr('helloSub')}</p>
      ${this.follow ? nothing : html`<button type="button" class="follow" @click=${this.followAgain}>${tr('backToNew')}</button>`}
      ${error ? html`<p class="error" role="status">${error}</p>` : nothing}
      ${replying ? html`<div class="reply"><span>${tr('replyMode')}</span><small>${tr('inputHelp')}</small></div>` : nothing}
      ${python ? html`<button type="button" class="hint" @click=${() => this.setLine(python)}><span>${tr('otherPython')}</span><b>${tr('useEnvPython')}</b></button>` : nothing}
      <form class="field" @submit=${this.submit}><span class="mark" aria-hidden="true"></span>
        <input autocomplete="off" spellcheck="false" aria-label=${tr(replying ? 'input' : 'command')} placeholder=${tr(view.placeholder)} ?disabled=${!view.canType}
          @input=${(event: InputEvent) => { this.typed = (event.target as HTMLInputElement).value; }} @keydown=${this.keydown}>
        ${view.enabled('interrupt') ? html`<button type="button" class="stop" @click=${() => void this.act({ action: 'interrupt' })}>${tr('stopShort')}</button>` : nothing}
        ${view.mode === 'closed' && view.enabled('create') ? html`<button type="button" class="open" @click=${() => void this.act({ action: 'create' })}>${tr('openSession')}</button>` : nothing}
        ${view.mode === 'reply' || view.mode === 'command' ? html`<button type="submit" class="go" ?disabled=${!view.canType}>${tr(replying ? 'sendInput' : 'run')}</button>` : nothing}
      </form>
      <div class="say"><span class="say-label">${tr('often')}</span>
        ${DIAGNOSTICS.map(name => html`<button type="button" ?disabled=${!view.canInsert} @click=${() => this.insert(diagnostic(name, view.shell))}>${tr(name)}</button>`)}
        ${view.saved.map(item => html`<span class="saved"><button type="button" class="use" title=${item.command} ?disabled=${!view.canInsert} @click=${() => this.insert(item.command)}>${item.name}</button><button type="button" class="drop" aria-label=${tr('remove')} ?disabled=${this.busy} @click=${() => void this.act({ action: 'delete-command', id: item.id })}>×</button></span>`)}
        <button type="button" class="save" ?disabled=${!view.enabled('save')} @click=${() => { const text = this.input?.value ?? ''; if (text.trim()) void this.act({ action: 'save-command', command: text }); }}>${tr('saveThis')}</button>
      </div>
      <div class="foot"><span>${tr('userPermissions')}</span>
        ${view.enabled('copy') ? html`<button type="button" @click=${() => void this.copy()}>${tr('copy')}</button>` : nothing}
        ${view.enabled('end') ? html`<button type="button" @click=${() => void this.act({ action: 'end' })}>${tr('end')}</button>` : nothing}
        ${view.enabled('delete-session') ? html`<button type="button" title=${tr('removeSession')} @click=${() => void this.act({ action: 'delete-session' })}>${tr('removeSession')}</button>` : nothing}
        <button type="button" @click=${() => { this.aboutOpen = !this.aboutOpen; }}>${tr('about')}</button>
      </div>
      ${this.aboutOpen ? html`<div class="help">${['description', 'limitation', 'commandHelp', 'templateHelp'].map(key => html`<p>${tr(key)}</p>`)}</div>` : nothing}
    </div>`;
  }

  render() {
    const view = consoleView(this.value, this.busy);
    return html`<section class="console" data-stage=${view.stage} data-mode=${view.mode} data-running=${String(view.running)} aria-label=${tr('title')}>
      <div class="column">${this.flow(view)}${this.line(view)}</div>${this.tabs(view)}
    </section>`;
  }
}
customElements.define('awiw-comfy-console', ComfyConsole);
