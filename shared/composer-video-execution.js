const ACTIVE = new Set(['queued', 'running']);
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

// Presentation only. Ownership, observed steps and confirmed timestamps come from the run of the work on show;
// an unrelated preview cannot become its execution.
/** @param {{job?:object, submitting?:boolean, canceling?:boolean, uncertain?:boolean, loading?:boolean, ready?:boolean, reason?:string, now?:number}} [state] */
export function videoProgress({ job: known, submitting = false, canceling = false, uncertain = false, loading = false, ready = false, reason = '', now = Date.now() } = {}) {
  // While a new run is being sent, the last result is not its job.
  const job = submitting && !ACTIVE.has(known?.status) ? null : known || null;
  const ended = TERMINAL.has(job?.status), active = submitting || ACTIVE.has(job?.status);
  const disconnected = !submitting && (uncertain || Boolean(job?.connectionError) || job?.progress?.status === 'disconnected');
  const state = active ? canceling ? 'canceling' : disconnected ? 'disconnected' : job?.status === 'queued' ? 'queued' : 'running'
    : disconnected ? 'disconnected' : ended ? job.status : ready && !loading ? 'ready' : 'blocked';
  const node = job?.progress?.node;
  const steps = Number.isFinite(node?.value) && node.value > 0 && Number.isFinite(node?.max) && node.max > 0;
  let stage = STAGES.has(job?.stage?.id) ? job.stage.id : job?.status === 'queued' ? 'queued' : steps && !job?.stage ? 'sampling' : 'running';
  if (!job) stage = submitting ? 'submitting' : 'preparing';
  if (active && (TERMINAL.has(stage) || disconnected && state !== 'canceling')) stage = 'running';
  const measured = active && !disconnected && stage === 'sampling' && steps;
  const start = timestamp(job?.startedAt), end = ended ? timestamp(job?.finishedAt) : Number.isFinite(now) ? now : null;
  const elapsedMs = start !== null && end !== null && end >= start ? end - start : null;
  const detail = message(job?.connectionError) || message(job?.error) || (['blocked', 'disconnected'].includes(state) ? message(reason) : '') || (active ? message(node?.label) : '');
  return { state, stage, job, active, indeterminate: !measured && (active || loading), value: measured ? Math.min(node.value, node.max) : null, max: measured ? node.max : null, elapsedMs, detail };
}
