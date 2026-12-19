// ComfyUI › Custom nodes (awiw-comfy-nodes): every installed node package as a wall of names. The line before a name
// switches it on or off; a name opens the node in place (its facts, source changes, actions, history). On the right one
// field finds what is installed and brings in what is not (Comfy Registry, a Git address, a folder on this PC), with
// the removed packages that can still be restored and the last operation. Every change goes through the review window
// and runs as a server job. Rebuilt from src/comfy-manager.js and -layout.js (custom-nodes parts, 2026-12-20).
import { LitElement, html, nothing } from 'lit';
import { live as liveValue } from 'lit/directives/live.js';
import { managementJobsOf, managementOf, apply, cancelJob, nodeChanges, purgeNode, registryPackage, registryVersion, review, searchRegistry } from '../../data/comfy-management.ts';
import { nodePackOf } from '../../data/comfy-node-pack.ts';
import type { ManagementJob, ManagementNode, ManagementOperation, ManagementPlan, ManagementReply, RegistryNode, RegistryPackage, RegistryVersionDetail, SourceReceipt } from '../../data/comfy-types.ts';
import { failureOf, isAbort, type Reading } from '../../data/live.ts';
import { base } from '../../parts/base.ts';
import { jobBoard, jobLargeStyles, jobStyles } from './jobs.ts';
import { managerStyles, nodesStyles } from './styles.ts';
import { tr } from './text.ts';
import './env-picker.ts';
import './review.ts';
import './source.ts';
import { nodePackWindow } from '../comfy-workspace/windows/node-pack.ts';
import type { NodesContext } from './index.ts';
import {
  active, canReview, classifyComfyJobWorkspace, draftSource, FILTERS, filterCounts, type Filter, findKind, includedName, includedOf, isAwiwPack, jobsFinished,
  lensRow, nodeFlags, nodeHistory, nodeInstallPreview, operationNotice, operationOf, receiptValid, recoverableRemovals, registryPublisher, registryRepository,
  registryResults, repository, safeLink, seed, sourceHelp, sourceOf, sourceWord, usableVersion, versionParts, visibleJobs, wallNodes,
} from './view.ts';

type Draft = { source: string; name: string; advanced: boolean };
type Registry = { state: 'idle' | 'searching' | 'failed' | 'complete'; query: string; results: RegistryNode[] };
type Source = { nodeId: string; loading: boolean; receipt: SourceReceipt | null; error: string };
const fresh = (): Record<'git' | 'local', Draft> => ({ git: { source: '', name: '', advanced: false }, local: { source: '', name: '', advanced: false } });

export class ComfyNodes extends LitElement {
  static properties = {
    context: { attribute: false }, management: { state: true }, jobs: { state: true }, operation: { state: true }, busy: { state: true }, failure: { state: true },
    filter: { state: true }, search: { state: true }, kind: { state: true }, drafts: { state: true }, opened: { state: true }, registry: { state: true },
    pkg: { state: true }, version: { state: true }, script: { state: true }, plan: { state: true }, source: { state: true }, purgeAsk: { state: true },
    picking: { state: true }, view: { state: true }, now: { state: true }, pack: { state: true }, packOpen: { state: true },
  };
  declare context: NodesContext;
  declare management: Reading<ManagementReply>;
  declare jobs: ManagementJob[];
  /** What the server last said about applying (a review, a jobs read or the snapshot). */
  declare operation: ManagementOperation | null;
  declare busy: string;
  declare failure: string;
  declare filter: Filter;
  declare search: string;
  /** Where a new node comes from once a source is typed or chosen ('' while a name is typed: Registry). */
  declare kind: '' | 'git' | 'local';
  declare drafts: Record<'git' | 'local', Draft>;
  declare opened: string;
  declare registry: Registry;
  declare pkg: RegistryPackage | null;
  declare version: RegistryVersionDetail | null;
  declare script: boolean;
  declare plan: ManagementPlan | null;
  declare source: Source | null;
  declare purgeAsk: string;
  declare picking: boolean;
  declare view: { selected: string; followed: Set<string>; dismissed: Set<string>; historyClosed: boolean };
  declare now: number;
  declare pack: Record<string, unknown> | null;
  declare packOpen: boolean;

  static styles = [base, managerStyles, nodesStyles, jobStyles, jobLargeStyles];

  private leave = new AbortController();
  private stops: (() => void)[] = [];
  private lensY: number | null = null;
  private entered = false;
  private clock = 0;

