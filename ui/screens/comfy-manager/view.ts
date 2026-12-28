// The decisions of the two management screens (custom nodes, updates), without document, clock or server: which screen a
// job belongs to, what a node's files say, the lens over many names, where a new node would be installed, what blocks an
// action, which jobs the screen shows and how a plan is said in plain words. Moved from the old screen
// (src/comfy-manager.js, -layout.js, comfy-job-scope.js, comfy-install-path.js, 2026-12-20); the old updates screen
// imports the shared rules from here until it is rebuilt.
import type { ManagementJob, ManagementNode, ManagementOperation, ManagementPlan, RegistryNode, SourceReceipt } from '../../data/comfy-types.ts';

type Leaf = 'updates' | 'custom-nodes';
const UPDATES = new Set(['core-update', 'nodes-update', 'git-update']);
const CUSTOM_NODES = new Set(['node-registry-install', 'node-version', 'node-git-install', 'node-local-install', 'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-dependencies']);

/** The screen that owns a recorded management action; unknown kinds stay unclassified (other activity). */
export function classifyComfyJobWorkspace(job: { kind?: string } | null | undefined) {
  if (UPDATES.has(job?.kind ?? '')) return 'updates';
  // node-restore restores a node-remove receipt; update recovery stays part of the update job.
  if (CUSTOM_NODES.has(job?.kind ?? '')) return 'custom-nodes';
  if (job?.kind === 'launch' || job?.kind === 'install') return 'launcher';
  if (job?.kind === 'console' || job?.kind === 'diagnostic') return 'console';
  return null;
}
export const active = (job: { status?: string }) => job.status === 'running' || job.status === 'queued';

/* ---------- a node's files and the filters ---------- */

/** One field finds what is installed and brings in what is not: an address is Git, a path a folder, anything else a name. */
export function findKind(value: string): '' | 'git' | 'local' | 'name' {
  const text = String(value || '').trim();
  if (!text) return '';
  if (/^(https?:|ssh:|git@|github\.com\/)/i.test(text)) return 'git';
  if (/^[a-z]:[\\/]|^[\\/~]/i.test(text)) return 'local';
  return 'name';
}

