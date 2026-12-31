// The workflow import strip (awiw-comfy-import, W21): a workflow another screen sent (a make screen's job, a picture
// in Assets, "From a picture") opens in a new ComfyUI tab through the AWIW extension: it asks the canvas once whether a
// new tab can take the format (discover; while ComfyUI is still starting it asks again, up to 30 times), then applies
// it once and checks the answer. An applied request is never sent twice by itself: after a reconnect or an uncertain
// answer it says so and offers Open another tab, AWIW nodes and Download workflow JSON.
// Rebuilt from src/comfy-workflow-import.js (2026-12-20, round 6); the channel awiw-comfy-workflow-import is the contract
// with resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_import.js.
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { base, emit } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { createNodeBridge, type BridgeError } from './frame/bridge.ts';
import { markOpening } from './handoff.ts';
import { ti } from './text.ts';
import { importFailureKey, importLine, type WorkflowPayload } from './view.ts';

type Stage = 'waiting' | 'checking' | 'opening' | 'error';
const RETRIED = ['workflow-loading', 'no-workflow', 'workflow-busy'];

export class ComfyImport extends LitElement {
  static properties = { payload: { attribute: false }, frame: { attribute: false }, connection: {}, stage: { state: true }, error: { state: true } };
  /** The workflow to open; null = nothing to do (the strip is empty). */
  declare payload: WorkflowPayload | null;
  /** The canvas that may take it (null while it is missing or loading again). */
  declare frame: HTMLIFrameElement | null;
  /** The workspace's connection word ('ready', 'offline', 'noEnvironment', …): what to say while there is no canvas. */
  declare connection: string;
  declare stage: Stage;
  declare error: string;
  private readonly bridge = createNodeBridge({ channel: 'awiw-comfy-workflow-import', timeoutMs: 30000, unavailableMessage: () => ti('unavailable'), failedMessage: () => ti('failed') });
  private epoch = 0;
  private attempted = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private frameEvents: AbortController | null = null;
  private bound: HTMLIFrameElement | null = null;

  constructor() { super(); this.payload = null; this.frame = null; this.connection = 'checking'; this.stage = 'waiting'; this.error = ''; }

  static styles = [base, controls, css`
    :host { display: contents; }
    .strip { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 14px 14px 20px; border-radius: var(--radius-16);
      background: var(--color-raised-1); box-shadow: var(--shadow-sent); font-size: var(--font-size-13); }
    @container style(--motion:full) { .strip { animation: drop .4s var(--ease-out); } }
    @keyframes drop { from { opacity: 0; transform: translateY(-14px); } }
    span { min-width: 0; overflow-wrap: anywhere; }
    span[role=alert] { color: var(--color-danger); }
    div { display: flex; flex-wrap: wrap; flex: 0 0 auto; gap: 6px; }
    button { padding: 6px 12px; border-radius: var(--radius-pill); color: var(--color-ink); font-size: var(--font-size-12); }
    button:hover:not(:disabled) { background: var(--color-line); }
    @media (max-width: 800px) { .strip { align-items: flex-start; flex-direction: column; } }
  `];

