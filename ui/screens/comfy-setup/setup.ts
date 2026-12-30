// The setup screen: choose how to connect ComfyUI, register an installed one (analyse, check, save), the manual
// guide, and the built-in installation (review → start → progress → cancel → retry after a failure → done).
// It draws what setupView() works out and keeps only its own memory: the typed fields, the analysis, the review,
// which job is shown, which folds are open. Installation data comes from ui/data/comfy-setup.ts (one reader per job).
import { LitElement, html, nothing, type PropertyValues } from 'lit';
import { cancelManaged, inspectFolder, managedInfo, managedJobOf, prepareDefault, readSystem, registerEnvironment, reviewManaged, startManaged,
  type ManagedInfoValue, type ManagedJobValue } from '../../data/comfy-setup.ts';
import type { Inspection, ManagedJob, ManagedReview, SetupIssue, SystemInfo } from '../../data/comfy-types.ts';
import { isAbort } from '../../data/live.ts';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { factsStyles } from '../../parts/facts.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import '../../parts/folder-field/folder-field.ts';
import type { SetupContext } from './index.ts';
import { factList, managedPage, type ManagedHandlers } from './managed.ts';
import { setupStyles } from './styles.ts';
import { bytes, issueText, tr } from './text.ts';
import { anotherFolderForm, finishedInstall, jobToShow, managedDefaults, managedFormOf, resumeForm, setupView, waitBeforeInstall,
  type ManagedFormText, type SetupBusy, type SetupButton, type SetupMode, type SetupView } from './view.ts';

type Existing = { id: string; ownership: string; path: string; name: string; python: string; pythonScope: string; port: string;
  inspection: Inspection | null; inspectedPath: string; inspectedPython: string };
const emptyExisting = (): Existing => ({ id: '', ownership: 'external', path: '', name: '', python: '', pythonScope: '', port: '8188', inspection: null, inspectedPath: '', inspectedPython: '' });

export class ComfySetup extends LitElement {
  static properties = {
    context: { attribute: false }, mode: { state: true }, busy: { state: true }, error: { state: true }, existing: { state: true },
    diskPath: { state: true }, system: { state: true }, info: { state: true }, jobValue: { state: true }, form: { state: true },
    review: { state: true }, reviewForm: { state: true }, jobId: { state: true }, tick: { state: true },
  };
  declare context: SetupContext;
  declare mode: SetupMode;
  declare busy: SetupBusy;
  declare error: string;
  declare existing: Existing;
  declare diskPath: string;
  declare system: SystemInfo | null;
  /** The installation options as read since this screen showed them (null: not read yet). */
  declare info: ManagedInfoValue | null;
  declare jobValue: ManagedJobValue;
  declare form: ManagedFormText;
  declare review: ManagedReview | null;
  declare reviewForm: ReturnType<typeof managedFormOf> | null;
  declare jobId: string;
  /** Changes when a review expires, so the install word turns off at that moment. */
  declare tick: number;
  /** Folds the person opened (kept while the screen redraws). */
  #open = new Set<string>();
  /** Installs this screen already opened when they finished (F2: once per job). */
  #opened = new Set<string>();
  #lastJob: ManagedJob | null = null;
  #stopInfo: (() => void) | null = null;
  #stopJob: (() => void) | null = null;
  #watchedJob = '';
  #expiry: ReturnType<typeof setTimeout> | undefined;
  /** Bumped when the mode changes or the screen leaves: an answer from before is dropped. */
  #generation = 0;
  #picking: AbortController | null = null;
  #wantedEnvironment = '';
  #builtinFromLauncher = false;
  /** Set on the first showing; a page shown again keeps what it held. */
  #started = false;

  constructor() {
    super();
    this.mode = 'choice'; this.busy = ''; this.error = ''; this.existing = emptyExisting(); this.diskPath = ''; this.system = null;
    this.info = null; this.jobValue = { job: null, error: null }; this.form = { target: '', name: '', port: '', profile: '' };
    this.review = null; this.reviewForm = null; this.jobId = ''; this.tick = 0;
  }

