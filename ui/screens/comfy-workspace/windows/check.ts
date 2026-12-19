// The workflow check window (awiw-comfy-check, W10/W22): a ComfyUI workflow or API JSON, pasted or loaded from a file
// (3.5 MB at most), is checked by the server against this environment's nodes; the answer shows as valid or needing
// attention, a row of node marks (the failing ones named), the errors, the warnings folded, and the scope note. The
// answer is sent up ('check-result') for "Last check" under ⋯. Nothing is generated, uploaded or saved.
// Rebuilt from src/comfy-workflow-check.js (2026-12-20, round 6); the window frame and its close are the app's window part.
import { LitElement, css, html, nothing } from 'lit';
import { validateWorkflow } from '../../../data/comfy-workflow.ts';
import { failureOf } from '../../../data/live.ts';
import { base, emit } from '../../../parts/base.ts';
import { controls } from '../../../parts/controls.ts';
import '../../../parts/dialog/dialog.ts';
import { tc } from '../text.ts';
import { checkMarks, type CheckReport, type Diagnostic } from '../view.ts';

const BYTE_LIMIT = 3_500_000;

export class ComfyCheck extends LitElement {
  static properties = { environmentId: { attribute: 'environment-id' }, text: { state: true }, busy: { state: true }, error: { state: true }, report: { state: true } };
  declare environmentId: string;
  declare text: string;
  declare busy: boolean;
  declare error: string;
  declare report: CheckReport | null;
  /** A newer edit, file or check makes an older answer stale (old revision). */
  private revision = 0;

  constructor() { super(); this.environmentId = ''; this.text = ''; this.busy = false; this.error = ''; this.report = null; }
  disconnectedCallback() { this.revision++; super.disconnectedCallback(); }

  static styles = [base, controls, css`
    .help { margin: 0; color: var(--color-ink-muted); font-size: var(--font-size-14); line-height: 1.6; }
    label { display: grid; gap: var(--spacing-8); margin-top: var(--spacing-16); color: var(--color-ink-muted); font-size: var(--font-size-13); }
    input[type=file] { color: var(--color-ink-subtle); font-size: var(--font-size-13); }
    input[type=file]::file-selector-button { margin-right: 14px; padding: 9px 18px; border: 0; border-radius: var(--radius-pill); background: var(--color-raised-2); color: var(--color-ink); font: inherit; font-size: var(--font-size-14); cursor: pointer; }
    input[type=file]::file-selector-button:hover { background: var(--color-raised-3); }
    textarea { box-sizing: border-box; width: 100%; min-height: 190px; resize: none; padding: 10px 14px; border: 0; border-radius: var(--radius-12); outline: 0;
      background: var(--color-raised-2); color: var(--color-ink); font-family: var(--font-family-mono); font-size: var(--font-size-13); line-height: 1.6; }
    textarea:focus-visible, input:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
    .error { margin: var(--spacing-16) 0 0; color: var(--color-danger); font-size: var(--font-size-14); }
    footer { display: flex; justify-content: flex-end; margin-top: var(--spacing-16); }
    .result { margin-top: var(--spacing-16); overflow-wrap: anywhere; }
    .wire { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 14px 12px; padding: 22px 0 30px; }
    .wire::before { content: ''; position: absolute; left: 0; right: 0; top: 34px; height: 2px; border-radius: var(--radius-4); opacity: .55;
      background: linear-gradient(90deg, var(--color-accent), var(--color-success), var(--color-info), var(--color-violet)); }
    .wire[data-state=invalid]::before { background: linear-gradient(90deg, var(--color-success), var(--color-danger)); }
    .wire i { position: relative; width: 26px; height: 26px; border-radius: var(--radius-8); background: var(--color-raised-3); box-shadow: var(--shadow-check-node);
      animation: mark var(--duration-slow) var(--ease-out) backwards; animation-delay: calc(var(--i) * 22ms); }
    .wire i[data-bad] { background: color-mix(in srgb, var(--color-danger) 18%, var(--color-raised-1)); box-shadow: var(--shadow-check-node-bad); }
    .wire b { position: absolute; left: 50%; top: 26px; translate: -50% 0; color: var(--color-danger); font-family: var(--font-family-mono); font-size: var(--font-size-11); font-weight: normal; white-space: nowrap; }
    .wire em { position: relative; padding: 0 6px; background: var(--color-raised-1); color: var(--color-ink-subtle); font-family: var(--font-family-mono); font-size: var(--font-size-12); font-style: normal; }
    @keyframes mark { from { opacity: 0; transform: translateX(-18px) scale(.6); } }
    h3 { margin: 0; font-size: var(--font-size-22); font-weight: var(--weight-bold); letter-spacing: -.02em; }
    h3[data-state=valid] { color: var(--color-accent); }
    h3[data-state=invalid] { color: var(--color-danger); }
    .result p { margin: 4px 0 0; color: var(--color-ink-muted); font-size: var(--font-size-14); }
    ul { display: grid; gap: var(--spacing-8); margin: 14px 0 0; padding: 16px 20px; list-style: none; border-radius: var(--radius-16); background: var(--color-raised-2); font-size: var(--font-size-14); }
    li strong { color: var(--color-danger); font-family: var(--font-family-mono); font-size: var(--font-size-13); font-weight: normal; }
    li small { display: block; color: var(--color-ink-subtle); }
    details { margin-top: 12px; }
    summary { color: var(--color-progress); font-size: var(--font-size-14); cursor: pointer; }
  `];