  constructor() {
    super();
    this.management = { data: null, error: null }; this.jobs = []; this.operation = null; this.busy = ''; this.failure = '';
    this.filter = 'all'; this.search = ''; this.kind = ''; this.drafts = fresh(); this.opened = ''; this.registry = { state: 'idle', query: '', results: [] };
    this.pkg = null; this.version = null; this.script = false; this.plan = null; this.source = null; this.purgeAsk = ''; this.picking = false;
    this.view = { selected: '', followed: new Set(), dismissed: new Set(), historyClosed: false }; this.now = Date.now(); this.pack = null; this.packOpen = false;
  }

  private get environmentId() { return this.context.environment()?.id ?? ''; }

  connectedCallback() {
    super.connectedCallback();
    if (this.leave.signal.aborted) this.leave = new AbortController();
    const id = this.environmentId;
    this.stops = [
      managementOf(id).subscribe(value => {
        this.management = value;
        if (value.data) { this.operation = value.data.operation ?? this.operation; if (value.data.jobs) this.jobs = value.data.jobs; }
      }),
      managementJobsOf(id).subscribe(({ data }) => {
        if (!data) return;
        const next = data.jobs ?? [];
        // A job that ended since the last list: the installation is read again once nothing is running.
        if (jobsFinished(this.jobs, next) && !next.some(active)) managementOf(id).nudge();
        this.jobs = next; if (data.operation) this.operation = data.operation;
      }),
      nodePackOf(id).subscribe(({ data }) => { this.pack = data; }),
    ];
    document.addEventListener('keydown', this.onKey);
    this.clock = window.setInterval(() => { if (this.jobs.some(active)) this.now = Date.now(); }, 1000);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = []; this.leave.abort(); clearInterval(this.clock);
    document.removeEventListener('keydown', this.onKey);
  }

