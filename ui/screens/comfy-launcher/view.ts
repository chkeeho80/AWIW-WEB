// Everything the launcher shows, worked out in one place from the data and the screen's own memory.
// No document, clock or server here: the drawing reads this and decides nothing again.
import type { EngineState, EnvironmentRow, LaunchConfig, MigrationResult, MigrationReview, PastRun } from '../../data/comfy-types.ts';
import type { LaunchOptionsValue } from '../../data/comfy-launch-options.ts';
import { logFileUrl, type RuntimeValue } from '../../data/comfy-runtime.ts';
import { copyText, filtering, levelCount, lineMatches, logLines, type LogFilter, type LogLine } from '../../parts/log-view/lines.ts';
import type { LogGroup, LogState } from '../../parts/log-view/log-view.ts';
import type { Phrase } from '../../text/phrase.ts';
import { CHOICE_FIELDS, changedFields, choicesOf, managedSage, modelFolders, selectedPreset, unsaved, type ChoiceField } from './draft.ts';
import { startupStretches, stretchTitle } from './startup.ts';

export type Power = 'loading' | 'off' | 'interrupted' | 'elsewhere' | 'starting' | 'startingElsewhere' | 'slow'
  | 'justOn' | 'on' | 'stopping' | 'failed';
export type ButtonId = 'start' | 'startOnce' | 'restart' | 'applyRestart' | 'stop' | 'revert' | 'saveAs';
type Button = { id: ButtonId; primary: boolean; disabled: boolean };
/** A name the server gave, or a text key when there is none. */
export type Label = { text: string } | { key: string };
type ChoiceMenu = {
  value: string; label: string; changed: boolean;
  options: { id: string; label: string; disabled: boolean; note: string }[];
  help: Phrase[];
};

type LauncherInput = {
  environment: EnvironmentRow;
  engine: EngineState;
  runtime: RuntimeValue;
  options: LaunchOptionsValue;
  draft: LaunchConfig;
  /** An action is running; every button waits. */
  busy: boolean;
  log: LogFilter & { open: ReadonlySet<string>; allOpen: boolean };
  /** When the screen saw a start become "on" (null when it did not). */
  onAt: number | null;
  now: number;
  /** `?returnTo=` of the address: the work screen that sent the person here. */
  returnTo: string;
};

const JUST_ON_MS = 2600, SHOWN_LINES = 400, PINNED = 3;
const seconds = (from: string | undefined, to: string | number | undefined) => from ? Math.max(0, (new Date(to ?? from).getTime() - new Date(from).getTime()) / 1000) : 0;
export const isRemote = (environment: EnvironmentRow) => Boolean(environment.url && !environment.root);

/** The usual time from start to ready: the middle of the last nine, at least 3 s, 12 s before any. */
function usualStart(history: readonly PastRun[]) {
  const times = history.filter(run => run.readyAt && run.startedAt).slice(0, 9).map(run => seconds(run.startedAt, run.readyAt)).sort((a, b) => a - b);
  return times.length ? Math.max(3, times[Math.floor(times.length / 2)]) : 12;
}

// On, starting and failed are the app's one engine state, so this screen and every other mark agree.
// The process's own state adds what the engine cannot know: stopping, a run up but not answering yet, who started it.
export function powerOf({ runtime, options, engine, onAt, now }: Pick<LauncherInput, 'runtime' | 'options' | 'engine' | 'onAt' | 'now'>): Power {
  if (!runtime.loaded || !options.options) return 'loading';
  const { state, owned } = runtime.runtime;
  if (state === 'stopping') return 'stopping';
  if (engine === 'ready') return !owned ? 'elsewhere' : onAt !== null && now - onAt < JUST_ON_MS ? 'justOn' : 'on';
  if (engine === 'starting' || ['starting', 'starting-slow', 'running'].includes(state))
    return !owned ? 'startingElsewhere' : state === 'starting-slow' ? 'slow' : 'starting';
  if (engine === 'failed') return 'failed';
  return state === 'interrupted' ? 'interrupted' : 'off';
}

