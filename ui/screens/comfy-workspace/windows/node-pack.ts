// The AWIW node pack window (awiw-comfy-node-pack): whether the AWIW nodes are installed in this ComfyUI and loaded by
// it, Install, Review update → Back up and update (the review lists the files and expires after ten minutes), Check
// again, the way to Launcher, Reload canvas and "What are AWIW nodes?". Opened from Updates and Custom nodes now, and
// from the workspace when it is rebuilt. The state is the one shared reading (ui/data/comfy-node-pack.ts).
// Rebuilt from src/comfy-node-pack.js (2026-12-20); that file went with the old workspace in round 5.
import { LitElement, css, html, nothing } from 'lit';
import { installNodePack, nodePackOf, previewNodePackUpdate, updateNodePack } from '../../../data/comfy-node-pack.ts';
import type { NodePackState } from '../../../data/comfy-types.ts';
import { failureOf, isAbort } from '../../../data/live.ts';
import { base, emit } from '../../../parts/base.ts';
import { controls } from '../../../parts/controls.ts';
import '../../../parts/dialog/dialog.ts';
import { tr } from '../text.ts';
import { nodeGuideWindow } from './node-guide.ts';

type Pack = { state: string; canInstall: boolean; canUpdate: boolean; runtime: string; loaded: boolean | null; targetPath: string; bundleVersion: string; installedVersion: string; reason: string; backupPath: string };
type Review = { reviewId: string; fromVersion: string; toVersion: string; targetPath: string; backupRoot: string; expiresAt: string; changedFiles: string[]; addedFiles: string[]; removedFiles: string[]; preservedFiles: string[] };
const FILES = ['changedFiles', 'addedFiles', 'removedFiles', 'preservedFiles'] as const;
const STATES = ['missing', 'installed', 'existing', 'update-available', 'unavailable'];

/** The server's answer as the window reads it; anything else is not a status (old accept()). */
function packOf(data: NodePackState | null): Pack | null {
  if (!data || !STATES.includes(String(data.state)) || typeof data.canInstall !== 'boolean' || (data.canUpdate != null && typeof data.canUpdate !== 'boolean')
    || !['running', 'stopped', 'unknown'].includes(String(data.runtime)) || ![true, false, null].includes(data.loaded as boolean | null)) return null;
  const text = (key: string) => typeof data[key] === 'string' ? data[key] as string : '';
  return { state: String(data.state), canInstall: data.canInstall, canUpdate: data.canUpdate === true, runtime: String(data.runtime), loaded: data.loaded as boolean | null,
    targetPath: text('targetPath'), bundleVersion: text('bundleVersion'), installedVersion: text('installedVersion'), reason: text('reason'), backupPath: text('backupPath') };
}
const reviewOf = (data: Record<string, unknown>): Review | null =>
  (['reviewId', 'fromVersion', 'toVersion', 'targetPath', 'backupRoot', 'expiresAt'].every(key => typeof data[key] === 'string' && data[key])
    && Date.parse(String(data.expiresAt)) > Date.now() && FILES.every(key => Array.isArray(data[key]) && (data[key] as unknown[]).every(value => typeof value === 'string')))
    ? data as unknown as Review : null;
export const packReady = (pack: Pack | null) => Boolean(pack) && ['installed', 'existing', 'update-available'].includes(pack!.state) && pack!.runtime === 'running' && pack!.loaded === true;
/** The line under the state: what to do next (old helpKey()). */
function packHelp(pack: Pack | null) {
  if (!pack) return 'unknownHelp';
  const ready = packReady(pack), canUpdate = pack.state === 'update-available' && pack.canUpdate && pack.runtime === 'stopped';
  if (pack.state === 'update-available') return pack.runtime === 'running' ? 'updateStopFirst' : pack.runtime === 'unknown' ? 'updateRuntimeUnknown' : canUpdate ? 'updateHelp' : 'updateBlocked';
  if (pack.state === 'missing') return pack.runtime === 'running' ? 'stopFirst' : pack.runtime === 'stopped' ? 'installHelp' : 'runtimeUnknown';
  if (pack.state === 'existing') return ready ? 'existingReady' : pack.runtime === 'stopped' ? 'existingStopped' : pack.loaded === null || pack.runtime === 'unknown' ? 'existingUnknown' : 'existingUnloaded';
  if (pack.state === 'installed') return ready ? 'readyHelp' : pack.runtime === 'stopped' ? 'startHelp' : pack.loaded === null || pack.runtime === 'unknown' ? 'loadUnknown' : 'restartHelp';
  return pack.state === 'unavailable' ? 'unavailableHelp' : 'unknownHelp';
}

