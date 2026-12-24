// The job board of the two management screens: the operation going on now or its result, its stage and time, what the
// dependency check found, the recovery, live command output and Cancel; below it the earlier operations of this screen
// and the way to their full record in Activity. Drawn inside the screen's own shadow root (the screen keeps the state).
// On Updates a live job shows its stage, time and an open-ended bar with the command output unfolded (Git, recovery
// copies and pip report no overall percentage), as the old screen did.
// Moved from src/comfy-manager.js (historyPanel, jobs, dependencyResult, jobRecovery; 2026-12-20).
import { getLocale } from '../../../shared/i18n.js';
import { css, html, nothing } from 'lit';
import type { ManagementJob } from '../../data/comfy-types.ts';
import { active, elapsed, jobStage, type JobView, visibleJobs } from './view.ts';
import { jobName, tr } from './text.ts';

type Board = {
  leaf: 'custom-nodes' | 'updates';
  jobs: readonly ManagementJob[];
  view: JobView;
  now: number;
  busy: boolean;
  close(id: string): void;
  cancel(id: string): void;
  pick(id: string): void;
  /** Updates: the apply was sent and no job is listed yet. */
  admitting?: boolean;
  /** Updates: the jobs could not be read again while one is live. */
  reconnecting?: boolean;
};

const activityHref = (leaf: Board['leaf']) => `#activity/all?domain=comfy&scope=${leaf === 'updates' ? 'comfy-updates' : 'comfy-nodes'}`;
const status = (value: string) => html`<span class="pill" data-status=${value}>${tr(value)}</span>`;
const RECOVERY: Record<string, string> = { restored: 'recoveryRestored', blocked: 'recoveryBlocked', retained: 'recoveryRetained', preparing: 'recoveryPreparing', copying: 'stageBackup', ready: 'recoveryReady', 'not-needed': 'recoveryNotNeeded' };

function dependencyResult(job: ManagementJob, leaf: Board['leaf']) {
  const check = job.dependencyCheck;
  if (!check) return job.status === 'failed' && ['core-update', 'nodes-update', 'git-update', 'node-registry-install', 'node-dependencies'].includes(job.kind ?? '')
    ? html`<p class="small">${tr('dependencyLegacy')}</p>` : nothing;
  const known = check.status === 'checking' && !active(job) ? 'unverified' : ['checking', 'passed', 'warning', 'failed', 'unverified'].includes(check.status ?? '') ? check.status! : 'unverified';
  const baselineOnly = check.phase === 'before' && ['passed', 'warning'].includes(known);
  const title = baselineOnly ? tr('dependencyBaselineRecorded') : known === 'checking' ? tr(check.phase === 'before' ? 'stageDependenciesBefore' : 'stageDependenciesAfter') : tr('dependency' + known[0].toUpperCase() + known.slice(1));
  const help = baselineOnly ? 'dependencyBaselineHelp' : known === 'warning' ? 'dependencyWarningHelp' : known === 'failed' ? 'dependencyFailedHelp'
    : known === 'unverified' ? (check.phase === 'before' ? 'dependencyUnverifiedBefore' : 'dependencyUnverifiedAfter') : known === 'passed' ? 'dependencyPassedHelp' : '';
  const list = (key: string) => Array.isArray(check[key]) ? check[key] as string[] : [];
  return html`<section class="dependency" data-status=${baselineOnly ? 'checking' : known} aria-label=${tr('dependencyResult')}><strong>${title}</strong>
    ${help ? html`<details><summary>${tr('verificationScope')}</summary><p>${tr(help)}</p></details>` : nothing}
    ${!baselineOnly && check.phase === 'after' ? html`<div class="counts" data-leaf=${leaf}>${[['introduced', 'dependencyNewCount'], ['unchanged', 'dependencyExistingCount'], ['resolved', 'dependencyResolvedCount']]
      .map(([key, label]) => html`<span data-conflicts=${key}><small>${tr(label)}</small> <b>${list(key).length}</b></span>`)}</div>` : nothing}</section>`;
}

function recovery(job: ManagementJob) {
  if (!job.recovery && !job.backup) return nothing;
  const key = !active(job) && ['preparing', 'copying', 'ready'].includes(job.recovery ?? '') ? 'recoveryUnconfirmed' : RECOVERY[job.recovery ?? ''];
  const words = job.recovery ? key ? tr(key) : job.recovery : tr('backup');
  return html`<div class="recovery" ?data-blocked=${job.recovery === 'blocked'}>${job.backup ? html`<details><summary>${words}</summary><code>${job.backup}</code></details>` : html`<span>${words}</span>`}</div>`;
}

// The result opens unfolded and its title folds it (old src/comfy-manager.js:332 `<details class="cm-job" open>`); a fold is
// kept per job while the app runs, as the old screen kept it across redraws (src/comfy-manager.js:395-398).
const folded = new Set<string>();
const fold = (id: string, on: boolean) => { if (on) folded.add(id); else folded.delete(id); };

