// Admission is an actual write receipt from this running, explicitly requested
// Film conversation. Old operations, UI events and model prose cannot arm it.
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const DIRECTOR_CHAT_CONTINUATION = Object.freeze({ maxTurns: 24, deadlineMs: 6 * 60 * 60 * 1000, maxReads: 2000, maxPending: 8, initialDelayMs: 1500, maxDelayMs: 12000 });

export function directorChatCorrectablePreflight(projectId, request, error) {
  const codes = [error?.code, error?.director?.code];
  // Registered owner schema parsing rejects input before execution. Retain the
  // existing exception; a later correction does not erase any earlier failure.
  if (error?.statusCode === 400 && codes.includes('director_mcp_schema_invalid')) return true;
  // This exact preview route only compiles: these known guidance/input checks
  // cannot reserve or dispatch a job. Other routes, statuses and uncertain
  // outcomes remain failures, even when they carry one of these same codes.
  return typeof projectId === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(projectId)
    && request?.method === 'POST' && request.path === '/api/director/mcp/projects/' + projectId + '/generation-preview'
    && error?.statusCode === 409 && ['director_external_guidance_required', 'director_external_execution_invalid'].some(code => codes.includes(code));
}

export function directorChatOperationAdmission(projectId, request, result, { beforeRevision } = {}) {
  if (request?.method !== 'POST' || !uuid(request.body?.requestId)) return null;
  const base = '/api/director/mcp/projects/' + projectId;
  const kinds = { [base + '/generate-shot']: ['shot', 'generate-shot'], [base + '/renders']: ['render', 'film-render'],
    [base + '/audio/analyses']: ['analysis', 'film-audio-analysis'] };
  const kind = kinds[request.path];
  if (!kind) return null;
  const receipt = result?.receipt;
  if (result?.reused !== false || !Number.isSafeInteger(beforeRevision) || beforeRevision !== request.body.expectedRevision
    || result.project?.id !== projectId || receipt?.projectId !== projectId || receipt.requestId !== request.body.requestId
    || receipt.kind !== kind[1] || !Number.isSafeInteger(receipt.appliedRevision)
    || receipt.appliedRevision !== request.body.expectedRevision + 1 || !Number.isSafeInteger(result.project.revision)
    || result.project.revision !== receipt.appliedRevision) return null;
  if (kind[0] === 'analysis') {
    const value = result.analysis;
    if (value?.projectId !== projectId || value.requestId !== receipt.requestId || !hash(value.bindingDigest) || !hash(value.sourceRevision)) return null;
    return { kind: 'analysis', projectId, requestId: receipt.requestId, operationId: receipt.requestId,
      basis: value.bindingDigest, sourceRevision: value.sourceRevision, appliedRevision: receipt.appliedRevision };
  }
  const value = result.operation;
  if (!uuid(receipt.operationId) || value?.id !== receipt.operationId || value.projectId !== projectId
    || value.requestId !== undefined && value.requestId !== receipt.requestId) return null;
  return { kind: kind[0], projectId, requestId: receipt.requestId, operationId: receipt.operationId,
    basis: hash(value.snapshotFingerprint) ? value.snapshotFingerprint : null, appliedRevision: receipt.appliedRevision };
}

export const directorChatAdmissionKey = value => value.kind + ':' + value.operationId;

export function directorChatExactOperationRead(admission, request) {
  if (request?.method !== 'GET') return false;
  const base = '/api/director/mcp/projects/' + admission.projectId;
  return request.path === (admission.kind === 'shot' ? '/api/director/mcp/operations/' + admission.operationId
    : admission.kind === 'render' ? base + '/film-operations/' + admission.operationId : base + '/audio/analyses/' + admission.requestId);
}

export function directorChatFinalFilmComplete(film, projectId, revision) {
  const workflow = film?.workflow, next = workflow?.continuation || film?.continuation;
  return film?.projectId === projectId && film.projectRevision === revision && film.completed === true
    && workflow?.currentSnapshot === true && workflow.completed === true
    && workflow.inProgress?.total === 0
    && next?.phase === 'completed' && next.aiWorkRemaining === false;
}

export function directorChatOperationState(admission, response) {
  const value = admission.kind === 'analysis' ? response : response?.operation;
  if (!value || value.projectId !== admission.projectId || (admission.kind === 'analysis' ? value.requestId !== admission.requestId
    : value.id !== admission.operationId || value.requestId !== admission.requestId)) return { state: 'paused', reason: 'original-operation-owner-mismatch' };
  const basis = admission.kind === 'analysis' ? value.bindingDigest : value.snapshotFingerprint;
  if (!hash(basis) || admission.basis && admission.basis !== basis || admission.kind === 'analysis' && value.sourceRevision !== admission.sourceRevision)
    return { state: 'paused', reason: 'original-operation-basis-changed' };
  admission.basis ||= basis;
  if (value.stale === true || value.historical === true || value.currentBasis === false)
    return { state: 'paused', reason: 'original-operation-no-longer-current' };
  if (value.status === (admission.kind === 'analysis' ? 'complete' : 'succeeded')) return { state: 'ready' };
  if (['queued', 'running'].includes(value.status)) return { state: 'waiting' };
  return { state: 'paused', reason: value.status === 'unknown' ? 'original-operation-unknown-explicit-resume-required'
    : 'original-operation-not-successful-explicit-resume-required' };
}

export function directorChatDelay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const aborted = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', aborted); resolve(); }, ms);
    signal.addEventListener('abort', aborted, { once: true });
  });
}

// Poll only retained local owners. No provider call, new submission, remote
// notification, long-poll subscription or durable automatic replay is created.
export async function waitForDirectorChatOperations(admissions, { read, guard, signal, deadline, clock = Date.now,
  sleep = directorChatDelay, policy = DIRECTOR_CHAT_CONTINUATION } = {}) {
  let delay = policy.initialDelayMs, reads = 0;
  const pending = admissions.slice();
  while (pending.length) {
    signal.throwIfAborted();
    const reason = await guard();
    if (reason) return { state: 'paused', reason };
    if (clock() >= deadline) return { state: 'paused', reason: 'continuation-deadline-explicit-resume-required' };
    for (const admission of pending.slice()) {
      if (++reads > policy.maxReads) return { state: 'paused', reason: 'continuation-read-limit-explicit-resume-required' };
      let response;
      try { response = await read(admission); }
      catch { return { state: 'paused', reason: 'original-operation-read-failed-no-automatic-retry' }; }
      signal.throwIfAborted();
      const state = directorChatOperationState(admission, response);
      if (state.state === 'paused') return state;
      if (state.state === 'ready') pending.splice(pending.indexOf(admission), 1);
    }
    // Count current unfinished operations after exact owner reads. Completed
    // sequential writes in one native turn do not consume this wait capacity.
    if (pending.length > (policy.maxPending ?? DIRECTOR_CHAT_CONTINUATION.maxPending))
      return { state: 'paused', reason: 'continuation-pending-operation-limit' };
    if (pending.length) {
      await sleep(Math.min(delay, Math.max(0, deadline - clock())), signal);
      delay = Math.min(policy.maxDelayMs, Math.max(delay + 1, delay * 2));
    }
  }
  return { state: 'ready' };
}
