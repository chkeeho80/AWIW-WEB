// The download review (awiw-civitai-download-review): where one Civitai file will be saved, before it starts. One look for
// both places that download: Civitai Search shows it on its full-screen sheet with its own heading (`heading`), the
// assets model dial's download window holds it in the app window under the window's heading (design 14-1 (b), 2026-12-20).
// The look is the Search sheet as it was drawn (the old search CSS's sheet lines over studio-civitai-curate.css:240-265,
// measured at 1920 x 1080): the reviewed file large, category and rule side by side, the path in a filled box, lime words, the
// lime Download pill. The rules are the flow's (ui/data/civitai-download.ts); this element only draws and asks it.
// Words: Cancel goes back (or abandons a request on its way), Folder settings leaves for Settings › Downloads, both told to the
// screen around ('awiw-cancel', 'awiw-settings'); a started download sends 'awiw-started'. Nothing closes while it starts.
import { LitElement, css, html } from 'lit';
import { live } from 'lit/directives/live.js';
import type { DownloadFlow } from '../../data/civitai-download.ts';
import type { ChooseFolder } from '../folder-field/folder-field.ts';
import type { CivitaiFile } from '../../data/civitai-types.ts';
import { base, emit } from '../base.ts';
import { controls } from '../controls.ts';
import { describeCivitaiFile } from './files.ts';
import { windowText } from './styles.ts';
import { tr } from './text.ts';

/** A file's title, name and details (the provider's type for other files, Civitai's "full"/"pruned"). */
export function fileHeader(file: CivitaiFile & { size?: string }) {
  const info = describeCivitaiFile(file), details = [info.details, file.size].filter(value => typeof value === 'string' && value).join(' · ');
  return html`<strong class="file-title">${info.title}</strong><small class="file-name">${info.filename}</small>${details ? html`<small class="file-name">${details}</small>` : ''}`;
}

export class CivitaiDownloadReview extends LitElement {
  static properties = { flow: { attribute: false }, chooseFolder: { attribute: false }, heading: { type: Boolean } };
  declare flow: DownloadFlow | null;
  declare chooseFolder: ChooseFolder | null;
  /** On a sheet of its own the review draws its heading; inside a window the window's heading says it. */
  declare heading: boolean;
  #stop: () => void = () => {};

  constructor() { super(); this.flow = null; this.chooseFolder = null; this.heading = false; }

  static styles = [base, controls, windowText, css`
    h2 { margin: 0 0 16px; font-size: var(--font-size-36); font-weight: var(--weight-bold); line-height: var(--line-height-tight); letter-spacing: var(--tracking-display); }
    .intro { margin-bottom: 14px; }
    .label { display: block; margin: 0 0 4px; font-size: var(--font-size-12); color: var(--color-ink-muted); }
    .default { margin: 0 0 14px; }
    .default p { color: var(--color-ink); overflow-wrap: anywhere; }
    .file { margin: 22px 0 14px; }
    .file-title { display: block; font-size: var(--font-size-22); font-weight: var(--weight-medium); overflow-wrap: anywhere; }
    .file-name { display: block; font-size: var(--font-size-13); line-height: var(--line-height-body); color: var(--color-ink-muted); overflow-wrap: anywhere; }
    dl { display: flex; flex-wrap: wrap; gap: 8px 48px; margin: 0 0 18px; }
    dd { margin: 0; font-size: var(--font-size-14); line-height: 1.5; color: var(--color-ink-muted); }
    output {
      display: block; padding: 12px 16px; border-radius: var(--radius-12); background: color-mix(in srgb, var(--color-ink) 7%, transparent);
      font-size: var(--font-size-14); line-height: var(--line-height-body); overflow-wrap: anywhere; user-select: text;
    }
    .places { display: flex; gap: 26px; margin: 8px 0 18px; }
    .places .go, footer .go { padding-block: 7px; font-size: var(--font-size-14); }
    .notice { display: flex; align-items: center; gap: 10px; margin: 0 0 4px; font-size: var(--font-size-14); cursor: pointer; }
    .notice input { width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent); }
    .warn { margin: 0 0 14px; }
    footer { justify-content: flex-start; flex-wrap: wrap; gap: 10px 28px; margin-top: 22px; }
    footer .settings { margin-right: auto; }
    footer .primary { padding: 0 30px; }
  `];