const HEADLINES: Record<Power, string> = { loading: 'status_loading', off: 'headOff', interrupted: 'headInterrupted', elsewhere: 'headElsewhere',
  starting: 'headStarting', startingElsewhere: 'headStarting', slow: 'headStarting', justOn: 'headJustOn', on: 'headOn', stopping: 'headStopping', failed: 'headFailed' };

function buttons(power: Power, owned: boolean, changes: number, draftUnsaved: boolean, busy: boolean, loaded: boolean): Button[] {
  const make = (id: ButtonId, primary = false, disabled = false): Button => ({ id, primary, disabled: busy || disabled });
  const saveAs = make('saveAs', false, !loaded);
  if (owned && (power === 'on' || power === 'justOn'))
    return changes ? [make('applyRestart', true), make('revert'), saveAs] : [make('restart'), make('stop'), ...(draftUnsaved ? [saveAs] : [])];
  if (owned && (power === 'starting' || power === 'slow')) return [make('stop')];
  // F1: a ComfyUI that AWIW did not start cannot be started or stopped here; the server would refuse (port in use).
  if (power === 'stopping' || power === 'elsewhere' || power === 'startingElsewhere') return [];
  return [make(draftUnsaved ? 'startOnce' : 'start', true, !loaded), ...(draftUnsaved ? [make('revert'), saveAs] : [])];
}

function choiceMenu(field: ChoiceField, input: LauncherInput, changed: boolean): ChoiceMenu {
  const options = input.options.options, value = input.draft[field], sage = managedSage(options);
  const labelOf = (id: string) => field === 'attention' && id === 'sage' && sage ? 'sage2' : field === 'previewMethod' ? `preview_${id}` : id;
  return {
    value, label: labelOf(value), changed,
    options: choicesOf(field, options).map(item => ({
      id: item.id, label: labelOf(item.id), disabled: !item.available,
      note: item.available ? '' : sage && field === 'attention' && item.id === 'sage' && item.flagSupported === true && item.dependencyReady === false ? 'sageSetupRequired' : 'unsupported',
    })),
    help: choiceHelp(field, input.draft, options),
  };
}

function choiceHelp(field: ChoiceField, draft: LaunchConfig, options: LaunchOptionsValue['options']): Phrase[] {
  const advanced = draft.advancedArguments || '', capabilities = options?.capabilities, help: Phrase[] = [];
  if (field === 'memory') {
    const dynamicOff = ['conserve_vram', 'dynamic_off'].includes(draft.memory) || /(?:^|\s)--disable-dynamic-vram(?:\s|=|$)/.test(advanced);
    const key = draft.memory === 'cpu' ? 'memoryCpuHelp' : dynamicOff ? 'memoryConserveHelp'
      : ['automatic', 'normal_vram'].includes(draft.memory) ? 'memoryVideoHelp' : ['high_vram', 'gpu_only'].includes(draft.memory) ? 'memoryResidentHelp' : '';
    if (key) help.push({ key });
  }
  if (field === 'previewMethod') help.push({ key: /(?:^|\s)--preview-method(?:\s|=|$)/.test(advanced) ? 'previewAdvancedHelp'
    : draft.previewMethod === 'taesd' ? 'previewTinyHelp' : draft.previewMethod === 'default' ? 'previewDefaultHelp' : 'previewHelp' });
  if (field === 'attention' && managedSage(options) && capabilities?.attention?.find(item => item.id === 'sage')?.flagSupported === true) {
    const sageMode = capabilities.attention.find(item => item.id === 'sage'), sage = capabilities.accelerators?.sage;
    const key = sageMode?.dependencyReady === true && sage?.status === 'ready' ? 'sageReadyHelp' : ['queued', 'running'].includes(sage?.status ?? '') ? 'sagePreparingHelp'
      : sage?.status === 'failed' ? 'sageFailedHelp' : sage?.status === 'unsupported' ? 'sageUnsupportedHelp' : 'sageSetupHelp';
    help.push({ key, values: { version: sage?.version || '2' } });
  }
  if (field === 'attention' || field === 'manager' || capabilities?.known === false)
    help.push({ key: capabilities?.known === false ? 'unknownCatalog' : managedSage(options) ? 'managedCapabilityHelp' : 'capabilityHelp' });
  return help;
}

