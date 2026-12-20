// The assets model dial's download window (awiw-civitai-download-window): pick one file of a Civitai version, then review
// where it goes in the same window. One window for the page, made on first use and kept in document.body (as the old
// dialog was appended there, src/model-download.js:166). Rebuilt from src/model-download.js:93-178 (2026-12-20).
// The file side keeps the old order (src/model-download.js:104-108): model name and version · base model, the line about
// Tasks, the download folder (the app's folder field and folder window, registered model folders as shortcuts — the old
// select, design decision 7), its note and Folder settings, then the files grouped (files.ts) with "In your library" and
// Open owned model, or Download this file (locked without a SHA256, with the reason). Download shows the review
// (download-review.ts) in place and the heading turns to "Review download". While a download starts nothing closes it.
import { LitElement, css, html } from 'lit';
import { live } from 'lit/directives/live.js';
import { DownloadFlow } from '../../data/civitai-download.ts';
import type { CivitaiFile, CivitaiVersion } from '../../data/civitai-types.ts';
import { base } from '../base.ts';
import { controls } from '../controls.ts';
import '../dialog/dialog.ts';
import '../folder-field/folder-field.ts';
import type { ChooseFolder } from '../folder-field/folder-field.ts';
import './download-review.ts';
import { fileHeader } from './download-review.ts';
import { groupCivitaiFiles } from './files.ts';
import { windowText } from './styles.ts';
import { tr } from './text.ts';

type DownloadWindowOptions = {
  version: CivitaiVersion; chooseFolder: ChooseFolder | null;
  toast: (message: string) => void; navigate: (category: string, leaf: string) => void; openOwned: (id: string) => void;
};

let shown: CivitaiDownloadWindow | null = null;
/** Opens the window for one version (the dial's "Get it" on a model not in the library). */
export function openModelDownload(options: DownloadWindowOptions) {
  if (!Number.isSafeInteger(options.version?.id) || options.version.id < 1) return;
  (shown ??= document.body.appendChild(document.createElement('awiw-civitai-download-window'))).show(options);
}
/** Closes it and drops every late answer (the dial unmounting). */
export function closeModelDownload() { shown?.hide(); }

export class CivitaiDownloadWindow extends LitElement {
  static properties = { open: { state: true }, ready: { state: true } };
  declare open: boolean;
  declare ready: boolean;
  readonly flow = new DownloadFlow();
  #options: DownloadWindowOptions | null = null;
  #stop: () => void = () => {};

  constructor() { super(); this.open = false; this.ready = false; }

  static styles = [base, controls, windowText, css`
    :host { display: contents; }
    .model { display: grid; gap: 6px; margin: 0 0 14px; overflow-wrap: anywhere; }
    .model strong { font-size: var(--font-size-16); }
    .model span { font-size: var(--font-size-12); color: var(--color-ink-muted); }
    .warn { margin-top: 14px; }
    [role=status] { margin-top: 14px; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    awiw-folder-field { margin-top: 18px; }
    .help { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin: 12px 0 6px; }
    .help small { max-width: 60ch; font-size: var(--font-size-12); line-height: var(--line-height-body); color: var(--color-ink-muted); }
    .help .go { flex-shrink: 0; }
    section { margin-top: 26px; }
    h3 { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 0 10px; font-size: var(--font-size-13); font-weight: var(--weight-medium); }
    h3 span, .note { font-size: var(--font-size-11); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    .note { margin: 0 0 10px; line-height: var(--line-height-body); }
    article { display: grid; gap: 7px; padding: 14px 0; border-bottom: 1px solid var(--color-line); overflow-wrap: anywhere; }
    .file-title { font-size: var(--font-size-13); line-height: var(--line-height-body); }
    .file-name { display: block; font-size: var(--font-size-11); line-height: var(--line-height-body); color: var(--color-ink-muted); }
    .owned { justify-self: start; padding: 4px 8px; border-radius: var(--radius-4); background: color-mix(in srgb, var(--color-accent) 14%, transparent); color: var(--color-accent); font-size: var(--font-size-11); }
    article small { font-size: var(--font-size-11); color: var(--color-ink-muted); }
    article .go { justify-self: end; }
    .empty { margin-top: 18px; }
  `];

