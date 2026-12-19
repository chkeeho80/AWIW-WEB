// The window that shows what was edited in a node's source: revision and branch, the tracked and untracked files, what
// blocks an automatic update, and the patch coloured line by line; Save patch (only a complete one), Review move to
// recovery and Update. Read-only: it reads one receipt and changes nothing. Moved from src/comfy-manager.js
// sourceReview() (2026-12-20).
import { LitElement, css, html, nothing } from 'lit';
import type { ManagementOperation, SourceReceipt } from '../../data/comfy-types.ts';
import { base, emit } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import '../../parts/dialog/dialog.ts';
import { canApply, canReview, diffLineKind, patchFileName, patchSavable } from './view.ts';
import { readiness } from './review.ts';
import { tr } from './text.ts';

const BLOCKER_WORDS: Record<string, string> = { local_changes: 'sourceLocalChangesBlocker', detached_head: 'sourceDetachedBlocker' };

export class ComfySource extends LitElement {
  static properties = {
    nodeId: { attribute: false }, name: {}, receipt: { attribute: false }, loading: { type: Boolean }, error: {},
    present: { type: Boolean }, canRemove: { type: Boolean }, operation: { attribute: false },
  };
  declare nodeId: string;
  declare name: string;
  declare receipt: SourceReceipt | null;
  declare loading: boolean;
  declare error: string;
  /** The node is still in the environment. */
  declare present: boolean;
  declare canRemove: boolean;
  declare operation: ManagementOperation;

  constructor() {
    super(); this.nodeId = ''; this.name = ''; this.receipt = null; this.loading = false; this.error = ''; this.present = true; this.canRemove = false; this.operation = {};
  }

  static styles = [base, controls, css`
    :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
    :where(button.bare:disabled) { opacity: .35; cursor: default; }
    .go::after { content: ' →'; }
    .link { color: var(--color-node-git); }
    .body { display: grid; grid-template-columns: minmax(0, 300px) minmax(0, 1fr); gap: 40px; height: min(520px, calc(100dvh - 300px)); }
    @media (max-width: 1400px) { .body { grid-template-columns: minmax(0, 230px) minmax(0, 1fr); gap: 26px; } }
    aside { min-height: 0; overflow-y: auto; scrollbar-width: none; }
    dl { display: grid; grid-template-columns: 80px minmax(0, 1fr); gap: 6px 12px; margin: 0; font-size: var(--font-size-14); }
    dt { color: var(--color-ink-subtle); }
    dd { margin: 0; color: var(--color-ink); }
    code { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); overflow-wrap: anywhere; }
    section { margin-top: 22px; }
    h3 { margin: 0 0 6px; font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .12em; color: var(--color-ink-subtle); }
    h3 small { margin-left: 6px; font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink-muted); }
    ul { margin: 0; padding: 0; list-style: none; }
    li { padding: 2px 0; font-size: var(--font-size-14); line-height: 1.6; color: var(--color-ink-muted); }
    .blockers li { color: var(--color-attention); }
    .diff { min-height: 0; display: flex; flex-direction: column; margin: 0; }
    .diff header { display: flex; align-items: baseline; gap: 16px; }
    .diff header button { margin-left: auto; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    pre { flex: 1; min-height: 0; margin: 4px 0 0; padding: 16px 18px; border-radius: var(--radius-16); background: var(--color-line); outline: 0;
      font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.65; color: var(--color-ink-muted); white-space: pre-wrap; overflow: auto; overflow-wrap: anywhere; scrollbar-width: thin; }
    [data-diff=header] { color: var(--color-node-git); }
    [data-diff=added] { color: var(--color-success); }
    [data-diff=removed] { color: var(--color-danger); }
    .note, .muted { margin: 8px 0 0; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    .error { color: var(--color-attention); }
    footer { display: flex; align-items: center; gap: 28px; margin-top: 18px; }
    @media (max-width: 1400px) { footer { flex-wrap: wrap; gap: 12px 24px; } }
    .next { flex: 1; min-width: 0; font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-muted); }
    .next p { margin: 0; }
    .notice { display: flex; flex-wrap: wrap; gap: 4px 12px; color: var(--color-attention); }
    .ready { margin: 0; color: var(--color-success); }
    .actions { display: flex; align-items: center; gap: 24px; }
  `];

