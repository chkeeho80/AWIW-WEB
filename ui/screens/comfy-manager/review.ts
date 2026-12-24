// The review window of the two management screens (검토 → 적용): what a reviewed plan will do, in plain words for a
// single node switched, moved, restored or given its requirements, with the raw plan in folds; whether it can be
// applied now (and why not, with the way to Launcher or Console); Refresh readiness, Cancel and Apply ("Stop ComfyUI &
// update" when the server may stop the ComfyUI AWIW started). The screen's job board goes in the default slot.
// Moved from src/comfy-manager.js review() (2026-12-20).
import { LitElement, css, html, nothing } from 'lit';
import type { ManagementOperation, ManagementPlan } from '../../data/comfy-types.ts';
import { base, emit } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import '../../parts/dialog/dialog.ts';
import { canApply, canStopForUpdate, operationNotice, planEvidence, planTalk, planWarnings, updateVersions, versionParts } from './view.ts';
import { jobName, tr } from './text.ts';

type Leaf = 'custom-nodes' | 'updates';
const version = (value: string | null | undefined, revision: string | null | undefined) => {
  const parts = versionParts(value, revision);
  return `${parts.version || tr('versionNotDeclared')}${parts.short ? ` (${parts.short})` : ''}`;
};

/** The line that says whether applying can start now: ready, or what blocks it and where to go. */
export function readiness(op: ManagementOperation, plan: ManagementPlan | null, leaf: Leaf, inReview: boolean, go: (where: 'launcher' | 'console') => void) {
  const notice = operationNotice(op, plan, leaf, inReview);
  if (!notice) return nothing;
  if (notice.ready) return html`<p class="ready">${tr('readyToApply')}</p>`;
  const words = notice.messageKey ? tr(notice.messageKey) : notice.message;
  return html`<div class="notice" role="status" title=${words}><span>${words}</span>${notice.go ? html`
    <button type="button" class="bare link go" @click=${() => go(notice.go as 'launcher' | 'console')}>${tr(notice.go === 'launcher' ? 'goLauncher' : 'goConsole')}</button>` : nothing}</div>`;
}

export class ComfyReview extends LitElement {
  static properties = { plan: { attribute: false }, operation: { attribute: false }, leaf: {}, busy: { type: Boolean }, error: {} };
  declare plan: ManagementPlan | null;
  declare operation: ManagementOperation;
  declare leaf: Leaf;
  declare busy: boolean;
  declare error: string;

  constructor() { super(); this.plan = null; this.operation = {}; this.leaf = 'custom-nodes'; this.busy = false; this.error = ''; }

  static styles = [base, controls, css`
    :where(button.bare) { all: unset; box-sizing: border-box; cursor: pointer; }
    .link { color: var(--color-node-git); }
    .go::after { content: ' →'; }
    .ready { margin: 0 0 12px; color: var(--color-success); }
    .notice { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0 0 12px; color: var(--color-attention); }
    .error { margin: 0 0 12px; color: var(--color-attention); }
    h3 { margin: 10px 0 12px; font-size: var(--font-size-28); font-weight: var(--weight-bold); letter-spacing: -.03em; line-height: 1.15; overflow-wrap: anywhere; }
    :host([plain]) h3 { font-size: var(--font-size-36); }
    .what { margin: 0 0 18px; font-size: var(--font-size-16); line-height: 1.6; color: var(--color-ink); }
    .small, code { font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.6; color: var(--color-ink-subtle); overflow-wrap: anywhere; }
    .small { margin: 0 0 8px; }
    h4 { margin: 16px 0 6px; font-size: var(--font-size-13); font-weight: var(--weight-medium); letter-spacing: .12em; color: var(--color-ink-subtle); }
    ul { margin: 14px 0; padding: 0 0 0 18px; color: var(--color-ink-muted); }
    ul:empty { display: none; }
    .warn { color: var(--color-attention); }
    details { margin: 8px 0; }
    pre { margin: 6px 0; max-height: 220px; overflow: auto; font-family: var(--font-family-mono); font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-muted); white-space: pre-wrap; overflow-wrap: anywhere; }
    footer { display: flex; align-items: center; justify-content: flex-end; gap: var(--spacing-24); margin-top: var(--spacing-24); }
    footer .first { margin-right: auto; }
  `];

  render() {
    const plan = this.plan;
    if (!plan) return html`<awiw-dialog></awiw-dialog>`;
    const talk = planTalk(plan), evidence = planEvidence(plan), op = this.operation;
    const ready = canApply(op) || canStopForUpdate(op, plan);
    const applyLabel = canStopForUpdate(op, plan) ? tr('stopAndUpdate') : talk ? tr(`${talk.key}Go`) : tr('apply');
    this.toggleAttribute('plain', Boolean(talk));
    return html`<awiw-dialog open heading=${talk ? '' : tr('review')} close-label=${tr('close')} size=${talk ? 'small' : 'normal'} ?busy=${this.busy}
        @awiw-close=${(event: Event) => { event.stopPropagation(); emit(this, 'review-close', {}); }}>
      <slot></slot>
      ${readiness(op, plan, this.leaf, true, where => emit(this, 'review-go', { where }))}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <h3>${talk ? tr(talk.key, { name: talk.name }) : jobName(plan.description)}</h3>
      ${talk ? html`<p class="what">${tr(`${talk.key}Help`)}</p>` : html`<p class="small">${tr('target')}: ${plan.destination || plan.target || plan.root}</p>`}
      ${plan.archiveSha256 ? html`<p class="small">${tr('exactVersion')}: ${plan.version} · ${((plan.archiveBytes ?? 0) / 1024 ** 2).toFixed(1)} MiB</p><code>SHA-256 ${plan.archiveSha256}</code>` : nothing}
      ${plan.targets?.length ? html`<h4>${tr('reviewTargets', { count: plan.targets.length })}</h4>${plan.targets.map(item => {
        const versions = updateVersions(item);
        return html`<details><summary>${item.name} · ${version(item.installedVersion, item.installedRevision)}${versions.moves ? ` → ${version(item.latestVersion, item.latestRevision)}` : ''}</summary><pre>${(item.changed || []).join('\n')}</pre></details>`;
      })}` : nothing}
      ${evidence.length || plan.dependencies?.length ? html`<details><summary>${tr('dependencies')}</summary>
        ${plan.dependencies?.length ? html`<pre>${plan.dependencies.join('\n')}</pre>` : nothing}
        ${evidence.map(file => html`<strong>${file.path}</strong><pre>${file.text}</pre>`)}</details>` : nothing}
      <ul>${planWarnings(plan).map(value => html`<li>${value}</li>`)}</ul>
      ${plan.runInstallScript || plan.targets?.some(item => item.runInstallScript) ? html`<p class="warn">${tr('recoveryScope')}</p>` : nothing}
      <details><summary>${tr('commands')}</summary><pre>${(plan.commands || []).map(parts => parts.join(' ')).join('\n')}</pre></details>
      <footer>
        <button type="button" class="word first" ?disabled=${this.busy} @click=${() => emit(this, 'review-refresh', {})}>${tr('refreshReadiness')}</button>
        <button type="button" class="word" @click=${() => emit(this, 'review-close', {})}>${tr('cancel')}</button>
        <button type="button" class="primary" ?disabled=${this.busy || !ready} @click=${() => emit(this, 'review-apply', { planId: plan.id, stopRuntime: canStopForUpdate(op, plan) })}>${applyLabel}</button>
      </footer>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-comfy-review', ComfyReview);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-review': ComfyReview }
}
