// The launcher screen (#comfy/launcher). It draws what launcherView() works out and keeps only its own memory:
// the unsaved settings (draft), a running action, the output filters, which stretches are open, the open window.
// Data comes from ui/data (one shared poll per environment); the old ComfyUI shell hands over the environments,
// the engine states, notices, the folder window, navigation and the ways to its setup page (see index.ts).
// The windows are drawn into this element's own children (not its shadow root), so the app's notices
// can move into them (src/notifications.js).
import { LitElement, html, render, type PropertyValues } from 'lit';
import { launchOptionsOf, presetAction, type LaunchOptionsValue } from '../../data/comfy-launch-options.ts';
import { checkEnvironment } from '../../data/comfy-environments.ts';
import { launchComfy, recheckEnvironment, runtimeOf, showRun, stopComfy, type RuntimeValue } from '../../data/comfy-runtime.ts';
import { failureOf, isAbort } from '../../data/live.ts';
import type { LaunchConfig } from '../../data/comfy-types.ts';
import { base, motionReduced } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import type { LogFilter } from '../../parts/log-view/lines.ts';
import type { LogLabels } from '../../parts/log-view/log-view.ts';
import type { Question } from '../../parts/question/question.ts';
import '../../parts/dialog/dialog.ts';
import '../../parts/log-view/log-view.ts';
import '../../parts/question/question.ts';
import '../../parts/word-menu/word-menu.ts';
import type { Phrase } from '../../text/phrase.ts';
import { draftFrom, revertedDraft, selectedPreset, unsaved, type ChoiceField } from './draft.ts';
import { boardStyles, environmentBoard } from './environments.ts';
import type { LauncherContext } from './index.ts';
import { launcherStyles } from './styles.ts';
import { clockText, dayText, say, tr } from './text.ts';
import { environmentView, isRemote, launcherView, powerOf, runPhrases, type ButtonId, type Label, type LauncherView, type MigrationMemory, type Power } from './view.ts';
import type { Panel } from './windows.ts';
import './windows.ts';

type LocalView = Extract<LauncherView, { mode: 'local' }>;
/** The open window: one of the settings windows or the environment's details. */
type Open = Panel | 'environment' | '';
const STREAMS = ['all', 'stdout', 'stderr', 'system'];
const label = (value: Label) => 'text' in value ? value.text : tr(value.key);
const phrases = (list: readonly Phrase[]) => list.map(say).join(' · ');

// The room's colours blend over 1.8 s when the state changes; a colour property blends only when registered.
for (const name of ['--glow-1', '--glow-2', '--glow-3', '--state', '--state-ink'])
  try { CSS.registerProperty({ name, syntax: '<color>', inherits: true, initialValue: 'transparent' }); } catch { /* registered before */ }

export class ComfyLauncher extends LitElement {
  static properties = {
    context: { attribute: false }, power: { reflect: true },
    runtime: { state: true }, launch: { state: true }, draft: { state: true }, busy: { state: true }, filter: { state: true },
    openGroups: { state: true }, allOpen: { state: true }, onAt: { state: true }, now: { state: true }, panel: { state: true },
    notice: { state: true }, error: { state: true }, pointed: { state: true }, shellTick: { state: true }, migration: { state: true }, boardOpen: { state: true },
  };
  declare context: LauncherContext;
  /** The state, for the room and the headline colours (the host attribute). */
  declare power: Power | 'remote' | 'none';
  declare runtime: RuntimeValue;
  declare launch: LaunchOptionsValue;
  declare draft: LaunchConfig;
  declare busy: boolean;
  declare filter: LogFilter;
  declare openGroups: ReadonlySet<string>;
  declare allOpen: boolean;
  declare onAt: number | null;
  declare now: number;
  declare panel: Open;
  /** A sentence after an action in a window (folder added, script read). */
  declare notice: string;
  declare error: string;
  /** The past run the pointer is on (its line replaces the runs line). */
  declare pointed: string;
  /** Changes when the shell's environments or engine states change. */
  declare shellTick: number;
  /** Importing from another installation, kept while this environment is shown (the window may close and open again). */
  declare migration: MigrationMemory;
  /** The environment board is open (its word stays lit, as a word whose menu is open). */
  declare boardOpen: boolean;
  #environmentId = '';
  #stops: (() => void)[] = [];
  #clock: ReturnType<typeof setInterval> | undefined;
  #justOn: ReturnType<typeof setTimeout> | undefined;
  #lastPower: Power | '' = '';
  #lastState = '';
  #draftLoaded = false;
  #windows = document.createElement('div');
  #actions = new AbortController();

