// ComfyUI › Updates (awiw-comfy-updates): the installed ComfyUI version in big numbers beside a picture of light (the
// core a column, every custom node thin lines), what a check found, the runtime facts, the AWIW nodes and the earlier
// updates (whose recovery copies open in the same place). On the right the custom nodes that can be updated, picked by
// a round mark, and the last operation with its live progress. Check for updates, review the core or the picked nodes,
// apply (or stop ComfyUI and update) — every change goes through the review window and runs as a server job.
// Rebuilt from src/comfy-manager.js and -layout.js (updates parts, 2026-12-20).
import { getLocale } from '../../../shared/i18n.js';
import { LitElement, html, nothing } from 'lit';
import { comfyReleaseOf, sawComfyRelease } from '../../data/comfy-release.ts';
import { apply, cancelJob, checkUpdates, managementJobsOf, managementOf, pruneBackups, recoveryBackupsOf, review } from '../../data/comfy-management.ts';
import { nodePackOf } from '../../data/comfy-node-pack.ts';
import type { ManagementJob, ManagementOperation, ManagementPlan, ManagementReply, RecoveryBackups } from '../../data/comfy-types.ts';
import { failureOf, isAbort, type Reading } from '../../data/live.ts';
import { base } from '../../parts/base.ts';
import { nodePackWindow } from '../comfy-workspace/windows/node-pack.ts';
import { jobBoard, jobStyles } from './jobs.ts';
import { readiness } from './review.ts';
import { managerStyles } from './styles.ts';
import { jobName, tr } from './text.ts';
import { updatesStyles } from './updates-styles.ts';
import { boardStyles, versionBoard } from './version-board.ts';
import './env-picker.ts';
import './review.ts';
import type { UpdatesContext } from './index.ts';
import {
  active, availability, type Backup, backupsView, bytesLabel, canReview, classifyComfyJobWorkspace, jobsFinished, localFiles, pastUpdates, rowCategory,
  rowReviewable, runtimeFacts, strands, type UpdateCheck, type UpdateRow, updateReason, updateRows, updateVersions, operationOf, visibleJobs,
} from './view.ts';

type Data = ManagementReply & { check?: UpdateCheck | null; core?: { version?: string; head?: string } | null; components?: { name?: string; version?: string; status?: string }[] };
const pill = (value: string) => html`<span class="pill" data-status=${value}>${tr(value)}</span>`;
const said = (parts: { key?: string; text?: string }[]) => parts.map(part => part.key ? tr(part.key) : part.text).join(' ');

export class ComfyUpdates extends LitElement {
  static properties = {
    context: { attribute: false }, management: { state: true }, jobs: { state: true }, operation: { state: true }, busy: { state: true }, failure: { state: true },
    picked: { state: true }, script: { state: true }, plan: { state: true }, view: { state: true }, now: { state: true }, pack: { state: true }, packOpen: { state: true },
    backups: { state: true }, backupsOpen: { state: true }, backupPick: { state: true }, pruning: { state: true }, hot: { state: true }, jobsError: { state: true },
  };
  declare context: UpdatesContext;
  declare management: Reading<Data>;
  declare jobs: ManagementJob[];
  declare operation: ManagementOperation | null;
  declare busy: string;
  declare failure: string;
  /** The custom nodes picked for one update. */
  declare picked: Set<string>;
  declare script: boolean;
  declare plan: ManagementPlan | null;
  declare view: { selected: string; followed: Set<string>; dismissed: Set<string>; historyClosed: boolean };
  declare now: number;
  declare pack: Record<string, unknown> | null;
  declare packOpen: boolean;
  declare backups: RecoveryBackups | null;
  declare backupsOpen: boolean;
  declare backupPick: Set<string>;
  declare pruning: boolean;
  /** The node pointed at: its row and its lines light up, the rest dims. */
  declare hot: string;
  declare jobsError: boolean;

  static styles = [base, managerStyles, updatesStyles, boardStyles, jobStyles];

  private leave = new AbortController();
  private stops: (() => void)[] = [];
  private clock = 0;
  /** The newer version that was already looked up by itself on this visit. */
  private lookedFor = '';

  constructor() {
    super();
    this.management = { data: null, error: null }; this.jobs = []; this.operation = null; this.busy = ''; this.failure = ''; this.picked = new Set(); this.script = false;
    this.plan = null; this.view = { selected: '', followed: new Set(), dismissed: new Set(), historyClosed: false }; this.now = Date.now(); this.pack = null; this.packOpen = false;
    this.backups = null; this.backupsOpen = false; this.backupPick = new Set(); this.pruning = false; this.hot = ''; this.jobsError = false;
  }

