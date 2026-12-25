// ⑪ YouTube: the Google client file (register or replace, at most 32 KB, never shown), what AWIW may ask Google for,
// connecting (this window goes to Google and comes back to #settings/youtube?youtube=<result>), disconnecting after a
// question, reading the state again; "My channel" with its five tabs, the overview's channel figures and uploaded
// videos twelve at a time, and AWIW's upload history; the other four tabs' tools and the write approvals are in
// channel.ts. The connection is the live value the list also reads.
import { css, html } from 'lit';
import '../../../parts/question/question.ts';
import type { Question } from '../../../parts/question/question.ts';
import { connectYoutube, disconnectYoutube, importYoutubeClient, readYoutube, youtubeHistory, youtubeStatus } from '../../../data/youtube.ts';
import { isAbort } from '../../../data/live.ts';
import type { YoutubeFeature } from '../../../data/settings-types.ts';
import { Leaf, step } from '../rows.ts';
import { count, locale } from '../text.ts';
import { ChannelTools, channelStyles } from './channel.ts';
import { CALLBACK, FEATURES, channelView, googleAddress, youtubeError, youtubeView } from './view.ts';
import { tyt } from './text.ts';

const MAX_CLIENT_BYTES = 32768;
type Channel = { id: string; title: string; customUrl?: string; statistics?: { viewCount?: string; subscriberCount?: string; hiddenSubscriberCount?: boolean; videoCount?: string } };
type Upload = { id: string; videoId: string; title: string; videoPublishedAt?: string; publishedAt?: string; privacyStatus?: string; url?: string };
type Job = { id?: string; action?: string; status?: string; updatedAt?: string };
type Link = { videoId?: string; title?: string };

const integer = (value: unknown) => /^\d{1,24}$/.test(String(value ?? '')) ? new Intl.NumberFormat(locale()).format(BigInt(String(value))) : '—';
const day = (value = '') => { const at = Date.parse(value); return Number.isFinite(at) ? new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(at) : '—'; };
const JOB_WORDS = ['pending', 'queued', 'running', 'complete', 'failed', 'uncertain', 'unknown', 'denied', 'expired', 'canceled'];
/** A job's state in words; completed and succeeded read as complete. */
const jobWord = (status = '') => { const word = ['completed', 'succeeded'].includes(status) ? 'complete' : status; return tyt(`job-${JOB_WORDS.includes(word) ? word : 'other'}`); };
const coded = (error: unknown) => tyt(youtubeError((error as { code?: string } | null)?.code).key);