function subline(power: Power, input: LauncherInput): Phrase[] {
  const run = input.runtime.runtime, last = input.runtime.history.find(item => item.startedAt);
  const lastRun: Phrase[] = last?.startedAt ? [{ key: 'sinceOff', values: { at: last.startedAt } }] : [];
  if ((power === 'on' || power === 'justOn') && run.startedAt) return [
    { key: 'sinceOn', values: { clock: run.startedAt, duration: seconds(run.startedAt, input.now) } },
    ...(run.readyAt ? [{ key: 'tookReady', values: { seconds: seconds(run.startedAt, run.readyAt).toFixed(1) } }] : []),
  ];
  if (power === 'failed') return [...(run.exitCode != null ? [{ key: 'exitLine', values: { code: run.exitCode } }] : []), ...lastRun];
  if (power === 'elsewhere') return [{ key: 'unowned' }];
  if (power === 'off' || power === 'interrupted') return lastRun.length ? lastRun : [{ key: 'neverStarted' }];
  if (power === 'loading') return [{ key: 'loading' }];
  return [];
}

function versions(environment: EnvironmentRow, pid: number | null | undefined) {
  const info = environment.system?.system ?? {};
  let port = ''; try { port = new URL(environment.url ?? '').port; } catch { /* no address */ }
  return { python: (info.python_version || '').split(/\s+/)[0], torch: info.pytorch_version || '', pid: pid ?? null, port };
}