  private get environmentId() { return this.context.environment()?.id ?? ''; }

  connectedCallback() {
    super.connectedCallback();
    if (this.leave.signal.aborted) this.leave = new AbortController();
    const id = this.environmentId;
    this.stops = [
      managementOf(id).subscribe(value => {
        this.management = value as Reading<Data>;
        if (value.data) { this.operation = value.data.operation ?? this.operation; if (value.data.jobs) this.jobs = value.data.jobs; }
        this.meetRelease(id);
      }),
      comfyReleaseOf(id).subscribe(() => this.meetRelease(id)),
      managementJobsOf(id).subscribe(({ data, error }) => {
        this.jobsError = Boolean(error);
        if (!data) return;
        const next = data.jobs ?? [];
        // A job that ended since the last list: the installation is read again once nothing is running.
        if (jobsFinished(this.jobs, next) && !next.some(active)) { managementOf(id).nudge(); comfyReleaseOf(id).nudge(); }
        this.jobs = next; if (data.operation) this.operation = data.operation;
      }),
      nodePackOf(id).subscribe(({ data }) => { this.pack = data; }),
      recoveryBackupsOf(id).subscribe(({ data }) => {
        if (!data) return;
        this.backups = data;
        const removable = new Set(this.backupRows.filter(row => row.removable).map(row => row.id));
        this.backupPick = new Set([...this.backupPick].filter(item => removable.has(item)));
      }),
    ];
    this.clock = window.setInterval(() => { if (this.jobs.some(active)) this.now = Date.now(); }, 1000);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    for (const stop of this.stops) stop();
    this.stops = []; this.leave.abort(); clearInterval(this.clock);
  }


  private get op() { return operationOf(this.operation, this.plan?.operation, this.management.data?.operation); }
  private get backupRows() { return ((this.backups?.backups as Backup[] | undefined) ?? []); }

  private async run(action: string, work: (signal: AbortSignal) => Promise<void>) {
    if (this.busy) return;
    const signal = this.leave.signal;
    this.busy = action; this.failure = '';
    try { await work(signal); } catch (error) {
      if (!signal.aborted && !isAbort(error)) this.failure = failureOf(error).message || tr('error');
    } finally { if (!signal.aborted) this.busy = ''; }
  }

  /** A newer version the last check does not know yet: look once, so the screen shows it without a press. */
  private meetRelease(id: string) {
    const latest = comfyReleaseOf(id).get().data, known = this.management.data;
    if (!latest?.available || !latest.latest || !known || this.lookedFor === latest.latest) return;
    if (this.busy || !canReview(this.op)) return;
    this.lookedFor = latest.latest;
    sawComfyRelease(id, latest.latest);
    if (updateRows(known as Data).latestCore !== latest.latest) this.check();
  }

  private check() {
    void this.run('checking', async signal => { await checkUpdates(this.environmentId); if (!signal.aborted) this.picked = new Set(); });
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
    const destination = classifyComfyJobWorkspace(this.plan);
    await this.run('applying', async signal => {
      const job = await apply(this.environmentId, planId, stopRuntime);
      if (signal.aborted) return;
      if (job?.id) {
        this.view = { ...this.view, followed: new Set([...this.view.followed, job.id]), historyClosed: false };
        this.jobs = [...this.jobs.filter(item => item.id !== job.id), job];
        if (active(job)) this.operation = { ...this.op, canReview: false, canApply: false, blocker: { kind: 'management' } };
      }
      this.plan = null; this.picked = new Set();
      this.context.toast(tr('running'));
      if (destination === 'custom-nodes') this.context.navigate('comfy', 'custom-nodes'); else managementOf(this.environmentId).nudge();
    });
  }

  private toggleBackups() {
    this.backupsOpen = !this.backupsOpen;
    // Opening picks every copy that may go; the newest always stays.
    if (this.backupsOpen) { this.backupPick = new Set(this.backupRows.filter(row => row.removable).map(row => row.id)); recoveryBackupsOf(this.environmentId).nudge(); }
  }

