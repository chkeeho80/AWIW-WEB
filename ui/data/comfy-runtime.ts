// The ComfyUI process of one environment: its state, past runs and start-up output, shared by every watcher.
//
// One poll, light reads (the old screen re-read the whole runtime with up to 1,200 log lines every 1.2 s and again
// every 0.42 s while starting):
//   1. GET …/runtime?view=summary&detail=run — state, owner, times, log sequence, past runs, and the run's settings,
//      error sentences (tokens masked) and the viewed run's log file path. No log lines.
//   2. Only when the log sequence moved: GET …/runtime/logs?view=summary&after=<cursor>, page by page.
//      These pages are redacted by the server. A cursor the server no longer knows (409) starts the output over.
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, type Failure } from './live.ts';
import { checkEnvironment } from './comfy-environments.ts';
import { launcherRoute, launchOptionsOf, previewLaunch } from './comfy-launch-options.ts';
import type { LaunchConfig, LogEntry, LogPage, PastRun, RunDetail, RunSummary, RuntimeFullReply, RuntimeSummaryReply } from './comfy-types.ts';

type RunLogs = { runId: string; entries: LogEntry[]; cursor: string | null; complete: boolean; truncated: boolean };
export type RuntimeValue = {
  loaded: boolean;
  runtime: RunSummary;
  /** The settings and error sentences of the run in `runtime`, and the log file of the run on show. */
  detail: RunDetail | null;
  history: PastRun[];
  /** The past run whose output is shown; '' = the current run. */
  viewRunId: string;
  logs: RunLogs;
  error: Failure | null;
};

const KEPT_LINES = 1200; // the server keeps the same tail
const noLogs: RunLogs = { runId: '', entries: [], cursor: null, complete: false, truncated: false };
const LIVE_STATES = ['starting', 'starting-slow', 'stopping'];

/** Pieces of one entry (cut by the page size) join back into one entry. */
function joinEntries(entries: LogEntry[], page: LogEntry[]) {
  const joined = [...entries];
  for (const entry of page) {
    const last = joined.at(-1);
    if (last?.seq === entry.seq) joined[joined.length - 1] = { ...last, text: last.text + entry.text };
    else joined.push(entry);
  }
  return joined.slice(-KEPT_LINES);
}

async function readLogs(environmentId: string, runId: string, logs: RunLogs, run: RunSummary, signal: AbortSignal): Promise<RunLogs> {
  if (!runId) return noLogs;
  const same = logs.runId === runId, last = logs.entries.at(-1)?.seq ?? 0;
  if (same && (logs.complete || (runId === run.id && last >= (run.logSequence ?? 0)))) return logs;
  let entries = same ? logs.entries : [], cursor = same ? logs.cursor : null;
  for (;;) {
    const query = new URLSearchParams({ view: 'summary', runId, limit: '16000', ...(cursor ? { after: cursor } : {}) });
    let page: LogPage;
    try { page = await appRequest(`${launcherRoute(environmentId, 'runtime/logs')}?${query}`, { signal }); }
    catch (error) {
      if (cursor && failureOf(error).status === 409) { entries = []; cursor = null; continue; }
      throw error;
    }
    entries = joinEntries(entries, page.entries); cursor = page.nextCursor;
    if (!page.hasMore) return { runId, entries, cursor, complete: page.complete, truncated: page.retainedTruncated };
  }
}

async function readRuntime(environmentId: string, current: RuntimeValue, signal: AbortSignal): Promise<RuntimeValue> {
  try {
    const query = new URLSearchParams({ view: 'summary', detail: 'run', ...(current.viewRunId ? { runId: current.viewRunId } : {}) });
    const summary: RuntimeSummaryReply = await appRequest(`${launcherRoute(environmentId, 'runtime')}?${query}`, { signal });
    const detail = summary.detail;
    const logs = await readLogs(environmentId, current.viewRunId || summary.runtime.id || '', current.logs, summary.runtime, signal);
    return { ...current, loaded: true, runtime: summary.runtime, history: summary.history, detail, logs, error: null };
  } catch (error) {
    if (isAbort(error)) throw error;
    return { ...current, error: failureOf(error) };
  }
}

export const runtimeOf = keyed(environmentId => createLive<RuntimeValue>({
  initial: { loaded: false, runtime: { state: 'stopped', owned: false, hasError: false }, detail: null, history: [], viewRunId: '', logs: noLogs, error: null },
  read: (current, signal) => readRuntime(environmentId, current, signal),
  delay: value => LIVE_STATES.includes(value.runtime.state) ? 500 : 1200,
  pauseWhenHidden: true,
}));

// Start, restart and stop answer with the full runtime; it is stored at once so every watcher moves together.
function accept(environmentId: string, reply: RuntimeFullReply) {
  const live = runtimeOf(environmentId);
  live.set({ ...live.get(), runtime: { ...reply.runtime, hasError: Boolean(reply.runtime.error) }, detail: reply.runtime,
    history: reply.history, viewRunId: '', error: null });
}

/**
 * The one way to start ComfyUI: the server checks the configuration, then starts (or restarts) with the checked one.
 * The launcher passes its unsaved draft; screens that start with the saved choice pass the selected preset's config.
 */
export async function launchComfy(environmentId: string, launch: { config: LaunchConfig; presetId: string }, how: 'start' | 'restart' = 'start') {
  const plan = await previewLaunch(environmentId, launch.config);
  accept(environmentId, await appRequest(launcherRoute(environmentId, `runtime/${how}`), { body: { config: plan.config, presetId: launch.presetId } }));
}

/** Starts with the preset and settings saved in Launcher: the switch-on of the workspace and of the make and edit screens. */
export async function launchSaved(environmentId: string) {
  const { options, error } = await launchOptionsOf(environmentId).fresh();
  if (error || !options) throw new Error(error?.message);
  await launchComfy(environmentId, { config: options.config, presetId: options.selectedPresetId });
}

/** After starting: keep waiting, check whether it answers, or say it failed / is slow. */
export function startOutcome(state: string, seconds: number) {
  if (state === 'running') return 'check';
  if (state === 'failed' || (state === 'stopped' && seconds > 4)) return 'failed';
  return seconds > 300 ? 'slow' : 'wait';
}

/** Stops the ComfyUI AWIW started. No question is asked (the old screen did not ask either). */
export async function stopComfy(environmentId: string) {
  accept(environmentId, await appRequest(launcherRoute(environmentId, 'runtime/stop'), { body: {} }));
}

/** Shows the output of a past run ('' = the current run). */
export function showRun(environmentId: string, runId: string) {
  const live = runtimeOf(environmentId);
  live.set({ ...live.get(), viewRunId: runId, logs: noLogs });
  live.nudge();
}

export const logFileUrl = (environmentId: string, runId: string) =>
  `${launcherRoute(environmentId, 'runtime/log-file')}?runId=${encodeURIComponent(runId)}`;

/**
 * "Check again": asks ComfyUI whether it answers, for local and remote environments alike, and for a local one
 * reads the process state and launch options again. The caller updates the environment row from the answer.
 */
export async function recheckEnvironment(environmentId: string, remote: boolean) {
  const checked = await checkEnvironment(environmentId);
  if (!remote) { runtimeOf(environmentId).nudge(); launchOptionsOf(environmentId).nudge(); }
  return checked;
}
