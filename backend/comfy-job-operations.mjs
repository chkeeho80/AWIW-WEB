import { createHash, randomUUID } from 'node:crypto';
import { snapshotComfyWorkflow } from './comfy-workflow-validation.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => value && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value))
  && Reflect.ownKeys(value).every(key => typeof key === 'string')
  && Object.values(Object.getOwnPropertyDescriptors(value)).every(field => field.enumerable && Object.hasOwn(field, 'value'));
const statuses = new Set(['submitting', 'unknown', 'queued', 'running', 'complete', 'failed', 'canceled']);
const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : null;
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const terminal = status => ['complete', 'failed', 'canceled'].includes(status);

function identifier(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value)) throw fail(400, `Choose a valid ${label}.`);
  return value;
}
function fields(value, allowed) {
  if (!plain(value) || Object.keys(value).some(key => !allowed.includes(key))) throw fail(400, 'Use supported job request fields.');
}
function pagination(value) {
  const offset = value.offset ?? 0, limit = value.limit ?? 30;
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100)
    throw fail(400, 'Use a non-negative offset and a page size between 1 and 100.');
  return { offset, limit };
}
function callerSignal(options) {
  fields(options, ['signal']); const signal = options.signal;
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw fail(400, 'Use an AbortSignal for job operations.');
  if (signal?.aborted) throw fail(499, 'The job request was canceled.');
  return signal;
}
function waitForCaller(operation, signal) {
  if (!signal) return operation;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => { if (settled) return; settled = true; signal.removeEventListener('abort', abort); callback(value); };
    const abort = () => finish(reject, fail(499, 'The wait was canceled. An accepted ComfyUI job continues.'));
    signal.addEventListener('abort', abort, { once: true });
    operation.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
  });
}

function progressSummary(progress) {
  if (!progress || typeof progress !== 'object') return null;
  const node = progress.node && typeof progress.node === 'object' ? {
    id: text(progress.node.id, 100), label: text(progress.node.label, 200),
    value: number(progress.node.value), max: number(progress.node.max), percent: number(progress.node.percent),
  } : null;
  return { status: text(progress.status, 40), completed: number(progress.completed), total: number(progress.total),
    percent: number(progress.percent), queueRemaining: number(progress.queueRemaining), node };
}

// One projection is shared by direct calls and HTTP/MCP adapters. Stored graphs,
// provider exceptions, paths and launch configuration never enter this port.
export function comfyJobSummary(job, progress = job.progress) {
  return { id: text(job.id, 200), promptId: text(job.promptId, 200), environmentId: text(job.environmentId, 200),
    requestId: text(job.requestId, 200), name: text(job.name, 160), status: text(job.status, 40), origin: text(job.origin, 80),
    submittedAt: text(job.submittedAt, 80), startedAt: text(job.startedAt, 80), finishedAt: text(job.finishedAt, 80),
    queuePosition: number(job.queuePosition), outputCount: Array.isArray(job.files) ? job.files.length : 0,
    progress: progressSummary(progress), hasError: Boolean(job.error), activityUnverified: Boolean(job.activityUnverified) };
}