  private async prune() {
    if (this.pruning || !this.backupPick.size) return;
    const signal = this.leave.signal, ids = [...this.backupPick];
    this.pruning = true;
    try {
      const data = await pruneBackups(this.environmentId, ids) as RecoveryBackups;
      if (signal.aborted) return;
      this.backupPick = new Set(); if (data && typeof data === 'object') this.backups = data;
    } catch (error) {
      if (!signal.aborted && !isAbort(error)) { this.context.toast(failureOf(error).message || tr('error')); recoveryBackupsOf(this.environmentId).nudge(); }
    } finally { if (!signal.aborted) this.pruning = false; }
  }

  private boardActions() {
    return {
      view: this.view, now: this.now, busy: Boolean(this.busy),
      close: (id: string) => { this.view = { selected: '', dismissed: new Set([...this.view.dismissed, id]), historyClosed: true, followed: new Set(this.jobs.filter(active).map(job => job.id)) }; },
      cancel: (id: string) => { void this.run('waiting', async signal => { await cancelJob(this.environmentId, id); if (!signal.aborted) managementJobsOf(this.environmentId).nudge(); }); },
      pick: (id: string) => { const dismissed = new Set(this.view.dismissed); dismissed.delete(id); this.view = { ...this.view, selected: id, historyClosed: false, dismissed }; },
    };
  }

  /** The job board; inside the review window only the live work of the plan's screen. */
  private board(inReview = false) {
    const leaf = 'updates', { live } = visibleJobs(this.jobs, inReview ? classifyComfyJobWorkspace(this.plan) || leaf : leaf, this.view);
    if (inReview) return live.length ? html`<div>${jobBoard({ ...this.boardActions(), jobs: live, leaf })}</div>` : nothing;
    return jobBoard({ ...this.boardActions(), jobs: this.jobs, leaf, admitting: this.busy === 'applying' && !live.length, reconnecting: live.length > 0 && this.jobsError });
  }

  private versions(row: UpdateRow) {
    const { installed, latest, moves } = updateVersions(row), same = moves && installed.version && installed.version === latest.version;
    const word = (part: typeof installed) => html`<span class=${part.version || part.short ? 'identity' : 'identity unnamed'}>${part.version || part.short || tr('versionNotDeclared')}</span>`;
    return html`<span class="versions">${word(installed)}${moves ? html`<span class="arrow">→</span>${word(latest)}` : nothing}${same ? html`<span class="note">${tr('sameVersionUpdate')}</span>` : nothing}</span>`;
  }

  private evidence(row: UpdateRow | undefined, kind: 'row' | 'core') {
    const reason = updateReason(row), files = localFiles(row), any = files.tracked.length + files.untracked.length;
    if (!reason.length && !any) return null;
    const local = any ? html`<details class="local"><summary>${tr(files.tracked.length ? 'localFiles' : 'preservedLocalFiles', { count: any })}</summary>
      ${files.tracked.length ? html`<h4>${tr('trackedFiles')}</h4><pre>${files.tracked.join('\n')}</pre>` : nothing}
      ${files.untracked.length ? html`<h4>${tr('untrackedFiles')}</h4><p class="small">${tr('untrackedPreservationHelp')}</p><pre>${files.untracked.join('\n')}</pre>` : nothing}
      ${row?.changesTruncated ? html`<p class="small">${tr('filesTruncated')}</p>` : nothing}</details>` : nothing;
    const summary = said(updateReason(row, true)) || tr('reasonDetails');
    return kind === 'core' ? html`<details class="core-evidence"><summary>${summary}</summary><p>${said(reason)}</p>${local}</details>`
      : html`<details class="evidence" data-state=${rowCategory(row!)}><summary><span>${summary}</span><img class="chev" src="/public/icons/chevron-down.svg" alt="" width="12" height="12"></summary><div><p>${said(reason)}</p>${local}</div></details>`;
  }

  private row(row: UpdateRow, checked: boolean, plate: boolean) {
    const selectable = rowReviewable(row), picked = this.picked.has(row.id);
    const evidence = this.evidence(row, 'row');
    return html`<div class="row ${plate ? 'node' : 'line'}" data-id=${row.id} data-state=${rowCategory(row)} ?data-hot=${this.hot === row.id}
        @pointerenter=${() => { this.hot = row.id; }} @pointerleave=${() => { if (this.hot === row.id) this.hot = ''; }}>
      <label class="pick"><input type="checkbox" aria-label=${tr('selectUpdate', { name: row.name })} .checked=${picked} ?disabled=${Boolean(this.busy) || !canReview(this.op) || !selectable}
        @change=${(event: Event) => { const next = new Set(this.picked); if ((event.target as HTMLInputElement).checked) next.add(row.id); else next.delete(row.id); this.picked = next; }}>
        <span class="main"><strong title=${row.name}>${row.name}</strong></span></label>
      ${this.versions(row)}
      <span class="note-col">${evidence ?? pill(!checked ? 'updateNotChecked' : rowCategory(row))}</span></div>`;
  }