export class YoutubePage extends Leaf {
  static styles = [...Leaf.styles, channelStyles, css`
    .client { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-12); }
    .client > :is(.good, .bad) { font-size: var(--font-size-credit-choice); font-weight: var(--weight-credit); letter-spacing: -.025em; }
    .client .dim { font-size: var(--font-size-credit-note); }
    .ticks { display: flex; flex-wrap: wrap; gap: 0 .85em; font-size: var(--font-size-credit-choice); letter-spacing: -.025em; }
    .tick { display: inline-flex; align-items: center; font-weight: var(--weight-light); color: color-mix(in srgb, var(--color-ink) 36%, transparent); cursor: pointer; }
    .tick:hover:not(.fixed, :has(input:disabled)) { color: var(--color-accent); }
    .tick:has(input:checked), .tick.fixed { font-weight: var(--weight-credit); color: var(--color-ink); }
    .tick:has(input:disabled) { cursor: default; }
    .tick input { position: absolute; opacity: 0; width: 1px; height: 1px; }
    .tick:has(input:focus-visible) { outline: var(--focus-outline); outline-offset: var(--focus-gap); border-radius: var(--radius-6); }
    details.more { max-width: calc(var(--credit) * 1040); }
    code.callback { font: var(--font-size-credit-note) var(--font-family-mono); color: var(--color-ink-muted); }
    nav.tabs { display: flex; flex-wrap: wrap; gap: var(--spacing-4) var(--spacing-24); margin: 16px 0; }
    nav.tabs button { font-size: var(--font-size-credit-say); font-weight: var(--weight-light); color: var(--color-ink-subtle); }
    nav.tabs button:hover { color: var(--color-accent); }
    nav.tabs button[aria-current=page] { font-weight: var(--weight-credit); color: var(--color-ink); }
    .heading { display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-16); min-height: 40px; }
    .heading h3 { margin: 0; font-size: var(--font-size-credit-note); font-weight: var(--weight-regular); color: var(--color-ink-subtle); }
    .empty h3 { margin: 8px 0 4px; font-size: var(--font-size-credit-act); font-weight: var(--weight-medium); color: var(--color-ink); }
    .empty p, .plain { margin: 0; font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
    .figures { display: flex; flex-wrap: wrap; gap: 30px; margin: 12px 0 20px; }
    .figures b { display: block; font-size: var(--font-size-credit-choice); font-weight: var(--weight-medium); color: var(--color-ink); }
    .figures span { font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
    .channel-name { font-size: var(--font-size-credit-say); font-weight: var(--weight-medium); color: var(--color-ink); }
    .list { display: grid; gap: var(--spacing-8); margin: 8px 0 0; padding: 0; list-style: none; }
    .list li { display: flex; align-items: baseline; justify-content: space-between; gap: var(--spacing-16); padding: 8px 0; border-bottom: 1px solid var(--color-line); font-size: var(--font-size-credit-note); }
    .list li .dim { font-size: var(--font-size-credit-note); white-space: nowrap; }
    .list a { color: var(--color-ink); }
    .context { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-12); margin-bottom: 12px; font-size: var(--font-size-credit-act); color: var(--color-ink-muted); }
    section { margin-top: 20px; }
  `];
  /** The ?youtube= value Google's return carried (the frame sets it before the page is shown). */
  declare youtubeResult: string;
  #requested = new Set<YoutubeFeature>();
  #busy = '';
  #error = '';
  #feedback = '';
  #channels: Channel[] | null = null;
  #channelId = '';
  #uploads: { items: Upload[]; next: string; current: string; previous: string[] } | null = null;
  #history: { jobs: Job[]; links: Link[] } | null = null;
  #reads = new AbortController();
  #watching: (() => void) | null = null;
  #wasConnected: boolean | null = null;
  #tools = new ChannelTools(this);