  private edited(text: string) { this.revision++; this.busy = false; this.text = text; this.error = ''; this.report = null; }
  private async read(file: File | undefined) {
    this.edited(this.text);
    if (!file) return;
    const own = this.revision;
    try {
      if (file.size > BYTE_LIMIT) throw new Error(tc('limit'));
      const text = await file.text();
      if (own === this.revision) this.text = text;
    } catch (error) { if (own === this.revision) this.error = (error as Error).message; }
  }
  private async check() {
    if (this.busy || !this.text.trim()) return;
    const text = this.text, own = ++this.revision, environmentId = this.environmentId;
    this.error = ''; this.report = null;
    let workflow: unknown;
    try {
      if (new TextEncoder().encode(text).length > BYTE_LIMIT) throw new Error(tc('limit'));
      try { workflow = JSON.parse(text); } catch { throw new Error(tc('parse')); }
    } catch (error) { this.error = (error as Error).message; return; }
    this.busy = true;
    try {
      const report = await validateWorkflow(environmentId, workflow) as CheckReport;
      if (own === this.revision && this.isConnected && environmentId === this.environmentId) { this.report = report; emit(this, 'check-result', { report, environmentId }); }
    } catch (error) {
      if (own === this.revision) this.error = failureOf(error).message;
    } finally { if (own === this.revision) this.busy = false; }
  }

  private diagnostics(items: readonly Diagnostic[]) {
    return html`<ul>${items.map(item => html`<li>${item.nodeId === undefined ? nothing : html`<strong>${item.nodeId}${item.input === undefined ? '' : ` · ${item.input}`}</strong> · `}${item.message} <small>${item.code}</small></li>`)}</ul>`;
  }
  private result(report: CheckReport) {
    const errors = report.errors ?? [], warnings = report.warnings ?? [], marks = checkMarks(report), state = report.valid ? 'valid' : 'invalid';
    return html`<section class="result" aria-live="polite">
      ${marks.total ? html`<div class="wire" data-state=${state} aria-hidden="true">${Array.from({ length: marks.good }, (_, index) => html`<i style=${`--i:${index}`}></i>`)}${marks.bad.map((id, index) => html`<i data-bad style=${`--i:${marks.good + index}`}><b>${id}</b></i>`)}${marks.more ? html`<em>+${marks.more}</em>` : nothing}</div>` : nothing}
      <h3 data-state=${state}>${tc(report.valid ? 'valid' : 'invalid')}</h3>
      <p>${tc('summary', { nodes: Number(report.nodeCount) || 0, errors: errors.length, warnings: warnings.length })}</p>
      ${errors.length ? this.diagnostics(errors) : nothing}
      ${warnings.length ? html`<details><summary>${tc('warnings', { count: warnings.length })}</summary>${this.diagnostics(warnings)}</details>` : nothing}
      ${report.truncated ? html`<p>${tc('truncated')}</p>` : nothing}
      <p class="help">${tc('scope')}</p></section>`;
  }
  render() {
    return html`<awiw-dialog open size="small" heading=${tc('title')} close-label=${tc('close')} @awiw-close=${(event: Event) => { event.stopPropagation(); emit(this, 'check-close', {}); }}>
      <p class="help">${tc('help')}</p>
      <label>${tc('file')}<input type="file" accept=".json,application/json" @change=${(event: Event) => void this.read((event.target as HTMLInputElement).files?.[0])}></label>
      <label>${tc('json')}<textarea spellcheck="false" autofocus .value=${this.text} @input=${(event: Event) => this.edited((event.target as HTMLTextAreaElement).value)}></textarea></label>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <footer><button type="button" class="primary" ?disabled=${this.busy || !this.text.trim()} @click=${() => void this.check()}>${tc(this.busy ? 'checking' : 'check')}</button></footer>
      ${this.report ? this.result(this.report) : nothing}
    </awiw-dialog>`;
  }
}
customElements.define('awiw-comfy-check', ComfyCheck);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-check': ComfyCheck }
}