function card(job: ManagementJob, board: Board) {
  const warnings = job.status === 'complete' && job.dependencyCheck?.status === 'warning' && job.dependencyCheck?.phase === 'after';
  const label = warnings ? 'completeWithWarnings' : job.status === 'failed' ? 'operationFailed' : job.status;
  const stage = jobStage(job), time = active(job) ? elapsed(job, board.now) : '';
  const explained = ['dependency_conflicts', 'dependency_check_unverified'].includes(job.errorCode ?? '') && job.dependencyCheck && job.recovery !== 'blocked';
  return html`<details class="job" data-job=${job.id} data-leaf=${board.leaf} ?open=${!folded.has(job.id)} @toggle=${(event: Event) => fold(job.id, !(event.currentTarget as HTMLDetailsElement).open)}>
    <summary><strong>${jobName(job.name)}</strong><span class="pill" data-status=${warnings ? 'warning' : job.status} title=${tr(label)}>${tr(warnings ? 'completeWarningsShort' : label)}</span>
      ${active(job) ? nothing : html`<button type="button" class="bare close" aria-label=${tr('closeResult')} title=${tr('closeResult')} ?disabled=${board.busy} @click=${(event: Event) => { event.preventDefault(); board.close(job.id); }}>×</button>`}</summary>
    ${active(job) && board.leaf === 'updates' ? progress(job, board.now)
      : stage ? html`<p class="stage" role="status">${tr('progress')}: ${stage.key ? tr(stage.key, stage.values) : stage.text}${time ? html` · ${tr('elapsed', { time })}` : nothing}</p>` : nothing}
    ${dependencyResult(job, board.leaf)}
    ${job.error && !explained ? html`<details class="error"><summary>${tr('failureReason')}</summary><pre>${job.error}</pre></details>` : nothing}
    ${recovery(job)}
    ${active(job) ? html`<details class="log" ?open=${board.leaf === 'updates'}><summary>${tr('commandLog')}</summary><pre role="log">${job.output || tr(board.leaf === 'updates' ? 'waitingCommandOutput' : 'emptyCommandLog')}</pre></details>` : nothing}
    ${job.canCancel && active(job) ? html`<button type="button" class="bare act" ?disabled=${board.busy} @click=${() => board.cancel(job.id)}>${tr('cancel')}</button>` : nothing}
  </details>`;
}

/** A live update's stage and time over an open-ended bar; with no job yet (the apply was sent) "Applying…". */
function progress(job: ManagementJob | null, now: number) {
  const stage = job ? jobStage(job) : null, time = job ? elapsed(job, now) : '';
  const words = stage ? stage.key ? tr(stage.key, stage.values) : stage.text : tr(!job ? 'applying' : job.status === 'queued' ? 'queued' : 'waiting');
  return html`<div class="progress"><div><span role="status">${words}</span>${time ? html`<span class="time">${tr('elapsed', { time })}</span>` : nothing}</div>
    <progress aria-label=${tr('liveProgress')}></progress></div>`;
}

/** The last operation of this screen (or the one picked) and the earlier ones, eight at most (on Updates they stand under the core). */
export function jobBoard(board: Board) {
  const { owned, visible } = visibleJobs(board.jobs, board.leaf, board.view, true);
  const shown = new Set(visible.map(job => job.id)), previous = owned.filter(job => !shown.has(job.id));
  return html`<header class="history-head" data-leaf=${board.leaf}><h3>${tr('lastOperation')}</h3>
      <a class="go" title=${tr('outputInActivity')} href=${activityHref(board.leaf)}>${tr('activityHistory')}</a></header>
    ${board.reconnecting ? html`<p class="reconnecting" role="status">${tr('progressReconnecting')}</p>` : nothing}
    ${visible.map(job => card(job, board))}${board.admitting && !visible.some(active) ? progress(null, board.now) : nothing}
    ${previous.length && board.leaf !== 'updates' ? html`<section class="previous" aria-label=${tr('previousOperations')}>${previous.slice(0, 8).map(job => html`
      <button type="button" class="bare" aria-pressed=${String(board.view.selected === job.id)} @click=${() => board.pick(job.id)}>
        <span title=${jobName(job.name)}>${jobName(job.name)}</span><span class="stamp">${status(job.status)}${job.startedAt ? html`<time datetime=${job.startedAt}>${new Date(job.startedAt).toLocaleDateString(getLocale())}</time>` : nothing}</span></button>`)}</section>`
      : owned.length ? nothing : html`<p class="none">${tr('noJobs')}</p>`}`;
}

