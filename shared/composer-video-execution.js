const ACTIVE = new Set(['queued', 'running']);
const ACTIVE_RUN = new Set(['running', 'stopping']);
const TERMINAL = new Set(['complete', 'failed', 'canceled', 'interrupted']);
const STAGES = new Set(['queued', 'loading', 'encoding', 'preparing-sampling', 'sampling', 'decoding', 'saving', 'preparing', 'running', 'complete', 'failed', 'canceled']);
const message = value => typeof value === 'string' ? value : typeof value?.message === 'string' ? value.message : '';

function timestamp(value) {
  if (typeof value !== 'string') return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts) return null;
  const [, year, month, day, hour, minute, second] = parts.map(Number);
  if (month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate() || hour > 23 || minute > 59 || second > 59) return null;
  const result = Date.parse(value);
  return Number.isFinite(result) ? result : null;
}

function executionJob(project, jobs, selected) {
  const run = project?.run;
  const recordedById=new Map((project?.scenes||[]).flatMap(scene=>scene.candidates||[]).map(job=>[job.promptId,job]));
  const fresh = new Map(jobs.filter(job => {
    if(!job?.promptId)return false;
    const recorded=recordedById.get(job.promptId),owner=recorded?.environmentId||run?.executionEnvironmentId||project?.environmentId;
    return !job.environmentId||!owner||job.environmentId===owner;
  }).map(job => [job.promptId, job]));
  const scenes = project?.scenes || [];
  const candidates = scene => (scene?.candidates || []).map(candidate => fresh.get(candidate.promptId) || (selected?.promptId === candidate.promptId ? selected : candidate));
  if (run?.currentPromptId) {
    const recorded = scenes.flatMap(scene => scene.candidates || []).find(job => job.promptId === run.currentPromptId);
    const exact = fresh.get(run.currentPromptId) || (selected?.promptId === run.currentPromptId ? selected : recorded);
    if (exact) return exact;
  }
  const scope = run?.sceneIds?.length ? scenes.filter(scene => run.sceneIds.includes(scene.id)) : scenes;
  const ordered = [...scope].reverse().sort((a, b) => Number(b.id === run?.currentSceneId) - Number(a.id === run?.currentSceneId));
  const owned = ordered.flatMap(scene => {
    const rows = candidates(scene).reverse();
    return rows.sort((a, b) => Number(b.promptId === scene.selectedCandidateId) - Number(a.promptId === scene.selectedCandidateId));
  }).filter(job => !run?.id || !job.runId || job.runId === run.id);
  const active = owned.find(job => ACTIVE.has(job.status));
  if (!run || ACTIVE_RUN.has(run.status)) return active || (run?.phase === 'generating' ? owned.find(job => job.runId === run.id) : null) || null;
  if (!TERMINAL.has(run.status)) return active || null;
  return owned.find(job => job.runId === run.id) || owned[0] || null;
}

// Presentation only. Ownership, observed steps and confirmed timestamps come
// from the current project; an unrelated preview cannot become its execution.
/** @param {{project?:object, jobs?:object[], selected?:object, submitting?:boolean, canceling?:boolean, loading?:boolean, ready?:boolean, reason?:string, uncertain?:boolean, now?:number}} [state] */
export function resolveVideoExecution({ project, jobs = [], selected, submitting = false, canceling = false, loading = false, ready = false, reason = '', uncertain = false, now = Date.now() } = {}) {
  // Autosave may still be pending before the next run replaces the previous
  // terminal record. During that submission, the old result is not its job.
  const previousRun = project?.run;
  const pendingSubmission = submitting && !ACTIVE_RUN.has(previousRun?.status);
  const run = pendingSubmission ? null : previousRun;
  const job = pendingSubmission ? null : executionJob(project, jobs, selected);
  const runActive = ACTIVE_RUN.has(run?.status), runTerminal = TERMINAL.has(run?.status);
  const active = !runTerminal && (runActive || ACTIVE.has(job?.status) || submitting);
  const disconnected = uncertain || Boolean(job?.connectionError) || job?.progress?.status === 'disconnected';
  let state = ready && !loading ? 'ready' : 'blocked';
  if (runTerminal) state = run.status === 'interrupted' ? 'disconnected' : run.status;
  else if (active) state = run?.status === 'stopping' || canceling ? 'canceling' : disconnected ? 'disconnected' : job?.status === 'queued' ? 'queued' : 'running';
  else if (disconnected) state = 'disconnected';

  const node = job?.progress?.node;
  const steps = Number.isFinite(node?.value) && node.value > 0 && Number.isFinite(node?.max) && node.max > 0;
  let stage = runTerminal ? (run.status === 'interrupted' ? 'running' : run.status) : STAGES.has(job?.stage?.id) ? job.stage.id : job?.status === 'queued' ? 'queued' : steps && !job?.stage ? 'sampling' : 'running';
  if (!job && !runTerminal) stage = submitting || run?.phase === 'submitting' ? 'submitting' : 'preparing';
  if (active && TERMINAL.has(stage)) stage = 'running';
  if (disconnected && active && state !== 'canceling') stage = 'running';
  const measured = active && !runTerminal && !disconnected && stage === 'sampling' && steps;
  const start = timestamp(job?.startedAt || (!job ? run?.startedAt : undefined));
  const terminalTiming = runTerminal || TERMINAL.has(job?.status);
  const end = terminalTiming ? timestamp(job?.finishedAt || (!job ? run?.finishedAt : undefined)) : Number.isFinite(now) ? now : null;
  const elapsedMs = start !== null && end !== null && end >= start ? end - start : null;
  const detail = message(run?.error) || message(job?.connectionError) || message(job?.error) || (state === 'blocked' || state === 'disconnected' ? message(reason) : '') || (active ? message(node?.label) : '');
  return { state, stage, job, active, indeterminate: !measured && (active || loading), value: measured ? Math.min(node.value, node.max) : null, max: measured ? node.max : null, elapsedMs, detail };
}