  private packLine() {
    const value = this.pack, state = String(value?.state ?? 'unknown'), known = Boolean(value) && state !== 'unknown';
    const installed = String(value?.installedVersion ?? ''), bundled = String(value?.bundleVersion ?? '');
    const ready = known && value?.runtime === 'running' && value?.loaded === true;
    const label = state === 'update-available' ? 'available' : ready ? 'packLoaded' : state === 'missing' ? 'packMissing' : known ? 'packPresent' : 'notChecked';
    const versions = [installed, bundled && bundled !== installed ? `→ ${bundled}` : ''].filter(Boolean).join(' ');
    return html`<span class="awiw"><strong>${tr('awiwNodes')}${versions ? html` <small>${versions}</small>` : nothing}</strong>
      <span class="pill" data-status=${ready ? 'loaded' : ''} title=${tr('awiwPackHelp')}>${tr(label)}</span>
      <button type="button" class="bare link" @click=${() => { this.packOpen = true; }}>${tr('packInspect')}</button></span>`;
  }

  private past(installedCore: string) {
    const { past } = pastUpdates(this.jobs, this.view, installedCore), rows = this.backupRows, removing = this.backups?.removing as { count: number; bytes: number } | undefined;
    if (!past.length && !rows.length && !removing) return nothing;
    const shown = backupsView(rows, this.backupPick), open = this.backupsOpen && (rows.length > 0 || Boolean(removing));
    const toggle = rows.length || removing ? html`<button type="button" class="bare keep-toggle" aria-expanded=${String(this.backupsOpen)} @click=${() => this.toggleBackups()}>
      ${this.backupsOpen ? tr('backupsClose') : tr('backupsSummary', { count: rows.length, size: shown.total || tr('backupsMeasuring') })}</button>` : nothing;
    const list = open ? html`<p class="keep-help">${tr('backupsHelp')}</p>
      ${removing ? html`<p class="keep-note" role="status">${tr('backupsRemoving', { count: removing.count, size: bytesLabel(removing.bytes) })}</p>` : nothing}
      ${shown.marked.map(({ row, version, mark }) => { const day = row.createdAt ? new Date(row.createdAt).toLocaleDateString(getLocale()) : '';
        return html`<button type="button" class="bare old bak" data-mark=${mark} aria-pressed=${String(this.backupPick.has(row.id))} ?disabled=${!row.removable || this.pruning} title=${row.name || day}
          @click=${() => { const next = new Set(this.backupPick); if (next.has(row.id)) next.delete(row.id); else next.add(row.id); this.backupPick = next; }}>
          <strong>${version || day}</strong><time datetime=${row.createdAt ?? ''}>${day}</time><em>${tr(mark)}</em><b>${row.bytes === null ? '…' : bytesLabel(row.bytes)}</b></button>`; })}
      <div class="keep-act"><p>${shown.chosen.length ? tr('backupsFree', { count: shown.chosen.length, size: shown.chosenSize || tr('backupsMeasuring') }) : tr('backupsPickNone')}</p>
        <button type="button" class="keep-go" ?disabled=${!shown.chosen.length || this.pruning || Boolean(this.backups?.busy)} @click=${() => this.prune()}>${tr(this.pruning ? 'backupsRemovingNow' : 'backupsRemove')}</button></div>`
      : past.map(({ job, shown: on, version }) => html`<button type="button" class="bare old" aria-pressed=${String(on)} title=${jobName(job.name)} @click=${() => this.boardActions().pick(job.id)}>
          <strong>${version || jobName(job.name)}</strong>${job.startedAt ? html`<time datetime=${job.startedAt}>${new Date(job.startedAt).toLocaleDateString(getLocale())}</time>` : nothing}${pill(job.status)}${version ? html`<small>${jobName(job.name)}</small>` : nothing}</button>`);
    return html`<section class="past" ?data-keep=${open}><h4><span>${tr(open ? 'backupsTitle' : 'upPast')}</span>${toggle}</h4>${list}</section>`;
  }

