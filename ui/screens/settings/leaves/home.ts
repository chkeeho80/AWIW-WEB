// ② This AWIW: its version and address, where what is made is kept, the local server (refresh, restart, stop after a
// question naming the ComfyUI that stops with it), and the window that prepares the AI on this PC.
// The version and the data folder are the values the list already reads (no read of their own).
import { html } from 'lit';
import { openLocalAi } from '../../../parts/local-ai/window.ts';
import '../../../parts/question/question.ts';
import type { Question } from '../../../parts/question/question.ts';
import { appUpdates } from '../../../data/app-updates.ts';
import { controlApp, readAppRuntime } from '../../../data/app-runtime.ts';
import { downloadSettings } from '../../../data/download-settings.ts';
import { failureOf, isAbort } from '../../../data/live.ts';
import type { AppRuntime } from '../../../data/settings-types.ts';
import { getLocale } from '../../../../shared/i18n.js';
import { homeView, type ServerPhase } from '../view.ts';
import { Leaf, row } from '../rows.ts';
import { rich, say, tr } from '../text.ts';

type Message = { text: string; tone: 'warn' | 'tell' } | null;
const CONFLICTS = ['runtime_busy', 'runtime_restart_unavailable', 'runtime_stop_unavailable', 'runtime_action_pending'];

export class HomePage extends Leaf {
  #runtime: AppRuntime | null = null;
  #phase: ServerPhase = 'loading';
  #asking = false;
  #message: Message = null;
  #stop = new AbortController();
  #watching: (() => void)[] = [];

  connectedCallback() {
    super.connectedCallback();
    this.#stop = new AbortController();
    const redraw = () => this.requestUpdate();
    this.#watching = [appUpdates.subscribe(redraw), downloadSettings.subscribe(redraw)];
    void this.#refresh();
  }
  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.#watching) stop();
    this.#stop.abort();
  }

  /** The line of the list this page belongs to is read again too: it stands on another reading. */
  #silent() { this.#phase = 'offline'; appUpdates.nudge(); }

  async #refresh() {
    this.#phase = 'loading'; this.#message = null; this.requestUpdate();
    try {
      this.#runtime = await readAppRuntime(this.#stop.signal);
      this.#phase = 'running';
      if (this.#runtime.lastError) this.#message = { text: tr('actionFailed'), tone: 'warn' };
    } catch (error) {
      if (isAbort(error) && this.#stop.signal.aborted) return;
      const failure = failureOf(error);
      if (failure.status) this.#phase = 'error'; else this.#silent();
      this.#message = { text: failure.message, tone: 'warn' };
    }
    this.requestUpdate();
  }

  async #control(action: 'restart' | 'stop') {
    const from = this.#runtime;
    if (!from) return;
    if (action === 'stop') {
      this.#asking = true; this.requestUpdate();
      const yes = await this.renderRoot.querySelector<Question>('awiw-question')!.ask();
      this.#asking = false;
      if (!yes) { this.requestUpdate(); return; }
    }
    this.#phase = 'submitting'; this.#message = null; this.requestUpdate();
    try {
      const outcome = await controlApp(action, from, { signal: this.#stop.signal, onAccepted: () => {
        this.#phase = action === 'restart' ? 'restarting' : 'stopping';
        this.#message = { text: tr(action === 'restart' ? 'waitRestart' : 'waitStop'), tone: 'tell' }; this.requestUpdate();
      } });
      if (outcome.kind === 'timeout') { this.#phase = `${action}-timeout`; this.#message = { text: tr(`timeout-${action}`), tone: 'warn' }; }
      else if (outcome.kind === 'stopped') { this.#phase = 'stopped'; this.#runtime = null; this.#message = { text: tr('stoppedNow'), tone: 'tell' }; }
      else {
        this.#runtime = outcome.runtime; this.#phase = 'running';
        this.#message = outcome.kind === 'restarted' ? { text: tr('restarted'), tone: 'tell' } : { text: tr(outcome.kind === 'failed' ? 'actionFailed' : 'otherServer'), tone: 'warn' };
      }
    } catch (error) {
      if (isAbort(error) && this.#stop.signal.aborted) return;
      const failure = failureOf(error);
      if (failure.status === 409) {
        this.#message = { text: failure.code && CONFLICTS.includes(failure.code) ? tr(failure.code) : failure.message, tone: 'warn' };
        try { this.#runtime = await readAppRuntime(this.#stop.signal); this.#phase = 'running'; }
        catch (readError) { if (this.#stop.signal.aborted) return; if (failureOf(readError).status) this.#phase = 'error'; else this.#silent(); }
      } else {
        if (failure.status) this.#phase = 'error'; else this.#silent();
        this.#message = { text: failure.status ? failure.message : tr('requestLost'), tone: 'warn' };
      }
    }
    this.requestUpdate();
  }

  render() {
    const updates = appUpdates.get(), view = homeView({ updates: { data: updates.data, error: updates.error }, downloads: downloadSettings.get(),
      runtime: this.#runtime, phase: this.#phase, asking: this.#asking, host: location.host });
    const pending = (reading: { error: unknown }) => reading.error ? tr('unknown') : '…';
    const owned = view.question?.ownedComfy ?? [];
    const taskName = (task: AppRuntime['activeTasks'][number]) => (getLocale() === 'ko' ? task.titleKo || task.titleEn : task.titleEn || task.titleKo) || task.name || task.label || task.type || tr('activeTask');
    return html`<div class="page">
      <p class="say">${rich(view.sentence, { version: view.version ?? pending(updates), host: view.host })}<br>
        ${rich('homeFolder', { folder: view.dataFolder ?? pending(downloadSettings.get()) })}</p>
      ${row(tr('localServer'), html`
        <div role="status" aria-busy=${String(view.server.busy)}>${view.server.state.key === 'server-running' ? '' : html`<span class="state ${view.server.tone === 'bad' ? 'bad' : ''}">${say(view.server.state)}</span>`}</div>
        ${this.#message ? html`<p class=${this.#message.tone} role=${this.#message.tone === 'warn' ? 'alert' : 'status'}>${this.#message.text}</p>` : ''}
        <div class="line">
          <button type="button" class="act" data-action="refresh" title=${tr('refreshFull')} ?disabled=${view.refresh.disabled} @click=${() => void this.#refresh()}>${tr('refresh')}</button>
          ${view.restart.shown ? html`<button type="button" class="act" data-action="restart" title=${tr('restartFull')} ?disabled=${view.restart.disabled} @click=${() => void this.#control('restart')}>${tr('restart')}</button>` : ''}
          <button type="button" class="act danger" data-action="stop" title=${tr('stopFull')} ?disabled=${view.stop.disabled} @click=${() => void this.#control('stop')}>${tr('stop')}</button>
        </div>
        ${view.taskNames.length && view.notes.some(note => note.key === 'serverWaitForTasks') ? html`<ul class="tasks">${view.taskNames.map(task => html`<li>${taskName(task)}</li>`)}</ul>` : ''}
        ${view.notes.map(note => html`<small class="note">${say(note)}</small>`)}
        <awiw-question danger yes-label=${tr('stopFull')} no-label=${tr('keepRunning')}
          text=${owned.length ? tr('stopQuestionNamed', { names: owned.join(', ') }) : tr('stopQuestion')}></awiw-question>`)}
      ${row(tr('localAi'), html`<button type="button" class="act" data-action="local-ai" @click=${() => openLocalAi(this.#stop.signal)}>${tr('localAiOpen')}</button>`, tr('localAiNote'))}
    </div>`;
  }
}
customElements.define('awiw-settings-home', HomePage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-home': HomePage } }
