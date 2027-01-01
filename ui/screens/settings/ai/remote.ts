// ⑦ Claude · Grok · Gemini on the web: one HTTPS connection the three share. The address method, the five-step line
// (tunnel, DNS, HTTPS, this service's approval, this service's call), the address to give the service, OAuth requests
// waiting for an answer, the connection settings (all of AWIW, saving approvals, connecting at start), start and stop,
// what is known about the connection and revoking the saved approvals. The item only says which service's evidence,
// links and wording to show (ai/view.ts serviceOf). While open the page reads the connection closely and lets go when it leaves.
import { html } from 'lit';
import { choices } from '../../../parts/choices.ts';
import { toClipboard } from '../../../parts/clipboard.ts';
import { facts, factsStyles } from '../../../parts/facts.ts';
import '../../../parts/question/question.ts';
import type { Question } from '../../../parts/question/question.ts';
import {
  answerOAuth, configureRemote, remoteAction, remoteConnection, rereadRemoteConnection, startRemote, watchRemoteClosely,
} from '../../../data/ai-connections.ts';
import { failureOf } from '../../../data/live.ts';
import type { RemoteConnection, RemoteService } from '../../../data/settings-types.ts';
import '../../../parts/progress/progress.ts';
import { Leaf, aiHead, row, toggle } from '../rows.ts';
import { count, when } from '../text.ts';
import { flow, flowStyles, type FlowStep } from './flow.ts';
import { capabilitiesOf, remoteDraftOf, remoteView, type RemoteDraft } from './view.ts';
import { sayAi, tra } from './text.ts';

const SERVICES: Record<RemoteService, { name: string; connectors: string; guide: string }> = {
  claude: { name: 'Claude', connectors: 'https://claude.ai/customize/connectors', guide: 'https://claude.com/docs/connectors/custom/add-unlisted' },
  grok: { name: 'Grok', connectors: 'https://grok.com/connectors', guide: 'https://docs.x.ai/grok/connectors' },
  gemini: { name: 'Gemini', connectors: 'https://gemini.google.com/customize/connectors', guide: 'https://support.google.com/gemini/answer/17209137' },
};
type RemoteRuntime = RemoteConnection['runtime'];
/** A length of time as the old page said it: "2 min 5 s", "40 s". */
const span = (ms: number) => { const seconds = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(seconds / 60), s = seconds % 60;
  return m ? tra(s ? 'minutesSeconds' : 'minutes', { m, s }) : tra('seconds', { s: seconds }); };
const STATE: Record<string, FlowStep['status']> = { confirmed: 'done', discovered: 'active', failed: 'failed', unobserved: 'waiting' };

export class RemotePage extends Leaf {
  static styles = [...Leaf.styles, flowStyles, factsStyles];
  service: RemoteService = 'claude';
  #draft: RemoteDraft | null = null;
  #busy = '';
  #state = '';
  #feedback: { text: string; bad?: boolean } | null = null;
  #watching: (() => void) | null = null;
  #close: (() => void) | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.#close = watchRemoteClosely();
    this.#watching = remoteConnection.subscribe(({ data }) => {
      if (data && !this.#draft) this.#draft = remoteDraftOf(data);
      // "Connecting" is over once the connection stands or has failed: the status line says which.
      if (data && data.runtime.state !== this.#state) { this.#state = data.runtime.state; if (!this.#busy && !this.#feedback?.bad) this.#feedback = null; }
      this.requestUpdate();
    });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#watching?.(); this.#close?.(); this.#close = null; }

  #edit(change: Partial<RemoteDraft>) { if (this.#draft) { this.#draft = { ...this.#draft, ...change }; this.#feedback = null; this.requestUpdate(); } }

  async #run(busy: string, work: () => Promise<string>) {
    this.#busy = busy; this.#feedback = { text: tra(`busy-${busy}`) }; this.requestUpdate();
    try { this.#feedback = { text: await work() }; } catch (error) {
      this.#feedback = { text: failureOf(error).message, bad: true };
      if (this.isConnected) this.context.toast(this.#feedback.text, { kind: 'error' });
      rereadRemoteConnection();
    }
    this.#busy = ''; this.requestUpdate();
  }