/** An http(s) address without credentials, or nothing (never a link to anything else). */
export function safeLink(value: string | undefined) {
  try { const url = new URL(value ?? ''); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
/** A version and, when it is a commit, its first 8 characters. */
export function versionParts(version: string | null | undefined, revision: string | null | undefined) {
  const hash = /^[a-f0-9]{7,64}$/i.test(revision || '') ? String(revision) : '';
  return { version: version || '', hash, short: hash.slice(0, 8) };
}

/* ---------- the lens: with many names, the strip swells where the pointer is ---------- */

/* ---------- where a new node would be installed (a preview: the server checks again at review and apply) ---------- */
/** What the typed text puts in the install draft: a github.com/… address gains https://. */
export const draftSource = (kind: 'git' | 'local', text: string) => kind === 'git' && /^github\.com\//i.test(text) ? 'https://' + text : text;

/* ---------- what blocks an action ---------- */
const ALLOW: ManagementOperation = { canReview: true, canApply: true, blocker: null };
export const operationOf = (...candidates: (ManagementOperation | null | undefined)[]) => candidates.find(Boolean) ?? ALLOW;
export const canReview = (op: ManagementOperation) => op.canReview !== false;
export const canApply = (op: ManagementOperation) => op.canApply !== false && !op.blocker;
/** "Stop and update": the server may stop the ComfyUI AWIW started, for a reviewed update only. */
export const canStopForUpdate = (op: ManagementOperation, plan: ManagementPlan | null) =>
  op.canStopForUpdate === true && classifyComfyJobWorkspace(plan) === 'updates' && !canApply(op);
type Notice = { ready: boolean; message: string; messageKey: string; go: '' | 'launcher' | 'console' } | null;
/** The line that says why applying waits (null: nothing to say). In a review, "ready to apply" when nothing blocks. */
const WAITS: Record<string, string> = { runtime_transition: 'runtimeMoving', runtime_changed: 'runtimeChanged', update_readiness_unavailable: 'runtimeUnchecked' };
export function operationNotice(op: ManagementOperation, plan: ManagementPlan | null, leaf: Leaf, inReview = false): Notice {
  const blocker = op.blocker;
  if (!blocker && op.canApply !== false) return inReview ? { ready: true, message: '', messageKey: 'readyToApply', go: '' } : null;
  const kind = blocker?.kind, stopHere = op.canStopForUpdate === true && (classifyComfyJobWorkspace(plan) === 'updates' || !plan && leaf === 'updates');
  const runtimeKey = blocker?.code === 'generation_busy' ? 'generationBeforeUpdate' : canStopForUpdate(op, plan) ? 'stopAndUpdateHelp' : stopHere ? 'runtimeCanStopForUpdate'
    : op.runtime?.owned === false ? 'externalRuntimeBeforeUpdate' : WAITS[blocker?.code ?? ''] ? WAITS[blocker?.code ?? ''] : blocker?.code && blocker.code !== 'runtime_running' && blocker.message ? '' : 'runtimePrerequisite';
  const runtimeText = runtimeKey ? '' : blocker?.message ?? '';
  const [messageKey, message] = blocker?.code === 'generation_busy' ? ['generationBeforeUpdate', ''] : kind === 'runtime' ? [runtimeKey, runtimeText]
    : kind === 'console' ? ['consolePrerequisite', ''] : kind === 'management' ? ['managementPrerequisite', ''] : blocker?.message ? ['', blocker.message] : ['applyUnavailable', ''];
  return { ready: false, message, messageKey, go: kind === 'runtime' && !stopHere ? 'launcher' : kind === 'console' ? 'console' : '' };
}

/* ---------- plans said in plain words ---------- */
export const planEvidence = (plan: ManagementPlan) => [...(plan.dependencyFiles || []), ...(plan.targets || []).flatMap(item => (item.dependencyFiles || []).map(file => ({ ...file, path: `${item.name}/${file.path}` })))];
type VersionRow = {
  installedVersion?: string | null; latestVersion?: string | null; installedRevision?: string | null; latestRevision?: string | null;
  installed?: string | null; latest?: string | null; localHead?: string | null; head?: string | null; commit?: string | null;
};
/** Installed → latest. Older records only had display strings: a commit there is never shown as a version number. */
export function updateVersions(row: VersionRow) {
  const legacy = (value: string | null | undefined) => /^v?\d+\.\d+(?:\.|$)/.test(value || '') ? value! : null;
  const installedVersion = row.installedVersion ?? legacy(row.installed), latestVersion = row.latestVersion ?? legacy(row.latest);
  const installedRevision = row.installedRevision || row.localHead || row.head || (!installedVersion ? row.installed : null);
  const latestRevision = row.latestRevision || row.commit || (!latestVersion ? row.latest : null);
  const installed = versionParts(installedVersion, installedRevision), latest = versionParts(latestVersion, latestRevision);
  return { installed, latest, moves: Boolean(latestVersion || latestRevision) && (latestVersion !== installedVersion || latestRevision !== installedRevision) };
}

/* ---------- the updates screen ---------- */
export type UpdateRow = VersionRow & {
  id: string; name: string; state?: string; availability?: string; canReview?: boolean; reasonCode?: string; message?: string;
  remoteCheck?: { status?: string; message?: string }; gitInspection?: { state?: string; operation?: string; detail?: string };
  trackedChanges?: unknown[]; untrackedChanges?: unknown[]; changesTruncated?: boolean; changed?: string[]; changedFiles?: string[]; changedFileCount?: number;
};
export type UpdateCheck = { checkedAt?: string; rows?: UpdateRow[] };
export const availability = (row: UpdateRow | undefined) => row?.availability || row?.state || 'unknown';
/** The server offers this row for review now. */
export const rowReviewable = (row: UpdateRow | undefined) => Boolean(row) && availability(row) === 'available' && (row!.canReview ?? row!.state === 'available');
export const rowCategory = (row: UpdateRow) => row.state === 'excluded' ? 'excluded' : row.state === 'failed' ? 'failed' : availability(row);
const SHORT: Record<string, string> = { registry_version: 'reasonRegistryVersion', not_git: 'reasonLocalSource', git_metadata_invalid: 'reasonCheckoutIncomplete', git_unavailable: 'reasonGitUnavailable', git_inspection_failed: 'reasonCheckoutUnchecked', linked_directory: 'nodeLinkedFolder', detached_head: 'reasonDetachedShort', not_tracking_origin: 'reasonTrackingShort', non_official_core: 'reasonUnofficialShort', diverged: 'reasonDivergedShort', version_unknown: 'reasonVersionUnknownShort', check_failed: 'reasonCheckFailedShort', local_changes: 'nodeModifiedFiles' };
const LONG: Record<string, string> = { registry_version: 'reasonRegistryVersion', not_git: 'reasonNotGit', git_metadata_invalid: 'reasonGitMetadata', git_unavailable: 'reasonGitUnavailable', git_inspection_failed: 'reasonGitInspection', linked_directory: 'reasonLinked', detached_head: 'reasonDetached', not_tracking_origin: 'reasonUpstream', non_official_core: 'reasonUnofficial', diverged: 'reasonDiverged', version_unknown: 'reasonUnknown', check_failed: 'reasonCheckFailed' };
const STEPS: Record<string, string> = { metadata: 'gitStepMetadata', 'repository-root': 'gitStepRoot', head: 'gitStepHead', branch: 'gitStepBranch', 'source-changes': 'gitStepChanges', origin: 'gitStepOrigin' };
type Said = { key?: string; text?: string }[];
/** Why a row is (not) offered, as text keys and raw text in order (old comfy-manager.js updateReason); compact: one short key. */
export function updateReason(row: UpdateRow | undefined, compact = false): Said {
  if (!row) return [];
  const additional = rowReviewable(row) && Boolean(row.untrackedChanges?.length) && !row.trackedChanges?.length;
  if (compact) {
    if (additional) return [{ key: 'reasonAdditionalPreserved' }];
    const key = SHORT[row.reasonCode ?? ''];
    return key ? [{ key }] : row.remoteCheck?.status === 'failed' ? [{ key: 'reasonCheckFailedShort' }] : row.message ? [{ key: 'reasonDetails' }] : [];
  }
  const remote: Said = row.reasonCode !== 'check_failed' && row.remoteCheck?.status === 'failed'
    ? [{ key: 'reasonRemoteCheckFailed' }, ...(row.remoteCheck.message ? [{ text: String(row.remoteCheck.message).slice(0, 800) }] : [])] : [];
  if (row.reasonCode === 'local_changes') return [{ key: row.trackedChanges?.length ? 'trackedBlocker' : 'localFilesBlocker' }, ...remote];
  if (additional) return [{ key: 'untrackedPreserved' }];
  const key = LONG[row.reasonCode ?? ''], detail = row.gitInspection?.state === 'verified' || row.reasonCode === 'not_git' ? '' : row.gitInspection?.detail || '';
  const step = STEPS[row.gitInspection?.operation ?? ''];
  if (!key) return [...(row.message ? [{ text: row.message }] : []), ...remote];
  const more: Said = detail ? [...(step ? [{ key: step }] : []), { text: String(detail).slice(0, 800) }] : row.reasonCode === 'check_failed' && row.message ? [{ text: row.message }] : [];
  return [{ key }, ...more, ...remote];
}
export const localFiles = (row: UpdateRow | undefined) => ({
  tracked: (row?.trackedChanges ?? []).map(item => typeof item === 'string' ? item : (item as { path?: string; name?: string })?.path || (item as { name?: string })?.name || JSON.stringify(item)),
  untracked: (row?.untrackedChanges ?? []).map(item => typeof item === 'string' ? item : (item as { path?: string; name?: string })?.path || (item as { name?: string })?.name || JSON.stringify(item)),
});
type UpdatesInput = { check?: UpdateCheck | null; nodes?: readonly ManagementNode[]; core?: { version?: string; head?: string } | null };
/** The core row, and the node rows: the ones that speak (offered, or with a reason) stand apart when there are more than six. */
export function updateRows(data: UpdatesInput) {
  const check = data.check ?? null, rows = check?.rows ?? [], core = rows.find(row => row.id === 'core');
  const all: UpdateRow[] = check ? rows.filter(row => row.id !== 'core') : (data.nodes ?? []).map(node => ({ ...node, installed: node.version || node.head?.slice(0, 12), installedVersion: node.version || null, installedRevision: node.head || null, state: 'unknown' } as UpdateRow));
  const main = all.filter(row => !['excluded', 'failed'].includes(rowCategory(row))).sort((a, b) => Number(rowReviewable(b)) - Number(rowReviewable(a)));
  const omitted = all.filter(row => ['excluded', 'failed'].includes(rowCategory(row)));
  const speaks = (row: UpdateRow) => rowReviewable(row) || updateReason(row).length > 0 || localFiles(row).tracked.length + localFiles(row).untracked.length > 0;
  const crowded = main.length > 6, loud = crowded ? main.filter(speaks) : main, calm = crowded ? main.filter(row => !speaks(row)) : [];
  const available = all.filter(rowReviewable);
  return {
    check, core, all, loud, calm, omitted, available, coreMoves: rowReviewable(core),
    installedCore: core?.installed || data.core?.version || data.core?.head?.slice(0, 12) || '—', latestCore: core?.latest || '—',
    current: all.filter(row => rowCategory(row) === 'current').length,
  };
}
/** Python, PyTorch, the frontend and attention, from the detected components (only those found). */
export function runtimeFacts(components: readonly { name?: string; version?: string }[] = [], frontend = 'Frontend') {
  const find = (test: RegExp) => components.find(item => test.test(item.name ?? ''))?.version;
  return ([['Python', find(/^python$/i)], ['PyTorch', find(/^torch$/i)], [frontend, find(/^comfyui_frontend_package$/i)], ['Attention', find(/sageattention/i)]] as const)
    .filter(([, version]) => version).map(([name, version]) => ({ name, version: version! }));
}
/** A seeded 0…1 used to scatter the lines of light (the same picture on every draw). */
const rnd = (a: number, b: number) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
export type Strand = { id: string; up: boolean; off: boolean; own: boolean; f: string; t: string; d: string; dl: string };
/** The picture's lines: every node a small bundle of thin lines beside the core (offered ones warm, left-out ones dim);
 * with no nodes the core's own lines. Positions are the old screen's formula. */
export function strands(drawn: readonly { id: string; up?: boolean; off?: boolean }[]): Strand[] {
  const out: Strand[] = [];
  if (!drawn.length) {
    for (let index = 0; index < 32; index++) { const time = 5.5 + rnd(index, 6) * 7; out.push({ id: '', up: false, off: false, own: true, f: (index / 32).toFixed(4), t: (8 + Math.pow(rnd(index, 3), 1.3) * 40).toFixed(1), d: time.toFixed(2), dl: (-rnd(index, 7) * time).toFixed(2) }); }
    return out;
  }
  const per = Math.max(1, Math.min(6, Math.round(32 / drawn.length))), between = per > 1 ? .7 : 0;
  const units = Math.max(drawn.length * per + Math.max(drawn.length - 1, 0) * between, 11.5);
  let at = 0, line = 0;
  for (const { id, up = false, off = false } of drawn) {
    for (let index = 0; index < per; index++, line++, at++) {
      const top = off ? 36 + rnd(line, 1) * 22 : up ? 2 + rnd(line, 2) * 7 : 5 + Math.pow(rnd(line, 3), 1.4) * 30;
      const time = up ? 3 + rnd(line, 4) * 1.8 : off ? 9 + rnd(line, 5) * 7 : 4.6 + rnd(line, 6) * 6.5;
      out.push({ id, up, off, own: false, f: (at / units).toFixed(4), t: top.toFixed(1), d: time.toFixed(2), dl: (-rnd(line, 7) * time).toFixed(2) });
    }
    at += between;
  }
  return out;
}
/** A version number inside a job name ("Update ComfyUI to official stable v0.47.0" → 0.47.0). */
const versionIn = (name: string | undefined) => /\bv?(\d+\.\d+\.\d+)\b/.exec(name || '')?.[1] ?? '';
/** Earlier finished update jobs under the core (nine), and the earlier versions on the picture's column (five). */
export function pastUpdates(jobs: readonly ManagementJob[], view: JobView, installedCore: string) {
  const { owned, visible } = visibleJobs(jobs, 'updates', view, true), shown = new Set(visible.map(job => job.id));
  const past = owned.filter(job => !active(job)).slice(0, 9).map(job => ({ job, shown: shown.has(job.id), version: versionIn(job.name) }));
  const earlier = [...new Set(past.map(item => item.version).filter(version => version && version !== installedCore))].slice(0, 5);
  return { past, earlier };
}
export const bytesLabel = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
export type Backup = { id: string; name?: string; createdAt?: string; bytes: number | null; keep?: boolean; removable?: boolean };
/** The recovery copies: the sum (or "measuring"), and each copy's mark — kept, in use, will go, stays. */
export function backupsView(rows: readonly Backup[], picked: ReadonlySet<string>) {
  const size = (list: readonly Backup[]) => list.every(row => row.bytes !== null) ? bytesLabel(list.reduce((sum, row) => sum + (row.bytes || 0), 0)) : '';
  const marked = rows.map(row => ({ row, version: versionIn(row.name), mark: row.keep ? 'backupsKeep' : !row.removable ? 'backupsInUse' : picked.has(row.id) ? 'backupsWillGo' : 'backupsStays' }));
  const chosen = rows.filter(row => picked.has(row.id));
  return { marked, total: size(rows), chosen, chosenSize: size(chosen) };
}

/* ---------- jobs ---------- */
export type JobView = { selected: string; followed: ReadonlySet<string>; dismissed: ReadonlySet<string>; historyClosed: boolean };
/** The screen's own jobs (newest first), the live ones and the ones shown: live work, else the chosen one, else the followed/last result. */
export function visibleJobs(jobs: readonly ManagementJob[], leaf: string, view: JobView, latest = false) {
  const ordered = [...jobs].reverse(), owned = ordered.filter(job => classifyComfyJobWorkspace(job) === leaf), live = owned.filter(active);
  const selected = owned.find(job => job.id === view.selected);
  const visible = live.length ? live : selected ? [selected] : owned.filter(job => view.followed.has(job.id) && !view.dismissed.has(job.id)).slice(0, 1);
  if (latest && !view.historyClosed && !visible.length) { const last = owned.find(job => !view.dismissed.has(job.id)); if (last) visible.push(last); }
  return { ordered, owned, live, visible };
}
/** A job record that finished since the last list: the inventory is read again once it is quiet. */
export const jobsFinished = (before: readonly ManagementJob[], after: readonly ManagementJob[]) => {
  const was = new Map(before.map(job => [job.id, job.status]));
  return after.some(job => was.get(job.id) !== job.status && !active(job));
};
const STAGES: Record<string, string> = { 'stopping-runtime': 'stageStoppingRuntime', 'backing-up-environment': 'stageBackup', 'checking-dependencies-before': 'stageDependenciesBefore', 'checking-dependencies-after': 'stageDependenciesAfter', 'installing-package': 'stageInstalling', restoring: 'stageRestoring' };
/** A live job's stage as a text key with values, or the raw stage; a finished job has none. */
export function jobStage(job: ManagementJob): { key: string; values?: Record<string, string>; text?: string } | null {
  if (!active(job)) return null;
  const update = /^updating-(\d+)-of-(\d+)$/.exec(job.stage || '');
  if (update) return { key: 'stageUpdating', values: { current: update[1], total: update[2] } };
  return STAGES[job.stage ?? ''] ? { key: STAGES[job.stage ?? ''] } : job.stage ? { key: '', text: job.stage } : null;
}
/** m:ss or h:mm:ss since the job started (no clock: empty). */
export function elapsed(job: ManagementJob | undefined, now: number) {
  const started = Date.parse(job?.startedAt || job?.createdAt || '');
  if (!Number.isFinite(started)) return '';
  const seconds = Math.max(0, Math.floor((now - started) / 1000)), pad = (n: number) => String(n).padStart(2, '0');
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` : `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
}

/* ---------- Registry and source receipts ---------- */
export const registryResults = (reply: RegistryNode[] | { nodes?: RegistryNode[]; items?: RegistryNode[] }) => (Array.isArray(reply) ? reply : reply.nodes || reply.items || []);
/** A receipt for exactly this node, read-only and complete in shape; anything else is refused. */
export const receiptValid = (data: SourceReceipt | null | undefined, nodeId: string): data is SourceReceipt => Boolean(data && data.nodeId === nodeId && data.readOnly === true
  && Array.isArray(data.trackedChanges) && Array.isArray(data.untrackedChanges) && typeof data.patch === 'string' && typeof data.patchComplete === 'boolean' && Array.isArray(data.blockers));
export const patchSavable = (data: SourceReceipt) => Boolean(data.patch) && !data.patchTruncated && data.patchComplete === true;
export const diffLineKind = (line: string) => /^(?:diff|index|---|\+\+\+|@@)/.test(line) ? 'header' : line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : 'context';
export const patchFileName = (name: string) => `${String(name).replace(/[^\p{L}\p{N}._-]/gu, '-').slice(0, 100) || 'node'}-local-changes.patch`;
