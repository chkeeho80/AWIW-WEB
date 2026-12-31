// The LoRA strip (awiw-comfy-lora, W23): a LoRA sent from Assets › Models ("Send LoRA") goes into a LoRA Studio node of
// the open workflow. The server links the file into ComfyUI's LoRA folder and confirms it (lora-transfer) while the
// canvas lists its LoRA Studio nodes (discover); the person picks a node (or a new one), the model and CLIP weights,
// and Add. Before adding, the file is confirmed once more (same revision) and the canvas's answer is checked.
// Generation never runs. Rebuilt from src/comfy-lora-send.js (2026-12-20, round 6); the channel awiw-comfy-lora is the
// contract with resources/awiw-comfy-nodes/web/LoRAStudio/lora_handoff.js.
import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { transferLora } from '../../data/comfy-workflow.ts';
import { failureOf, isAbort } from '../../data/live.ts';
import { base, emit } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { createNodeBridge, type BridgeError } from './frame/bridge.ts';
import { tl } from './text.ts';

export type LoraAsset = { modelId: string; name?: string; file?: string };
type Target = { targetId: string; nodeId: string | number; title?: string; scope?: string };
type Discovery = { sessionId: string; workflowToken: string; workflowName?: string; targets: Target[] };
type Mapping = { verified?: boolean; fileRevision?: string; lora?: { name: string } & Record<string, unknown> };

export class ComfyLora extends LitElement {
  static properties = {
    asset: { attribute: false }, frame: { attribute: false }, environmentId: { attribute: 'environment-id' }, environmentName: { attribute: 'environment-name' },
    discovery: { state: true }, target: { state: true }, busy: { state: true }, status: { state: true }, error: { state: true }, receipt: { state: true },
    strengthModel: { state: true }, strengthClip: { state: true },
  };
  declare asset: LoraAsset | null;
  declare frame: HTMLIFrameElement | null;
  declare environmentId: string;
  declare environmentName: string;
  declare discovery: Discovery | null;
  declare target: string;
  declare busy: boolean;
  declare status: string;
  declare error: string;
  declare receipt: { duplicate: boolean } | null;
  declare strengthModel: string;
  declare strengthClip: string;
  private prepared: Mapping | null = null;
  private readonly bridge = createNodeBridge({ channel: 'awiw-comfy-lora', timeoutMs: 12000, unavailableMessage: () => tl('unavailable'), failedMessage: () => tl('failed') });
  private epoch = 0;
  private bound: HTMLIFrameElement | null = null;
  private frameEvents: AbortController | null = null;

  constructor() {
    super();
    this.asset = null; this.frame = null; this.environmentId = ''; this.environmentName = ''; this.discovery = null; this.target = ''; this.busy = false; this.status = ''; this.error = '';
    this.receipt = null; this.strengthModel = '1'; this.strengthClip = '1';
  }

  static styles = [base, controls, css`
    :host { display: contents; }
    section { padding: 18px 20px; border-radius: var(--radius-16); background: var(--color-raised-1); box-shadow: var(--shadow-sent); white-space: normal; }
    @container style(--motion:full) { section { animation: drop .4s var(--ease-out); } }
    @keyframes drop { from { opacity: 0; transform: translateY(-14px); } }
    .heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .heading > div { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; min-width: 0; }
    strong { font-size: var(--font-size-14); }
    .heading span { color: var(--color-ink-muted); font-size: var(--font-size-12); overflow-wrap: anywhere; }
    p { margin: 8px 0 0; font-size: var(--font-size-12); line-height: 1.5; }
    .muted { color: var(--color-ink-muted); }
    .error { color: var(--color-danger); }
    .success { color: var(--color-success); }
    .controls { display: flex; align-items: flex-end; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    label { display: flex; flex-direction: column; gap: 5px; min-width: 0; margin: 0; font-size: var(--font-size-12); }
    .target { flex: 1 1 250px; max-width: 520px; }
    .weight { flex: 0 0 90px; }
    :is(input, select) { box-sizing: border-box; width: 100%; min-width: 0; height: 36px; padding: 6px 8px; border: 0; border-radius: var(--radius-8); background: var(--color-raised-3); color: var(--color-ink); font: inherit; }
    button { min-height: 34px; padding: 6px 10px; border-radius: var(--radius-pill); font-size: var(--font-size-12); }
    button:not(.add):hover:not(:disabled) { background: var(--color-line); }
    .add { background: var(--color-accent); color: var(--color-on-accent); }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  `];