// The owner injects its existing state store, native transport and reconciliation.
// There is no second job database, process owner, or global cancellation path.
export function createComfyJobOperations({ getState, getEnvironment, save, submitWorkflow, cancelOwnedJob,
  observeJobs, getProgress = job => job.progress, isClosing = () => false, assertWorkflowAllowed = () => {},
  onSubmissionRejected = () => {} }) {
  const pending = new Map(), admitted = new Set(); let closed = false, closing;
  const ready = () => { if (closed || isClosing()) throw fail(503, 'ComfyUI services are shutting down.'); };
  const environment = id => { ready(); identifier(id, 'environment'); const item = getEnvironment(id); if (!item) throw fail(404, 'The ComfyUI environment was not found.'); return structuredClone(item); };
  const owned = (environmentId, promptId) => {
    identifier(promptId, 'prompt ID');
    const job = getState().jobs.find(item => item.environmentId === environmentId && item.promptId === promptId);
    if (!job) throw fail(404, 'This job was not submitted by AWIW in the selected environment.');
    return job;
  };
  const summary = job => comfyJobSummary(job, getProgress(job));
  function run(operation, signal) {
    const call = Promise.resolve().then(operation); admitted.add(call);
    void call.finally(() => admitted.delete(call)).catch(() => {});
    return waitForCaller(call, signal);
  }
  async function observe(item, jobs) {
    if (!jobs.length) return new Map();
    return observeJobs(item, jobs);
  }
  const observation = (observations, job) => observations.get(job.promptId) || { state: 'stored' };

  return Object.freeze({
    async list(environmentId, value = {}, options = {}) {
      environment(environmentId); const signal = callerSignal(options);
      fields(value, ['offset', 'limit', 'status', 'query']); const page = pagination(value);
      const status = value.status, query = value.query ?? '';
      if (status !== undefined && !statuses.has(status)) throw fail(400, 'Choose a supported job status.');
      if (typeof query !== 'string' || query.length > 200 || /[\0\r\n]/.test(query)) throw fail(400, 'Use a short job search.');
      const search = query.trim().toLowerCase();
      // Filter/page before contacting Comfy or projecting graph-containing rows.
      const rows = getState().jobs.filter(job => job.environmentId === environmentId && (!status || job.status === status)
        && (!search || [job.name, job.promptId, job.requestId].some(value => typeof value === 'string' && value.toLowerCase().includes(search)))).slice().reverse();
      const selected = rows.slice(page.offset, page.offset + page.limit);
      return run(() => {
        return { environmentId, items: selected.map(job => ({ ...summary(job), observation: { state: 'stored' } })),
          total: rows.length, ...page, hasMore: page.offset + selected.length < rows.length };
      }, signal);
    },
    async get(environmentId, promptId, options = {}) {
      const item = environment(environmentId), signal = callerSignal(options), job = owned(environmentId, promptId);
      return run(async () => { const observations = await observe(item, [job]); return { job: summary(job), observation: observation(observations, job) }; }, signal);
    },
    async outputs(environmentId, promptId, value = {}, options = {}) {
      const item = environment(environmentId), signal = callerSignal(options), job = owned(environmentId, promptId);
      fields(value, ['offset', 'limit']); const page = pagination(value);
      return run(async () => {
        const observations = await observe(item, [job]);
        const rows = (Array.isArray(job.files) ? job.files : []).flatMap((file, index) => {
          if (!file || typeof file.filename !== 'string' || !file.filename || file.filename.length > 512 || /[\\/\0]/.test(file.filename)
            || !['images', 'gifs', 'videos', 'audio'].includes(file.kind)) return [];
          return [{ index, kind: file.kind, filename: file.filename,
            url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(promptId)}&index=${index}` }];
        });
        const items = rows.slice(page.offset, page.offset + page.limit);
        return { environmentId, promptId, items, total: rows.length, ...page, hasMore: page.offset + items.length < rows.length,
          observation: observation(observations, job) };
      }, signal);
    },
    async submit(environmentId, value = {}, options = {}) {
      const item = environment(environmentId), signal = callerSignal(options);
      fields(value, ['requestId', 'name', 'workflow', 'savedWorkflowId']); const requestId = identifier(value.requestId, 'request ID');
      if ((value.workflow !== undefined) === (value.savedWorkflowId !== undefined)) throw fail(400, 'Provide one inline workflow or saved workflow ID.');
      if (value.name !== undefined && (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 160 || /[\0\r\n]/.test(value.name)))
        throw fail(400, 'Use a job name between 1 and 160 characters.');
      let source, savedName;
      if (value.savedWorkflowId !== undefined) {
        identifier(value.savedWorkflowId, 'saved workflow ID');
        const saved = getState().workflows.find(row => row.id === value.savedWorkflowId);
        if (!saved) throw fail(404, 'The saved workflow was not found.');
        source = saved.workflow || saved.graph || saved.prompt; savedName = saved.name;
      } else source = value.workflow;
      const workflow = snapshotComfyWorkflow(source), name = value.name?.trim() || text(savedName, 160) || 'Workflow';
      // Owner-provided synchronous admission runs before an execution record is
      // reserved or persisted. The native submission repeats its own checks.
      assertWorkflowAllowed(workflow);
      const fingerprint = createHash('sha256').update(JSON.stringify({ name, workflow })).digest('hex');
      const key = JSON.stringify([environmentId, requestId]);
      const previous = getState().jobs.find(job => job.environmentId === environmentId && job.requestId === requestId);
      if (previous && previous.requestFingerprint !== fingerprint) throw fail(409, 'This request ID was already used for different workflow inputs.');
      if (pending.has(key)) return waitForCaller(pending.get(key).then(result => ({ ...result, reused: true })), signal);
      if (previous) {
        if (!previous.promptId) throw fail(409, 'The earlier submission has no confirmed prompt ID. Inspect its request ID in AWIW job history before starting another generation.');
        return { job: summary(previous), reused: true };
      }
      const reservationId = randomUUID();
      const reservation = { id: reservationId, activityReservationId: reservationId, environmentId, requestId, requestFingerprint: fingerprint,
        kind: 'execution', status: 'submitting', name, submittedAt: new Date().toISOString() };
      // Publish the reservation synchronously, before the first await, so callers
      // sharing a request ID cannot race through admission into two native POSTs.
      getState().jobs.push(reservation); let nativeDispatched = false;
      const call = run(async () => {
        try {
          await save();
          await submitWorkflow(item, { workflow, name, jobReservation: reservation,
            onNativeDispatch: () => { nativeDispatched = true; } });
          return { job: summary(reservation), reused: false };
        } catch (error) {
          if (reservation.promptId) throw error;
          if (nativeDispatched && error.statusCode !== 400) {
            reservation.status = 'unknown'; reservation.error = 'The native submission was not confirmed.';
            await save();
            throw fail(409, 'ComfyUI did not confirm this submission. Its request ID is retained to prevent duplicate generation. Inspect AWIW job history before submitting again.');
          }
          // A source poll may already have displayed this reservation. A known
          // rejection settles that exact journal entry without retaining a
          // native job or preventing a corrected request from being submitted.
          try { onSubmissionRejected({ ...structuredClone(reservation), status: 'failed',
            finishedAt: new Date().toISOString(), error: 'The workflow submission was rejected before a native job was accepted.' }); }
          catch { /* Activity recording cannot change submission ownership. */ }
          getState().jobs = getState().jobs.filter(job => job !== reservation); await save(); throw error;
        }
      });
      pending.set(key, call); void call.finally(() => pending.delete(key)).catch(() => {});
      return waitForCaller(call, signal);
    },
    async cancel(environmentId, promptId, options = {}) {
      const item = environment(environmentId), signal = callerSignal(options), job = owned(environmentId, promptId);
      if (terminal(job.status)) return { requested: false, job: summary(job) };
      return run(async () => { const result = await cancelOwnedJob(item, promptId); return { requested: Boolean(result.requested), job: summary(job) }; }, signal);
    },
    close() {
      if (closing) return closing; closed = true;
      closing = Promise.resolve().then(async () => { while (admitted.size) await Promise.allSettled([...admitted]); });
      return closing;
    },
  });
}
