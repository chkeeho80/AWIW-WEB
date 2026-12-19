// The ComfyUI shell (awiw-comfy): reads the one environment list, keeps the environment on show, and shows in its own
// children either the loading picture, the setup page (no environment, or opened from the launcher) or the leaf screen.
// The leaves load when first shown. The environment on show and the built-in installation's first opening of setup are
// kept while the page lives, like the setup page opened over the launcher (the old shell kept them in its one instance).
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { acceptEnvironmentRow, checkEnvironment, environmentList, type EnvironmentListValue } from '../../data/comfy-environments.ts';
import { managedJobOf } from '../../data/comfy-setup.ts';
import { workflowResume, type WorkflowResume } from '../../data/comfy-workflow.ts';
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import { readModelHubTarget } from '../../../shared/model-hub-address.js';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import type { LauncherContext } from '../comfy-launcher/index.ts';
import type { SetupContext } from '../comfy-setup/index.ts';
import type { ComfyContext } from './index.ts';
import { shellStyles } from './styles.ts';
import { tr } from './text.ts';
import { automaticSetupKey, jobRunning, pageOf, pickEnvironment, resumeView, type Leaf } from './view.ts';

type LeafModule = { mount(root: HTMLElement, context: never): void; unmount(): void; refreshEnvironment?(): void };
type SetupModule = typeof import('../comfy-setup/index.ts');
const loadLeaf = (leaf: Leaf): Promise<LeafModule> =>
  leaf === 'launcher' ? import('../comfy-launcher/index.ts') : leaf === 'workspace' ? import('../comfy-workspace/index.ts') : leaf === 'model-hub' ? import('../comfy-model-hub/index.ts')
    : leaf === 'custom-nodes' || leaf === 'updates' ? import('../comfy-manager/index.ts') : import('../comfy-console/index.ts');

let chosen = '', autoSetupJob = '';
const finishedJobs = new Set<string>();
const choosing = (): SetupContext['entry'] => ({ mode: 'choice' });
/** The setup page opened from the launcher, and how it was entered: kept between leaves like the environment. */
let editing = false, setupEntry = choosing();
/** The next answer of the list (an action changed it on the server). */
const reread = () => new Promise<void>(resolve => {
  const stop = environmentList.subscribe(() => { stop(); resolve(); });
  environmentList.nudge();
});
const signature = (items: readonly EnvironmentRow[]) => items.map(row => `${row.id}:${row.defaultForNewWork ? 1 : 0}`).join(',');

export class ComfyShell extends LitElement {
  static properties = { context: { attribute: false }, leaf: { attribute: false }, params: { attribute: false }, list: { state: true }, missing: { state: true }, resume: { state: true } };
  static styles = [base, controls, shellStyles];
  declare context: ComfyContext;
  declare leaf: Leaf;
  declare params: URLSearchParams;
  declare list: EnvironmentListValue;
  /** The address asked for an environment that is not registered: an error line over the setup page, until one is chosen. */
  declare missing: boolean;
  /** A new workflow left to prepare something: Launcher, Model hub and Updates show "Continue workflow creation" (old metadataResume). */
  declare resume: WorkflowResume | null;
  /** The environment the model hub's address asks for (?environmentId), applied once when the list is read. */
  private requested = '';
  private readonly leafHost = document.createElement('div');
  private readonly setupHost = document.createElement('div');
  private leafModule: LeafModule | null = null;
  private leafKey = '';
  private setupModule: SetupModule | null = null;
  private setupShown = false;
  private shown = 0;
  private listSignature: string | null = null;
  private announced = false;
  private setupMounted: SetupContext['entry'] | null = null;
  private watchedJob = '';
  private jobStatus = '';
  private stops: (() => void)[] = [];
  private stopJob: (() => void) | null = null;

  constructor() { super(); this.list = environmentList.get(); this.missing = false; this.resume = workflowResume.get(); }
  private get current() { return this.list.items.find(item => item.id === chosen) ?? null; }

