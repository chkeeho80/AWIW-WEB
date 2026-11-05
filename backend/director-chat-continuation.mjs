// Admission is an actual write receipt from this running, explicitly requested
// Film conversation. Old operations, UI events and model prose cannot arm it.
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const DIRECTOR_CHAT_CONTINUATION = Object.freeze({ maxTurns: 24, deadlineMs: 6 * 60 * 60 * 1000, maxReads: 2000, maxPending: 8, maxUnknownReads: 4, initialDelayMs: 1500, maxDelayMs: 12000 });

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

const volatile = new Set(['id', 'storyId', 'planId', 'requestId', 'analysisRequestId', 'presentationId', 'choiceId', 'createdAt', 'updatedAt', 'savedAt', 'issuedAt', 'revision', 'evidenceId', 'reviewId', 'judgmentId', 'defectReviewId', 'fingerprint', 'requestSources', 'lastMutation']);
const effect = value => Array.isArray(value) ? value.map(effect) : value && typeof value === 'object'
  ? Object.fromEntries(Object.entries(value).filter(([key, child]) => !volatile.has(key) || key === 'revision' && hash(child)).map(([key, child]) => [key, effect(child)])) : value;
const investigationEffect = row => effect(Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'bindingDigest')));
const uniqueEffects = (rows, projection = effect) => [...new Map((rows || []).map(row => { const value = projection(row); return [digest(value), value]; })).values()];

// Only directing facts count. New journal IDs, timestamps, archive rows and
// revision increments alone cannot keep a complete-work request running.
export function directorChatProgressFingerprint(project) {
  const authoring = project?.authoring || {};
  const production = authoring.production, film = authoring.film;
  return digest(effect({ story: project?.story ?? null, plan: project?.plan ?? null, recipeId: project?.recipeId ?? null,
    videoSettings: project?.videoSettings ?? null, references: project?.references || [], referenceReceipts: authoring.referenceReceipts || [],
    soundPlan: authoring.soundPlan ?? null, materialInventory: authoring.materialInventory ?? null,
    referenceChecks: uniqueEffects(authoring.referenceChecks), requestInterpretation: authoring.requestInterpretation ?? null,
    production: production ? { ...production, presentations: uniqueEffects(production.presentations), selections: uniqueEffects(production.selections) } : null,
    film: film ? { placements: film.placements || [], audioMix: film.audioMix ?? null, nextActions: uniqueEffects(film.nextActions),
      audioInvestigations: uniqueEffects(film.audioInvestigations, investigationEffect) } : null }));
}

export function directorChatProgressAdmission(projectId, request, result, { before, after } = {}) {
  if (request?.method !== 'POST' || !uuid(request.body?.requestId)) return null;
  const base = '/api/director/mcp/projects/' + projectId;
  const kinds = { [base + '/plan']: 'plan-save', [base + '/references-add']: 'references-add', [base + '/references']: 'film-reference',
    [base + '/judgments']: 'film-review', [base + '/evidence']: 'film-evidence', [base + '/edit']: 'film-edit',
    [base + '/execution-settings']: 'execution-settings' };
  const audioReview = new RegExp('^' + base + '/audio/analyses/([a-f0-9-]{36})/review$').exec(request.path);
  const kind = kinds[request.path] || (audioReview && uuid(audioReview[1]) ? 'audio-investigation' : null), receipt = result?.receipt;
  if (!kind || result.reused !== false || before?.id !== projectId || after?.id !== projectId || result.project?.id !== projectId
    || !Number.isSafeInteger(before.revision) || before.revision !== request.body.expectedRevision
    || receipt?.projectId !== projectId || receipt.requestId !== request.body.requestId || receipt.kind !== kind
    || receipt.appliedRevision !== before.revision + 1 || result.project.revision !== receipt.appliedRevision || after.revision !== receipt.appliedRevision) return null;
  if (kind === 'film-evidence') {
    const evidence = result.evidence, submission = evidence?.reviewSubmission?.argumentTemplate || evidence?.reviewSubmission?.arguments;
    if (!uuid(evidence?.id) || !hash(evidence.basisFingerprint) || !evidence.target || !['image', 'frames', 'temporal', 'audio'].includes(request.body.kind)) return null;
    return { kind: 'evidence', basis: digest({ target: evidence.target, basis: evidence.basisFingerprint, kind: request.body.kind,
      range: request.body.range || submission?.range || null, purpose: request.body.purpose || null, frameTimes: request.body.frameTimes || null }),
      evidenceId: evidence.id, basisFingerprint: evidence.basisFingerprint };
  }
  if (kind === 'film-review') {
    const review = result.judgment;
    if (!uuid(review?.id) || !hash(review.basisFingerprint) || !Array.isArray(review.items) || !review.items.length) return null;
    const items = review.items.map(item => ({ id: item.id, result: item.result })).sort((left, right) => String(left.id).localeCompare(String(right.id)));
    return { kind: 'review', basis: digest({ target: effect(review.target), basis: review.basisFingerprint, profile: review.profileVersion, items }) };
  }
  if (kind === 'audio-investigation') {
    const investigation = result.audioInvestigation;
    if (!uuid(investigation?.id) || investigation.analysisRequestId !== audioReview[1]
      || !hash(investigation.bindingDigest) || !hash(investigation.sourceRevision)) return null;
    return { kind: 'audio-investigation', basis: digest(investigationEffect(investigation)) };
  }
  const basis = directorChatProgressFingerprint(after);
  return basis !== directorChatProgressFingerprint(before) ? { kind: 'authoring', basis } : null;
}

