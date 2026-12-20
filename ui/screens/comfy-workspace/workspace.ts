// The workspace (awiw-comfy-workspace), drawn over the canvas stage: while there is no canvas, the off scene (ComfyUI is
// off · Switch it on · Change in Launcher · the setup it starts with · it looks again every 10 s, and the starting count);
// with a canvas, only the bar at the bottom (environment · AWIW nodes · status · run clock · reload · full screen ·
// New workflow · From a picture · Check workflow · Node guide · ⋯ · fold). Reload asks in place first.
// Rebuilt from src/comfy-workspace.js (2026-12-20, round 5). Round 6 (2026-12-20) added the windows (New
// workflow · Check workflow · Node guide), From a picture, the import and LoRA strips and what other screens hand over.
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { draftFromRecord } from '../../../shared/comfy-metadata-workflow.js';
import { modelHubTarget } from '../../../shared/model-hub-address.js';
import { connectionOf, type ConnectionValue } from '../../data/comfy-environments.ts';
import { launchOptionsOf } from '../../data/comfy-launch-options.ts';
import { nodePackOf } from '../../data/comfy-node-pack.ts';
import { launchComfy, runtimeOf } from '../../data/comfy-runtime.ts';
import type { EnvironmentRow, LaunchOptions, NodePackState } from '../../data/comfy-types.ts';
import { readImage, workflowResume } from '../../data/comfy-workflow.ts';
import { base } from '../../parts/base.ts';
import '../../parts/question/question.ts';
import type { Question } from '../../parts/question/question.ts';
import { watchExecution, type RunReport } from './frame/execution.ts';
import { channelTarget } from './frame/messages.ts';
import { takeHanded, workflowOpening } from './handoff.ts';
import './import.ts';
import './lora.ts';
import type { LoraAsset } from './lora.ts';
import type { ReloadState } from './frame/reload.ts';
import { offlineArt } from './offline-art.ts';
import { stage } from './stage.ts';
import { workspaceStyles } from './styles.ts';
import { ti, tt, tw, tx } from './text.ts';
import { canvasUrl, lastCheckView, lastWords, nodeButton, offlineView, pictureUse, runTime, shownPercent, startOutcome, startWithKey, statusOf, usualStart, workflowPayload,
  type CheckReport, type Connection, type Reloading, type Start, type WorkflowPayload } from './view.ts';
import './windows/check.ts';
import { nodeGuideWindow } from './windows/node-guide.ts';
import { nodePackWindow, packReady } from './windows/node-pack.ts';
import './windows/templates.ts';
import type { Availability, ChooseLora, TemplatesHost } from './windows/templates.ts';
import { acceptDraft, freshForm, type Form } from './windows/templates-view.ts';

export type WorkspaceContext = {
  environment: EnvironmentRow;
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  navigate(category: string, leaf: string): void;
  /** The app's asset window (src/image-edit-source-picker.js): From a picture chooses a picture with a workflow there. */
  /** The app's asset window. `use` works with the chosen picture while the window stays open: true closes it, false
   *  keeps it open saying it could not open, null keeps it open quietly (old picturePicker onChoose). */
  chooseAsset(request: { mediaType: 'image'; workflowFilter: 'present'; words(key: string): string | undefined; use(chosen: { assetId?: string }): Promise<boolean | null> }): Promise<unknown>;
  /** The app's LoRA dial, the same as Create › Image (src/composer-lora-picker.js): the new workflow window adds LoRAs with it. */
  chooseLora?: ChooseLora;
  /** A connection check answered: the shell updates the list row and the app's engine state. */
  connectionChecked(row: EnvironmentRow): void;
  /** ?setup=nodes: the node pack window opens at once (a make screen's "prepare nodes"). */
  nodeTools: boolean;
};

