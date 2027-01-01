// ⑪ YouTube: the Google client file (register or replace, at most 32 KB, never shown), what AWIW may ask Google for,
// connecting (this window goes to Google and comes back to #settings/youtube?youtube=<result>), disconnecting after a
// question, reading the state again. The connection is the live value the list also reads; the channel itself has a page of its
// own (ui/screens/my-channel).
import { css, html } from 'lit';
import '../../../parts/question/question.ts';
import type { Question } from '../../../parts/question/question.ts';
import { connectYoutube, disconnectYoutube, importYoutubeClient, youtubeStatus } from '../../../data/youtube.ts';
import { isAbort } from '../../../data/live.ts';
import type { YoutubeFeature } from '../../../data/settings-types.ts';
import { Leaf, step } from '../rows.ts';
import { locale } from '../text.ts';
import { CALLBACK, FEATURES, googleAddress, youtubeError, youtubeView } from './view.ts';
import { tyt } from './text.ts';

const MAX_CLIENT_BYTES = 32768;

const coded = (error: unknown) => tyt(youtubeError((error as { code?: string } | null)?.code).key);

export class YoutubePage extends Leaf {
  static styles = [...Leaf.styles, css`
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
    code.callback { font: var(--font-size-credit-note) var(--font-family-mono); color: var(--color-ink-muted); }
  `];
  /** The ?youtube= value Google's return carried (the frame sets it before the page is shown). */
  declare youtubeResult: string;
  #requested = new Set<YoutubeFeature>();
  #busy = '';
  #error = '';
  #feedback = '';
  #watching: (() => void) | null = null;
  #wasConnected: boolean | null = null;

  constructor() { super(); this.youtubeResult = ''; }
  connectedCallback() {
    super.connectedCallback();
    this.#watching = youtubeStatus.subscribe(() => this.#statusChanged());
    if (this.youtubeResult && this.youtubeResult !== 'connected') this.#error = tyt(youtubeError(this.youtubeResult).key);
    youtubeStatus.nudge();
  }
  disconnectedCallback() { super.disconnectedCallback(); this.#watching?.(); }

  /** A fresh state: the result of Google's return is said once. */
  #statusChanged() {
    const status = youtubeStatus.get().data;
    if (status && this.#wasConnected === null && this.youtubeResult === 'connected') this.#feedback = tyt(status.connected ? 'returned' : 'returnedNone');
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
      this.#feedback = tyt('registered');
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
  #act(action: string, label: string, onClick: () => void, { main = false, disabled = false } = {}) {
    return html`<button type="button" class=${main ? 'act main' : 'act'} data-action=${action} ?disabled=${disabled || Boolean(this.#busy)} @click=${onClick}>${label}</button>`;
  }

  render() {
    const reading = youtubeStatus.get(), status = reading.data, connected = status?.connected === true;
    const view = youtubeView({ reading, origin: this.context.origin(), requested: [...this.#requested], busy: this.#busy, result: '' });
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
          <button type="button" class="act" data-action="status" ?disabled=${Boolean(this.#busy)} @click=${() => youtubeStatus.nudge()}>${tyt('reread')}</button>
          ${connected ? html`<a class="act" href="#channel/films">${tyt('openChannel')}</a>` : ''}</div>
        <awiw-question danger yes-label=${tyt('disconnect')} no-label=${tyt('cancel')} text=${tyt('disconnectAsk')}></awiw-question>`,
        html`${view.connect.otherAddress ? html`<a href=${view.connect.otherAddress}>${tyt('otherAddress')}</a> ` : ''}${tyt('googleNote')}`)}
    </div>`;
  }
}
customElements.define('awiw-settings-youtube', YoutubePage);