// Called only after the native bridge validated and sent the original media
// blocks. This tracks delivery, never perception, judgment or a quality pass.
export function directorChatEvidenceProgress(value) {
  const parts = Array.isArray(value?.parts) ? value.parts : [value];
  return parts.slice(0, 4).flatMap(row => {
    const part = row?.part, issued = row?.issued;
    if (!uuid(row?.evidenceId) || !hash(row.basisFingerprint) || !Number.isSafeInteger(part?.index) || part.index < 0
      || !hash(part.recipeDigest) || !hash(part.mediaDigest) || issued?.evidenceId !== row.evidenceId || issued.index !== part.index
      || issued.recipeDigest !== part.recipeDigest || issued.mediaDigest !== part.mediaDigest) return [];
    return [{ kind: 'media', basis: digest({ basis: row.basisFingerprint, index: part.index, recipe: part.recipeDigest, media: part.mediaDigest }),
      evidenceId: row.evidenceId, basisFingerprint: row.basisFingerprint, partIndex: part.index }];
  });
}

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

// A decision turn is not progress. It is one last bounded directing response
// within an already continuing complete-work run, never a status/startup hook.
export function directorChatDecisionState(film, projectId, revision) {
  const workflow = film?.workflow, next = workflow?.continuation || film?.continuation;
  return film?.projectId === projectId && film.projectRevision === revision && workflow?.currentSnapshot === true
    && film.completed !== true && workflow.completed !== true && workflow.inProgress?.total === 0
    && next?.aiWorkRemaining === true && typeof next.phase === 'string' && next.phase.length > 0
    && !['stopped', 'waiting-original-operation', 'waiting-original-audio-analysis', 'awaiting-scene-choice'].includes(next.phase)
    && film.workflowInspection?.status !== 'unavailable'
    && !['work-changed-during-inspection', 'revision-mismatch', 'changed-or-unavailable', 'inspection-failed', 'unavailable'].includes(film.currentOutput?.status)
    && workflow.production?.normalChoiceWait !== true && workflow.production?.phase !== 'stopped'
    && workflow.audio?.analysis?.recoveryBlocked !== true && !workflow.audio?.analysis?.targetErrors?.total
    && Number.isSafeInteger(film.counts?.reviews) && film.counts.reviews > 0;
}