  #configure() {
    const data = remoteConnection.get().data!, draft = this.#draft!;
    void this.#run('configure', async () => {
      const saved = await configureRemote({ provider: draft.provider, rememberApproval: draft.rememberApproval, autoStart: draft.autoStart,
        allowImageGeneration: data.configuration.allowImageGeneration, toolCapabilities: draft.toolCapabilities });
      this.#draft = { ...remoteDraftOf(saved), consent: draft.consent };
      return tra('done-configure');
    });
  }
  #start() { void this.#run('start', async () => { await startRemote(this.#draft!.consent); return tra('note-starting'); }); }
  #stop() { void this.#run('stop', async () => { await remoteAction('stop'); return tra('note-stopping'); }); }
  #install() { void this.#run('install', async () => { await remoteAction('install'); return tra('done-install'); }); }
  #answer(id: string, approve: boolean) { void this.#run('oauth', async () => { await answerOAuth(id, approve); return tra(approve ? 'done-approve' : 'done-deny'); }); }
  async #forget() {
    const question = this.renderRoot.querySelector<Question>('awiw-question')!, answer = question.ask();
    await question.updateComplete; question.scrollIntoView({ block: 'nearest' });
    if (await answer) void this.#run('forget', async () => { await remoteAction('oauth/forget'); return tra('done-forget'); });
  }
  async #copy(text: string) {
    if (await toClipboard(text)) this.context.toast(tra('urlCopied'));
    else this.context.toast(tra('selected'), { kind: 'error' });
  }

  /** The next step (moved from the old page): what to do now, why, and a button that brings its control into view.
   *  The order of the questions is the old page's. */
  #next(data: RemoteConnection, draft: RemoteDraft, changed: boolean, unsure: boolean) {
    const fixed = draft.provider === 'tailscale', tailscale = data.tailscale, runtime = data.runtime, ready = runtime.state === 'ready';
    const evidence = data.serviceEvidence?.[this.service], permissions = data.toolPermissions, selected = permissions?.selected ?? [];
    const partner = permissions ? permissions.configured || selected.length > 0 : data.configuration.allowImageGeneration;
    const time = (value: string | null | undefined) => value ? when(value) : '—';
    const step = (key: string, target = '', go = '') => ({ title: `next-${key}Title`, note: `next-${key}Note`, target, go: go && `next-${go}` });
    let next: { title: string; note: string; target: string; go: string };
    if (!data.supported) next = { ...step('unsupported'), title: 'next-unsupported' };
    else if (fixed && !tailscale?.installed) next = { ...step('tsInstall', 'a[href="https://tailscale.com/download"]', 'tsInstallGo'), title: 'next-tsInstallTitle' };
    else if (fixed && !tailscale?.ready) next = { ...step('tsSignIn'), title: 'next-tsSignIn' };
    else if (changed) next = { ...step('save', '[data-action=configure]', 'saveGo'), note: fixed ? 'next-saveNoteFixed' : 'next-saveNoteQuick' };
    else if (runtime.state === 'starting' || runtime.state === 'stopping') next = { ...step('preparing'), title: runtime.state === 'stopping' ? 'next-stoppingTitle' : 'next-preparingTitle' };
    else if (fixed && tailscale?.setupUrl && !ready) next = step('funnel', '[data-tailscale-allow]', 'funnelGo');
    else if (!ready) {
      const kept = fixed && data.oauth.storage?.saved === true;
      next = { ...step(kept ? 'resume' : 'start', draft.consent ? '[data-action=start]' : '[data-toggle=consent]', kept ? 'resumeGo' : 'startGo') };
    } else if (unsure) next = step('refresh', '[data-action=refresh]', 'refreshGo');
    else if (data.oauth.pending.length) next = step('pending', '[data-action=approve]', 'pendingGo');
    else if (evidence?.call.confirmed) next = step('called');
    else if (evidence?.approval?.confirmed) next = { ...step('approved'), note: evidence.discovery.confirmed ? 'next-approvedNoteListed' : 'next-approvedNote' };
    else if (partner && !(permissions ? data.oauth.partnerApprovedCount : data.oauth.imageApprovedCount)) {
      const kind = !permissions ? 'image' : selected.includes('app-use') ? 'partnerApp' : selected.includes('creative-use') ? 'partnerCreative' : 'partnerSelected';
      next = step(kind, '[data-action=copy-partner]', permissions ? 'partnerGo' : 'imageGo');
    } else if (data.oauth.approvedCount > 0) next = step('saved', '.connector', 'savedGo');
    else next = step('register', '[data-action=copy-mcp]', 'registerGo');
    const values = { service: SERVICES[this.service].name, time: time(evidence?.call.lastSuccessAt) };
    const summary = ready && evidence ? evidence.call.confirmed ? 'next-sumCalled' : evidence.approval?.confirmed ? 'next-sumApproved' : 'next-sumNone' : ready ? 'next-sumShared' : 'next-sumIdle';
    return { title: tra(next.title, values), note: tra(next.note, values), summary: tra(summary, values), target: next.target, go: next.go && tra(next.go, values) };
  }
  /** The next step's button: opens what folds the control, brings it into view and puts the focus on it. */
  #goTo(selector: string) {
    const target = this.renderRoot.querySelector<HTMLElement>(selector);
    if (!target) return;
    const fold = target.closest('details');
    if (fold) fold.open = true;
    target.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target.querySelector<HTMLElement>('input')?.focus({ preventScroll: true }) ?? target.focus({ preventScroll: true });
  }

  /** How long the connection took to get ready, or how long it has been preparing (old "Elapsed …" line, in the guide). */
  #timing(runtime: RemoteRuntime) {
    const preparation = runtime.preparation, stage = preparation?.stage ?? '', now = Date.now();
    if (!preparation?.startedAt) return '';
    const started = Date.parse(preparation.startedAt);
    if (runtime.state === 'starting') {
      let text = tra('elapsed', { time: span(preparation.elapsedMs ?? Math.max(0, now - started)) });
      if (['tunnel', 'dns', 'https'].includes(stage) && preparation.stageStartedAt && preparation.deadlineAt) {
        const from = Date.parse(preparation.stageStartedAt), deadline = Date.parse(preparation.deadlineAt);
        text += tra('stageElapsed', { stage: tra(`step-${stage}`), time: span(Math.max(0, now - from)), budget: span(Math.max(0, deadline - from)) });
        if (now >= deadline) text += tra('elapsedOver');
      }
      return text;
    }
    if (runtime.state === 'ready' && preparation.httpsReadyAt) return tra('completedIn', { time: span(Date.parse(preparation.httpsReadyAt) - started) });
    if (runtime.state === 'error' && preparation.elapsedMs != null) return tra('stoppedAfter', { time: span(preparation.elapsedMs) });
    return '';
  }

  render() {
    const reading = remoteConnection.get(), service = SERVICES[this.service];
    const view = remoteView({ reading, draft: this.#draft, service: this.service, busy: this.#busy });
    if (view.state !== 'ready') return html`<div class="page">${aiHead('headFar')}<div class="body"><p class="say">${view.error?.message ?? tra('loading')}</p></div></div>`;
    const data = reading.data!, draft = this.#draft!, runtime = data.runtime, working = Boolean(this.#busy), recovery = runtime.recovery;
    const locked = view.settings.locked, fixed = draft.provider === 'tailscale', running = ['starting', 'ready', 'stopping'].includes(runtime.state) || recovery?.pending === true;
    const next = this.#next(data, draft, view.settings.changed, Boolean(view.error));
    const full = draft.toolCapabilities.includes('app-use'), toolCount = data.toolPermissions?.toolCount ?? data.toolCount;
    const evidence = data.serviceEvidence?.[this.service], tailscale = data.tailscale, client = data.client;
    const percent = client.progress?.percent ?? (client.progress?.total ? (client.progress.completed ?? 0) / client.progress.total * 100 : 0);
    const timing = this.#timing(runtime);
    const address = (label: string, url: string | null, copyLabel: string, id: string) => html`<div class="address" data-address-row=${id}>
      <span class="caption">${label}</span>
      <div class="line"><code class="url" data-address=${id}>${url ?? tra('noAddress')}</code>
        <button type="button" class="act" data-action=${`copy-${id}`} ?disabled=${!url} @click=${() => url && void this.#copy(url)}>${copyLabel}</button></div>
      ${id === 'mcp' ? html`<a class="connector" href=${service.connectors} target="_blank" rel="noopener noreferrer">${tra('openConnectors', { service: service.name })}</a>` : ''}</div>`;
    return html`<div class="page">
      ${aiHead('headFar')}
      ${row(tra('connection'), html`<p class="state"><span class="headline ${view.tone === 'ok' ? 'ok' : view.tone === 'bad' ? 'bad' : ''}" data-status>${sayAi(view.status)}</span></p>
        <div class="line">
          <button type="button" class="act" data-action="refresh" ?disabled=${working} @click=${() => rereadRemoteConnection()}>${tra('refresh')}</button>
          <button type="button" class="act main" data-action="start" ?disabled=${view.start.disabled} @click=${() => this.#start()}>${tra('startConnection')}</button>
          <button type="button" class="act" data-action="stop" ?disabled=${view.stop.disabled} @click=${() => this.#stop()}>${tra('stop')}</button>
        </div>`)}
      ${flow(tra('stepsLabel'), view.stages.map(stage => ({ id: stage.id, name: tra(`step-${stage.id}`), status: STATE[stage.status] ?? 'waiting',
        note: stage.status === 'unobserved' ? tra(stage.id === 'approval' ? 'approval-unobserved' : stage.id === 'call' ? 'call-unobserved' : 'stage-unobserved') : tra(`stage-${stage.status}`) })))}
      ${!view.supported ? html`<p class="warn">${tra('unsupportedRemote', { service: service.name })}</p>` : ''}
      ${this.#feedback ? html`<p class=${this.#feedback.bad ? 'warn' : 'tell'} role="status">${this.#feedback.text}</p>` : ''}
      ${view.oauth.pending.length ? row(tra('oauthRow'), view.oauth.pending.map(request => html`<div class="line" data-oauth=${request.id}>
          <span>${tra('oauthClient', { name: request.clientName ?? '—' })}${request.createdAt ? html` <span class="dim">· ${when(request.createdAt)}</span>` : ''}</span>
          <button type="button" class="act approve" data-action="approve" ?disabled=${view.oauth.answerDisabled} @click=${() => this.#answer(request.id, true)}>${tra('approve')}</button>
          <button type="button" class="act danger" data-action="deny" ?disabled=${view.oauth.answerDisabled} @click=${() => this.#answer(request.id, false)}>${tra('deny')}</button></div>`))
        : row(tra('oauthRow'), html`<span class="dim" data-oauth-none>${tra('oauthNone')}</span>`)}
      ${running ? '' : toggle('consent', tra('consentRow'), `${tra(full ? 'consent' : 'consentPlanning')} · ${tra('consentBrief')}`, draft.consent, working || view.settings.changed, on => this.#edit({ consent: on }), [tra('consentYes'), tra('consentNo')])}
      ${row(tra('addresses'), html`${address(tra('mcpAddress'), view.addresses.mcp, tra('copyUrl'), 'mcp')}
        ${view.addresses.partner ? address(tra('partnerAddress'), view.addresses.partner, tra('copyPartner'), 'partner') : ''}`)}
      <div class="apart" data-settings>
      ${view.tools ? toggle('app-use', tra('mayDoAll'), `${tra('fullBrief')} · ${tra(full ? 'scopeFull' : 'scopePlanning', { count: count(toolCount) })}`, full, locked,
        on => this.#edit({ toolCapabilities: on ? ['app-use'] : capabilitiesOf(data).includes('app-use') ? [] : capabilitiesOf(data) }), [tra('allOfAwiw'), tra('lookOnly')]) : ''}
      ${row(tra('addressMethod'), html`${choices({ label: tra('addressMethod'), size: 'large', value: draft.provider, disabled: locked,
          onPick: id => this.#edit({ provider: id as RemoteDraft['provider'] }),
          options: [{ id: 'quick', label: tra('provider-quick') }, { id: 'tailscale', label: tra('provider-tailscale') }] })}
        <small class="note">${tra(`provider-say-${draft.provider}`)}</small>
        ${draft.provider === 'quick' ? html`<div class="line" data-runtime>
            <span class="dim">${client.installed ? client.version ? tra('rtInstalledVersion', { version: client.version }) : tra('rtInstalled')
              : client.installing ? tra('rtInstalling') : tra('rtSize', { size: Math.round((client.downloadBytes ?? 0) / 1048576) })}</span>
            ${view.install.shown ? html`<button type="button" class="act" data-action="install" ?disabled=${view.install.disabled} @click=${() => this.#install()}>${tra('installRuntime')}</button>` : ''}</div>
          ${client.installing ? html`<awiw-progress heading=${tra('rtInstalling')} value=${Math.round(percent)} max="100" bar-label=${tra('rtInstalling')}></awiw-progress>` : ''}`
        : html`${tailscale?.lastError ? html`<p class="warn">${tailscale.lastError.message}</p>` : ''}
          ${tailscale?.setupUrl ? html`<small class="note" data-tailscale-allow-help>${tra('tsAllowHelp', { service: service.name })}</small>` : ''}`}`)}
      ${toggle('remember', tra('rememberApproval'), tra('rememberApprovalBrief'), draft.rememberApproval, locked || !fixed, on => this.#edit({ rememberApproval: on }))}
      ${toggle('auto-start', tra('remoteAutoStart'), tra('remoteAutoStartBrief'), draft.autoStart, locked || !fixed || !draft.rememberApproval, on => this.#edit({ autoStart: on }))}
      ${row(tra('settingsTitle'), html`<div class="line"><button type="button" class="act main" data-action="configure" ?disabled=${view.settings.saveDisabled} @click=${() => this.#configure()}>${tra('saveSettings')}</button>
          ${view.settings.changed ? html`<span class="dim">${tra('changed')}</span>` : ''}</div>`)}
      </div>
      ${row(tra('status'), html`${facts([
        { label: tra('process'), value: tra(`remote-${runtime.state}`) },
        { label: tra('https'), value: runtime.state === 'ready' ? tra('stage-confirmed') : tra('stage-unobserved') },
        { label: tra('oauthApprovals'), value: tra(evidence?.approval?.confirmed ? 'approvedFor' : 'approvedNot', { service: service.name }) },
        { label: tra('actualCall'), value: evidence?.call.confirmed && evidence.call.lastSuccessAt ? tra('callSucceeded', { at: when(evidence.call.lastSuccessAt) }) : tra('notObservedConnection') },
        { label: tra('autoReconnect'), value: !recovery?.enabled ? tra('reconnectOff') : recovery.exhausted ? tra('reconnectExhausted', { count: recovery.maxAttempts })
          : recovery.pending ? tra('reconnectRetry', { attempt: recovery.attempt, count: recovery.maxAttempts }) : tra('reconnectOn', { count: recovery.maxAttempts }) },
        { label: tra('lastExit'), value: runtime.lastExit ? tra('exitAt', { at: when(runtime.lastExit.at), reason: tra('exitStopped') }) : tra('exitNone') },
        // when the server last looked at the connection (the snapshot's runtime.checkedAt, as on the old page)
        { label: tra('lastChecked'), value: runtime.checkedAt && Number.isFinite(Date.parse(runtime.checkedAt)) ? when(runtime.checkedAt) : tra('notChecked') },
      ], tra('unknown'), 'large')}
        ${runtime.lastError ? html`<p class="warn" role="alert">${runtime.lastError.message}</p>` : ''}`)}
      ${view.forget.shown ? row(tra('savedAccess'), html`<p class="big">${data.oauth.storage?.saved ? tra('savedAccessSay') : tra('savedNo')}</p>
        <button type="button" class="act danger" data-action="forget" ?disabled=${view.forget.disabled || runtime.state !== 'stopped'}
          @click=${() => void this.#forget()}>${tra('forget')}</button>
        <awiw-question danger yes-label=${tra('forget')} no-label=${tra('guideClose')} text=${tra('remoteGuide6')}></awiw-question>`) : ''}
      <details class="more"><summary>${tra('guide')}</summary>
        <small class="note">${tra('remoteGuide1', { service: service.name })}</small><small class="note">${tra('remoteGuide2')}</small>
        <div class="next" data-next><span class="label">${tra('nextStep')}</span><p class="big" data-next-title>${next.title}</p>
          <small class="note" data-note role="status">${next.note}</small><small class="note dim" data-next-summary>${next.summary}</small>
          ${next.target ? html`<div class="line"><button type="button" class="act" data-action="next" ?disabled=${working} @click=${() => this.#goTo(next.target)}>${next.go}</button></div>` : ''}</div>
        ${timing ? html`<small class="note" data-timing>${timing}</small>` : ''}
        ${draft.provider === 'tailscale' ? html`<small class="note">${tra('tsHelp', { service: service.name })}</small>
          ${facts([{ label: tra('tsLabel'), value: !tailscale ? tra('ts-loading') : !tailscale.installed ? tra('ts-missing') : !tailscale.loggedIn ? tra('ts-login') : !tailscale.hostname ? tra('ts-noaddress') : tra('ts-ready') },
            { label: tra('tsAddress'), value: tailscale?.hostname ?? tra('tsAddressLater') }], tra('unknown'), 'mono')}
          <div class="links">${tailscale?.setupUrl ? html`<a data-tailscale-allow href=${tailscale.setupUrl} target="_blank" rel="noopener noreferrer">${tra('tsAllow')}</a>` : ''}
            <a href="https://tailscale.com/download" target="_blank" rel="noopener noreferrer">${tra('tsInstall')}</a>
            <a href="https://tailscale.com/docs/features/tailscale-funnel" target="_blank" rel="noopener noreferrer">${tra('tsFunnelGuide')}</a></div>` : ''}
        <small class="note">${tra('remoteGuide3', { service: service.name })}</small><small class="note">${tra(`remoteGuide4-${this.service}`)}</small>
        <div class="links"><a href=${service.guide} target="_blank" rel="noopener noreferrer">${tra('serviceGuide', { service: service.name })}</a></div>
      </details>
    </div>`;
  }
}
customElements.define('awiw-settings-remote', RemotePage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-remote': RemotePage } }
