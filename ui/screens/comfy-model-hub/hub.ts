// The model hub (#comfy/model-hub): one model fills the page — its family, its name, what it is, a line of its files
// as long as they are heavy, the files as words, and the one button that reviews what would be downloaded. Every model is
// a mark along the bottom; arrows, the wheel and the marks move between models. It draws what view.ts works out from the
// hub, job and voice values (ui/data) and keeps only its own memory: the search, the chosen file kinds and folders,
// what is folded open, the review on show and an action on its way.
import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { getLocale } from '../../../shared/i18n.js';
import type { HubBundle, HubComponent, HubJob, HubReview, HubVariant } from '../../data/comfy-types.ts';
import { cancelJob, checkInventory, hubFailureOf, modelHubJobs, modelHubOf, prepareAligner, readVoiceSetup, retryJob, reviewDownloads, startDownloads, voiceSetup, type HubValue } from '../../data/comfy-model-hub.ts';
import { base } from '../../parts/base.ts';
import '../../parts/word-menu/word-menu.ts';
import type { HubContext } from './index.ts';
import { hubStyles, windowStyles } from './styles.ts';
import { tr } from './text.ts';
import {
  ACTIVE, ALIGNMENT_MODEL, activeJob, beamParts, bundleFileSummary, bundleTone, bytes, choiceOf, directionTo, endedJobs, familyColour, fileTone,
  footFacts, heroFacts, invalidSubset, jobNextStep, jobProgress, keepListed, pageJobs, reviewFiles, reviewValid, roleColour, roleOf, safeUrl,
  sharedCount, smallFiles, targetedSubset, translated, variantStatus, visibleBundles, wheelStep, type Row, type Stored,
} from './view.ts';
import { infoWindow, reviewWindow } from './windows.ts';

type Failure = { message: string; sourceUrl?: string; code?: string | null };
/** The chosen file kinds and folders, per environment / bundle / file; kept while the page lives (old: per mount of one environment). */
const selections = new Map<string, Stored>();
const size = (value: unknown) => bytes(value) || tr('sizeUnchecked');

export class ComfyModelHub extends LitElement {
  static properties = {
    context: { attribute: false }, hub: { state: true }, jobs: { state: true }, selected: { state: true }, query: { state: true },
    onlyNeeded: { state: true }, busy: { state: true }, progress: { state: true }, failure: { state: true }, note: { state: true },
    review: { state: true }, info: { state: true }, folds: { state: true }, leaving: { state: true }, setup: { state: true }, refreshing: { state: true },
  };
  static styles = [base, hubStyles, windowStyles];
  declare context: HubContext;
  declare hub: HubValue;
  declare jobs: readonly HubJob[];
  declare selected: string;
  declare query: string;
  declare onlyNeeded: boolean;
  declare busy: boolean;
  declare progress: string;
  declare failure: Failure | null;
  declare note: string;
  declare review: HubReview | null;
  declare info: 'locations' | 'destinations' | null;
  declare folds: ReadonlySet<string>;
  /** Models sliding out, with the side they leave to. */
  declare leaving: readonly { bundle: HubBundle; to: 'to-left' | 'to-right'; key: number }[];
  declare setup: { id?: string; kind?: string; status?: string; message?: string; error?: string; errorCode?: string } | null;
  declare refreshing: boolean;
  private stops: (() => void)[] = [];
  private arrived: { from: string; key: number } = { from: '', key: 0 };
  private wheelAt = 0;
  private point = '';
  private serial = 0;

  constructor() {
    super();
    this.hub = { data: null, error: null }; this.jobs = []; this.selected = ''; this.query = ''; this.onlyNeeded = false; this.busy = false;
    this.progress = ''; this.failure = null; this.note = ''; this.review = null; this.info = null; this.folds = new Set(); this.leaving = [];
    this.setup = null; this.refreshing = false;
  }
  private get environment() { return this.context.environment(); }
  private get environmentId() { return this.environment?.id ?? ''; }
  private get target() { return this.context.target; }
  private get bundles() { return this.hub.data?.bundles ?? []; }
  private get bundle() { return this.bundles.find(item => item.id === this.selected); }
  private get list() { return visibleBundles(this.bundles, this.query, this.onlyNeeded, getLocale()); }
  private get loading() { return !this.hub.data && !this.hub.error || this.refreshing; }