  /** Escape closes the opened node wherever the focus is, unless a window is open. */
  private onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && this.opened && !this.plan && !this.source) { this.opened = ''; }
  };

  private get op() { return operationOf(this.operation, this.plan?.operation, this.management.data?.operation); }

  /** Runs one change or read with the busy line; a late failure after leaving says nothing. */
  private async run(action: string, work: (signal: AbortSignal) => Promise<void>) {
    if (this.busy) return;
    const signal = this.leave.signal;
    this.busy = action; this.failure = '';
    try { await work(signal); } catch (error) {
      if (!signal.aborted && !isAbort(error)) this.failure = failureOf(error).message || tr('error');
    } finally { if (!signal.aborted) this.busy = ''; }
  }

  private async reviewPlan(body: Record<string, unknown>) {
    if (!canReview(this.op)) return;
    await this.run('preparingReview', async signal => {
      const plan = await review(this.environmentId, { ...body, runInstallScript: this.script });
      if (signal.aborted) return;
      this.plan = plan; if (plan.operation) this.operation = plan.operation;
    });
  }

  private async applyPlan(planId: string, stopRuntime: boolean) {
    const plan = this.plan, destination = classifyComfyJobWorkspace(plan);
    await this.run('applying', async signal => {
      const job = await apply(this.environmentId, planId, stopRuntime);
      if (signal.aborted) return;
      if (job?.id) {
        this.view = { ...this.view, followed: new Set([...this.view.followed, job.id]), historyClosed: false };
        this.jobs = [...this.jobs.filter(item => item.id !== job.id), job];
        if (active(job)) this.operation = { ...this.op, canReview: false, canApply: false, blocker: { kind: 'management' } };
      }
      this.plan = null;
      this.context.toast(tr('running'));
      if (destination === 'updates') this.context.navigate('comfy', 'updates'); else managementOf(this.environmentId).nudge();
    });
  }

  /** Reads the jobs and what blocks applying again now (the answer arrives through the subscription). */
  private refreshReadiness() { managementJobsOf(this.environmentId).nudge(); }

  private async searchFor(query: string) {
    this.registry = { state: 'searching', query, results: [] }; this.pkg = null; this.version = null; this.script = false;
    await this.run('waiting', async signal => {
      try {
        const results = registryResults(await searchRegistry(this.environmentId, query, signal));
        if (!signal.aborted && this.registry.query === query) this.registry = { state: 'complete', query, results };
      } catch (error) { if (!signal.aborted && this.registry.query === query) this.registry = { ...this.registry, state: 'failed' }; throw error; }
    });
  }

  private async openPackage(id: string) {
    this.pkg = null; this.version = null; this.script = false;
    await this.run('waiting', async signal => {
      const pkg = await registryPackage(this.environmentId, id, signal);
      if (signal.aborted) return;
      this.pkg = pkg;
      const chosen = pkg.versions.find(usableVersion) ?? pkg.versions[0];
      if (chosen) this.version = await registryVersion(this.environmentId, id, chosen.version, signal);
    });
  }

  private async pickVersion(version: string) {
    const id = this.pkg?.node.id;
    if (!id) return;
    await this.run('waiting', async signal => { const detail = await registryVersion(this.environmentId, id, version, signal); if (!signal.aborted && this.pkg?.node.id === id) this.version = detail; });
  }

  private async openSource(nodeId: string) {
    if (this.plan || this.busy) return;
    if (!this.nodes.some(node => node.id === nodeId)) { this.context.toast(tr('sourceMissingNode')); return; }
    const signal = this.leave.signal;
    this.source = { nodeId, loading: true, receipt: null, error: '' };
    try {
      const receipt = await nodeChanges(this.environmentId, nodeId, signal);
      if (signal.aborted || this.source?.nodeId !== nodeId) return;
      if (!receiptValid(receipt, nodeId)) throw new Error(tr('sourceInvalidReceipt'));
      this.source = { nodeId, loading: false, receipt, error: '' };
    } catch (error) {
      if (signal.aborted || isAbort(error) || this.source?.nodeId !== nodeId) return;
      this.source = { nodeId, loading: false, receipt: null, error: (error as Error).message || tr('sourceReadError') };
    }
  }

  private async browse() {
    if (this.busy || this.picking) return;
    this.picking = true;
    try {
      const path = await this.context.chooseFolder({ initialPath: this.drafts.local.source || this.management.data?.root || '', title: tr('chooseNodeSource'), signal: this.leave.signal });
      if (this.leave.signal.aborted || !path) return;
      this.kind = 'local'; this.drafts = { ...this.drafts, local: { ...this.drafts.local, source: path } }; this.search = path;
    } finally { if (!this.leave.signal.aborted) this.picking = false; }
  }

  private async purge(jobId: string) {
    await this.run('purging', async signal => { await purgeNode(this.environmentId, jobId); if (signal.aborted) return; this.purgeAsk = ''; this.context.toast(tr('purgeDone'), { kind: 'success' }); });
  }

  private typed(text: string) {
    this.search = text;
    const kind = findKind(text.trim());
    if (kind === 'git' || kind === 'local') { this.kind = kind; this.drafts = { ...this.drafts, [kind]: { ...this.drafts[kind], source: draftSource(kind, text.trim()) } }; } else this.kind = '';
    this.renderRoot.querySelector('.rows')?.scrollTo({ top: 0 });
  }

  private submitInstall(event: Event) {
    event.preventDefault();
    if (this.busy || this.picking || !this.kind) return;
    const kind = this.kind, draft = this.drafts[kind], source = draft.source.trim();
    const preview = nodeInstallPreview({ ...this.management.data, kind, source, name: draft.name, nodes: this.nodes });
    if (!preview.valid || preview.collision) { this.failure = tr(preview.collision ? 'installFolderExists' : 'invalidInstallSource'); return; }
    void this.reviewPlan({ kind: kind === 'git' ? 'node-git-install' : 'node-local-install', [kind === 'git' ? 'repository' : 'source']: source, ...(draft.name.trim() ? { name: draft.name.trim() } : {}) });
  }

  private get nodes() { return this.management.data?.nodes ?? []; }

  /* ---------- the lens over many names ---------- */
  private lens() {
    const list = this.renderRoot.querySelector<HTMLElement>('.rows'), strip = this.renderRoot.querySelector<HTMLElement>('.strip');
    if (!this.hasAttribute('data-many') || !list || !strip) return;
    const box = list.getBoundingClientRect(), focus = this.lensY ?? box.top + box.height * .4, zoom = (list as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    const top = strip.getBoundingClientRect().top;
    strip.querySelectorAll<HTMLElement>('.row').forEach((row, index) => {
      const value = lensRow(top, focus, index, zoom);
      row.style.transform = value.transform; row.style.opacity = value.opacity; row.style.zIndex = value.z;
    });
  }

  protected updated() { this.lens(); }

  /* ---------- drawing ---------- */
  private flags(node: ManagementNode) {
    return nodeFlags(node).map(flag => html`<span class=${flag.warning ? 'flag' : ''} title=${tr(flag.help)}>${tr(flag.label)}</span>`);
  }

  private versionText(version: string | null | undefined, revision: string | null | undefined) {
    const parts = versionParts(version, revision), words = parts.version || tr('versionNotDeclared');
    return html`<span title=${words + (parts.hash ? ` · ${tr('revision')}: ${parts.hash}` : '')}>${parts.version ? words : nothing}${parts.short ? html` <span>(${parts.short})</span>` : nothing}</span>`;
  }

  private origin(node: ManagementNode) {
    const word = sourceWord(node);
    return html`<span class="origin">${word.key ? tr(word.key) : word.text}</span>`;
  }

  private toggle(node: ManagementNode, look: 'pw' | 'sw') {
    const caps = node.capabilities ?? {}, action = node.disabled ? 'enable' : 'disable';
    return html`<button type="button" role="switch" class="bare ${look}" aria-checked=${String(!node.disabled)} aria-label=${`${tr(action)} ${node.name}`} title=${tr(action)}
      ?disabled=${Boolean(this.busy) || !canReview(this.op) || !caps[node.disabled ? 'canEnable' : 'canDisable']}
      @click=${() => this.reviewPlan({ kind: `node-${action}`, name: node.id })}></button>`;
  }

  private row(node: ManagementNode, index: number) {
    const files = nodeFlags(node).some(flag => flag.warning && flag.label !== 'nodeNameConflict');
    const count = includedOf(node);
    return html`<div class="row" data-source=${sourceOf(node)} ?data-off=${node.disabled} ?data-review=${files}
        style=${`--i:${Math.min(index, 16)};--k:${index};--pd:${(2.2 + seed(index, 3) * 1.8).toFixed(2)}s;--dl:-${(seed(index, 2) * 4).toFixed(2)}s`}>
      ${this.toggle(node, 'pw')}
      <button type="button" class="name" title=${repository(node)} @click=${() => { this.opened = node.id; }}><strong>${node.name}</strong></button>
      <span class="meta"><span class="version">${this.versionText(node.version, node.head)}</span>${this.origin(node)}
        ${count ? html`<span>${tr('included')} ${count.length}</span>` : nothing}
        ${isAwiwPack(node) ? html`<span class="awiw">${tr('awiwNodes')}</span>` : nothing}
        ${this.flags(node)}${node.disabled ? html`<span>${tr('disabled')}</span>` : nothing}</span>
    </div>`;
  }

  private packCard() {
    const value = this.pack, state = String(value?.state ?? 'unknown'), known = Boolean(value) && state !== 'unknown';
    const installed = String(value?.installedVersion ?? ''), bundled = String(value?.bundleVersion ?? '');
    const ready = known && value?.runtime === 'running' && value?.loaded === true;
    const label = value?.checking ? 'waiting' : state === 'update-available' ? 'available' : ready ? 'packLoaded' : state === 'missing' ? 'packMissing' : known ? 'packPresent' : 'notChecked';
    const versions = [installed, bundled && bundled !== installed ? `→ ${bundled}` : ''].filter(Boolean).join(' '), reason = String(value?.reason ?? '');
    return html`<strong>${tr('awiwNodes')}${versions ? html` <small>${versions}</small>` : nothing}</strong>${reason ? html`<p title=${reason}>${reason}</p>` : nothing}
      <span class="pill" data-status=${ready ? 'complete' : ''} title=${tr('awiwPackHelp')}>${tr(label)}</span>
      <button type="button" class="bare act" @click=${() => { this.packOpen = true; }}>${tr('packInspect')}</button>`;
  }

  private readinessLine() {
    const notice = operationNotice(this.op, null, 'custom-nodes');
    if (!notice) return nothing;
    const words = notice.messageKey ? tr(notice.messageKey) : notice.message;
    return html`<span>${words}</span>${notice.go ? html`<button type="button" class="bare go" @click=${() => this.context.navigate('comfy', notice.go)}>${tr(notice.go === 'launcher' ? 'goLauncher' : 'goConsole')}</button>` : nothing}`;
  }

  private detail(node: ManagementNode) {
    const caps = node.capabilities ?? {}, help = sourceHelp(node), included = includedOf(node), history = nodeHistory(this.jobs, node), link = safeLink(node.remote);
    const changes = help.files;
    return html`<div class="one" data-source=${sourceOf(node)} ?data-off=${node.disabled}
        @click=${(event: Event) => { if (event.target === event.currentTarget) this.opened = ''; }}>
      <button type="button" class="bare back" @click=${() => { this.opened = ''; }}>← ${tr('nxAll')}</button>
      <h3 class="title">${node.name}</h3>
      <div class="switch-line">${this.toggle(node, 'sw')}<b>${tr(node.disabled ? 'nxOff' : 'nxOn')}</b><small>${tr(node.disabled ? 'nodeDisabledHelp' : 'nodeEnabledHelp')}</small></div>
      <div class="body"><div>
        <dl class="facts">
          ${node.remote ? html`<dt>${tr('repository')}</dt><dd>${link ? html`<a href=${link} target="_blank" rel="noopener noreferrer">${repository(node)}</a>` : repository(node)}</dd>` : nothing}
          ${node.version || node.head || node.branch ? html`<dt>${tr('revision')}</dt><dd>${this.versionText(node.version, node.head)}${node.branch ? ` · ${node.branch}` : ''}</dd>` : nothing}
          <dt>${tr('source')}</dt><dd>${this.origin(node)}</dd>
          <dt>${tr('location')}</dt><dd><code>${node.path}</code></dd>
          ${node.dependencies?.length ? html`<dt>${tr('dependencies')}</dt><dd>${node.dependencies.join(', ')}</dd>` : nothing}
        </dl>
        ${node.conflict ? html`<p class="notice">${tr('conflict')}</p>` : nothing}
        ${node.linked ? html`<p class="notice">${tr('linked')}</p>` : nothing}
        ${help.show ? html`<section class="source-help ${help.warning ? 'warning' : ''}">${help.help ? html`<p>${tr(help.help)}</p>` : nothing}
          ${changes.tracked.length || changes.untracked.length ? html`<details class="more"><summary>${tr(changes.tracked.length ? 'localFiles' : 'preservedLocalFiles', { count: changes.tracked.length + changes.untracked.length })}</summary>
            ${changes.tracked.length ? html`<p>${tr('trackedFiles')}</p><p>${changes.tracked.join('\n')}</p>` : nothing}
            ${changes.untracked.length ? html`<p>${tr('untrackedFiles')} · ${tr('untrackedPreservationHelp')}</p><p>${changes.untracked.join('\n')}</p>` : nothing}
            ${node.changesTruncated ? html`<p>${tr('filesTruncated')}</p>` : nothing}</details>` : nothing}
          <div class="change-actions"><button type="button" class="bare go" @click=${() => this.openSource(node.id)}>${tr('reviewSourceChanges')}</button>${help.detached ? html`<span>${tr('sourceDetachedShort')}</span>` : nothing}</div></section>` : nothing}
        ${included ? html`<section class="included"><h4>${tr('included')} <small>${included.length}</small></h4><div>${included.map(item => html`<span>${includedName(item)}</span>`)}</div></section>`
          : node.registryId ? html`<section class="included"><button type="button" class="bare link" @click=${() => { this.opened = ''; void this.openPackage(node.registryId!); }}>${tr('published')}</button></section>` : nothing}
      </div><div class="does">
        <h4 class="label">${tr('nxCanDo')}</h4>
        <div class="actions">
          ${caps.canUpdate ? html`<button type="button" class="bare" ?disabled=${Boolean(this.busy)} @click=${() => this.reviewPlan({ kind: 'git-update', name: node.id })}>${tr('update')}</button>` : nothing}
          ${node.dependencies?.includes('requirements.txt') ? html`<button type="button" class="bare" ?disabled=${Boolean(this.busy) || Boolean(node.linked)} @click=${() => this.reviewPlan({ kind: 'node-dependencies', name: node.id })}>${tr('dependencyInstall')}</button>` : nothing}
          <button type="button" class="bare" ?disabled=${Boolean(this.busy) || !caps.canRemove} @click=${() => this.reviewPlan({ kind: 'node-remove', name: node.id })}>${tr('remove')}</button>
        </div>
        <div class="run">${this.readinessLine()}</div>
        ${isAwiwPack(node) ? html`<div class="own">${this.packCard()}</div>` : nothing}
        ${history.length ? html`<section class="node-history"><h4 class="label">${tr('history')}</h4>${history.map(job => html`<div><span>${job.name}</span><span class="pill" data-status=${job.status}>${tr(job.status)}</span></div>`)}
          <a class="go" title=${tr('outputInActivity')} href="#activity/all?domain=comfy&scope=comfy-nodes">${tr('activityHistory')}</a></section>` : nothing}
      </div></div>
    </div>`;
  }

  private registryView() {
    const pkg = this.pkg;
    if (pkg) {
      const node = pkg.node, version = this.version?.version, acceptable = usableVersion(version), link = safeLink(node.repository);
      return html`<section class="package" aria-label=${tr('detail')}>
        <div class="package-head"><h3>${node.name || node.id}</h3><button type="button" class="bare" @click=${() => { this.pkg = null; this.version = null; }}>${tr('close')}</button></div>
        <p class="intro">${node.description || ''}</p>
        <dl class="package-facts"><dt>${tr('registryPublisher')}</dt><dd>${registryPublisher(node) || '—'}</dd><dt>${tr('registryId')}</dt><dd>${node.id}</dd>
          <dt>${tr('repository')}</dt><dd>${link ? html`<a href=${link} target="_blank" rel="noopener noreferrer">${registryRepository(node)}</a>` : node.repository || '—'}</dd></dl>
        <div class="versions"><span>${tr('exactVersion')}</span><div>${pkg.versions.map(item => html`<button type="button" class="bare" aria-pressed=${String(version?.version === item.version)} ?disabled=${Boolean(this.busy)}
          @click=${() => this.pickVersion(item.version)}>${item.version}${usableVersion(item) ? nothing : html`<small> · ${tr('unavailable')}</small>`}</button>`)}</div></div>
        ${version ? html`<div class="version-info">${version.changelog ? html`<p>${version.changelog}</p>` : nothing}
          <p>${tr('dependencies')}: ${(version.dependencies || []).join(', ') || '—'}</p>${acceptable ? nothing : html`<p class="notice">${tr('inactive')}</p>`}
          <details><summary>${tr('included')} (${this.version?.includedNodes?.length || 0})</summary>${this.version?.includedNodesUnavailable ? html`<p>${tr('detailsUnavailable')}</p>`
            : html`<ul>${(this.version?.includedNodes || []).map(item => html`<li>${includedName(item)}</li>`)}</ul>`}</details>
          <label class="check"><input type="checkbox" .checked=${liveValue(this.script)} @change=${(event: Event) => { this.script = (event.target as HTMLInputElement).checked; }}>${tr('script')}</label>
          <p>${tr('scriptHelp')}</p></div>
          <div class="package-actions"><span>${tr('exactVersion')}: <strong>${version.version}</strong></span>
            <button type="button" class="bare lime" ?disabled=${!acceptable || Boolean(this.busy)} @click=${() => this.reviewPlan({ kind: 'node-registry-install', nodeId: node.id, version: version.version })}>${tr('reviewInstall')}</button></div>` : nothing}
      </section>`;
    }
    const registry = this.registry;
    if (registry.state === 'idle') return nothing;
    const label = registry.state === 'searching' ? 'registrySearching' : registry.state === 'failed' ? 'registrySearchFailed' : registry.results.length ? 'registryResultCount' : 'registryNoResults';
    return html`<p class="state" role="status">${tr(label, { query: registry.query, count: registry.results.length })}</p>
      <div class="packages" aria-label=${tr('registryResults')}>${registry.results.map(item => html`<button type="button" class="bare" ?disabled=${Boolean(this.busy)} @click=${() => this.openPackage(item.id)}>
        <strong>${item.name || item.id}</strong><small>${[registryPublisher(item), item.id].filter(Boolean).join(' · ')}</small>
        ${item.repository ? html`<small>${registryRepository(item)}</small>` : nothing}<small>${item.description || ''}</small></button>`)}</div>`;
  }

  private installForm() {
    const kind = this.kind as 'git' | 'local', draft = this.drafts[kind], git = kind === 'git';
    const preview = nodeInstallPreview({ ...this.management.data, kind, source: draft.source, name: draft.name, nodes: this.nodes });
    const set = (patch: Partial<Draft>) => { this.drafts = { ...this.drafts, [kind]: { ...draft, ...patch } }; };
    const typedIn = Boolean(this.search.trim());
    return html`<form @submit=${(event: Event) => this.submitInstall(event)}>
      ${typedIn ? nothing : html`<div class="input-row"><label class="field"><span>${tr(git ? 'repositoryUrl' : 'sourceFolder')}</span>
        <input .value=${liveValue(draft.source)} autocomplete="off" spellcheck="false" @input=${(event: Event) => set({ source: (event.target as HTMLInputElement).value })}></label>
        ${git ? nothing : html`<button type="button" class="bare soft" ?disabled=${this.picking} @click=${() => this.browse()}>${tr('browseSource')}</button>`}</div>`}
      <details class="more" ?open=${draft.advanced} @toggle=${(event: Event) => set({ advanced: (event.target as HTMLDetailsElement).open })}><summary>${tr('customizeFolderName')}</summary>
        <label class="field"><span>${tr('optionalFolderName')}</span><input .value=${liveValue(draft.name)} placeholder=${preview.inferred} maxlength="180" autocomplete="off" spellcheck="false"
          @input=${(event: Event) => set({ name: (event.target as HTMLInputElement).value })}></label><p>${tr('automaticFolderNameHelp')}</p></details>
      <div class="destination" aria-live="polite"><span>${tr('detectedNodesFolder')}</span><code>${preview.base || '—'}</code><span>${tr('installDestination')}</span>
        <strong>${preview.path || tr(git ? 'enterRepositoryFirst' : 'chooseSourceFirst')}</strong><p>${tr('installDestinationHelp')}</p>
        ${preview.collision ? html`<p class="path-error" role="alert">${tr('installFolderExists')}</p>` : draft.name.trim() && !preview.path ? html`<p class="path-error" role="alert">${tr('invalidFolderName')}</p>` : nothing}</div>
      <button class="bare lime" ?disabled=${Boolean(this.busy) || this.picking || !preview.valid || preview.collision}>${tr('reviewInstall')}</button>
    </form>`;
  }

  private bring() {
    const value = this.search.trim(), typed = findKind(value), kind = typed === 'name' ? '' : typed || this.kind;
    const find = html`<form @submit=${(event: Event) => { event.preventDefault(); if (typed === 'name' && !this.busy) void this.searchFor(value); }}>
      <input type="search" class="find" placeholder=${tr('nxPlaceholder')} aria-label=${tr('nxFind')} .value=${liveValue(this.search)} autocomplete="off" spellcheck="false"
        @input=${(event: Event) => this.typed((event.target as HTMLInputElement).value)}>
      ${typed === 'name' ? html`<button class="bare lime wide" ?disabled=${Boolean(this.busy)}>${tr('nxFindRegistry', { query: value })}</button>` : nothing}</form>`;
    if (kind === 'git' || kind === 'local') {
      return html`${find}<p class="kind">${tr(kind === 'git' ? 'nxKindGit' : 'nxKindLocal')}${kind === 'local' && typed ? html` <span class="browse"><button type="button" class="bare link go" ?disabled=${Boolean(this.busy) || this.picking} @click=${() => this.browse()}>${tr('browseSource')}</button></span>` : nothing}</p>${this.installForm()}`;
    }
    return html`${find}${typed ? nothing : html`<p class="hint">${tr('nxHint')}</p><div class="browse"><button type="button" class="bare link go" ?disabled=${this.picking} @click=${() => this.browse()}>${tr('browseSource')}</button></div>`}${this.registryView()}`;
  }

  private away(jobs: readonly ManagementJob[]) {
    const removed = recoverableRemovals(jobs), locked = !canReview(this.op);
    if (!removed.length) return nothing;
    return html`<section class="away"><h4 class="label">${tr('recoverablePackages', { count: removed.length })}</h4>${removed.map(job => html`<div class="away-row"><span title=${job.name}>${job.name}</span>
      ${this.purgeAsk === job.id ? html`<em>${tr('purgeWarn')}</em><button type="button" class="bare purge" ?disabled=${locked || Boolean(this.busy)} @click=${() => this.purge(job.id)}>${tr('purgeYes')}</button>
        <button type="button" class="bare ask" @click=${() => { this.purgeAsk = ''; }}>${tr('cancel')}</button>`
      : html`<button type="button" class="bare" ?disabled=${locked || Boolean(this.busy)} @click=${() => this.reviewPlan({ kind: 'node-restore', jobId: job.id })}>${tr('restore')}</button>
        <button type="button" class="bare ask" ?disabled=${locked} @click=${() => { this.purgeAsk = job.id; }}>${tr('purgeNode')}</button>`}</div>`)}</section>`;
  }

  private windows() {
    const source = this.source, node = source ? this.nodes.find(item => item.id === source.nodeId) : undefined;
    return html`${this.plan ? html`<awiw-comfy-review .plan=${this.plan} .operation=${this.op} leaf="custom-nodes" ?busy=${Boolean(this.busy)} error=${this.failure}
        @review-close=${() => { this.plan = null; }} @review-refresh=${() => this.refreshReadiness()}
        @review-apply=${(event: CustomEvent<{ planId: string; stopRuntime: boolean }>) => this.applyPlan(event.detail.planId, event.detail.stopRuntime)}
        @review-go=${(event: CustomEvent<{ where: string }>) => { this.plan = null; this.context.navigate('comfy', event.detail.where); }}>${this.board(true)}</awiw-comfy-review>` : nothing}
      ${source ? html`<awiw-comfy-source .nodeId=${source.nodeId} name=${node?.name ?? source.nodeId} .receipt=${source.receipt} ?loading=${source.loading} error=${source.error}
        ?present=${Boolean(node)} .canRemove=${Boolean(node?.capabilities?.canRemove)} .operation=${this.op}
        @source-close=${() => { this.source = null; }} @source-refresh=${() => this.openSource(source.nodeId)}
        @source-recovery=${() => { this.source = null; void this.reviewPlan({ kind: 'node-remove', name: source.nodeId }); }}
        @source-update=${() => { this.source = null; void this.reviewPlan({ kind: 'git-update', name: source.nodeId }); }}
        @review-go=${(event: CustomEvent<{ where: string }>) => { this.source = null; this.context.navigate('comfy', event.detail.where); }}></awiw-comfy-source>` : nothing}
      ${this.packOpen ? nodePackWindow(this.environmentId, this.context, () => { this.packOpen = false; }) : nothing}`;
  }

  /** The job board; inside the review window only the live work of the plan's screen. */
  private board(inReview = false) {
    const leaf = 'custom-nodes';
    if (inReview) {
      const { live } = visibleJobs(this.jobs, classifyComfyJobWorkspace(this.plan) || leaf, this.view);
      return live.length ? html`<div>${jobBoard({ ...this.boardActions(), jobs: live, leaf })}</div>` : nothing;
    }
    return jobBoard({ ...this.boardActions(), jobs: this.jobs, leaf });
  }

  private boardActions() {
    return {
      view: this.view, now: this.now, busy: Boolean(this.busy),
      close: (id: string) => { this.view = { selected: '', dismissed: new Set([...this.view.dismissed, id]), historyClosed: true, followed: new Set(this.jobs.filter(active).map(job => job.id)) }; },
      cancel: (id: string) => { void this.run('waiting', async signal => { await cancelJob(this.environmentId, id); if (!signal.aborted) this.refreshReadiness(); }); },
      pick: (id: string) => { const dismissed = new Set(this.view.dismissed); dismissed.delete(id); this.view = { ...this.view, selected: id, historyClosed: false, dismissed }; },
    };
  }

  render() {
    const reading = this.management, data = reading.data, environment = this.context.environment();
    const top = (filters: unknown = nothing) => html`<header class="top"><b>${tr('customNodeTitle')}</b>${environment ? html`<awiw-comfy-env-picker class="env" .items=${this.context.environments()} .current=${environment} .pick=${(id: string) => this.context.select(id)}></awiw-comfy-env-picker>` : nothing}${filters}</header>`;
    if (!data) {
      return html`<div class="bg" aria-hidden="true"></div><div class="work"><section class="wall">${reading.error ? html`<div class="wait-error" role="alert">${reading.error.message}</div>` : html`<p class="reading" role="status">${tr('upReading')}</p>`}</section></div>${top()}`;
    }
    const all = this.nodes, nodes = wallNodes(all, this.search, this.filter), counts = filterCounts(all);
    if (this.opened && !all.some(node => node.id === this.opened)) this.opened = '';
    const opened = all.find(node => node.id === this.opened), many = nodes.length > 12;
    const longest = Math.max(10, ...nodes.map(node => String(node.name || '').length));
    this.toggleAttribute('data-open', Boolean(opened)); this.toggleAttribute('data-many', many);
    this.toggleAttribute('data-enter', !this.entered); this.entered = true;
    const updateRunning = this.jobs.some(job => active(job) && classifyComfyJobWorkspace(job) === 'updates');
    return html`<div class="bg" aria-hidden="true"></div>
      <div class="work" style=${`--n:${nodes.length};--len:${longest}`}>
        <section class="wall" ?inert=${Boolean(opened)}>
          <div class="rows" @pointermove=${(event: PointerEvent) => { this.lensY = event.clientY; this.lens(); }} @pointerleave=${() => { this.lensY = null; this.lens(); }} @scroll=${() => this.lens()}>
            <div class="strip">${nodes.length ? nodes.map((node, index) => this.row(node, index)) : html`<p class="empty">${tr('empty')}</p>`}</div></div>
        </section>
        <aside class="side" ?inert=${Boolean(opened)}>
          <h4 class="label">${tr('nxFind')}</h4>${this.bring()}
          ${this.away(this.jobs)}
          <section class="last">${updateRunning ? html`<p class="notice" role="status">${tr('activeUpdateElsewhere')} <button type="button" class="bare link go" @click=${() => this.context.navigate('comfy', 'updates')}>${tr('viewUpdates')}</button></p>` : nothing}
            ${this.board()}</section>
          ${all.some(isAwiwPack) ? nothing : html`<footer class="more-line">${this.packCard()}</footer>`}
        </aside>
        ${opened ? this.detail(opened) : nothing}
      </div>
      ${top(html`<div class="filters">${FILTERS.map(key => html`<button type="button" class="bare" aria-pressed=${String(this.filter === key)} @click=${() => { this.filter = key; }}>${tr(key)} <small>${counts[key]}</small></button>`)}</div>`)}
      ${this.busy ? html`<p class="working" role="status">${tr(this.busy)}</p>` : nothing}
      ${this.failure && !this.plan ? html`<p class="failure" role="alert" @click=${() => { this.failure = ''; }}>${this.failure}</p>` : nothing}
      ${this.windows()}`;
  }
}
customElements.define('awiw-comfy-nodes', ComfyNodes);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-nodes': ComfyNodes }
}