export const jobStyles = css`
  .history-head { display: flex; align-items: baseline; gap: 16px; margin-bottom: 10px; }
  .history-head h3 { margin-bottom: 0; }
  .history-head a { margin-left: auto; font-size: var(--font-size-13); color: var(--color-ink-subtle); transition: color var(--duration-fast); }
  .history-head a:hover { color: var(--color-ink); }
  .job > summary::-webkit-details-marker { display: none; }
  .job > summary { list-style: none; cursor: default; position: relative; display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 12px; padding-right: 28px; }
  .job > summary strong { flex-basis: 100%; font-size: var(--font-size-18); font-weight: var(--weight-bold); letter-spacing: -.015em; line-height: 1.3; color: var(--color-ink); overflow-wrap: anywhere; }
  .job .close { position: absolute; right: 0; top: 2px; width: 20px; height: 20px; text-align: center; font-size: var(--font-size-16); line-height: 20px; color: var(--color-ink-subtle); opacity: .5; transition: opacity var(--duration-fast); }
  .job .close:hover { opacity: 1; }
  .pill { font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .pill:is([data-status=enabled], [data-status=current], [data-status=complete]) { color: var(--color-success); }
  .pill:is([data-status=available], [data-status=warning], [data-status=running], [data-status=queued]) { color: var(--color-attention); }
  .pill[data-status=failed] { color: var(--color-danger); }
  .job :is(p, dl, code, pre, .dependency, .recovery) { font-size: var(--font-size-13); color: var(--color-ink-muted); }
  .job :is(code, pre) { margin: 0; font-family: var(--font-family-mono); font-size: var(--font-size-12); line-height: 1.5; color: var(--color-ink-subtle); word-break: break-all; white-space: pre-wrap; }
  .job details > summary { list-style: none; cursor: pointer; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .job details > summary::-webkit-details-marker { display: none; }
  .job .log pre { max-height: 220px; overflow: auto; }
  .job .dependency strong { display: block; font-weight: var(--weight-medium); color: var(--color-ink); }
  .job .counts { display: flex; gap: 14px; }
  .counts small { font: inherit; }
  .job .recovery { margin-top: 4px; }
  .job .recovery[data-blocked] { color: var(--color-danger); }
  .job .act { margin-top: 8px; font-size: var(--font-size-14); color: var(--color-node-git); }
  /* Updates: a larger title, the conflict counts as big numbers under their names, and the live bar (old .upx rules) */
  .history-head[data-leaf=updates] { margin-bottom: 18px; }
  .job[data-leaf=updates] > summary { padding-right: 0; }
  .job[data-leaf=updates] > summary strong { font-size: var(--font-size-22); }
  .job[data-leaf=updates] .close { position: static; width: 14px; height: 14px; font-size: var(--font-size-14); line-height: 14px; opacity: 1; }
  .job[data-leaf=updates] .dependency { margin-top: 18px; }
  .job[data-leaf=updates] .dependency strong { font-size: var(--font-size-16); font-weight: var(--weight-medium); }
  .job[data-leaf=updates] .recovery { margin-top: 10px; }
  @media (max-width: 1400px) { .job[data-leaf=updates] > summary strong { font-size: var(--font-size-18); } }
  .counts[data-leaf=updates] { gap: 28px; margin: 14px 0 8px; }
  .counts[data-leaf=updates] small { display: block; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
  .counts[data-leaf=updates] small { line-height: 1.5; }
  .counts[data-leaf=updates] b { display: block; line-height: 1; font-size: var(--font-size-28); font-weight: 650; font-variant-numeric: tabular-nums; color: var(--color-ink); }
  .counts[data-leaf=updates] [data-conflicts=introduced] b { color: var(--color-success); }
  .counts[data-leaf=updates] [data-conflicts=unchanged] b { color: var(--color-attention); }
  .progress { margin-top: 16px; }
  .progress > div { display: flex; justify-content: space-between; gap: 12px; font-size: var(--font-size-14); color: var(--color-ink); }
  .progress .time { font: var(--font-size-13) var(--font-family-mono); color: var(--color-ink-muted); }
  progress { appearance: none; display: block; width: 100%; height: 3px; margin-top: 10px; border: 0; border-radius: var(--radius-4);
    background: linear-gradient(90deg, transparent, var(--color-accent), transparent) 0 0 / 40% 100% no-repeat, linear-gradient(var(--color-line), var(--color-line)); animation: run 1.5s linear infinite; }
  progress::-webkit-progress-bar, progress::-webkit-progress-value { background: transparent; }
  @keyframes run { from { background-position: -40% 0, 0 0; } to { background-position: 140% 0, 0 0; } }
  :host-context([data-motion=reduced]) progress { animation: none; }
  .reconnecting { padding-bottom: 10px; font-size: var(--font-size-13); color: var(--color-attention); }
  .previous { margin-top: 12px; }
  .previous button { display: flex; gap: 12px; align-items: baseline; width: 100%; padding: 4px 0; font-size: var(--font-size-14); color: var(--color-ink-muted); }
  .previous button:hover, .previous button[aria-pressed=true] { color: var(--color-ink); }
  .previous button::before { content: ''; flex: none; align-self: center; width: 5px; height: 5px; border-radius: 50%; background: currentcolor; opacity: .7; }
  .previous button > span:first-child { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .stamp { display: flex; gap: 10px; font-size: var(--font-size-13); color: var(--color-ink-subtle); white-space: nowrap; }
  .none { font-size: var(--font-size-13); color: var(--color-ink-subtle); }
`;

/** Custom nodes only: on a tall screen (4K) the title and small words grow (old .cm-manager rules; Updates kept its sizes). */
export const jobLargeStyles = css`
  @container (min-height: 1300px) {
    .job > summary strong { font-size: var(--font-size-22); }
    .pill, .previous button, .stamp, .job details > summary { font-size: var(--font-size-16); }
  }
`;