export class ComfyNodePack extends LitElement {
  static properties = { environmentId: { attribute: 'environment-id' }, guiding: { state: true }, pack: { state: true }, phase: { state: true }, failure: { state: true }, review: { state: true } };
  declare environmentId: string;
  /** "What are AWIW nodes?" shows the node guide in this window's place; closing it comes back here (the old guide opened over this window). */
  declare guiding: boolean;
  declare pack: Pack | null;
  declare phase: '' | 'checking' | 'installing' | 'reviewing' | 'updating';
  declare failure: { key: string; detail: string } | null;
  declare review: Review | null;

  private leave = new AbortController();
  private stop: () => void = () => {};

  constructor() { super(); this.environmentId = ''; this.guiding = false; this.pack = null; this.phase = 'checking'; this.failure = null; this.review = null; }

  static styles = [base, controls, css`
    :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
    .intro { margin: -12px 0 0; font-size: var(--font-size-16); color: var(--color-ink-muted); }
    .guide { margin-top: 14px; font-size: var(--font-size-14); color: var(--color-ink); }
    .guide::after { content: ' →'; }
    /* The state in ink with a small glowing dot in its colour (old .comfy-node-pack-state::before). */
    .state { display: flex; align-items: center; gap: 10px; margin: 34px 0 8px; font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.02em; color: var(--color-ink); }
    .state::before { content: ''; flex: none; width: 9px; height: 9px; border-radius: var(--radius-pill); color: var(--color-attention); background: currentcolor; box-shadow: var(--shadow-glow-mark); }
    .state[data-state=ready]::before { color: var(--color-accent); }
    .state:is([data-state=missing], [data-state=error], [data-state=failed])::before { color: var(--color-danger); }
    .help { margin: 0 0 26px; font-size: var(--font-size-16); line-height: var(--line-height-body); color: var(--color-ink-muted); }
    dl { display: grid; gap: 10px; margin: 0; font-family: var(--font-family-mono); }
    dl > div { display: grid; grid-template-columns: 140px minmax(0, 1fr); gap: 18px; }
    dt { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    dd { margin: 0; font-size: var(--font-size-14); color: var(--color-ink); overflow-wrap: anywhere; }
    .detail { margin: 12px 0 0; font-size: var(--font-size-13); line-height: var(--line-height-body); color: var(--color-ink-subtle); overflow-wrap: anywhere; white-space: pre-wrap; }
    .error { margin: 16px 0 0; color: var(--color-danger); }
    h3 { margin: 0 0 12px; font-size: var(--font-size-16); font-weight: var(--weight-medium); }
    .files { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 24px; margin: 16px 0; }
    .files summary { cursor: pointer; font-size: var(--font-size-14); color: var(--color-ink-muted); }
    .files summary b { margin-left: 8px; color: var(--color-ink); }
    .files ul { margin: 8px 0 0; padding: 0; list-style: none; max-height: 170px; overflow: auto; font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-subtle); overflow-wrap: anywhere; }
    .files p { margin: 8px 0 0; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    footer { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-24); margin-top: 34px; }
  `];

  connectedCallback() {
    super.connectedCallback();
    if (this.leave.signal.aborted) this.leave = new AbortController();
    let first = true;
    const live = nodePackOf(this.environmentId);
    this.stop = live.subscribe(({ data, error }) => {
      if (this.phase === 'installing' || this.phase === 'updating') return;
      this.pack = packOf(data);
      if (error) this.failure = { key: 'checkFailed', detail: error.message };
      else if (data && !this.pack) this.failure = { key: 'checkFailed', detail: tr('invalidStatus') };
      else if (this.phase === 'checking' && !first) this.failure = null;
      if (this.phase === 'checking' && (!first || data || error)) this.phase = '';
      first = false;
    });
    live.nudge();
  }