  disconnectedCallback() { this.invalidate(); this.frameEvents?.abort(); this.frameEvents = null; this.bridge.disconnect(); this.bound = null; super.disconnectedCallback(); }
  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('asset') && this.asset) { this.invalidate(); this.strengthModel = '1'; this.strengthClip = '1'; if (this.bound) void this.refresh(); }
    if (changed.has('frame') && this.frame !== this.bound) this.bindFrame(this.frame);
  }
  private invalidate() { this.epoch++; this.bridge.cancel(); this.prepared = null; this.discovery = null; this.target = ''; this.busy = false; this.receipt = null; this.error = ''; }
  private bindFrame(next: HTMLIFrameElement | null) {
    this.frameEvents?.abort(); this.frameEvents = null; this.invalidate(); this.bound = next;
    if (!next) { this.bridge.disconnect(); return; }
    const ready = () => { if (!this.receipt) void this.refresh(); };
    this.bridge.connect(next, ready);
    this.frameEvents = new AbortController();
    next.addEventListener('load', () => { this.invalidate(); this.bridge.connect(next, ready); void this.refresh(); }, { signal: this.frameEvents.signal });
    void this.refresh();
  }
  private async refresh() {
    const asset = this.asset;
    if (!asset || !this.isConnected || !this.environmentId || !this.bound) return;
    const own = ++this.epoch; this.bridge.cancel();
    this.busy = true; this.status = 'checking'; this.error = ''; this.receipt = null; this.prepared = null; this.discovery = null; this.target = '';
    try {
      const [mapping, canvas] = await Promise.all([transferLora(this.environmentId, { modelId: asset.modelId }) as Promise<Mapping>, this.bridge.request('discover') as Promise<Partial<Discovery>>]);
      if (own !== this.epoch) return;
      if (!mapping.verified || !mapping.lora?.name) throw new Error(tl('unverified'));
      if (!canvas.workflowToken || !canvas.sessionId || !Array.isArray(canvas.targets)) throw new Error(tl('unavailable'));
      this.prepared = mapping; this.discovery = canvas as Discovery;
      this.target = canvas.targets.length === 1 ? canvas.targets[0].targetId : canvas.targets.length === 0 ? 'new' : '';
    } catch (error) {
      if (own === this.epoch && !isAbort(error)) this.error = (error as BridgeError).code === 'bridge-unavailable' ? tl('unavailable') : failureOf(error).message || tl('failed');
    } finally { if (own === this.epoch) this.busy = false; }
  }
  private async apply() {
    const asset = this.asset, before = this.prepared, context = this.discovery, intended = this.target;
    if (this.busy || !asset || !before || !context || !intended || this.receipt) return;
    if (intended !== 'new' && !context.targets.some(item => item.targetId === intended)) { this.error = tl('stale'); return; }
    const model = Number(this.strengthModel), clip = Number(this.strengthClip);
    if (!this.strengthModel.trim() || !this.strengthClip.trim() || ![model, clip].every(value => Number.isFinite(value) && Math.abs(value) <= 20)) { this.error = tl('invalidWeight'); return; }
    const own = this.epoch; this.busy = true; this.status = 'sending'; this.error = '';
    try {
      const mapping = await transferLora(this.environmentId, { modelId: asset.modelId, fileRevision: before.fileRevision }) as Mapping;
      if (own !== this.epoch) return;
      if (!mapping.verified || mapping.lora?.name !== before.lora!.name || mapping.fileRevision !== before.fileRevision) throw new Error(tl('changedFile'));
      const result = await this.bridge.request('apply', { sessionId: context.sessionId, workflowToken: context.workflowToken, ...(intended === 'new' ? { create: true } : { targetIds: [intended] }),
        lora: { ...mapping.lora, strengthModel: model, strengthClip: clip } }) as { sessionId?: string; workflowToken?: string; created?: boolean; results?: { status: string; targetId?: string }[] };
      if (own !== this.epoch) return;
      const results = result.results;
      if (result.sessionId !== context.sessionId || result.workflowToken !== context.workflowToken || !Array.isArray(results) || results.length !== 1 || !results.every(item => ['added', 'already-present'].includes(item.status))) throw new Error(tl('unconfirmed'));
      const confirmed = results[0].targetId;
      if (intended === 'new' ? result.created !== true || typeof confirmed !== 'string' || !confirmed : result.created === true || confirmed !== intended) throw new Error(tl('unconfirmed'));
      this.receipt = { duplicate: results.every(item => item.status === 'already-present') };
    } catch (error) {
      if (own === this.epoch && !isAbort(error)) this.error = ['stale-workflow', 'stale-target', 'stale-session'].includes((error as BridgeError).code ?? '') ? tl('stale') : failureOf(error).message || tl('failed');
    } finally { if (own === this.epoch) this.busy = false; }
  }
  render() {
    const asset = this.asset;
    if (!asset) return nothing;
    const ready = Boolean(this.prepared && this.discovery) && !this.busy && !this.receipt, discovery = this.discovery;
    return html`<section aria-label=${tl('title')}><div class="heading"><div><strong>${tl('title')}</strong><span>${asset.name || asset.file || asset.modelId}</span></div>
        <button type="button" ?disabled=${this.busy} @click=${() => { this.invalidate(); emit(this, 'lora-done', {}); }}>${tl('close')}</button></div>
      ${this.receipt ? html`<p class="success" role="status">${tl(this.receipt.duplicate ? 'duplicate' : 'added')}</p>${this.receipt.duplicate ? nothing : html`<p class="muted">${tl('undoHelp')}</p>`}` : html`
        <p class="muted">${this.environmentId ? tl('environment', { name: this.environmentName || 'ComfyUI' }) : tl('noEnvironment')}${discovery?.workflowName ? ` · ${discovery.workflowName}` : ''}</p>
        ${this.busy ? html`<p role="status">${tl(this.status || 'checking')}</p>` : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${discovery ? html`<div class="controls">
            <label class="target"><span>${tl('target')}</span><select ?disabled=${this.busy} @change=${(event: Event) => { this.target = (event.target as HTMLSelectElement).value; this.error = ''; }}>
              <option value="" ?selected=${!this.target}>${tl('chooseTarget')}</option>
              ${discovery.targets.map(item => html`<option value=${item.targetId} ?selected=${this.target === item.targetId}>${item.title || 'LoRA Studio'} · #${item.nodeId}${item.scope ? ` · ${item.scope}` : ''}</option>`)}
              <option value="new" ?selected=${this.target === 'new'}>${tl('newNode')}</option></select></label>
            <label class="weight"><span>${tl('modelWeight')}</span><input type="number" step="0.05" min="-20" max="20" .value=${this.strengthModel} ?disabled=${this.busy} @input=${(event: Event) => { this.strengthModel = (event.target as HTMLInputElement).value; }}></label>
            <label class="weight"><span>${tl('clipWeight')}</span><input type="number" step="0.05" min="-20" max="20" .value=${this.strengthClip} ?disabled=${this.busy} @input=${(event: Event) => { this.strengthClip = (event.target as HTMLInputElement).value; }}></label>
            <button type="button" class="add" ?disabled=${!ready || !this.target} @click=${() => void this.apply()}>${tl(this.target === 'new' ? 'createAndAdd' : 'add')}</button></div>
          <p class="muted">${tl('preserve')}</p>` : nothing}
        ${this.busy ? nothing : html`<div class="actions"><button type="button" @click=${() => void this.refresh()}>${tl('refresh')}</button>
          <button type="button" @click=${() => { location.hash = '#assets/models?asset=' + encodeURIComponent(asset.modelId); }}>${tl('backAssets')}</button></div>`}`}
    </section>`;
  }
}
customElements.define('awiw-comfy-lora', ComfyLora);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-lora': ComfyLora }
}