  static styles = [base, controls, factsStyles, setupStyles];

  connectedCallback() {
    super.connectedCallback();
    if (this.#started) { this.#watchManaged(this.mode === 'managed'); this.#watchJob(); return; }
    this.#started = true;
    const entry = this.context.entry;
    if (entry.mode === 'existing') {
      const environment = entry.environment;
      let port = '8188';
      try { const url = new URL(environment.url ?? ''); port = url.port || (url.protocol === 'https:' ? '443' : '80'); } catch { /* no address */ }
      const path = environment.root ?? '';
      this.existing = { ...emptyExisting(), id: environment.id, ownership: environment.ownership === 'internal' ? 'internal' : 'external',
        path, name: environment.name ?? '', python: environment.python ?? '', pythonScope: path.trim(), port };
    } else if ('builtinOf' in entry) {
      this.#wantedEnvironment = entry.builtinOf; this.#builtinFromLauncher = true;
    }
    this.#setMode(entry.mode);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#generation++;
    this.#picking?.abort(); this.#picking = null;
    this.#watchManaged(false);
    clearTimeout(this.#expiry);
  }

  protected updated(changed: PropertyValues<this>) {
    if (changed.has('jobId') || changed.has('mode')) this.#watchJob();
    if (changed.has('review')) this.#scheduleExpiry();
  }

  /* ---------- what is shown ---------- */

  get #view(): SetupView {
    const { existing, info, jobValue } = this, job = this.#currentJob();
    return setupView({
      mode: this.mode, returnTo: this.context.returnTo?.href ?? '', busy: this.busy, error: this.error, now: Date.now(),
      entry: { editing: Boolean(existing.id), builtinFromLauncher: this.#builtinFromLauncher, fromLauncher: this.context.fromLauncher },
      existing: { ...existing },
      system: this.system,
      managed: { info: info?.info ?? null, infoError: info?.error?.message ?? '', form: this.form, review: this.review, reviewForm: this.reviewForm,
        job, jobError: job && jobValue.job?.id === job.id ? jobValue.error?.message ?? '' : '' },
    });
  }

  /** The shown job: its live read when there is one, else the server's list. */
  #currentJob(): ManagedJob | null {
    if (!this.jobId) return null;
    const live = this.jobValue.job;
    return live?.id === this.jobId ? live : this.info?.info?.jobs.find(job => job.id === this.jobId) ?? null;
  }

  render() {
    const view = this.#view, back = view.back, returnTo = this.context.returnTo;
    return html`<div class="page">
      ${back.toEnvironment || back.toWork ? html`<nav>
        ${back.toEnvironment ? html`<button type="button" class="back" @click=${() => this.context.back()}>${tr('backToEnvironment')}</button>` : nothing}
        ${back.toWork && returnTo ? html`<a class="back" href=${returnTo.href}>${returnTo.label}</a>` : nothing}</nav>` : nothing}
      <div class="sheet" aria-busy=${view.busy ? 'true' : 'false'}>
        ${back.chooseAgain ? html`<div class="again"><button type="button" class="back" ?disabled=${view.busy} @click=${() => this.#setMode('choice')}>${tr('back')}</button></div>` : nothing}
        ${view.error ? html`<p class="error" role="alert">${view.error}</p>` : nothing}
        ${view.choice ? this.#choice(view.choice) : view.existing ? this.#existing(view.existing) : view.guide ? this.#guide(view.guide)
          : view.managed ? managedPage(view.managed, this.#managedHandlers()) : nothing}
      </div></div>`;
  }

  /** A word or the lime button from the view, acting through `act`. */
  button = (button: SetupButton) => html`<button type="button" class=${button.primary ? 'primary' : 'word'} data-action=${button.id} data-value=${button.value ?? nothing}
    ?disabled=${button.disabled} @click=${() => void this.#act(button.id, button.value ?? '')}>${tr(button.label)}</button>`;

  /** A fold whose open state survives redrawing. */
  fold = (key: string, title: string, content: unknown) => html`<details class="fold" ?open=${this.#open.has(key)}
    @toggle=${(event: Event) => { if ((event.target as HTMLDetailsElement).open) this.#open.add(key); else this.#open.delete(key); }}>
    <summary>${title}</summary>${content}</details>`;

  issues = (list: readonly SetupIssue[] | undefined) => list?.length
    ? this.fold('issues', tr('issues'), html`<ul class="dots">${list.map(issue => html`<li>${issueText(issue)}</li>`)}</ul>`) : nothing;

  #choice(view: NonNullable<SetupView['choice']>) {
    const [managed, existing, guide] = view.buttons;
    const big = (button: SetupButton, help: string) => html`<button type="button" class="choice" data-action=${button.id} data-value=${button.value ?? nothing} ?disabled=${button.disabled}
      @click=${() => void this.#act(button.id, button.value ?? '')}><strong>${tr(button.label)}</strong><span>${tr(help)}</span></button>`;
    return html`<header><h2>${tr('title')}</h2><p>${tr('intro')}</p></header>
      <p class="notice">${tr('builtinRequired')}</p>
      <div class="choices">${big(managed, 'managedChoiceHelp')}${big(existing, 'existingHelp')}</div>
      <div class="manual">${this.button(guide)}<small>${tr('guideHelp')}</small></div>`;
  }

  #existing(view: NonNullable<SetupView['existing']>) {
    const { existing, busy } = this, info = existing.inspection, [, inspect, register] = view.buttons;
    const field = (key: 'name' | 'python' | 'port', label: string, attributes: { type?: string; min?: number; list?: string; maxlength?: number }) => html`
      <label class="field"><span>${tr(label)}</span><input .value=${existing[key]} type=${attributes.type ?? 'text'} min=${attributes.min ?? nothing} max=${attributes.type ? 65535 : nothing}
        step=${attributes.type ? 1 : nothing} list=${attributes.list ?? nothing} maxlength=${attributes.maxlength ?? nothing} autocomplete="off" spellcheck="false"
        ?disabled=${Boolean(busy)} @input=${(event: Event) => this.#typeExisting(key, (event.target as HTMLInputElement).value)}></label>`;
    const nodes = info?.customNodes ?? {}, packages = tr('packages', { total: nodes.total ?? 0, disabled: nodes.disabled ?? 0 }), launch = info?.launch ?? {};
    const paths = info?.paths ?? {};
    const details = info ? html`
      ${factList((['models', 'input', 'output', 'user', 'customNodes'] as const).map(key => ({ label: tr(key), value: paths[key] ?? '' })))}
      ${paths.extraModelConfigs?.length ? html`<h4>${tr('extraConfigs')}</h4><ul>${paths.extraModelConfigs.map(item => html`<li><code>${item.path}</code></li>`)}</ul>
        <small>${tr('configNote')}</small>` : nothing}
      <p>${packages}</p>
      <ul class="packages">${(nodes.packages ?? []).map(item => html`<li><span>${item.name}</span><small>${tr(item.disabled ? 'disabled' : 'enabled')}</small></li>`)}</ul>
      ${nodes.truncated ? html`<small>${tr('truncated')}</small>` : nothing}
      ${launch.scripts?.length || launch.flags?.length ? html`<h4>${tr('launchInfo')}</h4><small>${tr('launchNote')}</small>
        ${launch.flags?.length ? html`<pre>${launch.flags.join(' ')}</pre>` : nothing}
        ${(launch.scripts ?? []).map(script => html`<details class="fold"><summary>${script.name}</summary><code>${script.path}</code><pre>${script.text ?? ''}</pre></details>`)}` : nothing}` : nothing;
    return html`<header><h2>${tr(view.title)}</h2><p>${tr('pathHint')}</p></header>
      ${view.externalWarning ? html`<p class="notice">${tr('externalSupportWarning')}</p>` : nothing}
      <div class="path">
        <awiw-folder-field .value=${existing.path} label=${tr('path')} placeholder=${tr('pathPlaceholder')} browse-label=${tr('browse')} pick-title=${tr('path')}
          ?disabled=${Boolean(busy)} .choose=${this.#choose} @awiw-input=${(event: CustomEvent<{ value: string }>) => this.#typeExisting('path', event.detail.value)}
          @awiw-submit=${() => void this.#act('inspect')}></awiw-folder-field>
        ${this.button(inspect)}</div>
      ${view.state === 'inspecting' ? html`<small role="status">${tr('analyzing')}</small>` : nothing}
      ${info ? html`<section class="inspection">
        <div class="headline"><h3>${tr('analyzed')}</h3><span class="status">${tr(view.installationType)}</span></div>
        ${factList([{ label: tr('root'), value: info.root }, { label: tr('version'), value: info.version ?? '' }, { label: tr('python'), value: info.python.path ?? '' },
          { label: tr('customNodes'), value: packages }])}
        ${view.pythonMissing ? html`<p class="notice" role="status">${tr('pythonMissing')}</p>` : nothing}
        ${field('name', 'name', { maxlength: 160 })}
        <div class="folds">
          ${this.fold('advanced', tr('advanced'), html`<div class="advanced">${field('python', 'python', { list: 'python-options' })}
            <datalist id="python-options">${(info.python.candidates ?? []).map(item => html`<option value=${item.path}>${item.source}</option>`)}</datalist>
            <small>${tr('pythonHelp')}</small>${this.button({ ...inspect, primary: false, label: 'analyze' })}
            <div class="advanced">${field('port', 'port', { type: 'number', min: 1 })}${view.portWrong ? html`<p class="notice">${tr('portWrong', { from: 1 })}</p>` : html`<small>${tr('portHelp')}</small>`}</div></div>`)}
          ${this.fold('details', tr('details'), details)}
          ${this.issues(info.issues)}
        </div>
        ${view.staleWarning ? html`<p class="notice">${tr('reanalyze')}</p>` : nothing}
        <div class="toolbar">${register ? this.button(register) : nothing}<small>${tr('registrationHelp')}</small></div>
      </section>` : nothing}`;
  }

  #guide(view: NonNullable<SetupView['guide']>) {
    const system = this.system, [, check, installed] = view.buttons, busy = Boolean(this.busy);
    const link = (url: string, label: string) => html`<a class="out" href=${url} target="_blank" rel="noopener noreferrer">${tr(label)}</a>`;
    const recommendation = system?.recommendation, accelerator = ({ nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', apple: 'Apple Silicon', cpu: 'CPU' } as Record<string, string>)[recommendation?.accelerator ?? ''];
    const target = [accelerator, system?.gpus.find(gpu => gpu.vendor === recommendation?.accelerator)?.name].filter(Boolean).join(' · ');
    const hardware = system ? html`
      ${factList([
        { label: tr('os'), value: [system.osName || system.platform, system.arch].filter(Boolean).join(' · ') },
        { label: tr('cpu'), value: [system.cpu?.name, system.cpu?.cores ? tr('cores', { count: system.cpu.cores }) : ''].filter(Boolean).join(' · ') },
        { label: tr('ram'), value: bytes(system.memory?.totalBytes) },
        { label: tr('disk'), value: system.storage ? tr('freeDisk', { free: bytes(system.storage.freeBytes), total: bytes(system.storage.totalBytes) }) : '' }])}
      ${system.storage?.path ? html`<code>${system.storage.path}</code>` : nothing}
      <h4>${tr('gpus')}</h4>
      ${system.gpus.length ? system.gpus.map(gpu => html`<article class="gpu"><strong>${gpu.name || tr('unknown')}</strong>
        ${factList([{ label: tr('vram'), value: bytes(gpu.vramBytes) }, { label: tr('driver'), value: gpu.driverVersion ?? '' }])}</article>`) : html`<p>${tr('unknown')}</p>`}
      ${this.issues(system.issues)}` : nothing;
    return html`<header><h2>${tr('guideTitle')}</h2></header>
      <section><h3>${tr('systemStep')}</h3><p>${tr('systemHelp')}</p>
        ${this.fold('disk', tr('diskPath'), html`<awiw-folder-field .value=${this.diskPath} label=${tr('diskPath')} browse-label=${tr('browse')} pick-title=${tr('diskPath')}
          ?disabled=${busy} .choose=${this.#choose} @awiw-input=${(event: CustomEvent<{ value: string }>) => { this.diskPath = event.detail.value; }}></awiw-folder-field>
          <small>${tr('diskHelp')}</small>`)}
        <div class="toolbar">${this.button(check)}</div>
        ${view.state === 'checking' ? html`<p role="status">${tr('systemChecking')}</p>` : nothing}
        ${system ? html`<section class="recommendation"><small>${tr('recommendation')}</small>
          <h3>${tr({ portable: 'methodPortable', manual: 'methodManual', review: 'methodReview' }[view.method] ?? 'methodReview')}</h3>
          ${target ? html`<p><small>${tr('detectedTarget', { target })}</small></p>` : nothing}
          <p>${tr(view.reason)}</p>${link(view.guideUrl, 'officialGuide')}${this.fold('hardware', tr('hardware'), hardware)}</section>` : nothing}
      </section>
      <section><h3>${tr('installStep')}</h3>
        ${system ? html`<ol class="numbered">${view.steps.map(key => html`<li>${tr(key)}</li>`)}</ol>` : html`<p>${tr('guideUnscanned')}</p>`}
        <div class="toolbar">${link(view.links.portable, 'officialPortable')}${link(view.links.manual, 'officialManual')}
          ${view.manualLinks ? html`${link(view.manualLinks.python, 'officialPython')}${link(view.manualLinks.gpu, 'officialGpu')}` : nothing}</div>
      </section>
      <section><h3>${tr('registerStep')}</h3><p>${tr('afterInstall')}</p>
        <button type="button" class="next" data-action=${installed.id} ?disabled=${installed.disabled} @click=${() => void this.#act(installed.id)}>${tr(installed.label)}</button></section>`;
  }

  #managedHandlers(): ManagedHandlers {
    return {
      button: this.button, fold: this.fold, choose: this.#chooseParent, form: this.form, busy: Boolean(this.busy),
      profiles: this.info?.info?.profiles ?? [],
      type: (key, value) => { this.form = { ...this.form, [key]: value }; },
      act: (id, value) => void this.#act(id, value),
    };
  }

  /* ---------- folders ---------- */

  #choose: ChooseFolder = request => this.context.chooseFolder(request);
  /** The installation folder: the chosen parent with a "native" folder for ComfyUI and its Python inside (A44). */
  #chooseParent: ChooseFolder = async request => {
    const folder = await this.context.chooseFolder({ ...request, title: tr('managedParent') });
    return folder ? `${folder.replace(/[\\/]+$/, '')}${folder.includes('\\') ? '\\' : '/'}native` : folder;
  };

  #typeExisting(key: 'path' | 'name' | 'python' | 'port', value: string) {
    this.existing = { ...this.existing, [key]: value, ...(key === 'python' ? { pythonScope: this.existing.path.trim() } : {}) };
  }

  /* ---------- the installation's data ---------- */

  #setMode(mode: SetupMode) {
    this.#generation++;
    this.#picking?.abort(); this.#picking = null;
    this.mode = mode; this.error = '';
    if (mode === 'managed') this.info = null;
    this.#watchManaged(mode === 'managed');
  }

  #watchManaged(on: boolean) {
    if (!on) { this.#stopInfo?.(); this.#stopInfo = null; this.#stopJob?.(); this.#stopJob = null; this.#watchedJob = ''; return; }
    if (this.#stopInfo) return;
    this.#stopInfo = managedInfo.subscribe(value => this.#infoChanged(value));
  }

  #infoChanged(value: ManagedInfoValue) {
    this.info = value;
    const info = value.info;
    if (!info) return;
    if (!this.form.target) this.form = managedDefaults(info);
    this.jobId = jobToShow(info, { jobId: this.jobId, environmentId: this.#wantedEnvironment, builtin: this.#builtinFromLauncher });
    this.#jobShown();
  }

  /** Follows the shown job (read every 1.5 s while it runs) — the only reader of an installation job. */
  #watchJob() {
    const id = this.mode === 'managed' ? this.jobId : '';
    if (id === this.#watchedJob) return;
    this.#stopJob?.(); this.#stopJob = null; this.#watchedJob = id;
    if (!id) return;
    const live = managedJobOf(id);
    this.jobValue = live.get();
    this.#jobShown();
    this.#stopJob = live.subscribe(value => { this.jobValue = value; this.#jobShown(); });
  }

  /** F2: an installation seen running opens once when it finishes. */
  #jobShown() {
    const job = this.#currentJob(), done = finishedInstall(this.#lastJob, job, this.#opened);
    this.#lastJob = job;
    if (done) void this.#openInstalled(done.jobId, done.environmentId);
  }

  async #openInstalled(jobId: string, environmentId: string) {
    this.#opened.add(jobId);
    try { await this.context.open(environmentId); this.context.toast(tr('connectionSaved')); }
    catch (error) { this.#opened.delete(jobId); if (!isAbort(error)) this.error = (error as Error).message || tr('requestFailed'); }
  }

  #scheduleExpiry() {
    clearTimeout(this.#expiry);
    const expires = typeof this.review?.expiresAt === 'number' ? this.review.expiresAt : Date.parse(String(this.review?.expiresAt ?? ''));
    if (Number.isFinite(expires)) this.#expiry = setTimeout(() => { this.tick++; }, Math.max(0, expires - Date.now()));
  }

  /** Reads the options (and the shown job) again; the words wait until the answer is in. */
  async #refresh() {
    const answered = new Promise<void>(resolve => { const stop = managedInfo.subscribe(() => { stop(); resolve(); }); });
    managedInfo.nudge();
    if (this.jobId) managedJobOf(this.jobId).nudge();
    await answered;
  }

  /* ---------- actions ---------- */

  /** One action at a time; its failure is the error line. An answer after the mode changed is dropped. */
  async #task(kind: SetupBusy, work: (current: () => boolean) => Promise<void>) {
    if (this.busy) return;
    const generation = this.#generation;
    this.busy = kind; this.error = '';
    try { await work(() => generation === this.#generation); }
    catch (error) { if (generation === this.#generation && !isAbort(error)) this.error = (error as Error).message || tr('requestFailed'); }
    finally { if (generation === this.#generation) this.busy = ''; }
  }

  /** The server's list of jobs, the shown one as last read. */
  #jobs() {
    const current = this.#currentJob();
    return (this.info?.info?.jobs ?? []).map(job => job.id === current?.id ? current : job);
  }

  #accept(job: ManagedJob) {
    this.jobId = job.id; this.review = null; this.reviewForm = null;
    if (job.status === 'complete' && job.environmentId && !this.#opened.has(job.id)) void this.#openInstalled(job.id, job.environmentId);
  }

  async #act(id: string, value = '') {
    if (this.busy) return;
    this.error = '';
    const existing = this.existing;
    if (id === 'mode') this.#setMode(value as SetupMode);
    else if (id === 'inspect') {
      const path = existing.path.trim(), python = existing.pythonScope === path ? existing.python.trim() : '';
      if (!path) { this.error = tr('needsPath'); return; }
      await this.#task('inspect', async current => {
        const info = await inspectFolder(path, python);
        if (!current()) return;
        const next = { ...this.existing, inspection: info, inspectedPath: path, python: info.python.path || python, pythonScope: path };
        next.inspectedPython = next.python.trim();
        if (!next.name.trim()) next.name = String(info.root || path).replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) || 'ComfyUI';
        const port = info.launch?.port;
        if (!next.id && Number.isInteger(port) && port! > 0 && port! <= 65535) next.port = String(port);
        if (!info.python.exists) this.#open.add('advanced');
        this.existing = next;
      });
    } else if (id === 'register') {
      const info = existing.inspection!;
      await this.#task('register', async current => {
        const saved = await registerEnvironment({ ...(existing.id ? { id: existing.id } : {}), name: existing.name.trim(), root: info.root, python: existing.python.trim(),
          url: `http://127.0.0.1:${Number(existing.port)}`, setup: { installationType: info.installationType, version: info.version, paths: info.paths } });
        if (!current()) return;
        await this.context.open(saved.id);
        this.context.toast(tr('connectionSaved'));
      });
    } else if (id === 'system') await this.#task('system', async current => { const system = await readSystem(this.diskPath.trim()); if (current()) this.system = system; });
    else if (id === 'installed') {
      this.#setMode('existing');
      const picking = this.#picking = new AbortController();
      this.busy = 'browse';
      try {
        const folder = await this.context.chooseFolder({ title: tr('path'), initialPath: this.existing.path.trim(), signal: picking.signal });
        if (folder && !picking.signal.aborted) this.#typeExisting('path', folder);
      } catch (error) { if (!picking.signal.aborted && !isAbort(error)) this.error = (error as Error).message || tr('requestFailed'); }
      finally { if (this.#picking === picking) { this.#picking = null; this.busy = ''; } }
    }
    else if (id === 'managed-load' || id === 'managed-refresh') await this.#task('managed-load', () => this.#refresh());
    else if (id === 'managed-review') await this.#task('managed-review', async current => {
      const form = managedFormOf(this.form), review = await reviewManaged(form);
      if (current()) { this.review = review; this.reviewForm = form; }
    });
    else if (id === 'managed-resume') {
      const info = this.info?.info, job = this.#jobs().find(item => item.id === value);
      if (!info || !job) return;
      const wait = waitBeforeInstall(this.#jobs(), value);
      if (wait) { this.error = tr(wait); return; }
      this.form = resumeForm(job, info);
      const form = managedFormOf(this.form);
      await this.#task('managed-review', async current => { const review = await reviewManaged({ resumeJobId: value }); if (current()) { this.review = review; this.reviewForm = form; } });
    } else if (id === 'managed-start') {
      const review = this.review!;
      const wait = waitBeforeInstall(this.#jobs(), review.resumeJobId ?? '');
      if (wait) { this.error = tr(wait); return; }
      await this.#task('managed-start', async current => { const job = await startManaged(review.reviewId); if (current()) this.#accept(job); });
    } else if (id === 'managed-default') await this.#task('managed-start', async current => { const job = await prepareDefault(); if (current()) this.#accept(job); });
    else if (id === 'managed-accelerator-retry') await this.#task('managed-accelerator-retry', async current => { const job = await prepareDefault(true); if (current()) this.jobId = job.id; });
    else if (id === 'managed-cancel') await this.#task('managed-cancel', async () => { await cancelManaged(this.jobId); });
    else if (id === 'managed-open') { const job = this.#currentJob(); if (job?.environmentId) await this.#task('managed-job', () => this.#openInstalled(job.id, job.environmentId!)); }
    else if (id === 'managed-new') {
      const info = this.info?.info;
      if (!info) return;
      const wait = waitBeforeInstall(this.#jobs(), '');
      if (wait) { this.error = tr(wait); return; }
      this.jobId = ''; this.review = null; this.reviewForm = null; this.form = anotherFolderForm(this.form, info);
    } else if (id === 'managed-job') { this.review = null; this.reviewForm = null; this.jobId = value; }
  }
}
customElements.define('awiw-comfy-setup', ComfySetup);
declare global { interface HTMLElementTagNameMap { 'awiw-comfy-setup': ComfySetup } }