  private save() {
    const receipt = this.receipt;
    if (!receipt || !patchSavable(receipt)) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([receipt.patch], { type: 'text/x-diff;charset=utf-8' }));
    link.download = patchFileName(receipt.name || this.name || receipt.nodeId);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  private recoveryNotice() {
    if (!this.canRemove) return html`<p>${tr('sourceRecoveryUnavailable')}</p>`;
    if (canApply(this.operation)) return nothing;
    if (this.operation.blocker?.kind === 'runtime') return html`<div class="notice"><span>${tr('sourceStopFirst')}</span>
      <button type="button" class="bare link go" @click=${() => emit(this, 'review-go', { where: 'launcher' })}>${tr('goLauncher')}</button></div>`;
    return readiness(this.operation, null, 'custom-nodes', false, where => emit(this, 'review-go', { where }));
  }

  private files(label: string, files: readonly string[], git: boolean) {
    return html`<section><h3>${tr(label)} <small>${git ? files.length : tr('sourceUnverified')}</small></h3>${files.length ? html`<ul>${files.map(file => html`<li><code>${file}</code></li>`)}</ul>` : nothing}</section>`;
  }

  private body(data: SourceReceipt) {
    const git = data.sourceKind === 'git', tracked = data.trackedChanges, untracked = data.untrackedChanges;
    const blockers = data.blockers.map(blocker => ({ code: blocker.code, text: BLOCKER_WORDS[blocker.code] ? tr(BLOCKER_WORDS[blocker.code]) : blocker.message || blocker.code }));
    const note = data.patchUnavailableReason || tr(data.patchTruncated || data.changesTruncated ? 'sourcePatchTruncated' : data.patchComplete === false ? 'sourcePatchUnavailable' : 'sourcePatchScope');
    return html`<div class="body"><aside>
        <dl><dt>${tr('revision')}</dt><dd><code title=${data.head || ''}>${data.head?.slice(0, 12) || '—'}</code></dd>
          <dt>${tr('source')}</dt><dd>${git ? data.branch || tr('sourceDetachedShort') : tr('sourceLocalFolder')}</dd></dl>
        ${this.files('sourceTrackedFiles', tracked, git)}${this.files('sourceUntrackedFiles', untracked, git)}
        ${git && !tracked.length && !untracked.length ? html`<p class="muted">${tr('sourceNoFiles')}</p>` : nothing}
        ${blockers.length ? html`<section class="blockers"><h3>${tr('sourceBlockedTitle')}</h3><ul>${blockers.map(item => html`<li data-blocker=${item.code}>${item.text}</li>`)}</ul></section>` : nothing}
      </aside>
      <section class="diff"><header><h3>${tr('sourcePatch')}</h3><button type="button" class="bare" @click=${() => emit(this, 'source-refresh', {})}>${tr('refresh')}</button></header>
        ${data.patch ? html`<pre tabindex="0" aria-label=${tr('sourcePatch')}>${data.patch.split('\n').map((line, index) => html`${index ? '\n' : ''}<span data-diff=${diffLineKind(line)}>${line}</span>`)}</pre>`
          : html`<p class="muted">${tr('sourceNoPatch')}</p>`}
        <p class="note">${note}</p></section></div>`;
  }

  render() {
    const data = this.receipt, op = this.operation, available = Boolean(data && this.present);
    return html`<awiw-dialog open size="wide" heading=${`${tr('sourceReviewTitle')} · ${data?.name || this.name || this.nodeId}`} close-label=${tr('close')}
        @awiw-close=${(event: Event) => { event.stopPropagation(); emit(this, 'source-close', {}); }}>
      ${this.loading ? html`<p class="muted" role="status">${tr('sourceLoading')}</p>`
        : this.error ? html`<p class="error" role="alert">${this.error}</p><button type="button" class="word" @click=${() => emit(this, 'source-refresh', {})}>${tr('refresh')}</button>`
        : data ? this.body(data) : nothing}
      <footer><div class="next"><p>${tr('sourceRecoveryHelp')}</p>${this.recoveryNotice()}</div>
        <div class="actions">
          <button type="button" class="word" ?disabled=${!available || !data || !patchSavable(data)} @click=${() => this.save()}>${tr('sourceDownloadPatch')}</button>
          <button type="button" class="word" ?disabled=${!available || !(this.canRemove && canReview(op) && canApply(op))} @click=${() => emit(this, 'source-recovery', {})}>${tr('sourceRecoveryReview')}</button>
          <button type="button" class="primary" ?disabled=${!available || !data?.canUpdate || !canReview(op)} @click=${() => emit(this, 'source-update', {})}>${tr('update')}</button>
        </div></footer>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-comfy-source', ComfySource);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-source': ComfySource }
}