  disconnectedCallback() { super.disconnectedCallback(); this.stop(); this.leave.abort(); }

  private get mutating() { return this.phase === 'installing' || this.phase === 'updating'; }
  private get canInstall() { return this.pack?.state === 'missing' && this.pack.canInstall && this.pack.runtime === 'stopped'; }
  private get canUpdate() { return this.pack?.state === 'update-available' && this.pack.canUpdate && this.pack.runtime === 'stopped'; }

  private refresh() { if (this.phase) return; this.phase = 'checking'; this.failure = null; this.review = null; nodePackOf(this.environmentId).nudge(); }

  /** One change; the answer is the new state. A late answer after the window closed says nothing. */
  private async change(phase: 'installing' | 'reviewing' | 'updating', failKey: string, work: () => Promise<void>) {
    if (this.phase) return;
    const signal = this.leave.signal;
    this.phase = phase; this.failure = null;
    try { await work(); } catch (error) {
      if (signal.aborted || isAbort(error)) return;
      this.review = null; this.pack = null; this.failure = { key: failKey, detail: failureOf(error).message };
    } finally { if (!signal.aborted) this.phase = ''; }
  }

  private install() {
    if (!this.canInstall) return;
    void this.change('installing', 'installFailed', async () => {
      const pack = packOf(await installNodePack(this.environmentId));
      if (this.leave.signal.aborted) return;
      this.pack = pack;
      if (pack?.state !== 'installed') throw new Error(tr('installUnconfirmed'));
      emit(this, 'pack-toast', { text: tr('installedToast') });
    });
  }

  private preview() {
    if (!this.canUpdate) return;
    void this.change('reviewing', 'reviewFailed', async () => {
      const review = reviewOf(await previewNodePackUpdate(this.environmentId));
      if (this.leave.signal.aborted) return;
      if (!review) throw new Error(tr('invalidReview'));
      this.review = review;
    });
  }

  private applyUpdate() {
    const review = this.review;
    if (!review || !this.canUpdate) return;
    if (Date.parse(review.expiresAt) <= Date.now()) { this.review = null; this.failure = { key: 'reviewExpired', detail: '' }; return; }
    void this.change('updating', 'updateFailed', async () => {
      const data = await updateNodePack(this.environmentId, review.reviewId), pack = packOf(data);
      if (this.leave.signal.aborted) return;
      this.pack = pack;
      if (data.updatedNow !== true || pack?.state !== 'installed') throw new Error(tr('updateUnconfirmed'));
      this.review = null;
      emit(this, 'pack-toast', { text: tr('updatedToast') });
    });
  }

  private close() { if (!this.mutating) emit(this, 'pack-close', {}); }