  constructor() {
    super();
    this.power = 'none'; this.busy = false; this.allOpen = false; this.onAt = null; this.now = Date.now(); this.panel = '';
    this.notice = ''; this.error = ''; this.pointed = ''; this.shellTick = 0; this.boardOpen = false; this.openGroups = new Set();
    this.migration = { open: false, source: '', review: null, selected: new Set(), copy: new Set(), result: null, busy: false };
    this.filter = { level: 'all', stream: 'all', query: '' };
    this.draft = draftFrom();
    this.runtime = runtimeOf('').get(); this.launch = { options: null, error: null };
    this.#windows.slot = 'windows';
  }

  static styles = [base, controls, launcherStyles, boardStyles];

  get #environment() { return this.context.environment(); }

  connectedCallback() {
    super.connectedCallback();
    this.append(this.#windows);
    const environment = this.#environment;
    this.#environmentId = environment?.id ?? '';
    this.#actions = new AbortController();
    if (!environment || isRemote(environment)) return;
    const runtime = runtimeOf(this.#environmentId), options = launchOptionsOf(this.#environmentId);
    this.#stops = [
      runtime.subscribe(value => this.#runtimeChanged(value)),
      options.subscribe(value => this.#optionsChanged(value)),
    ];
    // Another screen may have read these already: show what is known at once, the poll brings the rest.
    this.runtime = runtime.get(); this.#optionsChanged(options.get());
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#actions.abort();
    clearInterval(this.#clock); this.#clock = undefined;
    clearTimeout(this.#justOn); this.#justOn = undefined;
    render('', this.#windows);
  }

  /** The shell's environments or engine states changed (connection checked, default set, built-in installation progress). */
  refreshEnvironment() { this.shellTick++; }

  #runtimeChanged(value: RuntimeValue) {
    this.now = Date.now();
    this.runtime = value;
    const state = value.runtime.state;
    if (value.loaded && state !== this.#lastState) { this.#lastState = state; this.context.runtimeChanged(state); }
  }

  #optionsChanged(value: LaunchOptionsValue) {
    this.launch = value;
    if (value.options && !this.#draftLoaded) { this.#draftLoaded = true; this.draft = draftFrom(value.options.config); }
  }

  /* ---------- state that follows time ---------- */

  protected willUpdate() {
    const environment = this.#environment;
    if (!environment) { this.power = 'none'; return; }
    if (isRemote(environment)) { this.power = 'remote'; return; }
    const power = powerOf({ runtime: this.runtime, options: this.launch, engine: this.context.engine(), onAt: this.onAt, now: this.now });
    // A start became "on" while watched: "Just turned on" for a moment.
    if ((this.#lastPower === 'starting' || this.#lastPower === 'slow') && (power === 'on' || power === 'justOn') && this.onAt === null) {
      this.onAt = this.now;
      clearTimeout(this.#justOn);
      this.#justOn = setTimeout(() => { this.now = Date.now(); }, 2700);
    }
    if ((power === 'starting' || power === 'slow') && this.#lastPower !== 'starting' && this.#lastPower !== 'slow') {
      this.onAt = null; this.allOpen = false; this.openGroups = new Set();
    }
    // While it starts the seconds count every 0.1 s and the room warms up.
    const ticking = power === 'starting' || power === 'slow';
    if (ticking && !this.#clock) this.#clock = setInterval(() => { if (!document.hidden) this.now = Date.now(); }, 100);
    if (!ticking && this.#clock) { clearInterval(this.#clock); this.#clock = undefined; }
    this.power = powerOf({ runtime: this.runtime, options: this.launch, engine: this.context.engine(), onAt: this.onAt, now: this.now });
  }

  #view(): LauncherView {
    return launcherView({
      environment: this.#environment!, engine: this.context.engine(), runtime: this.runtime, options: this.launch, draft: this.draft,
      busy: this.busy, log: { ...this.filter, open: this.openGroups, allOpen: this.allOpen }, onAt: this.onAt, now: this.now,
      returnTo: this.context.returnTo?.href ?? '',
    });
  }

  /* ---------- drawing ---------- */

  render() {
    const environment = this.#environment;
    const ask = html`<div class="ask"><awiw-question no-label=${tr('keep')}></awiw-question></div><slot name="windows"></slot>`;
    // The shell shows its setup page instead of this screen while no environment is registered.
    if (!environment) return '';
    const view = this.#view();
    if (view.mode === 'remote') return html`<div class="room"></div><div class="grain"></div>${this.#top()}<div class="plain">
        <h1>${label(view.name)}</h1>
        <p class="since">${tr('remoteLine', { state: tr(`engine_${view.engine}`), url: view.url })}</p>
        <div class="remote"><h3>${tr('remoteTitle')}</h3><p>${tr('remoteHelp')}</p><p>${tr(view.tokenSaved ? 'remoteTokenSaved' : 'remoteNoToken')}</p></div>
        <div class="acts"><button type="button" class="primary" @click=${() => this.context.editRegistration()}>${tr('remoteEdit')}</button></div>
      </div>${ask}`;
    return html`<div class="room" style="--heat:${view.heat || 1}"></div><div class="grain"></div>
      <div class="page">
        <div class="left">${this.#state(view)}${this.#sentence(view)}${this.#buttons(view)}</div>
        <div class="right">${this.#output(view)}</div>
        ${this.#runs(view)}
      </div>
      ${this.#top()}${ask}`;
  }

  #top() {
    const environment = this.#environment!, returnTo = this.context.returnTo;
    return html`<div class="top">
      <button type="button" class="word env" popovertarget="board" aria-expanded=${this.boardOpen ? 'true' : 'false'} title=${environment.root || environment.url || ''}>${environment.name || tr('title')}</button>
      <div id="board" class="board" popover="auto" @toggle=${(event: ToggleEvent) => { this.boardOpen = event.newState === 'open'; }}>${environmentBoard(this.#environments(), {
        select: id => this.context.select(id), newInstallation: () => this.leave(() => this.context.newInstallation()), addEnvironment: () => this.leave(() => this.context.addEnvironment()),
        details: migration => this.openWindow('environment', migration) })}</div>
      <span class="top-side">
        ${returnTo ? html`<a class="return" href=${returnTo.href}>${returnTo.label}</a>` : ''}
        <button type="button" class="word" ?disabled=${this.busy} @click=${this.#recheck}>${tr('recheck')}</button>
        <button type="button" class="word" @click=${() => this.context.navigate('comfy', 'workspace')}>${tr('workspace')} ↗</button>
      </span></div>`;
  }

  #environments() {
    const context = this.context;
    return environmentView({ environments: context.environments(), heard: id => context.engineHeard(id), currentId: this.#environmentId,
      builtinStatus: context.builtinStatus(), migration: this.migration });
  }

  #state(view: LocalView) {
    const seconds = view.headline.values?.seconds;
    const facts = view.versions ? [view.versions.comfy && `ComfyUI ${view.versions.comfy}`, view.versions.python && `Python ${view.versions.python}`,
      view.versions.torch && `PyTorch ${view.versions.torch}`, view.versions.pid && `PID ${view.versions.pid}`, view.versions.port].filter(Boolean).join(' · ') : '';
    const errors = [...view.notices, ...(this.error && !this.panel ? [{ tone: 'error' as const, phrase: { key: 'runError', values: { message: this.error } } }] : [])];
    return html`<h1 role="status" title=${tr(view.power === 'loading' ? 'status_loading' : this.runtime.runtime.state || 'stopped')}>${tr(view.headline.key)}${seconds !== undefined
        ? html`<span class="sec">${tr('seconds', { seconds })}</span>` : ''}</h1>
      <p class="since">${phrases(view.subline)}</p>
      <p class="facts" title=${this.#environment?.root || ''}>${facts}</p>
      ${errors.map(item => html`<p class=${item.tone === 'error' ? 'error' : 'notice'} role=${item.tone === 'error' ? 'alert' : 'status'}>${say(item.phrase)}</p>`)}`;
  }

  #sentence(view: LocalView) {
    const sentence = view.sentence;
    if (!sentence) return html`<p class="say"></p>`;
    const choice = (field: ChoiceField) => {
      const menu = sentence.choices[field];
      return html`<awiw-word-menu .value=${menu.value} .label=${tr(menu.label)} ?changed=${menu.changed} ?disabled=${this.busy}
          .options=${menu.options.map(option => ({ id: option.id, label: tr(option.label), disabled: option.disabled, note: option.note ? tr(option.note) : '' }))}
          @awiw-pick=${(event: CustomEvent<{ value: string }>) => this.#setDraft({ [field]: event.detail.value })}>
        ${menu.help.length ? html`<hr slot="help">${menu.help.map(phrase => html`<p slot="help">${say(phrase)}</p>`)}` : ''}</awiw-word-menu>`;
    };
    const presets = html`<awiw-word-menu .value=${this.launch.options?.selectedPresetId ?? ''} .label=${label(sentence.preset)} ?disabled=${this.busy}
        .options=${sentence.presets.map(item => ({ id: item.id, label: label(item.label), note: item.isDefault ? tr('default') : '' }))}
        @awiw-pick=${(event: CustomEvent<{ value: string }>) => void this.choosePreset(event.detail.value)}>
      <hr slot="footer"><button slot="footer" type="button" class="manage" @click=${(event: Event) => this.#manage(event)}>${tr('presetActions')}</button>
      <p slot="footer">${tr('presetSheetHelp')}</p></awiw-word-menu>`;
    const word = (text: unknown, changed: boolean, open: () => void) =>
      html`<button type="button" class=${changed ? 'word changed' : 'word'} ?disabled=${this.busy} @click=${open}>${text}</button>`;
    const words: Record<string, unknown> = {
      preset: presets, memory: choice('memory'), attention: choice('attention'), previewMethod: choice('previewMethod'), manager: choice('manager'),
      folders: word(tr('foldersWord', { count: sentence.folders.count }), sentence.folders.changed, () => this.openWindow('paths')),
      advanced: word(html`<code>${sentence.advanced.text || tr('noArgs')}</code>`, sentence.advanced.changed, () => this.openWindow('advanced')),
      // Saved at once, like the old screen: the server keeps "start with AWIW".
      auto: word(tr(sentence.startWithApp ? 'autoOn' : 'autoOff'), false, () => void this.#act(async () => {
        await presetAction(this.#environmentId, { action: 'startWithApp', value: !sentence.startWithApp });
        this.context.toast(tr(sentence.startWithApp ? 'startWithAppOff' : 'startWithAppOn'), { kind: 'success' });
      })),
    };
    // The sentence keeps a word and the mark after it on one line.
    const parts: unknown[] = [], template = tr('say'), pattern = /\{(\w+)\}([,.!?…]?)/g;
    let at = 0;
    for (const match of template.matchAll(pattern)) {
      parts.push(template.slice(at, match.index));
      const part = words[match[1]] ?? match[0];
      parts.push(match[2] ? html`<span class="nb">${part}${match[2]}</span>` : part);
      at = match.index + match[0].length;
    }
    parts.push(template.slice(at));
    return html`<p class="say">${parts}</p>`;
  }

  #manage(event: Event) {
    (event.target as Element).closest('awiw-word-menu')?.close();
    this.openWindow('presets');
  }

  #buttons(view: LocalView) {
    const names: Record<ButtonId, string> = { start: 'start', startOnce: 'startOnce', restart: 'restart', applyRestart: 'applyRestart', stop: 'stop', revert: 'resetDraft', saveAs: 'saveAs' };
    const primary = new Set<ButtonId>(['start', 'startOnce', 'restart', 'applyRestart']);
    return html`<div class="acts">${view.buttons.map(button => html`<button type="button" data-action=${button.id}
        class=${button.primary ? 'primary' : primary.has(button.id) ? 'word' : 'quiet'} ?disabled=${button.disabled} @click=${() => this.#press(button.id)}>${tr(names[button.id])}</button>`)}
      ${view.note ? html`<span class=${view.note.key === 'changeNote' ? 'note changed' : 'note'}>${say(view.note)}</span>` : ''}</div>`;
  }

  #output(view: LocalView) {
    const viewing = view.runs.viewing;
    const labels: LogLabels = {
      all: tr('levelAll'), warnings: tr('warnings'), errors: tr('errors'), find: tr('findOutput'), copy: tr('copyShort'), download: tr('downloadShort'),
      expandAll: tr('unfoldAll'), collapseAll: tr('foldAll'), nodeLink: tr('viewNodeWarnings'), output: tr('logs'),
      seconds: (value: number) => tr('seconds', { seconds: value.toFixed(1) }), lines: (count: number) => tr('lineCount', { count }),
      older: (count: number) => tr('olderHidden', { count }),
    };
    return html`<div class=${viewing ? 'runline on' : 'runline'}>${viewing ? html`<span>${say(viewing)}</span>
        <button type="button" class="word" @click=${() => showRun(this.#environmentId, '')}>${tr('backToCurrent')}</button>` : ''}</div>
      <awiw-log-view .log=${view.log} .filter=${this.filter} .labels=${labels} .say=${say} node-href="#comfy/custom-nodes"
        ?dim=${view.power === 'off' || view.power === 'loading' || view.power === 'interrupted'} ?running=${view.power === 'on' || view.power === 'justOn'}
        .streams=${STREAMS.map(id => ({ id, label: tr(id === 'all' ? 'allStreams' : id) }))}
        @awiw-filter=${(event: CustomEvent<LogFilter>) => { this.filter = event.detail; }}
        @awiw-toggle-group=${(event: CustomEvent<{ id: string }>) => this.#toggleGroup(event.detail.id)}
        @awiw-toggle-all=${() => { this.allOpen = !this.allOpen; this.openGroups = new Set(); }}
        @awiw-copy=${(event: CustomEvent<{ text: string }>) => void this.#copy(event.detail.text)}></awiw-log-view>`;
  }

  #toggleGroup(id: string) {
    if (this.allOpen) { this.allOpen = false; this.openGroups = new Set(); return; }
    const open = new Set(this.openGroups);
    if (open.has(id)) open.delete(id); else open.add(id);
    this.openGroups = open;
  }

  async #copy(text: string) {
    try { await navigator.clipboard.writeText(text); this.context.toast(tr('copied'), { kind: 'success' }); }
    catch (error) { this.context.toast(failureOf(error).message || tr('error'), { kind: 'error' }); }
  }

  #runs(view: LocalView) {
    const pointed = this.pointed ? this.runtime.history.find(run => run.id === this.pointed) : undefined;
    const info = pointed ? runPhrases(pointed, this.runtime.runtime, this.now) : view.runs.info;
    // The first part of a run's line (its time) reads in bold.
    const [first, ...rest] = info;
    const bold = first && (pointed || this.runtime.viewRunId);
    let previous = '';
    return html`<div class="runs">
      <div class="rhead"><p class="rinfo">${bold ? html`<b>${say(first)}</b>${rest.length ? ` · ${phrases(rest)}` : ''}` : phrases(info)}</p>
        <a class="word" href="#activity/all?domain=comfy&scope=comfy-runtime">${tr('activityHistory')}</a></div>
      <div class="ticks" @mouseleave=${() => { this.pointed = ''; }}>${view.runs.marks.map(mark => {
        const day = dayText(mark.startedAt), first = day !== previous; previous = day;
        const classes = ['tick', mark.dayStart && 'day-start', mark.current && 'current', mark.interrupted && 'interrupted', mark.failed && 'failed',
          mark.notReady && 'not-ready', mark.selected && 'selected'].filter(Boolean).join(' ');
        return html`<button type="button" class=${classes} data-day=${first ? day : ''} aria-label=${`${day} ${clockText(mark.startedAt)}`} ?disabled=${this.busy}
          aria-pressed=${mark.selected ? 'true' : 'false'} @mouseenter=${() => { this.pointed = mark.id; }} @focus=${() => { this.pointed = mark.id; }}
          @click=${() => showRun(this.#environmentId, mark.current ? '' : mark.id)}><i style="height:${Math.round(mark.height * 100)}%"></i></button>`;
      })}</div></div>`;
  }

  protected updated(changed: PropertyValues<this>) {
    // The headline arrives when the state changes.
    const power = this.power === 'remote' || this.power === 'none' ? '' : this.power;
    if (power && this.#lastPower && power !== this.#lastPower && !motionReduced())
      this.renderRoot.querySelector('h1')?.animate([{ opacity: 0, transform: 'translateY(14px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'none' }],
        { duration: 520, easing: 'cubic-bezier(.2,.85,.2,1)' });
    this.#lastPower = power;
    if (changed.size) render(this.#windowTemplate(), this.#windows);
  }

  #windowTemplate() {
    const panel = this.panel, details = panel === 'environment' ? this.#environments().details : null;
    const heading = panel === 'environment' ? details?.name ?? '' : panel ? tr({ paths: 'manageFolders', advanced: 'advancedShort', presets: 'presetActions' }[panel]) : '';
    const inside = panel === 'environment' ? details && html`<awiw-environment-window .view=${details} .screen=${this} ?busy=${this.busy}></awiw-environment-window>`
      : panel ? html`<awiw-launcher-window .panel=${panel} .screen=${this} .tick=${this.now + this.shellTick}
          .draft=${this.draft} .options=${this.launch.options} .busy=${this.busy} .notice=${this.notice} .error=${this.error}></awiw-launcher-window>` : '';
    return html`<awiw-dialog ?open=${Boolean(panel)} heading=${heading} close-label=${tr('close')} size=${panel === 'paths' ? 'large' : panel === 'presets' ? 'small' : 'normal'} ?busy=${this.busy}
        action-label=${panel === 'environment' ? tr('checkConnection') : ''} @awiw-action=${this.#checkConnection} @awiw-close=${() => this.closeWindow()}>${inside}<!-- the app's notices (src/notifications.js) are placed after this, so closing a window keeps them --></awiw-dialog>`;
  }

  /* ---------- what the person does ---------- */

  /** One action at a time; its failure shows on the page (and as a notice where the old screen gave one). */
  async #act(task: () => Promise<void>, notify = false) {
    if (this.busy) return;
    this.busy = true; this.error = '';
    const signal = this.#actions.signal;
    try { await task(); }
    catch (error) {
      if (signal.aborted || isAbort(error)) return;
      this.error = failureOf(error).message || tr('error');
      if (notify) this.context.toast(this.error, { kind: 'error' });
    } finally { if (!signal.aborted) this.busy = false; }
  }
  act(task: () => Promise<void>, notify = false) { return this.#act(task, notify); }

  #press(id: ButtonId) {
    const options = this.launch.options, run = this.runtime.runtime;
    if (id === 'revert') { this.#setDraft(revertedDraft(options, run.owned ? this.runtime.detail?.config : undefined)); return; }
    if (id === 'saveAs') { this.openWindow('presets'); return; }
    void this.#act(async () => {
      if (id === 'stop') await stopComfy(this.#environmentId);
      else if (options && run.state !== 'stopping')
        await launchComfy(this.#environmentId, { config: structuredClone(this.draft), presetId: options.selectedPresetId }, id === 'restart' || id === 'applyRestart' ? 'restart' : 'start');
    });
  }

  #setDraft(change: Partial<LaunchConfig>) { this.draft = { ...this.draft, ...change }; }
  setDraft(change: Partial<LaunchConfig>) { this.#setDraft(change); }

  /** Choosing another preset replaces unsaved settings: asked first. */
  async choosePreset(id: string, question?: Question | null) {
    const options = this.launch.options;
    if (!options || id === options.selectedPresetId) return;
    if (unsaved(this.draft, options) && !(await this.ask(tr('discardQuestion'), tr('discardYes'), question))) return;
    await this.#act(async () => { this.useOptions(await presetAction(this.#environmentId, { action: 'select', id })); });
  }

  /** New launch options from a preset action: the draft follows the selected preset. */
  useOptions(options: NonNullable<LaunchOptionsValue['options']>) {
    this.launch = { options, error: null };
    this.draft = draftFrom(selectedPreset(options)?.config ?? options.config);
  }

  ask(text: string, yes: string, question?: Question | null) {
    const asking = question ?? this.renderRoot.querySelector<Question>('.ask awiw-question');
    if (!asking) return Promise.resolve(false);
    asking.text = text; asking.yesLabel = yes; asking.noLabel = tr('keep');
    return asking.ask();
  }

  /** "Check connection" in the details window: a failure is a notice above the window. */
  #checkConnection = async () => {
    try {
      const checked = await checkEnvironment(this.#environmentId);
      this.context.connectionChecked(checked);
      if (checked.error) this.context.toast(checked.error, { kind: 'error' });
    } catch (error) { if (!isAbort(error)) this.context.toast(failureOf(error).message, { kind: 'error' }); }
  };

  async #recheck() {
    const environment = this.#environment;
    if (!environment) return;
    try {
      const checked = await recheckEnvironment(environment.id, isRemote(environment));
      this.context.connectionChecked(checked);
      if (checked.error) this.context.toast(checked.error, { kind: 'error' });
    } catch (error) { if (!isAbort(error)) this.context.toast(failureOf(error).message, { kind: 'error' }); }
  }

  /** Opens a window (closing the board); the details window can open with "import" unfolded. */
  openWindow(panel: Exclude<Open, ''>, migration = false) {
    this.renderRoot.querySelector<HTMLElement>('#board')?.hidePopover();
    this.notice = ''; this.error = ''; this.panel = panel;
    if (migration) this.setMigration({ open: true });
  }
  /** Going to the shell's setup page: the board and any window close first (the page hides this screen, not its windows). */
  leave(go: () => void) {
    this.renderRoot.querySelector<HTMLElement>('#board')?.hidePopover();
    this.closeWindow();
    go();
  }
  setMigration(change: Partial<MigrationMemory>) { this.migration = { ...this.migration, ...change }; }
  closeWindow() { this.panel = ''; this.notice = ''; }
  setNotice(text: string) { this.notice = text; }
  get environmentId() { return this.#environmentId; }
  get environmentRoot() { return this.#environment?.root ?? ''; }
  get runConfig() { return this.runtime.runtime.owned ? this.runtime.detail?.config : undefined; }
  get folderChooser() { return this.context.chooseFolder; }
  get signal() { return this.#actions.signal; }
}
customElements.define('awiw-comfy-launcher', ComfyLauncher);
declare global { interface HTMLElementTagNameMap { 'awiw-comfy-launcher': ComfyLauncher } }