const idle: Start = { starting: false, note: '', error: '', usual: 0 };
/** Each environment's last workflow check, while the page lives (old checkedWorkflows). */
const checks = new Map<string, CheckReport>();
type Window = '' | 'templates' | 'check' | 'guide';
/** The next answer of a live value (after asking it again now). */
const nextAnswer = <T>(live: { subscribe(watch: (value: T) => void): () => void; nudge(): void }) => new Promise<T>(resolve => {
  const stop = live.subscribe(value => { stop(); resolve(value); });
  live.nudge();
});
/** The bar stays folded while the page lives (old: the workspace instance's toolsCollapsed). */
let folded = false;
/** The app's icon files drawn in the text colour (as the old screen's inline icons were): the file is the mask. */
const icon = (name: string) => html`<span class="icon" aria-hidden="true" style=${`--icon:url(/public/icons/${name}.svg)`}></span>`;
const clock = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/></svg>`;

export class ComfyWorkspace extends LitElement {
  static properties = {
    context: { attribute: false }, connection: { state: true }, frame: { state: true }, reloading: { state: true }, start: { state: true },
    presetName: { state: true }, pack: { state: true }, folded: { state: true }, report: { state: true }, now: { state: true }, packOpen: { state: true },
    open: { state: true }, form: { state: true }, importing: { state: true }, lora: { state: true }, choosing: { state: true }, checked: { state: true },
  };
  static styles = [base, workspaceStyles];
  declare context: WorkspaceContext;
  declare connection: Connection;
  declare frame: HTMLIFrameElement | null;
  declare reloading: Reloading;
  declare start: Start;
  /** The preset Launcher starts with ('' = it has no name); null until read. */
  declare presetName: string | null;
  declare pack: NodePackState | null;
  declare folded: boolean;
  declare report: RunReport;
  declare now: number;
  declare packOpen: boolean;
  declare open: Window;
  /** The new workflow window's choices (a draft's, or the ones kept while the person prepared models). */
  declare form: Form | null;
  declare importing: WorkflowPayload | null;
  declare lora: LoraAsset | null;
  /** From a picture is reading the chosen picture. */
  declare choosing: boolean;
  /** This environment's last check (kept in the page's map). */
  declare checked: CheckReport | null;
  private stops: (() => void)[] = [];
  private startStops: (() => void)[] = [];
  private began = 0;
  private peeked = false;
  private presetWatched = false;
  private readonly execution = watchExecution(report => { this.report = report; }, channelTarget('awiw-comfy-execution'));
  private clockTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    super();
    this.connection = 'checking'; this.frame = null; this.reloading = null; this.start = idle; this.presetName = null; this.pack = null;
    this.folded = folded; this.report = { snapshot: null, frozenAt: null }; this.now = Date.now(); this.packOpen = false;
    this.open = ''; this.form = null; this.importing = null; this.lora = null; this.choosing = false; this.checked = null;
  }
  private get environmentId() { return this.context.environment.id; }

  connectedCallback() {
    super.connectedCallback();
    const environment = this.context.environment;
    this.frame = stage.frameOf(environment.id);
    if (this.frame) stage.showOnly(environment.id);
    this.packOpen = this.context.nodeTools;
    this.checked = checks.get(environment.id) ?? null;
    this.takeWaiting();
    this.stops.push(stage.followReloads((frame, state, previous) => this.reloaded(frame, state, previous)));
    if (this.frame) this.bindFrame();
    this.stops.push(nodePackOf(environment.id).subscribe(({ data }) => { this.pack = data; }));
    let url = '';
    try { if (environment.hasToken) throw new Error('unsupported'); url = canvasUrl(environment.url ?? '', location.href); }
    catch { this.connection = 'unsupported'; return; }
    this.stops.push(connectionOf(environment.id).subscribe(value => this.connected(value, url)));
    const visible = () => { if (!document.hidden) connectionOf(environment.id).nudge(); };
    document.addEventListener('visibilitychange', visible);
    this.stops.push(() => document.removeEventListener('visibilitychange', visible));
  }
  disconnectedCallback() {
    for (const stop of this.stops) stop();
    this.stops = []; this.stopStart(); this.execution.stop(); clearInterval(this.clockTimer); this.clockTimer = undefined;
    super.disconnectedCallback();
  }

  /** What other screens handed over, and a new workflow left to prepare models here (old pendingOpen) — another
   *  environment's waiting workflow is dropped, as the old workspace did. */
  private takeWaiting() {
    const handed = takeHanded(), resume = workflowResume.get();
    if (handed.workflow) this.importing = handed.workflow;
    if (handed.lora) this.lora = handed.lora;
    if (resume) { workflowResume.set(null); if (!resume.environmentId || resume.environmentId === this.environmentId) this.showTemplates(resume.form as Form); }
    if (handed.form) this.showTemplates(handed.form);
  }
  private showTemplates(form: Form) { this.form = form; this.open = 'templates'; }
  /** A fresh connection check, as the new workflow window reads it. */
  private async availability(): Promise<Availability> {
    if (this.connection === 'unsupported') return 'unsupported';
    const value = await nextAnswer<ConnectionValue>(connectionOf(this.environmentId));
    return value.row?.connection === 'connected' && !value.error ? 'ready' : 'offline';
  }
  /** The AWIW node pack is ready; when not, its window opens (old nodePack.ensureReady). */
  private async nodesReady() {
    const reading = await nextAnswer<{ data: NodePackState | null }>(nodePackOf(this.environmentId));
    if (packReady(reading.data as never)) return true;
    if (this.isConnected) this.packOpen = true;
    return false;
  }
  private readonly templatesHost: TemplatesHost = {
    check: () => this.availability(), nodesReady: () => this.nodesReady(),
    chooseLora: request => this.context.chooseLora?.(request),
  };
  /** New workflow: the connection, then the node pack, then the window (old W:234-240). */
  private async newWorkflow() {
    const id = this.environmentId, ready = await this.availability();
    if (!this.isConnected || id !== this.environmentId) return;
    if (ready === 'ready' && !await this.nodesReady()) return;
    if (this.isConnected) this.showTemplates(freshForm());
  }
  /** Model hub, Updates or Launcher with the window's choices kept: those pages show "Continue workflow creation". */
  private prepare(detail: { destination: 'models' | 'updates' | 'launcher'; bundleId: string; recipeId: string }) {
    const form = this.form!;
    workflowResume.set({ name: form.draft?.source?.file || form.draft?.name || '', ...(detail.destination === 'launcher' ? {} : { destination: detail.destination }), environmentId: this.environmentId, form });
    this.open = ''; this.form = null;
    this.context.navigate('comfy', detail.destination === 'models' ? modelHubTarget({ environmentId: this.environmentId, bundleId: detail.bundleId, returnTo: 'comfy/workspace' }) : detail.destination);
  }
  /** From a picture: its workflow opens in a new tab, else its record becomes a draft, else a notice (old picturePicker,
   *  src/comfy-workspace.js:38-44): the window stays open when the picture cannot be read (false) or has nothing (null,
   *  after the notice), and while a workflow is still opening it says so and stays open (old src/comfy-workflow-import.js:95). */
  private async fromPicture() {
    const words: Record<string, string> = { useThis: tw('pictureUse'), assetsDescription: tw('pictureHelp') };
    await this.context.chooseAsset({ mediaType: 'image', workflowFilter: 'present', words: key => words[key], use: chosen => this.usePicture(chosen) });
  }
  private async usePicture(chosen: { assetId?: string }): Promise<boolean | null> {
    const id = this.environmentId;
    if (!chosen?.assetId || this.choosing) return false;
    this.choosing = true;
    try {
      const record = await readImage(chosen.assetId).catch(() => null);
      if (!record || !this.isConnected || id !== this.environmentId) return false;
      const use = pictureUse(record);
      if (use && 'workflow' in use) {
        if (workflowOpening()) { this.context.toast(ti('busy')); return false; }
        const payload = workflowPayload(use.workflow, ti('untitled'));
        if (!payload) { this.context.toast(ti('invalid'), { kind: 'error' }); return false; }
        this.importing = payload; return true;
      }
      if (use) {
        const draft = acceptDraft(draftFromRecord(record));
        if (!draft) { this.context.toast(tt('invalidMetadata'), { kind: 'error' }); return false; }
        workflowResume.set(null); this.showTemplates(freshForm(draft)); return true;
      }
      this.context.toast(tw('pictureNoInfo')); return null;
    } finally { this.choosing = false; }
  }

  /** A connection check answered (every 10 s while shown, at once when the tab shows again or ComfyUI starts). */
  private connected(value: ConnectionValue, url: string) {
    if (!value.row && !value.error) return;
    if (value.row && !value.error) this.context.connectionChecked(value.row);
    if (value.row?.connection === 'connected' && !value.error) {
      this.connection = 'ready'; this.stopStart();
      this.frame = stage.open(this.environmentId, url, tw('title')); this.bindFrame();
      return;
    }
    this.connection = this.frame ? 'stale' : 'offline';
    if (!this.frame) { this.readPreset(); if (!this.peeked) { this.peeked = true; this.peekStarting(); } }
  }
  private bindFrame() {
    stage.watchReloadsOf(this.frame);
    this.reloading = stage.reloadState(this.frame)?.phase ?? null;
    this.execution.setFrame(this.reloading === 'loading' ? null : this.frame);
  }
  private reloaded(frame: HTMLIFrameElement, state: ReloadState, previous: ReloadState) {
    if (frame !== this.frame) return;
    this.reloading = state?.phase ?? null;
    if (state?.phase !== 'loading') this.execution.setFrame(frame);
    if (previous?.phase === 'loading' || (previous && state === null)) this.context.toast(tw(state?.phase === 'failed' ? 'reloadFailed' : state?.phase === 'unconfirmed' ? 'reloadUnconfirmed' : 'reloaded'));
  }

  /** The preset name of "It starts with …", read once while the scene shows. */
  private readPreset() {
    if (this.presetWatched) return;
    this.presetWatched = true;
    this.stops.push(launchOptionsOf(this.environmentId).subscribe(({ options }) => {
      if (options) this.presetName = String(options.presets.find(preset => preset.id === options.selectedPresetId)?.name ?? '');
    }));
  }
  /** The saved Launcher choice to start with: the reading already held, else one fresh read. */
  private launchOptions() {
    const live = launchOptionsOf(this.environmentId), held = live.get().options;
    if (held) return Promise.resolve(held);
    return new Promise<LaunchOptions>((resolve, reject) => {
      const stop = live.subscribe(({ options, error }) => {
        if (options) { stop(); resolve(options); } else if (error) { stop(); reject(new Error(error.message)); }
      });
      live.nudge();
    });
  }
  /** ComfyUI may already be starting (from Launcher or with the app): the count continues here. */
  private peekStarting() {
    const live = runtimeOf(this.environmentId);
    const decide = (value: ReturnType<typeof live.get>) => {
      const state = value.runtime.state;
      if ((state === 'starting' || state === 'starting-slow') && !this.start.starting && !this.frame) this.watchStart(Date.parse(value.runtime.startedAt ?? '') || Date.now());
    };
    if (live.get().loaded) { decide(live.get()); return; }
    const stop = live.subscribe(value => { if (value.loaded) { stop(); decide(value); } });
    this.stops.push(stop);
  }
  private async startHere() {
    if (this.start.starting) return;
    const id = this.environmentId;
    this.start = { ...idle, starting: true };
    try {
      const options = await this.launchOptions();
      if (!this.isConnected || id !== this.environmentId) return;
      await launchComfy(id, { config: options.config, presetId: options.selectedPresetId });
      if (this.isConnected && this.start.starting) this.watchStart(Date.now());
    } catch (error) {
      if (this.isConnected) this.start = { ...idle, error: (error as Error).message || tw('offFailed') };
    }
  }
  /** Starting: the seconds, ComfyUI's last words and the usual time, from the shared runtime reading (old: its own 1 s read). */
  private watchStart(began: number) {
    this.stopStart(); this.began = began;
    this.start = { ...this.start, starting: true, error: '' };
    const live = runtimeOf(this.environmentId), tick = () => {
      const value = live.get(), seconds = Math.round((Date.now() - this.began) / 1000);
      const words = lastWords(value.logs.entries), usual = usualStart(value.history) || this.start.usual;
      const note = tw('offSeconds', { seconds }) + (words ? ' · ' + words : '');
      const outcome = value.loaded ? startOutcome(value.runtime.state, seconds) : 'wait';
      if (outcome === 'failed' || outcome === 'slow') { this.stopStart(); this.start = { ...idle, usual, error: tw(outcome === 'failed' ? 'offFailed' : 'offSlow') }; return; }
      if (outcome === 'check') connectionOf(this.environmentId).nudge();
      this.start = { starting: true, note, error: '', usual };
    };
    const timer = setInterval(tick, 1000);
    this.startStops = [live.subscribe(() => {}), () => clearInterval(timer)];
    tick();
  }
  private stopStart() {
    for (const stop of this.startStops) stop();
    this.startStops = [];
    if (this.start.starting) this.start = { ...this.start, starting: false };
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('report')) return;
    // The run clock ticks every second only while a run is going.
    const running = this.report.snapshot?.status === 'running';
    if (running && !this.clockTimer) this.clockTimer = setInterval(() => { this.now = Date.now(); }, 1000);
    if (!running && this.clockTimer) { clearInterval(this.clockTimer); this.clockTimer = undefined; }
    this.now = Date.now();
  }

  private async askReload() {
    const frame = this.frame;
    if (!frame || this.reloading === 'loading') return;
    const yes = await this.renderRoot.querySelector<Question>('awiw-question')!.ask();
    if (yes && frame === this.frame && this.isConnected && stage.reloadState(frame)?.phase !== 'loading') { stage.reload(frame); this.bindFrame(); }
  }
  /** The node pack window's "Reload canvas" asks here, as the old workspace did; its other ways go through the shell. */
  private readonly packHost = {
    toast: (text: string) => this.context.toast(text),
    navigate: (category: string, leaf: string) => { if (leaf === 'workspace') void this.askReload(); else this.context.navigate(category, leaf); },
  };
  private fold() { folded = this.folded = !this.folded; }

  /** The canvas the strips and windows talk to: none while it loads again. */
  private get readyFrame() { return this.reloading === 'loading' ? null : this.frame; }
  private lastCheck() {
    const view = lastCheckView(this.checked);
    return html`<section><h3>${tw('lastCheck')}</h3>${view ? html`<span class="verdict" data-valid=${String(view.valid)}>${tw(view.valid ? 'checkValid' : 'checkInvalid')}</span>
      <p>${tw('checkCounts', { nodes: view.nodes, errors: view.errors, warnings: view.warnings })}</p>${view.lines.map(line => html`<p class="diagnostic">${line}</p>`)}`
      : html`<p class="muted">${tw('noCheck')}</p>`}<small>${tw('checkScope')}</small></section>`;
  }
  private window() {
    const close = () => { this.open = ''; };
    if (this.open === 'guide') return nodeGuideWindow(close);
    if (this.open === 'check') return html`<awiw-comfy-check environment-id=${this.environmentId} @check-close=${close}
      @check-result=${(event: CustomEvent<{ report: CheckReport; environmentId: string }>) => { const report = structuredClone(event.detail.report); checks.set(event.detail.environmentId, report); if (event.detail.environmentId === this.environmentId) this.checked = report; }}></awiw-comfy-check>`;
    if (this.open === 'templates' && this.form) return html`<awiw-comfy-templates environment-id=${this.environmentId} .frame=${this.readyFrame} .form=${this.form} .host=${this.templatesHost}
      @templates-close=${() => { this.open = ''; this.form = null; }} @templates-toast=${(event: CustomEvent<{ text: string }>) => this.context.toast(event.detail.text)}
      @templates-prepare=${(event: CustomEvent<{ destination: 'models' | 'updates' | 'launcher'; bundleId: string; recipeId: string }>) => this.prepare(event.detail)}></awiw-comfy-templates>`;
    return nothing;
  }

  private offScene() {
    const view = offlineView(this.connection, this.start);
    const note = view.note === 'start-note' ? this.start.note : view.note === 'start-error' ? this.start.error : view.note ? tw(view.note) : '';
    const withLine = this.presetName === null ? '' : tw(startWithKey(this.presetName, this.start.starting), { name: this.presetName });
    return html`<section class="off" data-state=${view.state}>${offlineArt}<div class="words">
      <h2>${tw(view.title)}</h2>
      <p class="body">${tw(view.body, { seconds: this.start.usual })}</p>
      <p class="note" role="status">${note}</p>
      <div class="ways">${this.start.starting ? nothing : html`<button type="button" class="start" @click=${() => void this.startHere()}>${tw('offGo')}</button>`}
        <button type="button" class="launcher" @click=${() => this.context.navigate('comfy', 'launcher')}>${tw('offLauncher')}</button></div>
      <p class="with">${withLine}</p></div></section>`;
  }

  private runRails() {
    const snapshot = this.report.snapshot, node = snapshot?.node ?? null, status = snapshot?.status ?? 'waiting';
    const rail = (label: string, value: number | null | undefined, title: string) => {
      const known = value !== null && value !== undefined;
      return html`<div class="rail" role="progressbar" aria-label=${label} aria-valuemin="0" aria-valuemax="100" aria-valuenow=${known ? value : nothing}
        aria-valuetext=${known ? tx('percent', { value: shownPercent(value) }) : tx('unknownProgress')} data-indeterminate=${String(!known)} title=${title}><span style=${known ? `width:${value}%` : nothing}></span></div>`;
    };
    const count = snapshot?.total !== null && snapshot?.total !== undefined ? tx('nodeCount', { completed: snapshot.completed, total: snapshot.total })
      : snapshot?.completed ? tx('completedNodes', { count: snapshot.completed }) : '';
    const nodeCount = node && node.value !== null && node.max !== null ? `${node.value} / ${node.max}` : '';
    const percentText = (value: number | null | undefined) => value !== null && value !== undefined ? tx('percent', { value: shownPercent(value) }) : tx('unknownProgress');
    const elapsed = `${tx('elapsed')}: ${runTime(snapshot, this.now, this.report.frozenAt) || '—'}`;
    const workflowHint = [tx('workflow'), tx(status), count, percentText(snapshot?.percent)].filter(Boolean).join(' · ');
    const nodeHint = [node?.label || tx(status === 'running' ? 'waitingNode' : 'currentNode'), nodeCount, percentText(node?.percent)].filter(Boolean).join(' · ');
    return html`<section class="run" data-state=${status} aria-label=${tx('title')} ?hidden=${status !== 'running'} title=${[workflowHint, nodeHint, elapsed].join('\n')}>
      ${rail(tx('workflow'), snapshot?.percent, `${workflowHint} · ${elapsed}`)}${rail(tx('currentNode'), node?.percent, nodeHint)}</section>`;
  }

  private dock() {
    const environment = this.context.environment, status = statusOf(this.connection, this.reloading);
    const nodes = nodeButton(this.pack), message = this.connection === 'unsupported' && !this.reloading ? tw('unsupported') : tw(status.key);
    const time = runTime(this.report.snapshot, this.now, this.report.frozenAt), runStatus = this.report.snapshot?.status ?? 'waiting';
    const timeTitle = time ? `${tx('elapsed')}: ${time} · ${tx(runStatus)}` : '';
    const pack = this.pack ?? {};
    const text = (key: string) => typeof pack[key] === 'string' && pack[key] ? String(pack[key]) : '';
    return html`<aside class="dock" aria-label=${tw('workflowTools')} data-folded=${String(this.folded)} data-lamp=${status.state === 'ready' ? 'on' : 'off'}>
      <button type="button" class="env" title=${tw('launcher')} @click=${() => this.folded ? this.fold() : this.context.navigate('comfy', 'launcher')}><span>${environment.name}</span></button>
      <span class="toolbar">
        <button type="button" class="nodes" data-node-state=${nodes.state} title=${tw(nodes.label)} aria-label=${tw(nodes.label)} @click=${() => { this.packOpen = true; }}>${tw(nodes.label)}</button>
        <span class="status" role="status" data-state=${status.state} title=${message} aria-label=${message}>${message}</span>
        ${time ? html`<span class="timer" role="timer" aria-live="off" data-state=${runStatus} title=${timeTitle} aria-label=${timeTitle}>${clock}<span>${time}</span></span>` : nothing}
        <span class="actions" role="group" aria-label=${tw('canvasTools')}>
          <button type="button" class="reload" title=${tw('reload')} aria-label=${tw('reload')} ?hidden=${!this.frame} ?disabled=${this.reloading === 'loading'} @click=${() => void this.askReload()}>${icon('rotate-ccw')}</button>
          <button type="button" class="full" title=${tw('fullscreen')} aria-label=${tw('fullscreen')} ?hidden=${!this.frame} @click=${() => stage.fullscreen()?.catch(error => this.context.toast((error as Error).message))}>${icon('square')}</button>
        </span>
        <awiw-comfy-import .payload=${this.importing} .frame=${this.readyFrame} connection=${this.connection} @import-done=${() => { this.importing = null; }}
          @import-toast=${(event: CustomEvent<{ text: string }>) => this.context.toast(event.detail.text)} @import-nodes=${() => { this.packOpen = true; }}></awiw-comfy-import>
        <awiw-comfy-lora .asset=${this.lora} .frame=${this.readyFrame} environment-id=${this.environmentId} environment-name=${environment.name} @lora-done=${() => { this.lora = null; }}></awiw-comfy-lora>
      </span>
      <nav>
        <button type="button" class="go" @click=${() => void this.newWorkflow()}>${tw('dockNew')}</button>
        <button type="button" class="image" ?disabled=${this.choosing} @click=${() => void this.fromPicture()}>${tw('dockFromImage')}</button>
        <button type="button" class="check" @click=${() => { this.open = 'check'; }}>${tw('dockCheck')}</button>
        <button type="button" class="guide" @click=${() => { this.open = 'guide'; }}>${tw('dockGuide')}</button>
      </nav>
      <details class="more-wrap"><summary class="more" title=${tw('dockMore')} aria-label=${tw('dockMore')}><span aria-hidden="true">⋯</span></summary>
        <div class="more-body">
          ${this.lastCheck()}
          <section><h3>${tw('nodes')}</h3><dl><div><dt>${tw('installedVersion')}</dt><dd>${text('installedVersion') || '—'}</dd></div><div><dt>${tw('bundledVersion')}</dt><dd>${text('bundleVersion') || '—'}</dd></div></dl>
            ${text('reason') ? html`<p>${text('reason')}</p>` : nothing}<button type="button" class="pill" @click=${() => { this.packOpen = true; }}>${tw('reviewNodes')}</button></section>
          <section><h3>${tw('environmentExecutions')}</h3>${this.runRails()}</section>
        </div></details>
      <button type="button" class="fold" aria-expanded=${String(!this.folded)} title=${tw(this.folded ? 'expandTools' : 'collapseTools')} aria-label=${tw(this.folded ? 'expandTools' : 'collapseTools')} @click=${() => this.fold()}>${icon('chevron-down')}</button>
    </aside>`;
  }

  render() {
    return html`${this.frame ? nothing : this.offScene()}
      <awiw-question class="reload-question" text=${`${tw('reloadConfirm')} ${tw('reloadConfirmNative')}`} yes-label=${tw('reload')} no-label=${tw('cancelReload')}></awiw-question>
      ${this.dock()}
      ${this.window()}
      ${this.packOpen ? nodePackWindow(this.environmentId, this.packHost, () => { this.packOpen = false; }) : nothing}`;
  }
}
customElements.define('awiw-comfy-workspace', ComfyWorkspace);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-workspace': ComfyWorkspace }
}