  connectedCallback() { super.connectedCallback(); this.#stop = this.flow.watch(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#stop(); this.flow.invalidate(); }

  show(options: DownloadWindowOptions) {
    this.#options = options; this.flow.reset(options.version); this.ready = false; this.open = true;
    void this.flow.run(async () => { await this.flow.loadVersion(); this.ready = true; });
  }
  hide() { this.flow.invalidate(); this.flow.error = ''; this.open = false; }

  #close() { if (!this.flow.committing) this.hide(); else this.requestUpdate(); }
  #cancelReview() {
    const flow = this.flow;
    if (flow.committing) return;
    if (flow.busy) { this.hide(); return; }
    flow.plan = null; flow.hideNotice = false; flow.error = ''; this.requestUpdate();
  }
  #leave(go: () => void) { this.hide(); go(); }
  #download(file: CivitaiFile) {
    const flow = this.flow, options = this.#options!;
    if (!this.ready || file.ownedIds?.length || !file.hashes?.SHA256) return;
    void flow.run(async () => { if (await flow.request(file.id)) this.#started(options); });
  }
  #started(options: DownloadWindowOptions) { this.hide(); options.toast(tr('started')); }

  #file(file: CivitaiFile) {
    const flow = this.flow, owned = file.ownedIds?.[0], verified = Boolean(file.hashes?.SHA256);
    return html`<article>${fileHeader(file)}
      ${owned ? html`<span class="owned">${tr('inLibrary')}</span>` : verified ? '' : html`<small>${tr('needsHash')}</small>`}
      ${owned ? html`<button type="button" class="word go" ?disabled=${flow.busy} @click=${() => this.#leave(() => this.#options!.openOwned(owned))}>${tr('openOwned')}</button>`
        : html`<button type="button" class="word go" ?disabled=${flow.busy || !this.ready || !verified} @click=${() => this.#download(file)}>${tr('downloadFile')}</button>`}</article>`;
  }

  #picker() {
    const flow = this.flow, version = flow.version!, options = this.#options!;
    const files = version.files ?? [];
    return html`<p class="model"><strong>${version.modelName || version.name}</strong><span>${version.name}${version.baseModel ? ' · ' + version.baseModel : ''}</span></p>
      <p>${tr('pickerIntro')}</p>
      ${flow.error ? html`<p class="warn" role="alert">${flow.error}</p>${this.ready ? '' : html`<button type="button" class="word go" ?disabled=${flow.busy}
        @click=${() => void flow.run(async () => { await flow.loadVersion(); this.ready = true; })}>${tr('retry')}</button>`}` : ''}
      ${flow.busy ? html`<p role="status">${tr('checking')}</p>` : ''}
      <awiw-folder-field .value=${live(flow.destinationText)} label=${tr('downloadFolder')} placeholder=${tr('automatic')} browse-label=${tr('browse')}
        clear-label=${tr('useDefault')} pick-title=${tr('chooseFolder')} .choose=${options.chooseFolder} .shortcuts=${flow.sources.map(({ name, path }) => ({ name, path }))}
        ?disabled=${flow.busy} @awiw-input=${(event: CustomEvent<{ value: string }>) => flow.choose(event.detail.value)}></awiw-folder-field>
      <div class="help"><small>${tr('destinationHelp')}</small>
        <button type="button" class="word go" ?disabled=${flow.busy} @click=${() => this.#leave(() => options.navigate('settings', 'downloads'))}>${tr('folderSettings')}</button></div>
      ${files.length ? groupCivitaiFiles(files).map(group => html`<section><h3>${group.label}<span>${group.files.length}</span></h3>
          ${group.note ? html`<p class="note">${group.note}</p>` : ''}${group.files.map(file => this.#file(file))}</section>`)
        : html`<p class="empty">${tr('noFiles')}</p>`}`;
  }

  render() {
    const flow = this.flow, options = this.#options, reviewing = Boolean(flow.plan);
    return html`<awiw-dialog .open=${live(this.open)} size="large" heading=${tr(reviewing ? 'reviewTitle' : 'pickerTitle')} close-label=${tr('close')} ?busy=${flow.committing}
      @awiw-close=${(event: Event) => { event.stopPropagation(); this.#close(); }}>
      ${!options || !this.open ? '' : reviewing
        ? html`<awiw-civitai-download-review .flow=${flow} .chooseFolder=${options.chooseFolder} @awiw-cancel=${() => this.#cancelReview()}
            @awiw-settings=${() => this.#leave(() => options.navigate('settings', 'downloads'))} @awiw-started=${() => this.#started(options)}></awiw-civitai-download-review>`
        : this.#picker()}
    </awiw-dialog>`;
  }
}
customElements.define('awiw-civitai-download-window', CivitaiDownloadWindow);
declare global { interface HTMLElementTagNameMap { 'awiw-civitai-download-window': CivitaiDownloadWindow } }