  connectedCallback() {
    super.connectedCallback();
    this.context.pageClass('comfy-category-page', true);
    // The model hub and the workspace (a make screen's "prepare nodes") open on the ComfyUI their address names.
    this.requested = this.leaf === 'model-hub' || this.leaf === 'workspace' ? this.target().environmentId : '';
    this.stops = [
      environmentList.subscribe(list => { this.list = list; }),
      workflowResume.subscribe(resume => { this.resume = resume; }),
      this.context.engine.watch(id => { if (id === chosen) this.leafModule?.refreshEnvironment?.(); }),
    ];
  }
  disconnectedCallback() {
    for (const stop of this.stops) stop();
    this.stops = []; this.stopJob?.(); this.stopJob = null; this.watchedJob = '';
    this.shown++; this.leafModule?.unmount(); this.leafModule = null; this.leafKey = '';
    this.hideSetup();
    this.removeAttribute('aria-busy');
    this.context.pageClass('comfy-category-page', false);
    super.disconnectedCallback();
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (!changed.has('list') || !this.list.loaded) return;
    if (this.requested) {
      if (this.list.items.some(item => item.id === this.requested)) chosen = this.requested; else { chosen = ''; this.missing = true; }
      this.requested = '';
    }
    // A requested environment that is gone is not swapped for another: the setup page shows under the error (old shell).
    const id = this.missing ? chosen : pickEnvironment(this.list.items, chosen), items = this.list.items;
    const listed = signature(items);
    if (listed !== this.listSignature) { this.listSignature = listed; this.context.environmentsChanged(items); }
    // The side menu hears the environment on show when the list is first read here and whenever it changes.
    if (id !== chosen) this.select(id, false);
    else if (!this.announced) this.context.environmentSelected(id, this.current?.name ?? '');
    this.announced = true;
    const key = automaticSetupKey(this.list);
    if (!chosen && !editing && key && autoSetupJob !== key) { autoSetupJob = key; setupEntry = { mode: 'managed' }; }
    if (chosen) autoSetupJob = '';
    this.watchBuiltin();
  }
  protected updated() { this.place(); }

  /** Another environment on show: the setup page closes and the leaf is mounted again for it. */
  private select(id: string, place = true) {
    chosen = id; editing = false; setupEntry = choosing(); if (id) this.missing = false;
    this.context.environmentSelected(id, this.current?.name ?? '');
    if (place) this.place();
  }
  /** A running built-in installation is followed through its one shared reader; when it ends the list is read again. */
  private watchBuiltin() {
    const builtin = this.list.builtin, jobId = builtin?.jobId ?? '';
    if (!jobId || !jobRunning(builtin?.status) || finishedJobs.has(jobId) || this.watchedJob === jobId) return;
    this.stopJob?.(); this.watchedJob = jobId;
    this.stopJob = managedJobOf(jobId).subscribe(({ job }) => {
      if (!job) return;
      this.jobStatus = job.status; this.leafModule?.refreshEnvironment?.();
      if (!jobRunning(job.status)) { finishedJobs.add(jobId); this.stopJob?.(); this.stopJob = null; this.watchedJob = ''; environmentList.nudge(); }
    });
  }

  /** The model hub's arrival address (?environmentId&bundle&components&returnTo). */
  private target() { return readModelHubTarget(`?${this.params}`); }
  private returnTo() {
    const back = this.leaf !== 'console' && this.leaf !== 'custom-nodes' && this.leaf !== 'updates' ? this.target().returnTo : '';
    return back ? { href: `#${back}`, label: tr('returnToWork') } : null;
  }
  private openSetup(entry: SetupContext['entry']) { editing = true; setupEntry = entry; this.place(); }
  private launcherContext(): LauncherContext {
    const { context } = this;
    return {
      environment: () => this.current, environments: () => this.list.items,
      engine: () => context.engine.ofEnvironment(this.current), engineHeard: id => context.engine.state(id),
      builtinStatus: () => this.jobStatus || this.list.builtin?.status || null,
      select: id => this.select(id),
      addEnvironment: () => this.openSetup({ mode: 'choice' }),
      newInstallation: () => this.openSetup({ mode: 'managed' }),
      showBuiltin: () => this.openSetup({ mode: 'managed', builtinOf: chosen }),
      environmentsChanged: reread,
      environmentRemoved: async () => {
        const gone = chosen; chosen = ''; await reread();
        void import('../comfy-workspace/index.ts').then(module => module.forget(gone)).catch(() => {});
      },
      runtimeChanged: state => {
        context.engine.reportRuntime(chosen, state);
        if (['running', 'stopped', 'failed'].includes(state) && chosen) void checkEnvironment(chosen).then(row => this.connectionChecked(row)).catch(() => {});
      },
      connectionChecked: row => this.connectionChecked(row),
      toast: context.toast, navigate: context.navigate, chooseFolder: context.chooseFolder,
      editRegistration: () => { const environment = this.current; if (environment) this.openSetup({ mode: 'existing', environment }); },
      returnTo: this.returnTo(),
    };
  }
  private connectionChecked(row: EnvironmentRow) {
    acceptEnvironmentRow(row);
    this.context.engine.report(row.id, this.context.engine.ofRow(row));
    this.leafModule?.refreshEnvironment?.();
  }
  private setupContext(): SetupContext {
    return {
      entry: setupEntry, fromLauncher: editing && Boolean(this.current), toast: this.context.toast,
      returnTo: this.returnTo(), chooseFolder: this.context.chooseFolder,
      back: () => { editing = false; setupEntry = choosing(); this.place(); },
      open: async id => { this.select(id, false); await reread(); },
    };
  }
  private leafContext() {
    if (this.leaf === 'launcher') return this.launcherContext();
    if (this.leaf === 'model-hub') {
      return { environment: () => this.current, environments: () => this.list.items, select: (id: string) => this.select(id),
        target: this.target(), chooseFolder: this.context.chooseFolder, toast: this.context.toast };
    }
    if (this.leaf === 'workspace') {
      const { context } = this;
      return { environment: () => this.current, toast: context.toast, navigate: context.navigate, chooseAsset: context.chooseAsset, chooseLora: context.chooseLora,
        connectionChecked: (row: EnvironmentRow) => this.connectionChecked(row), placeCanvas: context.placeCanvas, pageClass: context.pageClass,
        nodeTools: this.params.get('setup') === 'nodes' };
    }
    if (this.leaf === 'custom-nodes') {
      return { leaf: this.leaf, environment: () => this.current, environments: () => this.list.items, select: (id: string) => this.select(id), chooseFolder: this.context.chooseFolder, toast: this.context.toast, navigate: this.context.navigate };
    }
    if (this.leaf === 'updates') {
      return { leaf: this.leaf, environment: () => this.current, environments: () => this.list.items, select: (id: string) => this.select(id),
        toast: this.context.toast, navigate: this.context.navigate };
    }
    return { environment: () => this.current, toast: this.context.toast };
  }