export function directorChatDecisionReview(film, review) {
  if (!uuid(review?.id) || review.projectId !== film?.projectId || !hash(review.basisFingerprint) || !Array.isArray(review.evidenceIds)) return false;
  if (film.workflow?.reviews?.valid?.items?.some(item => item.reviewId === review.id && item.basisFingerprint === review.basisFingerprint)) return true;
  if (!['candidate', 'scene-connection'].includes(review.target?.kind)) return false;
  const production = film.workflow?.production;
  return production?.pendingPresentation?.operationId === review.target.operationId
    || production?.candidateSteps?.items?.some(item => item.operationId === review.target.operationId
      && (item.reviewRecommended === true || production.lastSceneDecision?.action === 'revise'
        && production.lastSceneDecision.operationId === item.operationId)) === true;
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
  if (value.status === 'unknown') return { state: 'paused', reason: 'original-operation-unknown-explicit-resume-required',
    recoverableUnknown: value.cancelRequested !== true && value.phase !== 'cancel-requested'
      && (value.error?.code === undefined || value.error?.code === 'director_external_native_ack_unknown') };
  return { state: 'paused', reason: 'original-operation-not-successful-explicit-resume-required' };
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
  sleep = directorChatDelay, policy = DIRECTOR_CHAT_CONTINUATION, onObservation = () => {} } = {}) {
  let delay = policy.initialDelayMs, reads = 0;
  const pending = admissions.slice();
  while (pending.length) {
    signal.throwIfAborted();
    const reason = await guard();
    if (reason) return { state: 'paused', reason };
    if (clock() >= deadline) return { state: 'paused', reason: 'continuation-deadline-explicit-resume-required' };
    for (const admission of pending.slice()) {
      // These are only this active response's fresh owned admissions. Unknown
      // remains unknown: allow a small number of exact local GETs, never a new
      // submission. Keep the budget after a temporary running recovery too.
      const recovering = admission.unknownRecovery?.pending === true;
      if (recovering) {
        const recovery = admission.unknownRecovery;
        if (recovery.reads >= (policy.maxUnknownReads ?? DIRECTOR_CHAT_CONTINUATION.maxUnknownReads))
          return { state: 'paused', reason: 'original-operation-unknown-explicit-resume-required' };
        await sleep(Math.min(policy.maxDelayMs, policy.initialDelayMs * 2 ** recovery.reads, Math.max(0, deadline - clock())), signal);
        signal.throwIfAborted();
        const stopped = await guard();
        if (stopped) return { state: 'paused', reason: stopped };
        if (clock() >= deadline) return { state: 'paused', reason: 'continuation-deadline-explicit-resume-required' };
        recovery.reads++;
      }
      if (++reads > policy.maxReads) return { state: 'paused', reason: 'continuation-read-limit-explicit-resume-required' };
      let response;
      try { response = await read(admission); }
      catch { return { state: 'paused', reason: 'original-operation-read-failed-no-automatic-retry' }; }
      signal.throwIfAborted();
      const stopped = await guard();
      if (stopped) return { state: 'paused', reason: stopped };
      if (clock() >= deadline) return { state: 'paused', reason: 'continuation-deadline-explicit-resume-required' };
      const state = directorChatOperationState(admission, response);
      if (state.state === 'paused') {
        if (state.reason !== 'original-operation-unknown-explicit-resume-required') return state;
        admission.unknownRecovery ||= { reads: 0, pending: false };
        admission.unknownRecovery.pending = state.recoverableUnknown === true;
        onObservation(admission, response);
        if (!state.recoverableUnknown) return state;
        if (admission.unknownRecovery.reads >= (policy.maxUnknownReads ?? DIRECTOR_CHAT_CONTINUATION.maxUnknownReads)) return state;
      } else if (admission.unknownRecovery) {
        admission.unknownRecovery.pending = false;
        if (recovering) onObservation(admission, response);
      }
      if (state.state === 'ready') pending.splice(pending.indexOf(admission), 1);
    }
    // Count current unfinished operations after exact owner reads. Completed
    // sequential writes in one native turn do not consume this wait capacity.
    if (pending.length > (policy.maxPending ?? DIRECTOR_CHAT_CONTINUATION.maxPending))
      return { state: 'paused', reason: 'continuation-pending-operation-limit' };
    if (pending.length && !pending.some(item => item.unknownRecovery?.pending)) {
      await sleep(Math.min(delay, Math.max(0, deadline - clock())), signal);
      delay = Math.min(policy.maxDelayMs, Math.max(delay + 1, delay * 2));
    }
  }
  return { state: 'ready' };
}