/** The line speaks of a node pack: by itself, or as the end of a traceback that went through one. */
function aboutPack(lines: readonly LogLine[], line: LogLine) {
  if (/custom.nodes?|IMPORT FAILED/i.test(line.text)) return true;
  if (!/No module named/i.test(line.text)) return false;
  for (let at = lines.indexOf(line) - 1; at >= 0; at--) {
    if (/custom.nodes?/i.test(lines[at].text)) return true;
    if (/Traceback \(most recent/.test(lines[at].text)) return false;
  }
  return false;
}

/** The start-up output of the run on show, in stretches, filtered as the person asked. */
function logView(power: Power, input: LauncherInput): LogState {
  const { runtime, log } = input, viewing = runtime.viewRunId, runId = runtime.logs.runId;
  const run = runId ? runtime.history.find(item => item.id === runId) ?? (runtime.runtime.id === runId ? runtime.runtime : null) : null;
  const starting = (power === 'starting' || power === 'slow') && !viewing;
  const lines = logLines(runtime.logs.entries), finding = filtering(log), matching = lines.filter(line => lineMatches(line, log));
  const stretches = startupStretches(lines, run);
  const groups = stretches.map((stretch, index): LogGroup => {
    const visible = finding ? stretch.lines.filter(line => lineMatches(line, log)) : stretch.lines;
    const open = log.allOpen || log.open.has(stretch.kind), asText = finding || open, from = asText ? Math.max(0, visible.length - SHOWN_LINES) : 0;
    const last = index === stretches.length - 1;
    return {
      kind: stretch.kind, title: stretchTitle(stretch), offset: stretch.offset, count: stretch.lines.length,
      state: starting && last ? 'live' : power === 'failed' && !viewing && last ? 'bad' : '',
      open: asText, hidden: asText ? from : 0,
      lines: visible.slice(from).map(line => ({ line, nodeLink: (line.level === 'warning' || line.level === 'error') && aboutPack(stretch.lines, line) })),
      pinned: asText ? [] : visible.filter(line => line.level === 'warning' || line.level === 'error').slice(-PINNED).map(line => line.key),
    };
  }).filter(group => group.count && (!finding || group.lines.length));
  return {
    groups, follow: starting,
    showExpandAll: !finding && groups.length > 0 && !['starting', 'slow', 'stopping'].includes(power), allOpen: log.allOpen,
    empty: groups.length ? null : { key: lines.length ? 'noMatches' : starting ? 'starting' : 'noLogs' },
    counts: { warning: levelCount(lines, 'warning'), error: levelCount(lines, 'error') },
    copy: copyText(matching), canCopy: Boolean(runId),
    /** `path`: where the file is on this computer (the old screen showed it when pointed at). */
    download: runId ? { href: logFileUrl(input.environment.id, runId), name: `comfy-${runId}.log`, path: runtime.detail?.logPath ?? '' } : null,
  };
}

const runLength = (run: PastRun, current: boolean, now: number) => seconds(run.startedAt, current ? now : run.finishedAt || run.readyAt || run.startedAt);
const isCurrentRun = (run: PastRun, runtime: RuntimeValue['runtime']) =>
  run.id === runtime.id && runtime.owned && ['running', 'starting', 'starting-slow', 'stopping'].includes(runtime.state);

/** One past run in words (the line above the run marks, for the chosen or pointed-at run). */
export function runPhrases(run: PastRun, runtime: RuntimeValue['runtime'], now: number): Phrase[] {
  const current = isCurrentRun(run, runtime);
  return [
    { key: 'runAt', values: { at: run.startedAt ?? '' } },
    current ? { key: 'onNow' } : { key: 'ranFor', values: { duration: runLength(run, false, now) } },
    run.readyAt ? { key: 'tookReady', values: { seconds: seconds(run.startedAt, run.readyAt).toFixed(1) } } : { key: current ? 'headStarting' : 'neverReady' },
    ...(['interrupted', 'failed'].includes(run.state) ? [{ key: run.state }] : []),
    ...(run.exitCode ? [{ key: 'exitLine', values: { code: run.exitCode } }] : []),
    ...(run.presetName ? [{ key: 'runPreset', values: { name: run.presetName } }] : []),
  ];
}

function runsView(input: LauncherInput) {
  const { runtime, now } = input, runs = input.runtime.history.filter(run => run.startedAt).reverse();
  let previous = '';
  const marks = runs.map(run => {
    const day = new Date(run.startedAt!).toDateString(), dayStart = previous !== '' && day !== previous; previous = day;
    const current = isCurrentRun(run, runtime.runtime), length = runLength(run, current, now);
    return { id: run.id ?? '', startedAt: run.startedAt!, current, dayStart, interrupted: run.state === 'interrupted', failed: run.state === 'failed',
      notReady: !run.readyAt, selected: runtime.viewRunId === run.id, height: 0.14 + 0.86 * Math.min(1, Math.log10(length + 1) / 4.6) };
  });
  const chosen = runtime.viewRunId ? runs.find(run => run.id === runtime.viewRunId) : undefined;
  return {
    marks,
    info: chosen ? runPhrases(chosen, runtime.runtime, now) : runtime.history.length ? [{ key: 'runsInfo', values: { count: runtime.history.length } }] : runtime.loaded ? [{ key: 'noHistory' }] : [],
    /** Showing a past run: "<time>'s run · back to the current run". */
    viewing: chosen?.startedAt ? { key: 'runOf', values: { at: chosen.startedAt } } : runtime.viewRunId ? { key: 'runOf', values: { at: '' } } : null,
  };
}

export function launcherView(input: LauncherInput) {
  const { environment, runtime, options: optionsValue, draft, busy, engine } = input;
  if (isRemote(environment)) return {
    mode: 'remote' as const, returnTo: input.returnTo || null,
    name: (environment.name ? { text: environment.name } : { key: 'title' }) as Label,
    engine, url: environment.url ?? '', tokenSaved: Boolean(environment.hasToken),
  };
  const options = optionsValue.options, power = powerOf(input), run = runtime.runtime, loaded = power !== 'loading';
  const runConfig = run.owned ? runtime.detail?.config : undefined;
  const changes = changedFields(draft, options, runConfig), draftUnsaved = unsaved(draft, options);
  const elapsed = run.owned && (power === 'starting' || power === 'slow') ? seconds(run.startedAt, input.now) : null;
  const preset = selectedPreset(options);
  const changed = (...keys: string[]) => keys.some(key => (changes as string[]).includes(key));
  const notices: { tone: 'info' | 'error'; phrase: Phrase }[] = [
    ...(power === 'elsewhere' || power === 'startingElsewhere' ? [{ tone: 'info' as const, phrase: { key: 'elsewhereHelp' } }] : []),
    ...(run.state === 'starting-slow' ? [{ tone: 'info' as const, phrase: { key: 'slowHelp' } }] : []),
    ...(runtime.detail?.error ? [{ tone: 'error' as const, phrase: { key: 'runError', values: { message: runtime.detail.error } } }] : []),
    ...(runtime.detail?.withAppError && (power === 'off' || power === 'interrupted') ? [{ tone: 'error' as const, phrase: { key: 'withAppError', values: { message: runtime.detail.withAppError } } }] : []),
    ...(runtime.detail?.logError ? [{ tone: 'error' as const, phrase: { key: 'logError', values: { message: runtime.detail.logError } } }] : []),
    ...(runtime.error ? [{ tone: 'error' as const, phrase: { key: 'readError', values: { message: runtime.error.message } } }] : []),
    ...(optionsValue.error ? [{ tone: 'error' as const, phrase: { key: 'readError', values: { message: optionsValue.error.message } } }] : []),
  ];
  return {
    mode: 'local' as const, power, returnTo: input.returnTo || null,
    headline: { key: HEADLINES[power], ...(elapsed !== null ? { values: { seconds: elapsed.toFixed(1) } } : {}) } as Phrase,
    /** 0–1: how far this start is through the usual start time (the background warms up). */
    heat: elapsed !== null ? Math.min(1, elapsed / usualStart(runtime.history)) : 0,
    subline: subline(power, input),
    versions: power === 'on' || power === 'justOn' ? versions(environment, run.pid) : null,
    notices,
    buttons: buttons(power, run.owned, changes.length, draftUnsaved, busy, loaded),
    note: run.owned && changes.length ? { key: 'changeNote', values: { count: changes.length } } : draftUnsaved ? { key: 'unsaved' } : null,
    sentence: loaded && options ? {
      preset: (preset && !preset.builtin ? { text: preset.name } : { key: 'defaults' }) as Label,
      choices: Object.fromEntries(CHOICE_FIELDS.map(field => [field, choiceMenu(field, input, changed(field))])) as Record<ChoiceField, ChoiceMenu>,
      folders: { count: modelFolders(draft, options, environment.root).length, changed: changed('extraModelPathsConfigs', 'modelsDirectory') },
      advanced: { text: draft.advancedArguments, changed: changed('advancedArguments', 'disableSmartMemory', 'outputDirectory') },
      startWithApp: options.startWithApp,
      presets: options.presets.map(item => ({ id: item.id, label: (item.builtin ? { key: 'defaults' } : { text: item.name }) as Label,
        current: item.id === options.selectedPresetId, isDefault: item.id === options.defaultPresetId })),
    } : null,
    log: logView(power, input),
    runs: runsView(input),
  };
}
export type LauncherView = ReturnType<typeof launcherView>;

/* ---------- the environment board and its details window ---------- */

/** What the app shows as an environment's connection: the engine state once anything was heard, else the row's own check. */
const connectionOf = (environment: EnvironmentRow, heard: EngineState) =>
  heard === 'ready' ? 'connected' : heard === 'unknown' ? environment.connection || 'unchecked' : 'disconnected';

/** "Import from another installation" in the details window: what the screen remembers while this environment is shown. */
export type MigrationMemory = {
  open: boolean;
  /** The chosen source environment ('' = the first one). */
  source: string;
  review: MigrationReview | null;
  selected: ReadonlySet<string>;
  /** Model items to copy into AWIW instead of keeping a link to their folder. */
  copy: ReadonlySet<string>;
  result: MigrationResult | null;
  busy: boolean;
};

type EnvironmentInput = {
  environments: readonly EnvironmentRow[];
  /** The app's engine state of each environment as heard so far ('unknown' before anything was heard). */
  heard: (id: string) => EngineState;
  currentId: string;
  /** The built-in installation's state (`builtin.status` of the setup data), when the shell has it. */
  builtinStatus: string | null;
  migration: MigrationMemory;
};

type ResultRow = { name?: string; error?: string; setupNeeded?: string };
type Skipped = { path?: string; reason?: string };

function migrationView(input: EnvironmentInput) {
  const memory = input.migration, sources = input.environments.filter(item => item.id !== input.currentId && item.root);
  if (!sources.length) return null;
  const source = sources.some(item => item.id === memory.source) ? memory.source : sources[0].id;
  const result = memory.result, paths = result?.modelPaths;
  return {
    open: memory.open, busy: memory.busy, source,
    sources: sources.map(item => ({ id: item.id, name: item.name, chosen: item.id === source })),
    warnings: memory.review?.warnings ?? [],
    items: memory.review ? memory.review.items.map(item => ({
      id: item.id, name: item.name, kind: `importKind_${item.kind}`, checked: memory.selected.has(item.id),
      /** Models are linked where they are unless the person switches the word to copying. */
      mode: item.kind === 'models' ? (memory.copy.has(item.id) ? 'copy' as const : 'link' as const) : null,
    })) : null,
    canApply: !memory.busy && memory.selected.size > 0,
    result: result ? {
      title: result.status === 'complete' ? 'importComplete' : 'importPartial',
      lines: [
        ...(paths?.status === 'complete' ? [{ key: paths.restartRequired ? 'importRestartNeeded' : 'importModelsConnected' }] : []),
        ...(paths?.error ? [{ text: paths.error }] : []),
        ...((paths?.skipped ?? []) as Skipped[]).map(row => ({ text: `${row.path ?? ''}: ${row.reason ?? ''}` })),
        ...(result.items as ResultRow[]).filter(row => row.error || row.setupNeeded).map(row => ({ text: `${row.name ? `${row.name}: ` : ''}${row.error || row.setupNeeded}` })),
      ] as Label[],
    } : null,
  };
}

export function environmentView(input: EnvironmentInput) {
  const current = input.environments.find(item => item.id === input.currentId) ?? null;
  return {
    cards: input.environments.map(item => ({
      id: item.id, name: item.name, current: item.id === input.currentId,
      kind: item.ownership === 'internal' ? 'builtIn' : item.root ? 'localEnvironment' : 'remoteEnvironment',
      isDefault: Boolean(item.defaultForNewWork), connection: connectionOf(item, input.heard(item.id)), where: item.root || item.url || '',
    })),
    details: current ? {
      id: current.id, name: current.name,
      facts: ([['factRoot', current.root], ['factPython', current.python], ['factAddress', current.url]] as const)
        .filter(([, value]) => value).map(([key, value]) => ({ key, value: value! })),
      /** Already the default for new work: a sentence instead of the button. */
      setDefault: !current.defaultForNewWork,
      builtin: input.builtinStatus ? `builtin_${input.builtinStatus}` : null,
      migration: migrationView(input),
    } : null,
  };
}
export type EnvironmentView = ReturnType<typeof environmentView>;