  /** Puts the right page into this element's children (the leaf stays, hidden, under a setup page opened over it). */
  private place() {
    const page = pageOf(this.list, chosen, editing);
    this.toggleAttribute('aria-busy', page === 'loading');
    if (page === 'loading') {
      if (!this.leafHost.isConnected || !this.leafHost.firstChild) { this.leafHost.replaceChildren(this.context.loading(tr('loading'))); this.replaceChildren(this.leafHost); }
      return;
    }
    const over = page === 'setup' && Boolean(this.current);
    if (page !== 'leaf' && !over) this.dropLeaf();
    if (page === 'setup') this.showSetup(); else this.hideSetup();
    this.leafHost.hidden = page !== 'leaf';
    if (page === 'leaf' && this.leafKey !== `${this.leaf}/${chosen}`) this.mountLeaf();
    const children = [...(page === 'leaf' || over ? [this.leafHost] : []), ...(this.setupShown ? [this.setupHost] : [])];
    if (children.some((node, index) => this.children[index] !== node) || this.children.length !== children.length) this.replaceChildren(...children);
  }
  private mountLeaf() {
    const own = ++this.shown, key = `${this.leaf}/${chosen}`;
    this.leafModule?.unmount(); this.leafModule = null; this.leafKey = key;
    this.leafHost.replaceChildren();
    loadLeaf(this.leaf).then(module => {
      if (own !== this.shown || !this.isConnected) return;
      this.leafModule = module;
      module.mount(this.leafHost, this.leafContext() as never);
    }).catch(error => { if (own === this.shown) this.context.toast((error as Error).message, { kind: 'error' }); });
  }
  private dropLeaf() { this.shown++; this.leafModule?.unmount(); this.leafModule = null; this.leafKey = ''; this.leafHost.replaceChildren(); }
  private showSetup() {
    if (this.setupShown && this.setupMounted === setupEntry) return;
    this.setupShown = true; this.setupMounted = setupEntry;
    const own = this.shown;
    const mount = (module: SetupModule) => { this.setupModule = module; module.mount(this.setupHost, this.setupContext()); };
    if (this.setupModule) mount(this.setupModule);
    else import('../comfy-setup/index.ts').then(module => { if (own === this.shown && this.setupShown && this.isConnected) mount(module); })
      .catch(error => this.context.toast((error as Error).message, { kind: 'error' }));
  }
  private hideSetup() { if (this.setupShown) { this.setupModule?.unmount(); this.setupShown = false; this.setupMounted = null; } }

  /** "Continue workflow creation" over Launcher, Model hub and Updates, for the environment on show. */
  private resumeStrip() {
    if (!['launcher', 'model-hub', 'updates'].includes(this.leaf) || !this.current || pageOf(this.list, chosen, editing) !== 'leaf') return nothing;
    const view = resumeView(this.resume, this.current.id, this.current.connection === 'connected');
    if (!view) return nothing;
    return html`<section class="resume" aria-label=${tr('resumeWorkflow')}><div><strong>${view.title || tr('resumeWorkflow')}</strong><p>${tr(view.help)}</p></div>
      <div class="resume-actions"><button type="button" class="primary" ?disabled=${!view.ready} @click=${() => this.context.navigate('comfy', 'workspace')}>${tr(view.action)}</button>
        <button type="button" class="word" @click=${() => workflowResume.set(null)}>${tr('dismissWorkflow')}</button></div></section>`;
  }

  render() {
    const back = this.missing ? this.returnTo() : null;
    return html`${this.missing ? html`<p class="error" role="alert">${tr('targetEnvironmentUnavailable')}${back ? html`<a href=${back.href}>${back.label}</a>` : nothing}</p>` : nothing}
      ${this.list.loaded && this.list.error && !this.list.items.length ? html`<p class="error" role="alert">${this.list.error.message}</p>` : nothing}${this.resumeStrip()}<slot></slot>`;
  }
}
customElements.define('awiw-comfy', ComfyShell);
