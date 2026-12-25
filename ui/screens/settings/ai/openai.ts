// ⑥ ChatGPT · Codex: the OpenAI secure tunnel. The state and the five-step progress line, the official client, the tunnel
// ID and secret key (never shown again) with its expiry record, keeping the key on this PC, connecting at start, the
// tool permission, the actions (refresh, check, start, stop) and what is known about the connection.
// "Save connection" sends each changed part once, in order (ai/view.ts openaiSaveSteps); a part that saved goes back to
// the saved value at once, so a failure part way never sends a saved key again. After a failure the state is read
// again, never re-sent. While open the page reads the connection closely and lets go when it leaves.
import { html } from 'lit';
import { facts, factsStyles } from '../../../parts/facts.ts';

import '../../../parts/progress/progress.ts';
import {
  aiConnections, openAiAction, removeOpenAiKey, rereadAiConnections, saveOpenAiConfig, saveOpenAiExpiry, saveOpenAiKeyStorage, saveOpenAiPermissions,
  saveOpenAiStartup, watchOpenAiClosely,
} from '../../../data/ai-connections.ts';
import { failureOf, isAbort } from '../../../data/live.ts';
import type { AiConnections, Expiry } from '../../../data/settings-types.ts';
import { Leaf, aiHead, row, toggle } from '../rows.ts';
import { count, when } from '../text.ts';
import { flow, flowStyles } from './flow.ts';
import { KEYS, OFFICIAL, TUNNELS } from './openai-guide.ts';
import type { OpenAiGuide } from './openai-guide.ts';
import { openaiDraftOf, openaiSaveSteps, openaiView, relayReady, type OpenAiBusy, type OpenAiDraft, type SaveStep } from './view.ts';
import { sayAi, tra } from './text.ts';

type Openai = AiConnections['openai'];
const DAY = 86400000;

/** "2027-11-20 · 336 days left · recorded": the expiry as written down, counted from today. */
function expiryLine(expiry: Expiry) {
  if (expiry.mode === 'none') return tra('expiryNoneRecorded');
  if (expiry.mode !== 'date' || !expiry.date) return tra('expiryNotRecorded');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((new Date(`${expiry.date}T00:00:00`).getTime() - today.getTime()) / DAY);
  return tra(days < 0 ? 'expiryPassed' : days === 0 ? 'expiryToday' : 'expiryLeft', { date: expiry.date, days });
}
/** What OpenAI's side of the tunnel said, in words (a refused key, denied access, a limit, no answer); empty when nothing is wrong. */
function authentication(openai: Openai) {
  const code = openai.runtime.controlPlane?.code ?? '';
  if (code === 'mcp_key_rejected' || code === 'mcp_access_denied') return tra(`error-${code}`);
  if (code === 'mcp_control_plane_rate_limited' || code === 'mcp_control_plane_limited') return tra('error-limited');
  if (code === 'mcp_control_plane_unavailable' || code === 'mcp_control_plane_timeout') return tra('error-unavailable');
  return '';
}
/** The head word: OpenAI's answer wins over this PC's state while the tunnel runs. */
function statusOf(openai: Openai, fallback: string) {
  const runtime = openai.runtime, plane = runtime.controlPlane;
  if (!plane || ['stopped', 'stopping'].includes(runtime.state)) return fallback;
  if (plane.state === 'rejected') return tra(plane.code === 'mcp_access_denied' ? 'openai-denied' : 'openai-rejected');
  if (plane.state === 'limited') return tra('openai-limited');
  if (plane.state === 'unavailable') return tra('openai-unavailable');
  if (relayReady(runtime)) return fallback;
  return plane.state === 'checking' || runtime.localReady === true ? tra('openai-checking') : fallback;
}
function remoteLabel(openai: Openai) {
  const runtime = openai.runtime, plane = runtime.controlPlane, active = ['starting', 'running', 'stopping'].includes(runtime.state) || (runtime.pid ?? 0) > 0;
  if (!plane) return relayReady(runtime) ? tra('remote-connected') : active ? tra('remote-waiting') : tra('remote-none');
  if (runtime.state === 'stopped') return tra('remote-none');
  if (runtime.state === 'stopping') return tra('openai-stopping');
  const local = runtime.localReady === true ? tra('remote-local') : '';
  if (plane.state === 'rejected') return local + tra(plane.code === 'mcp_access_denied' ? 'remote-denied' : 'remote-rejected');
  if (plane.state === 'limited') return local + tra('openai-limited');
  if (plane.state === 'unavailable') return local + tra('remote-unavailable');
  if (relayReady(runtime)) return tra('openai-ready');
  if (plane.state === 'accepted') return tra('remote-relay-wait');
  return active ? tra('remote-waiting') : tra('remote-none');
}
function currentTools(openai: Openai) {
  const selected = openai.toolPermissions?.selected ?? [];
  return selected.includes('app-use') ? tra('fullApp') : selected.includes('creative-use') ? tra('currentCreative') : selected.length ? tra('currentLegacy') : tra('currentPlanning');
}