  constructor() { super(); this.youtubeResult = ''; }
  connectedCallback() {
    super.connectedCallback();
    this.#reads = new AbortController();
    this.#watching = youtubeStatus.subscribe(() => this.#statusChanged());
    if (this.youtubeResult && this.youtubeResult !== 'connected') this.#error = tyt(youtubeError(this.youtubeResult).key);
    youtubeStatus.nudge();
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#watching?.(); this.#reads.abort(); }

  /** A fresh state: the result of Google's return is said once; a lost connection empties My channel. */
  #statusChanged() {
    const status = youtubeStatus.get().data;
    if (status && this.#wasConnected === null && this.youtubeResult === 'connected') this.#feedback = tyt(status.connected ? 'returned' : 'returnedNone');
    if (status && !status.connected) { this.#channels = null; this.#uploads = null; this.#history = null; }
    if (status) this.#wasConnected = status.connected;
    this.requestUpdate();
  }

  async #run(busy: string, work: () => Promise<void>) {
    if (this.#busy) return;
    this.#busy = busy; this.#error = ''; this.#feedback = ''; this.requestUpdate();
    try { await work(); }
    catch (error) { if (this.isConnected && !isAbort(error)) { this.#error = coded(error); this.context.toast(this.#error, { kind: 'error' }); } }
    this.#busy = ''; this.requestUpdate();
  }

  #import(file: File | undefined) {
    if (!file) return;
    if (file.size < 1 || file.size > MAX_CLIENT_BYTES) { this.#error = tyt('tooBig'); this.requestUpdate(); return; }
    void this.#run('import', async () => {
      await importYoutubeClient(await file.text());
      this.#channels = null; this.#uploads = null; this.#feedback = tyt('registered');
    });
  }
  #connect() {
    void this.#run('connect', async () => {
      const chosen = FEATURES.filter(id => this.#requested.has(id) || youtubeStatus.get().data?.capabilities?.[id]);
      const address = googleAddress((await connectYoutube(chosen)).authorizationUrl);
      if (!address) throw Object.assign(new Error('Invalid authorization URL'), { code: 'youtube_invalid_client' });
      if (this.isConnected) this.context.goTo(address);
    });
  }
  async #disconnect() {
    const question = this.renderRoot.querySelector<Question>('awiw-question')!;
    if (!await question.ask()) return;
    void this.#run('disconnect', async () => {
      const status = await disconnectYoutube();
      this.#feedback = tyt(status.revoked ? 'disconnected' : 'disconnectedLocal');
    });
  }
  #readChannels() {
    void this.#run('channels', async () => {
      const { items } = await readYoutube<{ items?: Channel[] }>('channels', {}, this.#reads.signal);
      this.#channels = Array.isArray(items) ? items : [];
      this.#channelId = this.#channels.some(row => row.id === this.#channelId) ? this.#channelId : this.#channels[0]?.id ?? '';
      this.#uploads = null;
    });
  }
  #readUploads(direction: 'first' | 'next' | 'previous' = 'first') {
    const now = this.#uploads, target = direction === 'next' ? now?.next ?? '' : direction === 'previous' ? now?.previous.at(-1) ?? '' : '';
    if (direction === 'next' && !target || direction === 'previous' && !now?.previous.length) return;
    void this.#run('uploads', async () => {
      const value = await readYoutube<{ items?: Upload[]; nextPageToken?: string }>('uploads', { channelId: this.#channelId, maxResults: 12, pageToken: target }, this.#reads.signal);
      const previous = direction === 'next' ? [...now!.previous, now!.current] : direction === 'previous' ? now!.previous.slice(0, -1) : [];
      this.#uploads = { items: Array.isArray(value.items) ? value.items : [], next: typeof value.nextPageToken === 'string' ? value.nextPageToken : '', current: target, previous };
    });
  }
  #readHistory() {
    void this.#run('history', async () => {
      const { jobs, links } = await youtubeHistory(this.#reads.signal);
      this.#history = { jobs: jobs as Job[], links: links as Link[] };
    });
  }

  #act(action: string, label: string, onClick: () => void, { main = false, disabled = false } = {}) {
    return html`<button type="button" class=${main ? 'act main' : 'act'} data-action=${action} ?disabled=${disabled || Boolean(this.#busy)} @click=${onClick}>${label}</button>`;
  }

  render() {
    const reading = youtubeStatus.get(), status = reading.data, connected = status?.connected === true;
    this.#tools.attach(status, this.#channelId, this.#uploads?.items ?? null);
    const view = youtubeView({ reading, origin: this.context.origin(), requested: [...this.#requested], busy: this.#busy, result: '', writeBusy: this.#tools.writeBusy });
    const channel = this.#channels?.find(row => row.id === this.#channelId) ?? null;
    const tabs = channelView({ tab: this.#tools.tab, pages: {}, operation: null, can: status?.capabilities ?? {} });
    const granted = FEATURES.filter(id => status?.capabilities?.[id]).map(id => tyt(`name-${id}`));
    const sentence = view.sentence.key === 'youtubeConnected'
      ? tyt('youtubeConnected').split(/\{(\w+)\}/).map((part, index) => !(index % 2) ? part : part === 'connected' ? html`<b class="good">${tyt('connectedWord')}</b>`
        : granted.length ? tyt('andFeatures', { list: granted.join(locale() === 'ko-KR' ? '·' : ', ') }) : '')
      : view.sentence.key === 'youtubeCutOff' ? tyt('youtubeCutOff').split(/\{(\w+)\}/).map((part, index) => index % 2 ? html`<b class="bad">${tyt('cutWord')}</b>` : part)
      : tyt(view.sentence.key);
    const loaded = Boolean(status), locked = Boolean(this.#busy) || status?.busy === true;
    return html`<div class="page" aria-busy=${String(Boolean(this.#busy))}>
      <p class="say">${sentence}</p>
      ${this.#error ? html`<p class="warn" role="alert">${this.#error}</p>` : ''}
      ${this.#feedback ? html`<p class="tell" role="status">${this.#feedback}</p>` : ''}
      ${step(1, tyt('clientFile'), html`<input type="file" accept="application/json,.json" data-client-file hidden aria-label=${tyt('clientJson')}
          @change=${(event: Event) => { const input = event.target as HTMLInputElement, file = input.files?.[0]; input.value = ''; this.#import(file); }}>
        <div class="client">${loaded ? html`<span class=${view.client.ready ? 'good' : 'bad'}>${tyt(view.client.ready ? 'ready' : 'needed')}</span>
          <span class="dim">${tyt(`source-${view.client.source}`)} · ${status?.storage ? tyt(`storage-${view.client.storage}`) : '—'}</span>` : html`<span class="dim">—</span>`}
          ${this.#act('import', tyt(view.client.ready ? 'replace' : 'register'), () => this.renderRoot.querySelector<HTMLInputElement>('[data-client-file]')!.click(), { disabled: view.client.importDisabled })}</div>`,
        html`${tyt(status?.credentialSource === 'environment' ? 'clientEnv' : 'clientNote')}${connected ? ' ' + tyt('clientReplaceNote') : ''} ${tyt('callback')} <code class="callback">${CALLBACK}</code>`)}
      ${step(2, tyt('mayDo'), html`<div class="ticks"><span class="tick fixed">${tyt('readChannel')}</span>
          ${view.features.map(feature => html`<label class="tick" title=${tyt(`hint-${feature.id}`)}><input type="checkbox" data-feature=${feature.id} .checked=${feature.on} ?disabled=${feature.locked || locked}
            @change=${(event: Event) => { if ((event.target as HTMLInputElement).checked) this.#requested.add(feature.id); else this.#requested.delete(feature.id); this.requestUpdate(); }}>${tyt(feature.id)}</label>`)}</div>`,
        tyt('mayDoNote'))}
      ${step(3, tyt('account'), html`<div class="line">
          ${this.#act('connect', tyt(view.connect.label), () => this.#connect(), { main: view.connect.primary, disabled: !loaded || view.connect.disabled })}
          ${view.disconnect ? this.#act('disconnect', tyt('disconnect'), () => void this.#disconnect(), { disabled: view.disconnect.disabled }) : ''}
          <button type="button" class="act" data-action="status" ?disabled=${Boolean(this.#busy)} @click=${() => youtubeStatus.nudge()}>${tyt('reread')}</button></div>
        <awiw-question danger yes-label=${tyt('disconnect')} no-label=${tyt('cancel')} text=${tyt('disconnectAsk')}></awiw-question>`,
        html`${view.connect.otherAddress ? html`<a href=${view.connect.otherAddress}>${tyt('otherAddress')}</a> ` : ''}${tyt('googleNote')}`)}
    <details class="more" ?open=${view.channelOpen}><summary>${tyt('myChannel')}</summary>
        <nav class="tabs" aria-label=${tyt('tools')}>${tabs.tabs.map(tab => html`<button type="button" data-tab=${tab.id} aria-current=${tab.current ? 'page' : 'false'}
          @click=${() => { this.#tools.tab = tab.id; this.requestUpdate(); }}>${tyt(`tab-${tab.id}`)}</button>`)}</nav>
        ${this.#tools.tab === 'overview' ? this.#overview(connected, channel) : html`<div class="context"><span>${channel ? channel.title : tyt('readFirst')}</span>
          ${this.#channelPicker()}${this.#act('channels', tyt('readChannel'), () => this.#readChannels(), { disabled: !connected })}</div>`}
        ${this.#tools.render()}
      </details>
    </div>`;
  }

  #channelPicker() {
    return (this.#channels?.length ?? 0) > 1 ? html`<label class="field box compact"><select aria-label=${tyt('channel')} .value=${this.#channelId}
      @change=${(event: Event) => { this.#channelId = (event.target as HTMLSelectElement).value; this.#uploads = null; this.requestUpdate(); }}>
      ${this.#channels!.map(row => html`<option value=${row.id} ?selected=${row.id === this.#channelId}>${row.title}</option>`)}</select></label>` : '';
  }

  #overview(connected: boolean, channel: Channel | null) {
    const uploads = this.#uploads, history = this.#history, stats = channel?.statistics;
    return html`<div class="heading"><h3>${tyt('myChannel')}</h3>${this.#act('channels', tyt(this.#channels ? 'refreshChannels' : 'readChannel'), () => this.#readChannels(), { disabled: !connected })}</div>
      ${!this.#channels ? html`<div class="empty"><h3>${tyt(connected ? 'readyToRead' : 'connectFirst')}</h3><p>${tyt(connected ? 'readyToReadNote' : 'connectFirstNote')}</p></div>`
        : !channel ? html`<p class="plain">${tyt('noChannel')}</p>`
        : html`<div class="line"><span class="channel-name">${channel.title}</span>${this.#channelPicker()}</div>
          <div class="figures" data-figures><div><b>${stats?.hiddenSubscriberCount ? tyt('hidden') : integer(stats?.subscriberCount)}</b><span>${tyt('subscribers')}</span></div>
            <div><b>${integer(stats?.viewCount)}</b><span>${tyt('views')}</span></div><div><b>${integer(stats?.videoCount)}</b><span>${tyt('videos')}</span></div></div>
          <section><div class="heading"><h3>${tyt('uploads')}</h3>${this.#act('uploads', tyt(uploads ? 'refreshUploads' : 'readUploads'), () => this.#readUploads())}</div>
            ${uploads ? uploads.items.length ? html`<ul class="list" data-uploads>${uploads.items.map(row => html`<li><a href=${row.url || `https://www.youtube.com/watch?v=${encodeURIComponent(row.videoId)}`}
                target="_blank" rel="noopener noreferrer" title=${tyt('open')}>${row.title}</a><span class="dim">${day(row.videoPublishedAt || row.publishedAt)}${row.privacyStatus ? ' · ' + row.privacyStatus : ''}</span></li>`)}</ul>
              <div class="line">${this.#act('previous', tyt('previous'), () => this.#readUploads('previous'), { disabled: !uploads.previous.length })}
                ${this.#act('next', tyt('next'), () => this.#readUploads('next'), { disabled: !uploads.next })}<span class="dim">${count(uploads.items.length)}</span></div>`
              : html`<p class="plain">${tyt('noUploads')}</p>` : ''}</section>`}
      <section><div class="heading"><h3>${tyt('history')}</h3>${this.#act('history', tyt('readHistory'), () => this.#readHistory(), { disabled: !connected })}</div>
        ${history ? history.jobs.length || history.links.length ? html`<ul class="list" data-history>
            ${history.jobs.slice(0, 20).map(row => html`<li><span>${row.action ?? ''}</span><span class="dim">${jobWord(row.status)} · ${(row.updatedAt ?? '').slice(0, 10)}</span></li>`)}
            ${history.links.slice(0, 20).filter(row => row.videoId).map(row => html`<li><span>${tyt('uploadedFrom')}</span>
              <a href=${`https://www.youtube.com/watch?v=${encodeURIComponent(row.videoId!)}`} target="_blank" rel="noopener noreferrer">${row.title || row.videoId}</a></li>`)}</ul>`
          : html`<p class="plain">${tyt('noHistory')}</p>` : ''}</section>`;
  }
}
customElements.define('awiw-settings-youtube', YoutubePage);