  connectedCallback() {
    if (this.leave.signal.aborted) this.leave = new AbortController();
    super.connectedCallback();
    const hub = modelHubOf(this.environmentId), target = this.target;
    if (target.bundleId) {
      this.selected = target.bundleId;
      if (Array.isArray(target.componentIds)) for (const key of [...selections.keys()]) if (key.startsWith(`${this.environmentId}/${target.bundleId}:`)) selections.delete(key);
    }
    this.hub = hub.get();
    if (this.hub.data) { this.refreshing = true; hub.nudge(); }
    this.stops = [
      hub.subscribe(value => { this.refreshing = false; this.hub = value; }),
      modelHubJobs.subscribe(({ data }) => {
        const next = data?.jobs ?? this.jobs;
        if (endedJobs(this.jobs, next).length) { this.refreshing = true; hub.nudge(); }
        this.jobs = next;
      }),
    ];
    document.addEventListener('keydown', this.onKey);
  }
  disconnectedCallback() {
    for (const stop of this.stops) stop();
    this.stops = []; this.stopSetup?.(); this.stopSetup = null; this.leave.abort();
    document.removeEventListener('keydown', this.onKey);
    super.disconnectedCallback();
  }

  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('hub') && this.hub.data) {
      if (!this.bundles.some(item => item.id === this.selected)) this.selected = this.target.bundleId || this.bundles[0]?.id || '';
      if (this.hub.data.jobs && !modelHubJobs.get().data) this.jobs = this.hub.data.jobs;
    }
    // A verified file picked by itself is kept, so a later check does not take it back (old choice()).
    for (const component of this.bundle?.components ?? []) {
      const { remember } = this.choice(component);
      if (remember) selections.set(this.key(component), remember);
    }
  }
  protected updated(changed: PropertyValues<this>) {
    if (changed.has('selected')) this.renderRoot.querySelector('.stage')?.scrollTo({ top: 0 });
    this.dataset.family = String(familyColour(this.bundle?.family));
    const clip = this.renderRoot.querySelector<HTMLElement>('.hero:not(.leaving) .clip'), more = this.renderRoot.querySelector<HTMLElement>('.hero:not(.leaving) .more-words');
    if (clip && more && !clip.hasAttribute('data-open')) more.hidden = ![...clip.children].some(node => node.scrollHeight > node.clientHeight + 2);
  }

  /* ---------- choices ---------- */
  private key(component: HubComponent) { return `${this.environmentId}/${this.selected}:${component.id}`; }
  private choice(component: HubComponent) {
    const subset = targetedSubset(this.target, this.selected) ? this.target.componentIds ?? [] : null;
    return choiceOf(component, selections.get(this.key(component)), subset);
  }
  private rows(bundle: HubBundle): Row[] { return (bundle.components || []).map(component => ({ component, ...this.choice(component) })); }
  private store(component: HubComponent, change: Partial<Stored> & { clearPath?: boolean }) {
    const item = this.choice(component), { clearPath, ...rest } = change;
    const value: Stored = { variantId: item.variant?.id, ...(item.destinationPath ? { destinationPath: item.destinationPath } : { destinationId: item.destination?.id }), included: item.included, ...rest };
    if (clearPath) delete value.destinationPath;
    selections.set(this.key(component), value);
    this.requestUpdate();
  }
  private fold(name: string, open: boolean) {
    const next = new Set(this.folds), id = `${this.selected}:${name}`;
    if (open) next.add(id); else next.delete(id);
    this.folds = next;
  }
  private opened(name: string) { return this.folds.has(`${this.selected}:${name}`); }

  /* ---------- moving between models ---------- */
  private go(next: string, direction?: number) {
    if (!next || next === this.selected) return;
    const current = this.bundle, way = direction ?? directionTo(this.list, this.selected, next);
    if (current) {
      const key = ++this.serial;
      this.leaving = [...this.leaving, { bundle: current, to: way >= 0 ? 'to-left' : 'to-right', key }];
      setTimeout(() => { this.leaving = this.leaving.filter(item => item.key !== key); }, 700);
    }
    this.arrived = { from: current ? (way > 0 ? 'from-right' : 'from-left') : '', key: ++this.serial };
    this.selected = next; this.note = '';
    const fresh = this.arrived.key;
    requestAnimationFrame(() => requestAnimationFrame(() => { if (this.arrived.key === fresh) { this.arrived = { ...this.arrived, from: '' }; this.requestUpdate(); } }));
    setTimeout(() => { if (this.arrived.key === fresh) { this.arrived = { from: '', key: 0 }; this.requestUpdate(); } }, 1300);
  }
  private step(delta: number) {
    const list = this.list, index = list.findIndex(item => item.id === this.selected), next = list[index < 0 ? 0 : index + delta];
    if (!next || this.busy || this.review || this.info) return;
    this.go(next.id, delta);
  }
  private readonly onKey = (event: KeyboardEvent) => {
    if (!this.isConnected || this.review || this.info || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const inside = event.composedPath()[0] as Element | undefined;
    if (inside?.closest?.('input,select,textarea,[contenteditable],dialog,awiw-word-menu')) return;
    if (event.key === 'ArrowRight') this.step(1);
    if (event.key === 'ArrowLeft') this.step(-1);
  };
  private onWheel(event: WheelEvent) {
    const path = event.composedPath() as Element[];
    if (path.some(node => node instanceof HTMLElement && ['DIALOG', 'AWIW-WORD-MENU', 'AWIW-DIALOG'].includes(node.tagName))) return;
    const stage = path.find(node => node instanceof HTMLElement && node.classList.contains('stage')) as HTMLElement | undefined;
    const canScroll = (down: boolean) => Boolean(stage) && stage!.scrollHeight > stage!.clientHeight + 2 && (down ? stage!.scrollTop + stage!.clientHeight < stage!.scrollHeight - 2 : stage!.scrollTop > 2);
    const now = Date.now(), result = wheelStep(event.deltaX, event.deltaY, canScroll, now - this.wheelAt);
    if (result.scrolled) { this.wheelAt = now; return; }
    if (result.step) { this.wheelAt = now; this.step(result.step); }
  }
  private onPoint(event: Event) {
    const hero = (event.composedPath() as Element[]).find(node => node instanceof HTMLElement && node.classList.contains('hero')) as HTMLElement | undefined;
    if (!hero) return;
    const item = event.type === 'mouseover' ? (event.target as Element).closest?.('[data-part],[data-seg]') as HTMLElement | null : null;
    if (event.type === 'mouseout' && ((event as MouseEvent).relatedTarget as Element | null)?.closest?.('[data-part],[data-seg]')) return;
    const id = item?.dataset.part || item?.dataset.seg || '';
    if (id === this.point) return;
    this.point = id;
    hero.toggleAttribute('data-point', Boolean(id));
    for (const node of hero.querySelectorAll<HTMLElement>('[data-part],[data-seg]')) node.toggleAttribute('data-hot', Boolean(id) && (node.dataset.part || node.dataset.seg) === id);
  }

  /* ---------- actions ---------- */
  private refresh() { if (this.busy || this.loading) return; this.refreshing = true; modelHubOf(this.environmentId).nudge(); }
  private async run(action: () => Promise<void>, message = '') {
    if (this.busy) return;
    this.busy = true; this.failure = null; this.progress = message;
    try { await action(); } catch (error) { if ((error as Error).name !== 'AbortError') this.failure = hubFailureOf(error); }
    finally { if (this.isConnected) { this.busy = false; this.progress = ''; } }
  }
  private chosenFiles() {
    return (this.bundle?.components ?? []).flatMap(component => { const item = this.choice(component); return item.included && item.variant ? [{ componentId: component.id, variantId: item.variant.id }] : []; });
  }
  private async checkExisting(browse: boolean) {
    const bundle = this.bundle, files = this.chosenFiles();
    if (this.busy || this.loading || this.review || !bundle || invalidSubset(this.target, bundle) || !files.length) return;
    this.note = '';
    await this.run(async () => {
      let folderPath: string | null = null;
      if (browse) {
        const manual = this.hub.data?.inventory?.manualFolders?.at(-1);
        folderPath = await this.context.chooseFolder({ initialPath: typeof manual === 'string' ? manual : manual?.path ?? '', title: tr('chooseExistingFolder'), signal: this.leave.signal });
        if (!folderPath || this.leave.signal.aborted) return;
      }
      this.progress = 'checkingExisting';
      const reply = await checkInventory(this.environmentId, { bundleId: bundle.id, files, ...(folderPath ? { folderPath } : {}) });
      if (reply.bundle?.id !== bundle.id || !Array.isArray(reply.bundle.components)) throw new Error(tr('invalidResponse'));
      this.note = tr('checkComplete');
    }, browse ? '' : 'checkingExisting');
  }
  private async prepare(componentId = '') {
    const bundle = this.bundle; if (!bundle) return;
    const requested = componentId ? bundle.components.find(component => component.id === componentId) : null;
    if (componentId && (!requested || this.choice(requested).variant?.status !== 'outside-paths' || this.choice(requested).variant?.connectionAvailable !== true)) return;
    const rows = (requested ? [requested] : bundle.components).map(component => ({ component, ...this.choice(component) })).filter(row => requested || row.included);
    if (this.review || this.loading || invalidSubset(this.target, bundle) || rows.some(row => row.variant?.status === 'outside-paths' && row.variant.connectionAvailable !== true)) return;
    const files = reviewFiles(rows); if (!files.length) return;
    const asked = { environmentId: this.environmentId, bundleId: bundle.id, files };
    await this.run(async () => {
      const reply = await reviewDownloads(asked);
      if (!reviewValid(reply, asked, Date.now())) throw new Error(tr('invalidResponse'));
      this.review = reply;
    }, 'checkingFiles');
  }
  private async start() {
    const review = this.review;
    if (this.busy || !review || !review.files.some(file => file.status === 'download' || file.configured === false)) return;
    if (Date.parse(review.expiresAt) <= Date.now()) { this.review = null; this.failure = { message: tr('reviewExpired') }; return; }
    const connectingOnly = review.files.every(file => file.status === 'existing');
    this.busy = true;
    try {
      const reply = await startDownloads(review.reviewId);
      if (!reply.job?.id) throw new Error(tr('invalidResponse'));
      for (const file of review.files) {
        const key = `${this.environmentId}/${review.bundleId}:${file.componentId}`, stored = selections.get(key);
        if (stored?.variantId === file.variantId && stored.destinationPath) { const rest = { ...stored }; delete rest.destinationPath; selections.set(key, rest); }
      }
      this.review = null;
      this.context.toast(tr(connectingOnly ? 'connectionStarted' : 'started'));
    } catch (error) { this.review = null; this.failure = hubFailureOf(error); }
    finally { this.busy = false; }
  }
  private stopSetup: (() => void) | null = null;
  /** Ends when the page goes (another environment, another screen): a folder window answering later is ignored. */
  private leave = new AbortController();
  private async prepareAlignment() {
    const bundle = this.bundle;
    if (this.busy || this.loading || this.review || bundle?.id !== ALIGNMENT_MODEL || bundle.runtimeAvailability?.runtimeReady === true || this.preparing) return;
    await this.run(async () => {
      let setup = (await readVoiceSetup()).setup;
      if (setup?.status === 'running') { if (setup.kind !== 'aligner' || setup.settings?.modelId !== ALIGNMENT_MODEL) throw new Error(tr('alignmentRuntimeOccupied')); }
      else setup = (await prepareAligner(ALIGNMENT_MODEL)).setup;
      if (!setup?.id || setup.kind !== 'aligner' || setup.settings?.modelId !== ALIGNMENT_MODEL || !['running', 'complete', 'failed', 'cancelled'].includes(setup.status ?? '')) throw new Error(tr('invalidResponse'));
      this.setup = setup;
      if (setup.status === 'failed') throw Object.assign(new Error(setup.error || tr('alignmentRuntimeFailed')), { code: setup.errorCode });
      this.followSetup();
    });
    if (this.setup?.status === 'complete') this.refresh();
  }
  private get preparing() { return this.setup?.kind === 'aligner' && this.setup.status === 'running'; }
  /** While the aligner set-up runs it is read every 2 s; when it ends the hub is read again. */
  private followSetup() {
    this.stopSetup?.();
    const id = this.setup?.id;
    this.stopSetup = voiceSetup.subscribe(({ data }) => {
      const setup = data?.setup;
      if (!setup || !this.setup) return;
      if (setup.id !== id) { this.setup = null; this.stopSetup?.(); this.stopSetup = null; this.refresh(); return; }
      this.setup = setup;
      if (setup.status === 'failed') this.failure = { message: setup.error || tr('alignmentRuntimeFailed'), code: setup.errorCode };
      if (setup.status !== 'running') { this.stopSetup?.(); this.stopSetup = null; if (setup.status === 'complete') this.refresh(); }
    });
  }
  private async browseDestination(component: HubComponent) {
    if (this.busy || this.loading || this.review) return;
    const item = this.choice(component), bundleId = this.selected; if (!item.variant) return;
    const variantId = item.variant.id;
    await this.run(async () => {
      const folder = await this.context.chooseFolder({ initialPath: item.destinationPath || item.destination?.path || '', title: tr('chooseDestinationFolder'), signal: this.leave.signal });
      if (this.leave.signal.aborted || this.selected !== bundleId || typeof folder !== 'string' || !folder.trim() || this.choice(component).variant?.id !== variantId) return;
      selections.set(this.key(component), { variantId, included: this.choice(component).included, destinationPath: folder.trim() });
    });
  }
  private jobAction(job: HubJob, cancel: boolean) { void this.run(async () => { await (cancel ? cancelJob(job.id) : retryJob(job.id)); }); }

  /* ---------- drawing ---------- */
  private badge(status: string, label = status) { return html`<span class="state" data-status=${status}>${tr(label || 'unknown')}</span>`; }
  private bundleBadge(bundle: HubBundle) {
    const runtime = bundle.runtimeAvailability;
    if (runtime) { const status = runtime.ready ? 'ready' : runtime.modelReady ? 'runtime-missing' : runtime.status === 'unknown' ? 'unknown' : 'model-missing'; return html`<span>${tr(`voice-${status}`)}</span>`; }
    const summary = bundleFileSummary(bundle);
    const label = !summary.complete ? tr(summary.label) : summary.count || ['fileStatusVerified', 'fileStatusIncomplete'].includes(summary.label) ? tr(summary.label, { count: summary.count ?? 0 }) : tr(`bundle-${summary.status}`);
    return html`<span title=${summary.complete ? tr('fileStatusCoverage', summary.counts) : tr('fileStatusMetadataIncompleteHelp')}>${label}</span>`;
  }
  private routing(destination: { routingRule?: string; loaderRoot?: string; configured?: boolean } | undefined) {
    if (!destination?.routingRule) return nothing;
    const rule = ['category', 'kind', 'hub', 'comfy', 'one-time'].includes(destination.routingRule) ? destination.routingRule : 'comfy';
    return html`<p class="routing"><span>${tr('folderRule')}: ${tr(`routing-${rule}`)}</span>${destination.loaderRoot ? html`<code>${destination.loaderRoot}</code>` : nothing}<a href="#settings/downloads">${tr('downloadSettings')} ↗</a></p>
      ${destination.configured === false ? html`<p class="warning">${tr('loaderConnectionHelp')}</p>` : nothing}`;
  }

  private renderStatus() {
    const target = this.target, failure = this.failure ?? this.hub.error;
    const missingBundle = Boolean(target.bundleId && this.hub.data && !this.bundles.some(item => item.id === target.bundleId)), badSubset = Boolean(this.hub.data && invalidSubset(target, this.bundle));
    // Only a page with something to say has the line (it would push the model down).
    if (!target.returnTo && !missingBundle && !badSubset && !this.progress && !failure && !(this.refreshing && this.bundles.length)) return nothing;
    return html`<div class="status">${target.returnTo ? html`<div class="return"><a href=${`#${target.returnTo}`}>${tr('returnToWork')}</a><p>${tr(`origin-${target.returnTo}`) !== `comfyModelHub.origin-${target.returnTo}` ? html`<strong>${tr(`origin-${target.returnTo}`)}</strong> · ` : nothing}${tr('returnToWorkHelp')}</p></div>` : nothing}
      ${missingBundle ? html`<p class="warning" role="status">${tr('targetBundleUnavailable', { bundle: target.bundleId })}</p>` : nothing}
      ${badSubset ? html`<p class="warning" role="alert">${tr('targetComponentsUnavailable')}</p>` : nothing}
      ${this.progress ? html`<p class="loading" role="status">${tr(this.progress)}</p>` : nothing}
      ${failure ? html`<div class="error" role="alert">${failure.message}${failure.code === 'existing-outside-model-paths' ? html` <a href="#comfy/launcher">${tr('openLauncher')} ↗</a>` : nothing}${safeUrl(failure.sourceUrl) ? html` <a href=${safeUrl(failure.sourceUrl)} target="_blank" rel="noopener noreferrer">${tr('officialSource')} ↗</a>` : nothing}</div>` : nothing}
      ${this.refreshing && this.bundles.length ? html`<span class="loading" role="status">${tr('loading')}</span>` : nothing}</div>`;
  }

  private renderComponent(row: Row): TemplateResult | typeof nothing {
    const { component, variant, included } = row; if (!variant) return nothing;
    const locale = getLocale(), name = translated(component, 'label', locale) || component.role || '', label = translated(variant, 'label', locale) || variant.id;
    const voiceFile = variant.runtimePresence?.present === true ? variant.runtimePresence : null, outside = variant.status === 'outside-paths', url = safeUrl(variant.sourceUrl);
    const shared = sharedCount(this.bundles, this.selected, variant), stored = selections.get(this.key(component));
    const auto = stored?.automatic && variant.status === 'verified' && variant.id !== component.defaultVariantId, many = component.variants.length > 1;
    return html`<article class=${`part${included ? ' included' : ''}`} data-part=${component.id} data-tone=${fileTone(variant)} data-file-status=${voiceFile ? 'voice-used' : variantStatus(variant)} data-colour=${roleColour(component.role)}>
      <i class="mark"></i>
      <header><input type="checkbox" class="include" aria-label=${`${name} · ${tr(component.required === false ? 'optional' : 'required')}`} title=${tr('includeFile')} .checked=${included} ?disabled=${this.busy} @change=${(event: Event) => { if (!this.busy) this.store(component, { included: (event.target as HTMLInputElement).checked }); }}>
        <strong>${name}</strong><small class="requirement">${tr(component.required === false ? 'optional' : 'required')}</small>${voiceFile ? this.badge('voice-used', 'voiceUsedFile') : nothing}</header>
      <code class="file" title=${variant.filename}>${variant.filename}</code>
      <p class="meta"><span title=${label}>${label.split(' · ')[0]}</span> · <em>${size(variant.sizeBytes)}</em> ${this.badge(variantStatus(variant))}</p>
      ${shared ? html`<p class="shared tint">${tr(shared === 1 ? 'sharedOne' : 'sharedMany', { count: shared })}</p>` : nothing}
      ${auto ? html`<p class="note tint">${tr('existingVariantSelected')}</p>` : nothing}
      ${voiceFile ? html`<p class="voice-file"><span>${tr('voiceUsedFile')}</span><code>${voiceFile.path}</code></p><p class="voice-file"><span>${tr('voicePinnedFile')}</span> ${this.badge(variantStatus(variant))}</p>` : nothing}
      ${outside ? html`<div class="outside"><span>${tr(variant.connectionAvailable === true ? 'outsideConnectHelp' : 'outsideHelp')}</span>${variant.connectionAvailable === true
        ? html`<button type="button" class="chip" ?disabled=${this.busy || this.loading} @click=${() => void this.prepare(component.id)}>${tr('connectFolder')}</button>`
        : html`<a class="chip" href="#comfy/launcher">${tr('openLauncher')}</a>`}</div>` : nothing}
      <div class="more">
        ${many ? html`<details class="fold kinds" ?open=${this.opened(`variants:${component.id}`)} @toggle=${(event: Event) => this.fold(`variants:${component.id}`, (event.target as HTMLDetailsElement).open)}>
          <summary>${tr('fileKinds', { count: component.variants.length })}</summary>
          <div class="variants" role="radiogroup" aria-label=${`${name} · ${tr('variant')}`}>${component.variants.map(item => this.renderVariant(component, item, item.id === variant.id))}</div></details>` : nothing}
        <details class="fold" ?open=${this.opened(`file:${component.id}`)} @toggle=${(event: Event) => this.fold(`file:${component.id}`, (event.target as HTMLDetailsElement).open)}>
          <summary title=${tr('fileDetails')}>${tr('fileDetails')}</summary>
          <div class="evidence"><p><code class="role">${component.role || ''}</code></p>
            ${url ? html`<a href=${url} target="_blank" rel="noopener noreferrer">${tr('officialFile')} ↗</a>` : nothing}
            ${variant.repo ? html`<p>${variant.repo}</p>` : nothing}
            ${variant.matches?.length ? this.renderMatches(variant) : (variant.installedPaths || []).length
              ? html`<p class="path"><span>${tr(variant.status === 'verified' ? 'verifiedHelp' : variant.status === 'conflict' ? 'matchMismatch' : 'presentHelp')}</span>${(variant.installedPaths || []).map(path => html`<code>${typeof path === 'string' ? path : path.path}</code>`)}</p>`
              : html`<p class="path">${tr('localFile')}: ${tr(variantStatus(variant))}</p>`}
            ${!voiceFile && variant.status === 'present' ? html`<p>${tr('presentHelp')}</p>` : nothing}
            ${variant.status === 'conflict' ? html`<p class="warning">${tr('conflictHelp')}</p>` : nothing}
            ${(variant.candidateCount ?? 0) > 0 ? html`<p>${tr('candidateHelp', { count: variant.candidateCount ?? 0 })}</p>` : nothing}
            ${['gated', 'unavailable'].includes(variant.remoteStatus ?? '') ? html`<p class="warning">${tr(variant.remoteStatus ?? '')}${variant.remoteReason ? ` · ${variant.remoteReason}` : ''}</p><p>${tr('sourceStatusHelp')}</p>` : nothing}
            ${variant.presetCompatible === false ? html`<p class="warning">${tr('manualVariant')}</p>` : nothing}
            ${variant.note ? html`<p>${translated(variant, 'note', locale)}</p>` : nothing}
          </div></details>
      </div></article>`;
  }
  private renderVariant(component: HubComponent, item: HubVariant, checked: boolean) {
    const label = translated(item, 'label', getLocale()) || item.id;
    const existing = item.status === 'outside-paths' ? (item.matches || []).find(match => match.match === 'sha256' && match.configured === false)?.path ?? '' : '';
    return html`<label class=${`variant${checked ? ' chosen' : ''}`}><input type="radio" name=${`variant-${component.id}`} .value=${item.id} .checked=${checked} ?disabled=${this.busy}
        @change=${() => { if (!this.busy) this.store(component, { variantId: item.id, destinationId: '', clearPath: true }); }}>
      <span class="variant-name"><strong title=${item.filename}>${item.filename}</strong><small title=${existing || label}>${label}${item.id === component.defaultVariantId ? ` · ${tr('defaultPreset')}` : ''}${existing ? ` · ${existing}` : ''}</small></span>
      <span class="variant-size">${size(item.sizeBytes)}</span><span class="variant-state">${this.badge(variantStatus(item))}</span></label>`;
  }
  private renderMatches(variant: HubVariant) {
    return html`<ul class="matches">${(variant.matches ?? []).map(match => html`<li data-match=${match.match}><div><span>${tr(match.match === 'sha256' ? (match.configured ? 'matchVerified' : 'matchOutside') : match.match === 'mismatch' ? 'matchMismatch' : match.configured === false ? 'matchFilenameOutside' : 'matchFilename')}</span>
      ${match.match === 'sha256' && match.configured && String(match.path).split(/[\\/]/).at(-1)?.toLowerCase() !== String(variant.filename).toLowerCase() ? html`<small>${tr('renamedFile')}</small>` : nothing}</div><code>${match.path}</code>
      ${match.sha256 || match.match === 'mismatch' ? html`<details><summary>${tr('fileComparison')}</summary><dl><dt>${tr('localFile')}</dt><dd>${Number.isSafeInteger(match.sizeBytes) ? html`<span>${match.sizeBytes?.toLocaleString()} bytes</span>` : nothing}${match.sha256 ? html`<code>SHA256 ${match.sha256}</code>` : nothing}</dd>
        <dt>${tr('officialFile')}</dt><dd>${Number.isSafeInteger(variant.sizeBytes) ? html`<span>${variant.sizeBytes?.toLocaleString()} bytes</span>` : nothing}${variant.sha256 ? html`<code>SHA256 ${variant.sha256}</code>` : nothing}</dd></dl></details>` : nothing}</li>`)}</ul>`;
  }
  private renderVoice(bundle: HubBundle) {
    const current = bundle.runtimeAvailability; if (!current) return nothing;
    const source = current.environmentName || (current.inSelectedEnvironment ? current.selectedEnvironmentName : '');
    if (bundle.id === ALIGNMENT_MODEL) {
      const occupied = this.failure?.code === 'voice-comfy-python-required' || this.setup?.errorCode === 'voice-comfy-python-required';
      return html`<section class="voice"><div><strong>${tr(current.ready ? 'alignmentReadyTitle' : current.modelReady ? 'alignmentRuntimeNeeded' : 'alignmentModelNeeded')}</strong><p>${tr('alignmentRuntimeHelp')}</p></div>
        ${!current.modelReady ? html`<p class="warning">${tr('alignmentModelHelp')}</p>` : nothing}
        ${this.setup?.kind === 'aligner' ? html`<p role="status">${this.preparing ? this.setup.message || tr('alignmentRuntimePreparing') : this.setup.status === 'complete' ? tr('alignmentRuntimeComplete') : this.setup.error || ''}</p>` : nothing}
        ${current.runtimeReady !== true ? html`<div><button type="button" title=${tr('alignmentRuntimeConsent')} ?disabled=${this.busy || this.loading || this.preparing} @click=${() => void this.prepareAlignment()}>${tr(this.preparing ? 'alignmentRuntimePreparing' : 'alignmentRuntimePrepare')}</button>
          ${occupied ? html` <a class="chip" href="#comfy/launcher">${tr('openLauncher')}</a>` : nothing}</div>` : nothing}</section>`;
    }
    return html`<section class="voice"><div><strong>${tr(current.ready ? 'voiceReadyTitle' : current.modelReady ? 'voiceRuntimeNeeded' : current.status === 'unknown' ? 'voiceInspectTitle' : 'voiceModelNeeded')}</strong><p>${tr('voiceScopeHelp')}</p></div>
      ${current.modelReady ? html`<dl><dt>${tr('voiceModelFolder')}</dt><dd><code>${current.modelPath}</code></dd>${source ? html`<dt>${tr('voiceEnvironment')}</dt><dd>${source}</dd>` : nothing}</dl>` : nothing}
      ${!current.ready ? html`<p class="warning">${tr(current.modelReady ? 'voiceRuntimeHelp' : current.status === 'unknown' ? 'voiceInspectUnknown' : 'voiceModelHelp')}</p>` : html`<p>${tr('voiceNoDownload')}</p>`}</section>`;
  }
  private renderJobs() {
    const relevant = pageJobs(this.jobs, this.environmentId); if (!relevant.length) return nothing;
    return html`<section class="jobs" aria-label=${tr('activeDownloads')}><header><h3>${tr('activeDownloads')}</h3><a href="#tasks/all?domain=comfy&scope=comfy-model-downloads">${tr('tasks')} ↗</a></header>
      ${relevant.map(job => {
        const progress = jobProgress(job), active = ACTIVE.has(job.status), resumable = !active && job.retryable && job.resumeAvailable === true;
        const engine = job.transfer?.engine === 'aria2' ? 'aria2Downloader' : job.transfer?.engine === 'builtin' ? 'builtinDownloader' : '';
        const next = jobNextStep(job), completed = job.status === 'complete', file = typeof job.currentFile === 'string' ? job.currentFile : job.currentFile?.filename || '';
        const words = (value: HubJob['error']) => typeof value === 'string' ? value : value?.message ?? '';
        return html`<article data-hub-job=${job.id}><div class="job-heading"><strong>${job.title || file || tr('download')}</strong>${this.badge(job.status)}</div>
          <p>${file}${job.totalBytes ? ` · ${size(job.bytes || 0)} / ${size(job.totalBytes)}` : ''}</p>
          ${engine ? html`<p class="faint">${tr(engine)}${engine === 'aria2Downloader' && job.transfer?.resumed === true ? ` · ${tr(active ? 'resumingDownload' : 'resumedDownload')}` : ''}</p>` : nothing}
          ${active ? html`<progress max="100" .value=${progress ?? 0} ?indeterminate=${progress === null} aria-label=${job.title || tr('download')}></progress>` : nothing}
          ${job.error ? html`<p class="error">${words(job.error)}</p>` : nothing}${job.warning ? html`<p class="warning">${words(job.warning)}</p>` : nothing}
          ${next.step ? html`<p class="warning" role="status">${tr(next.step)}</p>` : nothing}${completed ? html`<p class="faint">${tr('assetRegistrationHelp')}</p>` : nothing}
          ${!active && job.retryable ? html`<p class="faint">${resumable ? html`<strong>${tr('resumeAvailable')}</strong> · ` : nothing}${tr(resumable ? 'retryResumeHelp' : 'retryRestartHelp')}</p>` : nothing}
          <div class="job-actions">${active ? html`<button type="button" ?disabled=${this.busy || job.status === 'canceling'} @click=${() => this.jobAction(job, true)}>${tr(job.status === 'canceling' ? 'canceling' : 'cancel')}</button>`
            : job.retryable ? html`<button type="button" ?disabled=${this.busy} @click=${() => this.jobAction(job, false)}>${tr(resumable ? 'resumeDownload' : 'retry')}</button>` : nothing}
            ${completed ? html`${next.restart || next.connect ? html`<a href=${`#comfy/launcher?environmentId=${encodeURIComponent(this.environmentId)}`}>${tr('openLauncher')} ↗</a>` : nothing}<a href="#assets/models">${tr('openModelAssets')} ↗</a>` : nothing}</div></article>`;
      })}</section>`;
  }
  private renderFoot(bundle: HubBundle, rows: Row[]) {
    const facts = footFacts(rows, invalidSubset(this.target, bundle)), job = activeJob(this.jobs, this.environmentId, bundle.id);
    const installedVoice = bundle.runtimeAvailability?.modelReady === true, inventory = this.hub.data?.inventory;
    const label = facts.pending.length ? `${tr('get')}${facts.known ? ` · ${size(facts.size)}` : ''}` : facts.connecting.length ? tr('reviewConnections') : tr('reviewFiles');
    const stage = !facts.included.length ? tr('noFilesSelected') : facts.pending.length ? tr('toDownloadCount', { count: facts.pending.length }) : facts.connecting.length ? tr('connectFolders', { count: facts.connecting.length }) : tr('filesVerifiedStage');
    const paths = [...new Set(facts.destinations.map(row => row.destinationPath || row.destination?.path || ''))].filter(Boolean);
    const destinations = facts.destinations.map(row => this.renderDestination(row));
    const folders = Array.isArray(inventory?.folders) ? inventory.folders : [], manual = Array.isArray(inventory?.manualFolders) ? inventory.manualFolders : [];
    return html`<div class="act" ?hidden=${installedVoice && !this.opened('pinned')}>
        <button type="button" class=${`go${job ? ' busy' : facts.pending.length || facts.connecting.length ? '' : ' quiet'}`} title=${tr('reviewFirst')} ?disabled=${this.busy || this.loading || !facts.canReview || Boolean(job)} @click=${() => void this.prepare()}>${job ? `${tr('getting')} · ${size(job.bytes || 0)} / ${size(job.totalBytes || 0)}` : label}</button>
        <div class="steps" title=${tr('stepsHelp')}><span data-pending=${String(facts.pending.length > 0 || facts.connecting.length > 0)} title=${`${facts.verified}/${facts.included.length} ${tr('verifiedWord')}`}>${stage}</span><span>${tr('librarySync')}</span><span data-on=${String(bundle.runtimeAvailability?.ready === true)} title=${bundle.runtimeAvailability?.ready === true ? tr('readyWord') : tr('separateCheck')}>${tr('generationStage')}</span></div>
        ${facts.outside ? html`<p class="warning">${tr('outsideReviewHelp')}</p>` : nothing}</div>
      <div class="say">
        ${destinations.length ? html`<section class="destinations">${destinations.length > 3
          ? html`<details class="fold places" ?open=${this.opened('places')} @toggle=${(event: Event) => this.fold('places', (event.target as HTMLDetailsElement).open)}><summary>${tr('savePlaces', { count: destinations.length })} · <code>${paths[0] ?? ''}</code>${paths.length > 1 ? ' …' : ''}</summary>${destinations}</details>`
          : destinations}<span class="keep"><small title=${tr('oneTimeDestinationHelp')}>${tr('keepHelp')}</small> <button type="button" class="text" @click=${() => { this.info = 'destinations'; }}>${tr('howFolders')}</button></span></section>` : nothing}
        <section class="discovery"><span>${tr('alreadyHaveFiles')}</span>
          <button type="button" class="text" ?disabled=${this.busy || this.loading || !facts.included.length} @click=${() => void this.checkExisting(false)}>${tr('checkExisting')}</button>
          <button type="button" class="text" ?disabled=${this.busy || this.loading || !facts.included.length} @click=${() => void this.checkExisting(true)}>${tr('browseExisting')}</button>
          ${inventory ? html`<button type="button" class="info" title=${tr('searchedLocations')} @click=${() => { if (!this.busy && !this.review) this.info = 'locations'; }}>${tr('locationCount', { count: new Set(folders.map(item => item.path)).size })}${manual.length ? ` · ${tr('additional', { count: manual.length })}` : ''}</button>` : nothing}
          ${this.note ? html`<p class="discovery-note" role="status">${this.note}</p>` : nothing}</section>
        ${this.renderJobs()}</div>`;
  }
  private renderDestination(row: Row) {
    const { component, variant, destination, destinationPath } = row, name = translated(component, 'label', getLocale()) || component.role || component.id;
    return html`<div class="destination"><span class="destination-role" title=${component.role || ''}>${name}</span><span class="arrow">→</span>
      ${destinationPath ? html`<code class="destination-path" title=${destinationPath}>${destinationPath}</code>`
        : variant?.destinations?.length ? html`<awiw-word-menu quiet .value=${destination?.id ?? ''} .label=${destination?.path ?? ''} ?disabled=${this.busy} title=${destination?.path ?? ''}
            .options=${variant.destinations.map(item => ({ id: item.id, label: item.path }))} @awiw-pick=${(event: CustomEvent<{ value: string }>) => { if (!this.busy) this.store(component, { destinationId: event.detail.value, clearPath: true }); }}></awiw-word-menu>`
        : html`<small class="warning">${tr('noDestination')}</small>`}
      <span class="destination-actions">${destinationPath ? html`<button type="button" class="text" ?disabled=${this.busy} @click=${() => { if (!this.busy && !this.review) this.store(component, { destinationId: '', clearPath: true }); }}>${tr('defaultFolder')}</button>` : nothing}
        <button type="button" class="text" title=${tr('oneTimeDestinationHelp')} ?disabled=${this.busy} @click=${() => void this.browseDestination(component)}>${tr('anotherFolder')}</button></span>
      ${destination?.configured === false && !destinationPath ? html`<small class="warning" title=${tr('loaderConnectionHelp')}>${tr('folderConnectionRequired')}</small>` : nothing}</div>`;
  }
  private renderHero(bundle: HubBundle, classes: string, key: string | number) {
    const locale = getLocale(), rows = this.rows(bundle), job = activeJob(this.jobs, this.environmentId, bundle.id), facts = heroFacts(bundle, rows, job);
    const tone = bundleTone(bundle), main = String(bundle.name).split(' · ')[0], open = this.opened('about');
    const installedVoice = bundle.runtimeAvailability?.modelReady === true;
    const large = rows.filter(row => row.variant), small = smallFiles(bundle.components || [], component => Number(this.choice(component).variant?.sizeBytes) || 0);
    const parts = html`<div class="beam" role="img" aria-label=${tr('beamLabel')}>${beamParts(rows, job).map(part => html`<span class="seg" data-seg=${part.id} data-tone=${part.tone} data-colour=${part.colour} ?data-out=${!part.included} ?data-flow=${part.flowing} style=${`flex-grow:${part.grow}`}><i style=${`width:${part.part}%`}></i></span>`)}</div>
      <div class=${`parts${large.length >= 7 ? ' many' : ''}`}>${large.filter(row => !small.includes(row.component)).map(row => this.renderComponent(row))}
        ${small.length ? html`<details class="fold small-files" ?open=${this.opened('small')} @toggle=${(event: Event) => this.fold('small', (event.target as HTMLDetailsElement).open)}><summary>${tr('smallFiles', { count: small.length })} · ${size(small.reduce((sum, component) => sum + (Number(this.choice(component).variant?.sizeBytes) || 0), 0))}</summary>
          <div class="parts">${rows.filter(row => small.includes(row.component)).map(row => this.renderComponent(row))}</div></details>` : nothing}</div>`;
    return html`<article class=${`hero ${classes}`} data-bundle-id=${bundle.id} data-key=${key} @mouseover=${this.onPoint} @mouseout=${this.onPoint}>
      <header><p class="family tint">${bundle.family || ''}</p><h2 title=${bundle.name}>${main.split(' ').map((word, index) => html`<span style=${`animation-delay:${index * 70}ms`}>${word}</span> `)}</h2>
        <p class="sub">${facts.rest ? html`<span>${facts.rest}</span>` : nothing}
          ${facts.left !== null ? html`<span><b data-tone="need">${size(facts.left)}</b> ${tr('toGo')}</span>` : tone === 'need' && facts.pending ? html`<span><b data-tone="need">${size(facts.need)}</b> ${tr('moreReady')}</span>` : nothing}
          ${job ? nothing : html`<span class="badge" data-tone=${tone}>${this.bundleBadge(bundle)}</span>`}
          <span>${size(facts.total)} · ${tr(facts.files === 1 ? 'fileOne' : 'fileMany', { count: facts.files })}</span>
          <span class="count" role="img" aria-label=${`${tr('requiredVerified')} ${facts.ready}/${facts.required}`} title=${tr('requiredVerified')}>${facts.ready}/${facts.required}</span></p></header>
      <div class="about"><div class="clip" ?data-open=${open}><p class="summary">${translated(bundle, 'summary', locale)}</p>
        <p class="links">${(bundle.sources || []).map(source => safeUrl(source.url) ? html`<a href=${safeUrl(source.url)} target="_blank" rel="noopener noreferrer">${translated(source, 'label', locale) || source.author || tr('officialSource')} ↗</a>` : nothing)}
          ${(bundle.dependencies || []).map(item => { const text = typeof item === 'string' ? item : translated(item, 'label', locale) || item.name || item.message || ''; const url = typeof item === 'string' ? '' : safeUrl(item.url);
            return text ? html`<span class="dependency">${text}${url ? html` <a href=${url} target="_blank" rel="noopener noreferrer">${tr('details')} ↗</a>` : nothing}</span>` : nothing; })}</p></div>
        <button type="button" class="text more-words tint" aria-expanded=${String(open)} ?hidden=${!open} @click=${() => this.fold('about', !open)}>${open ? tr('showLess') : tr('readMore')}</button></div>
      ${this.renderVoice(bundle)}
      ${installedVoice ? html`<details class="fold pinned" ?open=${this.opened('pinned')} @toggle=${(event: Event) => this.fold('pinned', (event.target as HTMLDetailsElement).open)}><summary>${tr('voicePinnedDetails')}</summary><p>${tr('voicePinnedHelp')}</p>${parts}</details>` : parts}
      <div class="foot">${this.renderFoot(bundle, rows)}</div></article>`;
  }

  render() {
    const list = this.list, bundle = this.bundle, at = list.findIndex(item => item.id === this.selected), environments = this.context.environments();
    const roles = [...new Set(list.map(roleOf))], ready = this.bundles.filter(item => bundleTone(item) === 'ready').length, needed = this.bundles.filter(item => bundleTone(item) === 'need').length;
    const ghost = (delta: number) => { const item = at < 0 ? null : list[at + delta]; return item ? html`<button type="button" class=${`ghost ${delta > 0 ? 'next' : 'prev'}`} tabindex="-1" aria-hidden="true" @click=${() => this.step(delta)}>${String(item.name).split(' · ')[0]}</button>` : nothing; };
    let last = '';
    return html`<div class="shade"></div><div class="aura" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="top"><span class="name">${tr('name')}</span>
        <awiw-word-menu class="env" quiet .value=${this.environmentId} .label=${`${this.environment?.name || 'ComfyUI'}${environments.length > 1 ? ' ▾' : ''}`} ?disabled=${environments.length < 2}
          .options=${environments.map(item => ({ id: item.id, label: item.name }))} @awiw-pick=${(event: CustomEvent<{ value: string }>) => this.context.select(event.detail.value)}></awiw-word-menu>
        <span class="gap"></span>
        <input class="find" type="search" aria-label=${tr('search')} placeholder=${tr('search')} .value=${this.query} @input=${(event: Event) => { this.query = (event.target as HTMLInputElement).value; this.selected = keepListed(this.list, this.selected); }}>
        <a class="text" href="#activity/all?domain=comfy&scope=comfy-model-downloads">${tr('activity')}</a><a class="text" href="#settings/downloads">${tr('downloadSettings')}</a></div>
      <div class="row"><nav class="roles" aria-label=${tr('bundles')}>${roles.map(role => html`<button type="button" aria-pressed=${String(roleOf(bundle ?? { role: '' } as HubBundle) === role)} @click=${() => { const first = list.find(item => roleOf(item) === role); if (first) this.go(first.id); }}>${tr(role)}</button>`)}</nav>
        <p class="tally" title=${tr('availabilityHelp')}>${this.bundles.length ? html`${tr('ofReady', { ready, total: this.bundles.length })}${needed || this.onlyNeeded ? html` · <button type="button" class="text" aria-pressed=${String(this.onlyNeeded)} @click=${() => { this.onlyNeeded = !this.onlyNeeded; this.selected = keepListed(this.list, this.selected); }}>${this.onlyNeeded ? tr('showAll') : tr('toGetOnly', { count: needed })}</button>` : nothing} · <button type="button" class="text" ?disabled=${this.busy || this.loading} @click=${() => this.refresh()}>${tr('refresh')}</button>` : nothing}</p></div>
      ${this.renderStatus()}
      <section class="stage" aria-label=${tr('bundleDetails')} @wheel=${this.onWheel}>
        ${bundle ? html`${this.leaving.map(item => this.renderHero(item.bundle, `leaving ${item.to}`, `gone-${item.key}`))}${this.renderHero(bundle, `${this.arrived.key ? 'fresh' : ''} ${this.arrived.from}`, this.selected)}`
          : html`<p class="empty">${tr(this.loading ? 'loading' : this.bundles.length && !list.length ? 'noResults' : 'chooseBundle')}</p>`}
      </section>
      ${ghost(-1)}${ghost(1)}
      <nav class="rail" aria-label=${tr('bundles')} @wheel=${this.onWheel}>${list.map(item => { const gap = last && last !== roleOf(item); last = roleOf(item);
        return html`${gap ? html`<span class="railgap"></span>` : nothing}<button type="button" class="tick" data-tone=${bundleTone(item)} aria-pressed=${String(item.id === this.selected)} ?disabled=${this.busy} @click=${() => this.go(item.id)}><i></i><strong title=${item.name}>${item.name} <em>${this.bundleBadge(item)}</em></strong></button>`; })}</nav>
      ${this.review ? reviewWindow(this.review, bundle?.name ?? '', this.busy, () => { if (!this.busy) this.review = null; }, () => void this.start()) : nothing}
      ${this.info ? infoWindow(this.info, this.hub.data?.inventory ?? null, this.info === 'destinations' ? this.rows(bundle ?? { components: [] } as unknown as HubBundle).filter(row => row.included && row.variant) : [], () => { this.info = null; }, destination => this.routing(destination)) : nothing}`;
  }
}
customElements.define('awiw-comfy-model-hub', ComfyModelHub);
declare global { interface HTMLElementTagNameMap { 'awiw-comfy-model-hub': ComfyModelHub } }