  render() {
    if (this.guiding) return nodeGuideWindow(() => { this.guiding = false; });
    const pack = this.pack, ready = packReady(pack), review = this.review, busy = Boolean(this.phase);
    const shown = pack?.state === 'update-available' ? 'update-available' : ready ? 'ready' : pack?.state ?? 'unknown';
    const stateKey = this.phase === 'updating' ? 'updating' : this.phase === 'reviewing' ? 'reviewing' : this.phase === 'installing' ? 'installing' : this.phase === 'checking' ? 'checking'
      : pack?.state === 'update-available' ? 'updateAvailable' : ready ? 'ready' : pack?.state === 'installed' && (pack.loaded === null || pack.runtime === 'unknown') ? 'loadUnknownTitle' : pack?.state ?? 'unknown';
    const launcher = Boolean(this.environmentId) && (!ready || pack?.state === 'update-available') && pack?.state !== 'unavailable' && !review;
    const fact = (key: string, value: string) => value ? html`<div><dt>${tr(key)}</dt><dd>${value}</dd></div>` : nothing;
    return html`<awiw-dialog open heading=${tr('title')} close-label=${tr('close')} ?busy=${this.mutating} @awiw-close=${(event: Event) => { event.stopPropagation(); if (this.mutating) this.requestUpdate(); else this.close(); }}>
      <p class="intro">${tr('intro')}</p>
      <button type="button" class="bare guide" ?disabled=${this.mutating} @click=${() => { this.guiding = true; }}>${tr('guide')}</button>
      <p class="state" data-state=${shown} role="status">${tr(stateKey)}</p>
      <p class="help">${tr(this.environmentId ? packHelp(pack) : 'noEnvironment')}</p>
      ${review ? html`<section><h3>${tr('reviewTitle')}</h3><dl>${fact('versionChange', `${review.fromVersion} → ${review.toVersion}`)}${fact('target', review.targetPath)}${fact('backupRoot', review.backupRoot)}</dl>
          <p class="detail">${tr('backupHelp')}</p>
          <div class="files">${FILES.map(key => html`<details><summary>${tr(key)}<b>${review[key].length}</b></summary>${review[key].length ? html`<ul>${review[key].map(file => html`<li>${file}</li>`)}</ul>` : html`<p>${tr('noFiles')}</p>`}</details>`)}</div>
          <p class="detail">${tr('reviewHelp')}</p></section>`
        : pack?.targetPath ? html`<dl>${fact('target', pack.targetPath)}${fact('installedVersion', pack.installedVersion)}${fact('version', pack.bundleVersion)}${fact('backupSaved', pack.backupPath)}</dl>` : nothing}
      ${pack?.reason ? html`<p class="detail">${pack.reason}</p>` : nothing}
      ${this.failure ? html`<div class="error" role="alert"><p>${tr(this.failure.key)}</p>${this.failure.detail ? html`<p class="detail">${this.failure.detail}</p>` : nothing}</div>` : nothing}
      <footer>
        ${review ? html`<button type="button" class="word" ?disabled=${busy} @click=${() => { this.review = null; }}>${tr('back')}</button>`
          : html`<button type="button" class="word" ?disabled=${busy || !this.environmentId} @click=${() => this.refresh()}>${tr('refresh')}</button>`}
        ${launcher ? html`<button type="button" class=${!this.canInstall && !this.canUpdate ? 'primary' : 'word'} ?disabled=${this.mutating} @click=${() => emit(this, 'pack-launcher', {})}>${tr('launcher')}</button>` : nothing}
        ${ready && pack?.state !== 'update-available' ? html`<button type="button" class="word" ?disabled=${busy} @click=${() => emit(this, 'pack-reload', {})}>${tr('reload')}</button>` : nothing}
        ${pack?.state === 'missing' ? html`<button type="button" class="primary" ?disabled=${busy || !this.canInstall} @click=${() => this.install()}>${tr('install')}</button>` : nothing}
        ${pack?.state === 'update-available' ? review
          ? html`<button type="button" class="primary" ?disabled=${busy || !this.canUpdate || Date.parse(review.expiresAt) <= Date.now()} @click=${() => this.applyUpdate()}>${tr('update')}</button>`
          : html`<button type="button" class="primary" ?disabled=${busy || !this.canUpdate} @click=${() => this.preview()}>${tr('preview')}</button>` : nothing}
      </footer>
    </awiw-dialog>`;
  }
}
type Host = { toast(text: string): void; navigate(category: string, leaf: string): void };
/** The window as a screen opens it: Launcher and Reload canvas go to those ComfyUI pages. */
export const nodePackWindow = (environmentId: string, host: Host, close: () => void) => html`<awiw-comfy-node-pack environment-id=${environmentId}
  @pack-close=${close} @pack-toast=${(event: CustomEvent<{ text: string }>) => host.toast(event.detail.text)}
  @pack-launcher=${() => { close(); host.navigate('comfy', 'launcher'); }} @pack-reload=${() => { close(); host.navigate('comfy', 'workspace'); }}></awiw-comfy-node-pack>`;
customElements.define('awiw-comfy-node-pack', ComfyNodePack);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-node-pack': ComfyNodePack }
}
