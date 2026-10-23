import { directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';
import { directorFilmAutomaticAction } from './director-mcp-film-actions.mjs';

const copy = value => structuredClone(value);
const active = new Set(['queued', 'running', 'canceling', 'unknown']);
const tool = (name, args) => ({ toolName: 'awiw_app_director_' + name, arguments: copy(args) });
const brief = (value, maximum) => typeof value === 'string' ? value.slice(0, maximum) : null;
const briefText = (name, value, maximum) => ({ [name]: brief(value, maximum),
  [name + 'Truncated']: typeof value === 'string' && value.length > maximum,
  [name + 'Length']: typeof value === 'string' ? value.length : 0 });

/** A turn handoff from the current owner projection, not a host scheduler. */
export function directorFilmWorkflowContinuation(workflow) {
  const resume = tool('film_get', { projectId: workflow.projectId });
  const snapshotCurrent = workflow.currentSnapshot !== false;
  const waiting = (workflow.inProgress?.total || 0) > 0;
  const reviewsMissing = workflow.reviews?.missing?.total || 0;
  const unresolved = workflow.unresolvedActions?.total || 0;
  const blockers = workflow.blockers?.total || 0;
  const next = workflow.next?.items || [];
  const reviewAssessmentComplete = workflow.reviews?.assessmentAvailable === true
    && workflow.reviews?.missing?.total === 0 && Boolean(workflow.reviews?.exactWholeReviewId);
  const ready = snapshotCurrent && workflow.approvalAvailable === true && !waiting && !reviewsMissing && !unresolved && !blockers
    && reviewAssessmentComplete;
  const completed = snapshotCurrent && workflow.completed === true;
  const aiWorkRemaining = !completed && !ready;
  const phase = !snapshotCurrent ? 'blocked' : completed ? 'completed' : waiting ? 'waiting-original-operation'
    : ready ? 'awaiting-user-decision' : workflow.preparation?.ready === false ? 'preparing-current-plan'
      : !workflow.currentRender?.current ? 'awaiting-current-render'
        : reviewsMissing || unresolved ? 'ai-work-remains' : !workflow.currentDelivery?.current ? 'presentation-pending' : 'blocked';
  const stopReason = !snapshotCurrent ? 'work-changed-during-inspection' : completed ? 'current-exact-result-completed'
    : waiting ? 'wait-for-original-operation' : ready ? 'separate-explicit-user-decision-required'
      : phase === 'blocked' ? 'inspect-retained-blockers-without-approval-override' : null;
  const required = next.filter(item => item.kind !== 'ask-exact-result-user-decision');
  const nextTools = !snapshotCurrent ? { items: [{ execution: 'read', ...resume }], total: 1, returned: 1, truncated: false, complete: true, fullRead: resume }
    : { items: copy(required), total: Math.max(required.length, (workflow.next?.total || 0) - Number(next.some(item => item.kind === 'ask-exact-result-user-decision'))),
      returned: required.length, truncated: workflow.next?.truncated === true, complete: workflow.next?.complete === true, fullRead: copy(workflow.next?.fullRead || resume) };
  return {
    schemaVersion: 1, phase, aiWorkRemaining, stopReason,
    presentationState: completed ? 'accepted-current-result' : ready ? 'user-decision-ready'
      : workflow.currentRender?.saved ? 'review-in-progress' : 'not-ready',
    basis: { projectId: workflow.projectId, projectRevision: workflow.projectRevision, editVersion: workflow.editVersion,
      renderPlanFingerprint: workflow.renderPlanFingerprint, renderOperationId: workflow.currentRender?.operationId || null,
      deliveryId: workflow.currentDelivery?.deliveryId || null, sourceRevision: workflow.currentRender?.sourceRevision || null },
    remainingWork: { missingReviewTargets: reviewsMissing, unresolvedActions: unresolved,
      unresolvedFeedback: workflow.unresolvedFeedback?.total || 0, blockerCount: blockers,
      instruction: 'Finish known current AI-owned obligations, not merely rendering or preview display. Inspect actual failures instead of weakening them or asking the user to override technical gates.' },
    nextTools, resume,
    guidanceRead: { filmReview: tool('guidance_get', { topic: 'film-review' }), userReview: tool('guidance_get', { topic: 'user-review' }) },
    normalFlow: ['record-specific-feedback-before-edit', 'edit-and-render-current-plan', 'measure-and-judge-current-evidence',
      'settle-exact-feedback-with-actual-current-judgment', 'present-user-decision-ready-version', 'stop-for-explicit-user-decision',
      'protected-final-acceptance-only-after-explicit-completion', 'read-current-completed-state'],
    finalAcceptanceSeparate: true, mayAskFinalDecision: ready && !completed,
    userDisclosure: { total: workflow.userJudgments?.total || 0, returned: workflow.userJudgments?.returned || 0,
      truncated: workflow.userJudgments?.truncated === true, fullRead: copy(workflow.userJudgments?.fullRead || resume),
      instruction: 'Before asking the user, read and explain every exact-current user judgment, following fullRead when truncated. Ready owner checks are not proof that this client already received or disclosed every item.' },
    automaticActionsMayBeManuallyResolved: false, unregisteredChatRequestsVerifiedByServer: false,
    hostControl: { automaticTurnContinuationGuaranteed: false, backgroundJudgmentGuaranteed: false,
      instruction: 'Continue authorized ordinary AI work within the current host turn and explicit STOP instructions. If a real host limit prevents it, preserve this exact resume reference and disclose the observed limitation. This response cannot force another model turn or authenticate user chat.' },
    instruction: completed ? 'Report only this current exact result complete. No new work is authorized by its acceptance.'
      : ready ? 'Show this exact version and every user judgment, then stop for the separate explicit completion or revision request. Do not call final approval on the AI own initiative.'
        : 'A playable review copy is not the end of the requested AI work. Follow the exact current remaining work and feedback IDs before asking for final acceptance; do not ask for routine continue messages merely because a preview exists.',
  };
}

/**
 * A projection of the existing owners' current assessment, never a second gate.
 * reviewTargets come from acceptance.inspect's exact source/basis checks; actions
 * carry the existing action owner's resolved flag. No I/O or durable state lives
 * here, so response recovery and restart always derive from the same journals.
 */
export function directorFilmWorkflowContext({ project, film, operations = [], candidates = [], reviewTargets = [], feedback = [], actions, preparation = null, limit = 12 }) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new RangeError('Use a workflow list limit from 1 to 50.');
  const edit = directorFilmEdit(project), projectId = project.id, projectRevision = project.revision;
  const common = { projectId }, expected = { projectId, expectedRevision: projectRevision };
  const fingerprint = directorFilmRenderFingerprint(project);
  const fullState = { ...tool('film_get', common), select: 'placements, nextActions, currentRenderOperationId, currentDeliveryId, reviewSummary' };
  const history = kind => tool('film_history_list', { projectId, kind, offset: 0, limit: 50 });
  const record = (kind, recordId) => tool('film_record_get', { projectId, kind, recordId, offset: 0, limit: 50 });
  const renderId = edit.currentRenderOperationId || null;
  const render = operations.find(item => item.id === renderId) || null;
  const renderRead = renderId ? tool('film_operation_get', { projectId, operationId: renderId }) : null;
  const renderCurrent = Boolean(render && render.status === 'succeeded' && render.result?.saveStatus === 'saved'
    && render.result?.assetId && render.snapshot?.renderPlanFingerprint === fingerprint);
  const delivery = film.delivery || null;
  const deliveryCurrent = Boolean(renderCurrent && delivery && delivery.id === edit.currentDeliveryId
    && delivery.renderOperationId === renderId && delivery.renderPlanFingerprint === fingerprint
    && delivery.sourceRevision === render.result.sourceRevision && delivery.assetId === render.result.assetId);
  const operationRef = item => ({ operationId: item.id, requestId: item.requestId || null, status: item.status,
    phase: item.phase || null, currentRender: item.id === renderId,
    renderBasisCurrent: item.snapshot?.renderPlanFingerprint === fingerprint,
    read: tool('film_operation_get', { projectId, operationId: item.id }),
    recovery: item.status === 'unknown' ? 'inspect-original-operation-do-not-resubmit' : 'follow-original-operation',
    ...(item.pollAfterMs !== undefined ? { pollAfterMs: item.pollAfterMs } : {}) });
  const page = (items, fullRead, total = items.length) => ({ items: copy(items.slice(0, limit)), total,
    returned: Math.min(items.length, limit), truncated: total > Math.min(items.length, limit),
    complete: total === items.length && items.length <= limit, fullRead: copy(fullRead) });
  const reuseCandidates = candidates.filter(item => item.projectId === projectId && item.origin === 'registered-asset-adoption'
    && item.status === 'succeeded' && item.source?.kind === 'asset').map(item => {
    const shotCurrent = project.plan?.shots?.some(shot => shot.id === item.shotId) === true;
    return { candidateOperationId: item.id, candidateId: item.candidateId, projectId, shotId: item.shotId, shotCurrent,
      source: copy(item.source), sourceRevision: item.sourceRevision,
      retainedSourceRange: copy(item.snapshot?.visibleRange || null),
      sourceStatus: 'retained-pin-not-probed-by-workflow',
      readReference: tool('candidate_get', { projectId, candidateOperationId: item.id }),
      sourceRead: tool('candidate_source_get', { projectId, assetId: item.source.assetId }),
      placementReference: shotCurrent ? { shotId: item.shotId, operationId: item.id, sourceRevision: item.sourceRevision } : null,
      stillRequired: shotCurrent ? ['placement id', 'explicit sourceIn/sourceOut within the retained source range']
        : ['explicit adoption to a current authored shot using an unused logical candidateId'],
      placedAs: edit.placements.filter(placement => placement.operationId === item.id).map(placement => placement.id) };
  });
  const videoReuse = {
    scope: 'current-work-retained-candidate-links-not-source-verification-or-quality-pass',
    candidates: page(reuseCandidates, history('candidates')),
    savedPlacements: page(edit.placements.map(item => ({ id: item.id, shotId: item.shotId, operationId: item.operationId,
      sourceRevision: item.sourceRevision, sourceRange: { start: item.sourceIn, end: item.sourceOut } })), fullState),
    order: [
      { step: 'read-registered-video-source', toolName: 'awiw_app_director_candidate_source_get', argumentTemplate: common,
        stillRequired: ['assetId from an actual registered asset result'],
        instruction: 'Read this source for the CURRENT work. An older work may identify an allowed asset, but its candidate operation is not owned by this work.' },
      { step: 'adopt-into-current-work', toolName: 'awiw_app_director_candidate_adopt', argumentTemplate: expected,
        stillRequired: ['requestId', 'assetId and opaque sourceRevision from candidate_source_get', 'current saved shotId', 'unused logical candidateId', 'purpose'],
        instruction: 'Reuse an already returned candidate for this exact work/shot when suitable. Otherwise explicitly adopt the registered asset into this work; do not copy a candidate operation from another work.' },
      { step: 'save-current-work-placements', toolName: 'awiw_app_director_edit_save', argumentTemplate: expected,
        stillRequired: ['requestId', 'reason', 'explicit ordered placements'],
        instruction: 'Copy candidate_adopt.candidateOperationId/candidate.id (or operation.id from an exact request replay) into placement.operationId, with the same saved shotId and sourceRevision. candidate_get returns this record as id. Choose each placement id and sourceIn/sourceOut explicitly; do not invent an operation ID or use the assetId as one.' },
      { step: 'bind-offscreen-narration-after-saved-edit', toolName: 'awiw_app_director_narration_bind', argumentTemplate: expected,
        sourceRead: { toolName: 'awiw_app_director_audio_source_get', argumentTemplate: common, stillRequired: ['registered voice assetId'] },
        prerequisite: { savedPlacementsRequired: true, currentlySaved: edit.placements.length > 0 },
        stillRequired: ['requestId', 'reason', 'explicit narrator and saved-shot dialogue selection or append', 'exact role:dialogue cue from audio_source_get'],
        instruction: 'Save the video placements first so the complete Film duration exists, then bind narration once. Do not relabel dialogue as ambience or split/repeat the take per cut.' },
    ],
    revisionRule: 'Templates describe this read snapshot. After every authored write use its returned project.revision, or recover the original request/current Film after response loss; do not reuse the earlier expectedRevision.',
    instruction: 'These are existing-tool references, not automatic adoption/editing or permission to bypass ownership. Source revision and current work/shot are rechecked by the existing owners.',
  };
  const targets = renderCurrent ? reviewTargets.map(item => {
    const valid = item.prepared === true && typeof item.reviewId === 'string' && Boolean(item.basisFingerprint)
      && item.profileVersion === film.profileVersion;
    return { target: copy(item.target), basisFingerprint: item.basisFingerprint || null,
      source: copy(item.source || null), sourceRevision: item.sourceRevision || null, range: copy(item.range || null),
      profileVersion: item.profileVersion || null, prepared: valid, reviewId: valid ? item.reviewId : null,
      requiredItemIds: copy((item.requiredItemIds || []).slice(0, limit)), requiredItemCount: (item.requiredItemIds || []).length,
      requiredItemsTruncated: (item.requiredItemIds || []).length > limit,
      missingItemIds: copy((item.missingItemIds || []).slice(0, limit)), missingItemCount: (item.missingItemIds || []).length,
      missingItemsTruncated: (item.missingItemIds || []).length > limit,
      itemReadInstruction: 'Read the exact review record pages when present; for an unreviewed target use evidence_prepare to obtain the complete current profile. These bounded ID lists are not the complete profile.',
      ...(item.reviewId ? { recordRead: record('review', item.reviewId) } : {}),
      ...(!valid ? { reviewTemplate: { ...expected, target: copy(item.target), basisFingerprint: item.basisFingerprint,
        profileVersion: item.profileVersion }, guidanceRead: tool('guidance_get', { topic: 'film-review' }),
      evidencePreparation: { ...tool('evidence_prepare', { ...expected, target: copy(item.target), kind: 'temporal', range: copy(item.range) }),
        stillRequired: ['requestId'], instruction: 'First inspect exact current workflow.evidence and same-actor issued parts; prepare only missing suitable material for this exact target, basis and full required range. Another target or a narrower range is not a substitute. Actual required evidence and every current profile item remain necessary.' },
      stillRequired: ['requestId', 'actual evidence and consumption', 'every current profile item', 'appliedGuidance'] } : {}) };
  }) : [];
  const validReviews = targets.filter(item => item.prepared), missingReviews = targets.filter(item => !item.prepared);
  const whole = validReviews.find(item => item.target.kind === 'render' && item.target.operationId === renderId);
  const wholeRefs = whole ? [whole.reviewId] : [];
  const actionRows = (actions || edit.nextActions.map(item => ({ ...item, resolved: false })))
    .filter(item => !directorFilmAutomaticAction(item) && item.resolved !== true)
    .map(item => ({ actionId: item.id, feedbackId: item.feedbackId || null, state: item.state,
      ...briefText('reason', item.reason, 512), resolutionId: item.resolutionId || null,
      currentResolutionValid: false,
      ...(whole ? { resolutionReference: { renderOperationId: renderId, reviewIds: wholeRefs } } : {}),
      instruction: 'Resolve only after applying this request and its required current reassessment; withdrawal needs explicit cancellation.' }));
  const pendingFeedback = actionRows.filter(item => item.feedbackId).map(item => {
    const retained = feedback.find(row => row.id === item.feedbackId);
    return { ...item, deliveryId: retained?.deliveryId || null, ...briefText('text', retained?.text, 1024), time: retained?.time ?? null,
      recordRead: record('feedback', item.feedbackId) };
  });
  const summary = film.reviewSummary || {}, problems = summary.problems || [], user = summary.user || [];
  const problemCount = Math.max(problems.length, Number.isSafeInteger(summary.problemCount) ? summary.problemCount : 0);
  const userCount = Math.max(user.length, Number.isSafeInteger(summary.userCount) ? summary.userCount : 0);
  const findingsRead = { sources: [fullState, history('reviews')],
    procedure: 'Read current exact target/basis references, then film_record_get(kind:review, offset/limit) for their complete items. History alone does not establish current validity.',
    ...(whole ? { currentWholeReview: record('review', whole.reviewId) } : {}),
    ...(renderRead ? { currentRender: renderRead } : {}) };
  const blockers = [
    ...(preparation?.ready === false ? [{ code: 'render-preparation-incomplete', kind: 'preparation', nextAction: 'complete-render-preparation' }] : []),
    ...(!renderId ? [{ code: 'no-current-render', kind: 'render', nextAction: 'prepare-then-render' }]
      : !renderCurrent ? [{ code: render && active.has(render.status) ? 'render-in-progress-or-unknown'
        : render?.status === 'failed' ? 'current-render-failed' : 'current-render-not-ready', kind: 'render', nextAction: 'inspect-original-render', read: renderRead }] : []),
    ...(renderCurrent && !reviewTargets.length ? [{ code: 'current-target-assessment-unavailable', kind: 'technical-evidence', nextAction: 'read-current-state' }] : []),
    ...missingReviews.map(item => ({ code: 'current-review-not-prepared', kind: 'ai-review', target: item.target,
      basisFingerprint: item.basisFingerprint, missingItemIds: item.missingItemIds, nextAction: 'review-current-target' })),
    ...problems.map(item => ({ id: item.id, code: item.reasonCode || 'retained-review-problem', kind: item.kind || 'technical-evidence',
      result: item.result, target: copy(item.target || null), judgmentId: item.judgmentId || null,
      nextAction: item.nextAction || 'inspect-current-review', ...briefText('message', item.message, 800) })),
    ...actionRows.map(item => ({ code: 'unresolved-action', kind: 'revision-request', actionId: item.actionId,
      feedbackId: item.feedbackId, nextAction: whole ? 'apply-feedback-and-record-current-resolution' : 'finish-current-review-before-resolution' })),
    ...(film.currentOutput?.valid === false && deliveryCurrent ? [{ code: film.currentOutput.status || 'current-output-unverified', kind: 'technical-evidence', nextAction: 'inspect-current-output' }] : []),
    ...(problemCount > problems.length || userCount > user.length ? [{ code: 'assessment-summary-incomplete', kind: 'technical-evidence', nextAction: 'read-complete-current-assessment' }] : []),
  ];
  const next = [];
  const inflight = operations.filter(item => active.has(item.status));
  for (const op of inflight) next.push({ kind: 'inspect-operation', execution: 'read', ...tool('film_operation_get', { projectId, operationId: op.id }),
    originalRequestId: op.requestId || null, instruction: op.status === 'unknown' ? 'Recover the original operation; do not create a replacement request.' : 'Wait using the operation polling advice; do not duplicate rendering.' });
  if (!inflight.length) {
    if (preparation?.ready === false) next.push({ kind: 'complete-preparation', execution: 'guidance-only',
      preparationPath: 'workflow.preparation', instruction: 'Finalize request mapping and current plan before rendering; do not mutate criteria after rendering merely to fill missing records.' });
    else if (!renderCurrent) next.push(renderId ? { kind: 'inspect-render', execution: 'read', ...renderRead,
      instruction: 'Inspect the original failure/save/source state before deciding whether another render is necessary.' }
      : { kind: 'render-current-plan', execution: 'separate-explicit-action', toolName: 'awiw_app_director_render',
        argumentTemplate: expected, stillRequired: ['requestId', 'output options', 'applicable repair decisions'], instruction: 'Use current prepared plan and strict render admission checks.' });
    else {
      for (const item of missingReviews) next.push({ kind: 'review-current-target', execution: 'separate-explicit-action', toolName: 'awiw_app_director_review_save',
        argumentTemplate: item.reviewTemplate, guidanceRead: item.guidanceRead, evidencePreparation: item.evidencePreparation, stillRequired: item.stillRequired,
        ...(item.target.kind === 'render' ? { feedbackSettlement: { field: 'feedbackResolutions',
          renderOperationId: item.target.operationId,
          feedbackIds: pendingFeedback.slice(0, limit).map(row => row.feedbackId), feedbackIdTotal: pendingFeedback.length,
          feedbackIdsTruncated: pendingFeedback.length > limit, fullFeedbackRead: { sources: [fullState, history('feedback')] },
          instruction: 'After judging this actual current whole result, explicitly name only implemented returned feedbackId values with their actual resolution reason. Never infer pass, settle unrelated feedback or use review-current-edit as a manual action.' } } : {}) });
      if (whole && actionRows.length) next.push({ kind: 'resolve-current-feedback', execution: 'separate-explicit-action', toolName: 'awiw_app_director_next_actions_save',
        argumentTemplate: expected, currentWholeReview: { renderOperationId: renderId, reviewIds: wholeRefs }, actionIds: actionRows.slice(0, limit).map(item => item.actionId),
        actionIdTotal: actionRows.length, actionIdsTruncated: actionRows.length > limit, fullActionRead: fullState,
        instruction: 'After applying the actual request, cite this current whole review and each exact action. Do not treat this suggestion as a done decision or cancel feedback through general acceptance.' });
      if (!deliveryCurrent) next.push({ kind: 'present-current-result', execution: 'separate-explicit-action', toolName: 'awiw_app_director_deliver',
        argumentTemplate: { ...expected, renderOperationId: renderId }, stillRequired: ['requestId'], instruction: 'A review copy can be presented before final acceptance; this does not finish outstanding checks.' });
      if (deliveryCurrent && film.currentOutput?.valid === true && film.approvalAvailable === true && film.completed !== true
        && problemCount === 0 && userCount === user.length && !actionRows.length && !missingReviews.length && targets.length)
        next.push({ kind: 'ask-exact-result-user-decision', execution: 'guidance-only',
          instruction: 'Present the exact version and all user judgments, then ask whether to finish or revise. Only after a separate explicit completion request use owner_request for approval_submit; ordinary tool permission is not artwork approval.',
          afterExplicitUserCompletion: { toolName: 'awiw_app_director_approval_submit', wrapper: 'awiw_app_owner_request',
            argumentTemplate: { ...expected, deliveryId: delivery.id, renderOperationId: renderId, sourceRevision: delivery.sourceRevision,
              disclosureDigest: summary.disclosureDigest }, stillRequired: ['stable approvalRequestId', 'requestId', 'explicit completion request after presentation'] } });
    }
    if (!edit.placements.length) next.push({ kind: 'prepare-current-work-video-reuse', execution: 'guidance-only',
      workflowPath: 'workflow.videoReuse', candidatesRead: history('candidates'),
      instruction: 'For existing registered media follow source read, current-work adoption and returned candidate operation placements before narration binding. This does not require another generation or authorize any write automatically.' });
  }
  const result = { schemaVersion: 1, scope: 'read-only-current-owner-projection-not-an-execution-or-approval', projectId, projectRevision,
    editVersion: edit.editVersion, renderPlanFingerprint: fingerprint,
    currentRender: render ? { ...operationRef(render), saved: render.result?.saveStatus === 'saved', assetId: render.result?.assetId || null,
      sourceRevision: render.result?.sourceRevision || null, current: renderCurrent } : null,
    currentDelivery: delivery ? { deliveryId: delivery.id, renderOperationId: delivery.renderOperationId, sourceRevision: delivery.sourceRevision,
      assetId: delivery.assetId, versionLabel: delivery.versionLabel || null, current: deliveryCurrent } : null,
    completed: film.completed === true && deliveryCurrent && film.currentOutput?.valid === true,
    approvalAvailable: film.approvalAvailable === true && deliveryCurrent && film.currentOutput?.valid === true,
    trust: { issuedIsPerception: false, userAcceptanceIsAiPass: false, inferredUserAcceptance: false, historicalApprovalTransferred: false },
    preparation: copy(preparation), videoReuse,
    inProgress: page(inflight.map(operationRef), history('operations')),
    reviews: { valid: page(validReviews, findingsRead), missing: page(missingReviews, findingsRead), assessmentAvailable: renderCurrent && reviewTargets.length > 0,
      exactWholeReviewId: whole?.reviewId || null, targetRead: { sources: [fullState, ...(renderRead ? [renderRead] : [])],
        procedure: 'Current placements plus this exact render timeMap define required placement/boundary/whole targets. Read each latest exact basis review; old history is not current evidence.' } },
    unresolvedActions: page(actionRows, fullState), unresolvedFeedback: page(pendingFeedback, { sources: [fullState, history('feedback')],
      exactRecords: pendingFeedback.slice(0, limit).map(item => item.recordRead), exactRecordTotal: pendingFeedback.length, exactRecordsTruncated: pendingFeedback.length > limit }),
    automaticActions: page(edit.nextActions.filter(directorFilmAutomaticAction).map(item => ({ actionId: item.id, state: item.state,
      manualUpdateAllowed: false, owner: 'exact-result-review-and-separate-acceptance-gate',
      instruction: 'This derived review gate is not a user feedback action. Never submit its ID to next_actions_save; use only actual returned feedback/action IDs.' })), fullState),
    blockers: page(blockers, findingsRead, blockers.length + Math.max(0, problemCount - problems.length)),
    userJudgments: page(user.map(item => ({ id: item.id, ...briefText('label', item.label, 240), result: item.result, target: copy(item.target), judgmentId: item.judgmentId || null,
      ...briefText('observed', item.observed, 1000), ...briefText('message', item.message, 800), acceptanceScope: item.acceptanceScope,
      nativeAudioVerified: false })), findingsRead, userCount), next: page(next, { sources: [fullState, ...(renderRead ? [renderRead] : [])] }),
    safety: 'Suggestions never execute checks, edits, feedback resolution, render retries or final approval. Required technical failures remain blocking; issued evidence is not proven perception.' };
  result.continuation = directorFilmWorkflowContinuation(result);
  return result;
}