  disconnectedCallback() {
    // An unopened workflow lives only through the first opening of the workspace; leaving drops it (old unmount).
    this.epoch++; clearTimeout(this.retryTimer); this.bridge.disconnect(); this.frameEvents?.abort(); this.frameEvents = null; this.bound = null;
    markOpening(false);
    if (this.payload) emit(this, 'import-done', {});
    super.disconnectedCallback();
  }
  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('stage')) markOpening(this.stage === 'opening');
    if (changed.has('payload') && this.payload) { this.epoch++; clearTimeout(this.retryTimer); this.bridge.cancel(); this.attempted = false; this.error = ''; this.stage = 'waiting'; if (this.bound) void this.refresh(); }
    if (changed.has('frame') && this.frame !== this.bound) this.bindFrame(this.frame);
  }

  private bindFrame(next: HTMLIFrameElement | null) {
    this.epoch++; clearTimeout(this.retryTimer); this.bridge.disconnect(); this.frameEvents?.abort(); this.frameEvents = null; this.bound = next;
    if (this.payload) { if (this.attempted) this.fail({ code: 'unconfirmed' }); else this.stage = 'waiting'; }
    if (!next) return;
    // A discovery sent before the extension listened may be lost; its "ready" restarts only that read, never an applied import.
    const ready = () => { if (!this.payload || this.attempted || this.stage === 'opening') return; this.stage = 'waiting'; void this.refresh(); };
    this.bridge.connect(next, ready);
    this.frameEvents = new AbortController();
    next.addEventListener('load', () => {
      this.epoch++; clearTimeout(this.retryTimer); this.bridge.connect(next, ready);
      if (!this.payload) return;
      if (this.attempted) { this.fail({ code: 'unconfirmed' }); return; }
      this.stage = 'waiting'; void this.refresh();
    }, { signal: this.frameEvents.signal });
    if (this.payload && !this.attempted) void this.refresh();
  }
  private fail(failure: { code?: string; message?: string }) {
    const key = importFailureKey(failure.code, this.attempted);
    this.error = key ? ti(key) : failure.message || ti('failed'); this.stage = 'error';
  }
  private dismiss() {
    this.epoch++; clearTimeout(this.retryTimer); this.bridge.cancel(); this.attempted = false; this.error = ''; this.stage = 'waiting';
    emit(this, 'import-done', {});
  }
  private async refresh({ automatic = true, remaining = 30 } = {}) {
    const payload = this.payload;
    if (!payload || !this.isConnected || !this.bound || this.stage === 'opening' || this.stage === 'checking' || (automatic && this.attempted)) return;
    const own = ++this.epoch; clearTimeout(this.retryTimer); this.bridge.cancel(); this.error = ''; this.stage = 'checking';
    try {
      const context = await this.bridge.request('discover');
      if (own !== this.epoch) return;
      if (typeof context.sessionId !== 'string' || !context.sessionId || !Array.isArray(context.formats)) throw Object.assign(new Error(ti('unavailable')), { code: 'bridge-unavailable' });
      if (!context.formats.includes(payload.format)) throw Object.assign(new Error(ti('unsupported')), { code: 'unsupported-format' });
      this.attempted = true; this.stage = 'opening';
      const result = await this.bridge.request('apply', { sessionId: context.sessionId, name: payload.name, format: payload.format, workflow: payload.workflow });
      if (own !== this.epoch) return;
      if (result.sessionId !== context.sessionId || result.status !== 'opened' || result.format !== payload.format
        || typeof result.workflowName !== 'string' || !result.workflowName.trim() || result.nodeCount !== payload.nodeCount) throw Object.assign(new Error(ti('unconfirmed')), { code: 'unconfirmed' });
      this.dismiss(); emit(this, 'import-toast', { text: ti('opened', { name: result.workflowName }) });
    } catch (error) {
      const failure = error as BridgeError;
      if (own !== this.epoch || failure.name === 'AbortError') return;
      // Only the read-only discovery retries while ComfyUI starts; an uncertain apply must not open a second tab.
      if (!this.attempted && remaining > 0 && RETRIED.includes(failure.code ?? '')) {
        this.stage = 'waiting'; this.retryTimer = setTimeout(() => { if (own === this.epoch) void this.refresh({ remaining: remaining - 1 }); }, 250);
      } else this.fail(failure);
    }
  }
  private download() {
    if (!this.payload) return;
    const blob = new Blob([JSON.stringify(this.payload.workflow, null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = 'AWIW-workflow.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  render() {
    const payload = this.payload;
    if (!payload) return nothing;
    const line = this.error || ti(importLine(this.stage, Boolean(this.bound), this.connection), { name: payload.name }), opening = this.stage === 'opening';
    return html`<div class="strip"><span role=${this.error ? 'alert' : 'status'}>${line}</span><div>
      ${this.stage === 'error' ? html`<button type="button" @click=${() => { this.attempted = false; this.stage = 'waiting'; void this.refresh({ automatic: false }); }}>${ti(this.attempted ? 'openAgain' : 'retry')}</button>
        <button type="button" @click=${() => emit(this, 'import-nodes', {})}>${ti('nodes')}</button><button type="button" @click=${() => this.download()}>${ti('export')}</button>` : nothing}
      <button type="button" ?disabled=${opening} @click=${() => this.dismiss()}>${ti('dismiss')}</button></div></div>`;
  }
}
customElements.define('awiw-comfy-import', ComfyImport);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-import': ComfyImport }
}