  private windows() {
    return html`${this.plan ? html`<awiw-comfy-review .plan=${this.plan} .operation=${this.op} leaf="updates" ?busy=${Boolean(this.busy)} error=${this.failure}
        @review-close=${() => { this.plan = null; }} @review-refresh=${() => managementJobsOf(this.environmentId).nudge()}
        @review-apply=${(event: CustomEvent<{ planId: string; stopRuntime: boolean }>) => this.applyPlan(event.detail.planId, event.detail.stopRuntime)}
        @review-go=${(event: CustomEvent<{ where: string }>) => { this.plan = null; this.context.navigate('comfy', event.detail.where); }}>${this.board(true)}</awiw-comfy-review>` : nothing}
      ${this.packOpen ? nodePackWindow(this.environmentId, this.context, () => { this.packOpen = false; }) : nothing}`;
  }

  /** Before the installation is read: the same picture with one quiet line where the version will stand. */
  private waiting(error: string) {
    return html`<div class="bg" aria-hidden="true"></div><div class="beam" aria-hidden="true"></div>
      <div class="work">${versionBoard({ strands: strands([]), installed: '', latest: '', coreMoves: false, earlier: [], picked: this.picked, hot: '' })}
        <section class="stage"><div class="stack"><div class="cola"><section class="core"><div class="kind"><h3>${tr('coreTitle')}</h3><span>${tr('upCoreKind')}</span></div>
          ${error ? html`<div class="wait-error" role="alert">${error}</div><button type="button" class="bare link" @click=${() => managementOf(this.environmentId).nudge()}>${tr('retry')}</button>`
            : html`<p class="reading" role="status">${tr(this.jobs.some(active) ? 'inventoryAfterUpdate' : 'upReading')}</p>`}</section></div>
          <div class="colb"><aside class="side">${jobBoard({ ...this.boardActions(), jobs: this.jobs, leaf: 'updates' })}</aside></div></div></section></div>
      <header class="top"><b>${tr('upTitle')}</b></header>`;
  }