  connectedCallback() { super.connectedCallback(); this.#watch(); }
  disconnectedCallback() { super.disconnectedCallback(); this.#stop(); }
  protected willUpdate(changed: Map<string, unknown>) { if (changed.has('flow')) this.#watch(); }
  #watch() { this.#stop(); this.#stop = this.flow?.watch(() => this.requestUpdate()) ?? (() => {}); }

  #run(action: (flow: DownloadFlow) => Promise<unknown>) { const flow = this.flow; if (flow) void flow.run(() => action(flow)); }
  #start() {
    this.#run(async flow => { if (flow.plan && await flow.start(flow.plan, flow.hideNotice)) emit(this, 'awiw-started', {}); });
  }

  render() {
    const flow = this.flow, plan = flow?.plan;
    if (!flow || !plan) return '';
    const file = flow.version?.files?.find(item => item.id === plan.fileId) ?? { id: plan.fileId, name: plan.filename };
    const group = tr('group-' + (['checkpoints', 'diffusion', 'loras'].includes(plan.group ?? '') ? plan.group : 'other'));
    const rule = plan.rule && ['category', 'kind', 'default', 'manual', 'one-time'].includes(plan.rule) ? tr('rule-' + plan.rule) : '';
    const busy = flow.busy, chosen = flow.folder || flow.sourceId;
    return html`${this.heading ? html`<h2>${tr('reviewTitle')}</h2>` : ''}
      <p class="intro">${tr('reviewIntro')}</p>
      ${flow.settings?.downloadDefaultPath ? html`<div class="default"><span class="label">${tr('defaultFolder')}</span><p>${flow.settings.downloadDefaultPath}</p></div>` : ''}
      <div class="file">${fileHeader(file)}</div>
      <dl><div><dt class="label">${tr('category')}</dt><dd>${group}${plan.family && plan.family !== 'OTHER' ? ' / ' + plan.family : ''}</dd></div>
        <div><dt class="label">${tr('folderRule')}</dt><dd>${rule}</dd></div></dl>
      <span class="label">${tr('saveTo')}</span><output>${plan.path}</output>
      <div class="places"><button type="button" class="word go" ?disabled=${busy || !this.chooseFolder} @click=${() => this.#run(f => f.browse(this.chooseFolder!))}>${tr('browse')}</button>
        ${chosen ? html`<button type="button" class="word go" ?disabled=${busy} @click=${() => this.#run(f => f.replaceFolder(''))}>${tr('useDefault')}</button>` : ''}</div>
      ${flow.error ? html`<p class="warn" role="alert">${flow.error}</p>` : ''}
      <label class="notice"><input type="checkbox" .checked=${live(flow.hideNotice)} ?disabled=${busy}
        @change=${(event: Event) => { flow.hideNotice = (event.target as HTMLInputElement).checked; }}><span>${tr('hideNotice')}</span></label>
      <p>${tr('noticeHelp')}</p>
      <footer><button type="button" class="word go settings" ?disabled=${busy} @click=${() => emit(this, 'awiw-settings', {})}>${tr('folderSettings')}</button>
        <button type="button" class="word go" ?disabled=${flow.committing} @click=${() => emit(this, 'awiw-cancel', {})}>${tr('cancel')}</button>
        <button type="button" class="word go" ?disabled=${busy} @click=${() => this.#run(f => f.refresh())}>${tr('refreshLocation')}</button>
        <button type="button" class="primary" ?disabled=${busy} @click=${() => this.#start()}>${tr(busy ? 'starting' : 'download')}</button></footer>`;
  }
}
customElements.define('awiw-civitai-download-review', CivitaiDownloadReview);
declare global {
  interface HTMLElementTagNameMap { 'awiw-civitai-download-review': CivitaiDownloadReview }
}