export class OpenAiPage extends Leaf {
  static styles = [...Leaf.styles, flowStyles, factsStyles];
  #draft: OpenAiDraft | null = null;
  #busy: OpenAiBusy = '';
  #feedback: { text: string; bad?: boolean } | null = null;
  #watching: (() => void) | null = null;
  #close: (() => void) | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.#close = watchOpenAiClosely();
    this.#watching = aiConnections.subscribe(({ data }) => {
      if (data && !this.#draft) this.#draft = openaiDraftOf(data.openai);
      this.requestUpdate();
    });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#watching?.(); this.#close?.(); this.#close = null; }

  #edit(change: Partial<OpenAiDraft>) {
    if (!this.#draft) return;
    this.#draft = { ...this.#draft, ...change };
    // without a key kept on this PC, connecting at start has nothing to use
    if (change.remember === false) this.#draft.startup = false;
    this.#feedback = null; this.requestUpdate();
  }

  /** One part saved: that part of the draft goes back to what the server now keeps. */
  #settle(step: SaveStep['step']) {
    const data = aiConnections.get().data;
    if (!data || !this.#draft) return;
    const saved = openaiDraftOf(data.openai), draft = this.#draft;
    if (step === 'config') { draft.tunnelId = saved.tunnelId; draft.key = ''; draft.expiry = saved.expiry; draft.expiryEdited = false; draft.remember = saved.remember; }
    if (step === 'expiry') { draft.expiry = saved.expiry; draft.expiryEdited = false; }
    if (step === 'storage') draft.remember = saved.remember;
    if (step === 'startup') draft.startup = saved.startup;
    if (step === 'permissions') { draft.capabilities = saved.capabilities; draft.image = saved.image; }
  }

  async #run(busy: Exclude<OpenAiBusy, ''>, work: () => Promise<string>) {
    this.#busy = busy; this.#feedback = { text: tra(`busy-${busy}`) }; this.requestUpdate();
    try {
      this.#feedback = { text: await work() };
    } catch (error) {
      const failure = failureOf(error);
      this.#feedback = { text: isAbort(error) || failure.code === 'TimeoutError' ? tra('lost') : failure.message, bad: true };
      if (this.isConnected) this.context.toast(this.#feedback.text, { kind: 'error' });
      rereadAiConnections();
    }
    this.#busy = ''; this.requestUpdate();
  }

  #save() {
    void this.#run('save', async () => {
      for (const step of openaiSaveSteps(aiConnections.get().data!.openai, this.#draft!)) {
        if (step.step === 'config') await saveOpenAiConfig(step.body);
        else if (step.step === 'expiry') await saveOpenAiExpiry(step.keyExpiry, step.keyRevision);
        else if (step.step === 'storage') await saveOpenAiKeyStorage(step.rememberKey);
        else if (step.step === 'startup') await saveOpenAiStartup(step.autoStart);
        else await saveOpenAiPermissions(step.permission);
        this.#settle(step.step);
      }
      return tra('done-save');
    });
  }
  #act(action: 'install' | 'start' | 'stop' | 'check') {
    void this.#run(action, async () => {
      const data = await openAiAction(action);
      if (action !== 'check') return tra(`done-${action}`);
      const evidence = data.openai.hostEvidence;
      return evidence?.call.confirmed ? tra('verifiedCall') : evidence?.discovery.confirmed ? tra('verifiedDiscovery') : tra('verifiedRelay');
    });
  }
  #removeKey() { void this.#run('remove-key', async () => { await removeOpenAiKey(); this.#settle('config'); return tra('done-remove-key'); }); }

  render() {
    const reading = aiConnections.get(), view = openaiView({ reading, draft: this.#draft, busy: this.#busy });
    if (view.state !== 'ready') return html`<div class="page">${aiHead('headFar')}<div class="body"><p class="say">${view.error?.message ?? tra('loading')}</p></div></div>`;
    const openai = reading.data!.openai, draft = this.#draft!, can = openai.capabilities, runtime = openai.runtime;
    const evidence = view.facts, working = Boolean(this.#busy);
    const flowNote = { service: tra(evidence.discovery.confirmed ? 'flow-service-done' : 'flow-service-waiting'),
      call: evidence.call.confirmed && evidence.call.lastSuccessAt ? tra('flow-call-done', { at: when(evidence.call.lastSuccessAt) }) : tra('flow-call-waiting') } as Record<string, string>;
    const install = view.client;
    const percent = install.progress?.percent ?? (install.progress?.total ? (install.progress.completed ?? 0) / install.progress.total * 100 : 0);
    const help = authentication(openai);
    const tools = view.tools;
    const expiry = draft.expiry.mode;
    return html`<div class="page">
      ${aiHead('headFar')}
      ${row(tra('connection'), html`<p class="state"><span class="headline ${help ? 'bad' : view.tone === 'ok' ? 'ok' : view.tone === 'bad' ? 'bad' : ''}" data-status>${statusOf(openai, sayAi(view.status))}</span></p>
      <div class="line">
        <button type="button" class="act" data-action="refresh" ?disabled=${working} @click=${() => rereadAiConnections()}>${tra('refresh')}</button>
        <button type="button" class="act" data-action="check" ?disabled=${view.check.disabled} @click=${() => this.#act('check')}>${tra('checkConnection')}</button>
        <button type="button" class="act main" data-action="start" ?disabled=${view.start.disabled} @click=${() => this.#act('start')}>${tra('startTunnel')}</button>
        <button type="button" class="act" data-action="stop" ?disabled=${view.stop.disabled} @click=${() => this.#act('stop')}>${tra('stop')}</button>
        <button type="button" class="act" data-action="guide" @click=${() => this.renderRoot.querySelector<OpenAiGuide>('awiw-openai-guide')!.show(view.key.saved)}>${tra('guide')}</button>
      </div>`)}
      ${flow(tra('flowLabel'), view.flow.map(step => ({ id: step.id, name: tra(`flow-${step.id}`), status: step.status as 'done' | 'active' | 'waiting', note: flowNote[step.id] })))}
      ${this.#feedback ? html`<p class=${this.#feedback.bad ? 'warn' : 'tell'} role="status">${this.#feedback.text}</p>` : ''}
      ${help ? html`<p class="warn" role="alert" data-auth>${help}</p>` : ''}
      ${!view.supported ? html`<p class="warn">${tra('unsupported')}</p>` : ''}
      ${'available' in tools
        ? toggle('app-use', tra('mayDoAll'), `${tra('fullAppBrief')} ${openai.toolPermissions ? tra('savedTools', { count: count(openai.toolPermissions.toolCount ?? openai.toolCount), current: currentTools(openai) }) : ''}`, draft.capabilities.includes('app-use'), working,
          on => this.#edit({ capabilities: on ? ['app-use'] : openai.toolPermissions!.selected.includes('app-use') ? [] : openai.toolPermissions!.selected }), [tra('allOfAwiw'), tra('lookOnly')])
        : toggle('image', tra('mayDoAll'), `${tra('imageOn')} · ${tra('imageOff')}`, draft.image, working || !can.imageGenerationUpdate, on => this.#edit({ image: on }))}
      ${toggle('remember', tra('rememberKey'), tra('rememberBrief'), draft.remember, working || !can.credentialStorageUpdate || view.key.storageLocked, on => this.#edit({ remember: on }))}
        ${toggle('startup', tra('autoStart'), tra('autoStartBrief'), draft.startup, working || !can.startupUpdate || !draft.remember, on => this.#edit({ startup: on }))}
      ${row(tra('keyTitle'), html`<div class="fields">
          <label class="field box">${tra('tunnelId')}<input id="tunnel-id" autocomplete="off" spellcheck="false" placeholder="tunnel_…" .value=${draft.tunnelId} ?disabled=${view.key.locked}
            @input=${(event: Event) => this.#edit({ tunnelId: (event.target as HTMLInputElement).value })}></label>
          <label class="field box">${tra('secretKey')}<input id="tunnel-key" type="password" autocomplete="off" spellcheck="false" .value=${draft.key} ?disabled=${view.key.locked}
            placeholder=${tra(view.key.saved ? 'keyReplace' : 'keyPaste')} @input=${(event: Event) => this.#edit({ key: (event.target as HTMLInputElement).value })}>
            <small>${view.key.saved ? tra(draft.remember ? 'keySavedPc' : 'keyUntilExit') : tra('keyNone')}</small></label></div>
        ${can.credentialExpiryUpdate ? html`<div class="fields expiry ${expiry === 'date' ? 'two' : ''}">
          <label class="field box">${tra('expiryRecord')}<select id="expiry-mode" .value=${expiry} ?disabled=${working}
            @change=${(event: Event) => { const mode = (event.target as HTMLSelectElement).value as Expiry['mode'];
              this.#edit({ expiry: mode === 'date' ? { mode: 'date', date: draft.expiry.date ?? '' } : { mode }, expiryEdited: true }); }}>
            ${(['unknown', 'date', 'none'] as const).map(mode => html`<option value=${mode} ?selected=${mode === expiry}>${tra(`expiry-${mode}`)}</option>`)}</select></label>
          ${expiry === 'date' ? html`<label class="field box">${tra('expiryDate')}<input id="expiry-date" type="date" .value=${draft.expiry.date ?? ''} ?disabled=${working}
            @input=${(event: Event) => this.#edit({ expiry: { mode: 'date', date: (event.target as HTMLInputElement).value }, expiryEdited: true })}></label>` : ''}</div>`
          : html`<span class="dim">${tra('expiryRestart')}</span>`}
        <small class="note">${tra('expiryHelp')}</small>`)}
      ${row(tra('settingsTitle'), html`<div class="line">
          <button type="button" class="act main" data-action="save" ?disabled=${view.save.disabled} @click=${() => this.#save()}>${tra('saveConnection')}</button>
          ${view.removeKey.shown ? html`<button type="button" class="act" data-action="remove-key" ?disabled=${view.removeKey.disabled} @click=${() => this.#removeKey()}>${tra('removeKey')}</button>` : ''}
          ${view.changed.length ? html`<span class="dim" data-changed=${view.changed.join(' ')}>${tra('unsaved')}</span>` : ''}
        </div>`)}
      ${row(tra('installTitle'), install.installing
        ? html`<awiw-progress heading=${tra('downloading')} value=${Math.round(percent)} max="100" bar-label=${tra('downloading')}></awiw-progress>`
        : html`<div class="line"><span class="big" data-installed>${install.installed ? install.version ? tra('installedVersion', { version: install.version }) : tra('installed')
            : openai.client.downloadBytes ? tra('officialClient', { size: Math.round(openai.client.downloadBytes / 1048576) }) : tra('installClient')}</span>
          <button type="button" class="act" data-action="install" ?disabled=${!install.install.shown || install.install.disabled} @click=${() => this.#act('install')}>${tra('installClient')}</button></div>`)}
      ${row(tra('status'), html`${facts([
        { label: tra('process'), value: runtime.pid ? tra('running', { pid: runtime.pid }) : tra('notRunning') },
        { label: tra('tunnel'), value: remoteLabel(openai) },
        { label: tra('flow-service'), value: evidence.discovery.confirmed ? tra('responseConfirmed') : tra('notObservedTunnel') },
        { label: tra('flow-call'), value: evidence.call.confirmed && evidence.call.lastSuccessAt ? tra('callSucceeded', { at: when(evidence.call.lastSuccessAt) }) : tra('notObservedTunnel') },
        { label: tra('expiryFact'), value: expiryLine(evidence.expiry) },
        { label: tra('lastChecked'), value: evidence.checkedAt ? when(evidence.checkedAt) : tra('notChecked') },
      ], tra('unknown'), 'large')}`, tra('hostHelp'))}
      <details class="more"><summary>${tra('guide')}</summary>
        <small class="note">${tra('helpTunnel')}</small>
        <div class="links"><a href=${TUNNELS} target="_blank" rel="noopener noreferrer">${tra('openTunnels')}</a>
          <a href=${KEYS} target="_blank" rel="noopener noreferrer">${tra('openKeys')}</a>
          <a href=${OFFICIAL} target="_blank" rel="noopener noreferrer">${tra('officialGuide')}</a></div>
        <small class="note">${tra('helpKey')}</small><small class="note">${tra('helpPermissions')}</small><small class="note">${tra('helpDiscovery')}</small>
        <small class="note"><b>${tra('pluginTitle')}</b> — ${tra('helpPlugin')}</small>
        <div class="links"><a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">${tra('openChatgpt')}</a>
          <a href="https://developers.openai.com/plugins/deploy/connect-chatgpt" target="_blank" rel="noopener noreferrer">${tra('pluginGuide')}</a></div>
        <small class="note">${tra('helpOverview')}</small><small class="note">${tra('helpStorage')}</small><small class="note">${tra('helpStartup')}</small>
      </details>
      <awiw-openai-guide></awiw-openai-guide>
    </div>`;
  }
}
customElements.define('awiw-settings-openai', OpenAiPage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-openai': OpenAiPage } }