  render() {
    const data = this.management.data;
    this.toggleAttribute('data-found', false); this.toggleAttribute('data-core-found', false);
    if (!data) return html`${this.waiting(this.management.error?.message ?? '')}${this.windows()}`;
    const rows = updateRows(data), { check, core, all, loud, calm, omitted, available, coreMoves, installedCore, latestCore } = rows;
    const op = this.op, reviewable = canReview(op), facts = runtimeFacts(data.components, tr('frontend')), components = data.components ?? [];
    const drawn: { id: string; up?: boolean; off?: boolean }[] = [...[...loud, ...calm].map(row => ({ id: row.id, up: rowReviewable(row) })), ...omitted.map(row => ({ id: row.id, off: true }))];
    const { earlier } = pastUpdates(this.jobs, this.view, installedCore), checked = Boolean(check);
    this.toggleAttribute('data-found', coreMoves || available.length > 0); this.toggleAttribute('data-core-found', coreMoves);
    const go = (where: string) => this.context.navigate('comfy', where);
    const coreEvidence = this.evidence(core, 'core');
    return html`<div class="bg" aria-hidden="true"></div><div class="beam" aria-hidden="true"></div>
      <div class="work">
        ${versionBoard({ strands: strands(drawn), installed: installedCore, latest: latestCore, coreMoves, earlier, picked: this.picked, hot: this.hot })}
        <section class="stage"><div class="stack">
          <div class="cola">
            <section class="core">
              <div class="kind"><h3>${tr('coreTitle')}</h3><span>${tr('upCoreKind')}</span>${core ? pill(availability(core)) : nothing}</div>
              <dl class="big"><div><dt class="sr">${tr('installedVersion')}</dt><dd>${installedCore}</dd></div>${coreMoves ? html`<span aria-hidden="true">→</span><div><dt class="sr">${tr('latestStable')}</dt><dd>${latestCore}</dd></div>` : nothing}</dl>
              <div class="facts">${facts.map(fact => html`<div><small>${fact.name}</small><span title=${fact.version}>${fact.version}</span></div>`)}</div>
              <div class="core-action">${readiness(op, null, 'updates', false, go)}
                ${coreMoves ? html`<button type="button" class="core-go" ?disabled=${!reviewable || Boolean(this.busy)} @click=${() => this.reviewPlan({ kind: 'core-update' })}>${tr('coreUpdate')}</button>` : nothing}</div>
              ${coreEvidence ?? (!checked ? html`<p class="first">${tr('checkCoreFirst')}</p>` : nothing)}
              <div class="support">${this.packLine()}
                ${components.length ? html`<details class="components"><summary>${tr('componentTitle')}</summary><dl>${components.map(item => html`<div><dt>${item.name}</dt><dd>${item.version || '—'}</dd><dd>${item.status && item.status !== 'installed' ? item.status : ''}</dd></div>`)}</dl></details>` : nothing}</div>
            </section>
            ${this.past(installedCore)}
          </div>
          <div class="colb">
            <section class="nodes" ?data-dim=${Boolean(this.hot)} ?data-long=${loud.length + calm.length + omitted.length > 8}>
              <header class="zone"><h3>${tr('customNodeTitle')}</h3><small>${tr('upOnBase', { count: all.length })}</small>
                <span class="selection">${available.length && reviewable ? html`<button type="button" class="bare" @click=${() => { this.picked = new Set(available.map(row => row.id)); }}>${tr('selectAvailable')}</button>` : nothing}
                  ${this.picked.size ? html`<button type="button" class="bare" @click=${() => { this.picked = new Set(); }}>${tr('clearSelection')}</button>` : nothing}</span></header>
              ${loud.map(row => this.row(row, checked, true))}
              ${calm.length ? html`<details class="calm" open><summary><strong>${tr(checked ? 'upCalmChecked' : 'upCalmUnchecked', { count: calm.length })}</strong></summary><div class="lines">${calm.map(row => this.row(row, checked, false))}</div></details>` : nothing}
              ${omitted.length ? html`<details class="omitted" open><summary><h4>${tr('excludedUpdates')}</h4><small>${omitted.length}</small></summary><div class="lines">${omitted.map(row => this.row(row, checked, false))}</div></details>` : nothing}
              ${all.length ? nothing : html`<p class="empty">${tr(checked ? 'noMatchingUpdates' : 'unchecked')}</p>`}
            </section>
            <aside class="side">${this.board()}</aside>
          </div>
        </div></section>
      </div>
      <header class="top"><b>${tr('upTitle')}</b><awiw-comfy-env-picker class="env" .items=${this.context.environments()} .current=${this.context.environment()} .pick=${(id: string) => this.context.select(id)}></awiw-comfy-env-picker><small>${check?.checkedAt ? tr('checked', { time: new Date(check.checkedAt).toLocaleString(getLocale()) }) : tr('unchecked')}</small>
        ${check ? html`<p class="found"><span class="c">${tr('coreTitle')}</span> ${coreMoves ? html`${installedCore} → <em>${latestCore}</em>` : tr(core ? availability(core) : 'updateNotChecked')}<i>·</i><span class="n">${tr('customNodeTitle')}</span> ${tr('upSumNodes', { available: available.length, current: rows.current, excluded: omitted.length })}</p>` : nothing}</header>
      <footer class="act"><div>${this.picked.size ? html`<strong>${tr('selectedCount', { count: this.picked.size })}</strong>` : nothing}<small>${tr('requirementsHelp')}</small></div>
        ${this.picked.size ? html`          <label class="script" title=${tr('scriptHelp')}><input type="checkbox" .checked=${this.script} @change=${(event: Event) => { this.script = (event.target as HTMLInputElement).checked; }}><i aria-hidden="true"></i><span>${tr('script')}</span></label>
          <button type="button" class="primary" ?disabled=${!reviewable || Boolean(this.busy)} @click=${() => this.reviewPlan({ kind: 'nodes-update', names: [...this.picked] })}>${tr('selectedUpdates', { count: this.picked.size })}</button>` : nothing}
        <button type="button" class=${checked ? '' : 'primary'} ?disabled=${this.busy === 'checking'} @click=${() => this.check()}>${tr(this.busy === 'checking' ? 'checking' : 'check')}</button></footer>
      ${this.busy ? html`<p class="working" role="status">${tr(this.busy)}</p>` : nothing}
      ${this.failure && !this.plan ? html`<p class="failure" role="alert" @click=${() => { this.failure = ''; }}>${this.failure}</p>` : nothing}
      ${this.windows()}`;
  }
}
customElements.define('awiw-comfy-updates', ComfyUpdates);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-updates': ComfyUpdates }
}
