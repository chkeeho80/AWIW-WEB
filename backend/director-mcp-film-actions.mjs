import { randomUUID } from 'node:crypto';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { directorFilmEdit, directorFilmBasis, directorFilmReviewPrepared, directorFilmReviewProfile, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';
import { directorFilmWithdrawalCurrent } from './director-mcp-film-withdrawal.mjs';

const copy = value => structuredClone(value);
const fail = (message, code = 'director_film_action_review_required', extra = {}) => Object.assign(Error(message), { statusCode: 409, code, ...extra });
export const directorFilmAutomaticAction = item => item.id === 'review-current-edit' && !item.feedbackId;

/** Explicit Film task decisions share the owner transaction and request journal. */
export function createDirectorMcpFilmActions({ db, schema, parsed, current, project, mutation, read, resolveTarget }) {
  const insert = db.prepare('INSERT INTO director_external_action_decisions(id,project_id,payload) VALUES(?,?,?)');
  const requestRevision = id => db.prepare('SELECT applied_revision FROM director_authoring_requests WHERE request_id=?').get(id)?.applied_revision;
  const persist = decisions => { for (const item of decisions) insert.run(item.id, item.projectId, JSON.stringify(item)); };
  async function validateReview(value, renderOperationId, reviewIds, { feedbackId, latestRequired = true, pendingReview, pendingReviewRevision } = {}) {
    const edit = directorFilmEdit(value), op = read('operations', renderOperationId, value.id);
    if (edit.currentRenderOperationId !== op.id || op.status !== 'succeeded' || op.result?.saveStatus !== 'saved' || !op.result.assetId
      || op.snapshot.renderPlanFingerprint !== directorFilmRenderFingerprint(value)) throw fail('Resolve this task against the current exact saved Film render.');
    if (!reviewIds?.length) throw fail('An explicit resolution needs an exact current assembly judgment covering the affected obligations, not only a text reason.');
    const target = { kind: 'render', operationId: op.id }, resolved = await resolveTarget(value, target), fingerprint = directorFilmBasis(value, resolved);
    const latestRow = db.prepare("SELECT payload FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.basisFingerprint')=? AND json_extract(payload,'$.target')=? ORDER BY rowid DESC LIMIT 1")
      .get(value.id, fingerprint, JSON.stringify(target));
    const latest = pendingReview || latestRow && JSON.parse(latestRow.payload), profile = directorFilmReviewProfile({ project: value, ...resolved });
    if (pendingReview && (pendingReview.target?.kind !== 'render' || pendingReview.target.operationId !== op.id
      || pendingReview.basisFingerprint !== fingerprint || pendingReviewRevision !== value.revision + 1))
      throw fail('The submitted judgment must identify this exact current whole result.', 'director_film_feedback_review_stale');
    if (!directorFilmReviewPrepared(latest, fingerprint) || latest.items.length !== profile.items.length || profile.items.some(item => !latest.items.some(row => row.id === item.id && row.result === 'pass'))
      || latestRequired && !reviewIds.includes(latest.id)) throw fail('Verify the required current assembly and affected feedback observations before declaring this task resolved. Optional acceptance cannot supply a missing observation.');
    for (const reviewId of reviewIds) {
      const review = pendingReview?.id === reviewId ? pendingReview : read('reviews', reviewId, value.id), reviewTarget = await resolveTarget(value, review.target);
      if (!directorFilmReviewPrepared(review, directorFilmBasis(value, reviewTarget)) || review.profile.items.some(item => !review.items.some(row => row.id === item.id && row.result === 'pass')))
        throw fail('Resolution references must remain valid and actually verified under the current source and criteria. Unverified observations cannot resolve a repair.');
    }
    if (feedbackId) {
      const feedback = read('feedback', feedbackId, value.id), after = requestRevision(feedback.requestId),
        reviewed = pendingReview ? pendingReviewRevision : requestRevision(latest.requestId);
      if (!Number.isSafeInteger(after) || !Number.isSafeInteger(reviewed) || reviewed <= after)
        throw fail('The whole-Film judgment must be saved after this exact feedback was received. Preserve the original feedback and record its current review.');
    }
  }
  /** Prepare links only for a real already-validated pending whole judgment.
   * The caller commits the immutable review and these decisions in one existing
   * owner transaction. A blocked settlement never invents or changes a judgment. */
  async function prepareFeedbackResolutions(value, items, { review, reviewRevision, actor }) {
    if (review.target.kind !== 'render') throw fail('Feedback resolution needs the submitted current whole-Film judgment.', 'director_film_feedback_whole_review_required');
    const edit = directorFilmEdit(value), decisions = [], reusedFeedbackIds = [];
    await validateReview(value, review.target.operationId, [review.id], { pendingReview: review, pendingReviewRevision: reviewRevision });
    for (const item of items) {
      const existing = edit.nextActions.find(row => row.id === item.feedbackId && row.feedbackId === item.feedbackId && !directorFilmAutomaticAction(row));
      if (!existing) throw fail('Choose a retained feedback action from the current work; never infer an action ID.', 'director_film_feedback_not_pending');
      await validateReview(value, review.target.operationId, [review.id], { feedbackId: item.feedbackId,
        pendingReview: review, pendingReviewRevision: reviewRevision });
      if (existing.state === 'withdrawn') throw fail('An explicitly withdrawn request is not a completed repair.', 'director_film_feedback_not_pending');
      if (isResolvedAction(value, existing)) { reusedFeedbackIds.push(item.feedbackId); continue; }
      const decision = { id: randomUUID(), requestId: review.requestId, projectId: value.id, actionId: existing.id, feedbackId: item.feedbackId,
        fromState: existing.state, state: 'done', reason: item.reason, renderOperationId: review.target.operationId, reviewIds: [review.id],
        actor: sanitizeMcpActor(actor) || null, kind: 'client-declared-review-resolution', humanAttestationVerifiedByServer: false,
        createdAt: new Date().toISOString() };
      decisions.push(decision); Object.assign(existing, { state: 'done', resolutionId: decision.id });
    }
    return { decisions, nextActions: edit.nextActions, receipt: { status: 'applied',
      scope: 'original-explicit-feedback-links-not-current-validity-or-artwork-acceptance', renderOperationId: review.target.operationId, reviewId: review.id,
      feedbackIds: items.map(item => item.feedbackId), reusedFeedbackIds,
      decisions: decisions.map(item => ({ id: item.id, feedbackId: item.feedbackId, actionId: item.actionId, renderOperationId: item.renderOperationId, reviewIds: item.reviewIds })) } };
  }
  async function save(id, body, actor) {
    const { input, original, reused } = parsed(schema, id, body, 'next-actions'); if (reused) return reused;
    const value = current(id, input.expectedRevision), edit = directorFilmEdit(value), decisions = [];
    for (const item of input.items) {
      const existing = edit.nextActions.find(row => row.id === item.id);
      if (!existing || directorFilmAutomaticAction(existing)) throw fail('Update only retained user tasks; this endpoint does not create a scene repair plan. A derived edit review does not have to be manually completed before repairing a scene.', 'director_film_action_invalid',
        { actionIssue: { field:'items.id',reason:existing?'derived-read-only':'unknown-existing-action',projectId:id,
          nextAction:'read-current-film-workflow-and-use-supported-scene-repair-inputs' } });
      if (item.state === 'done') {
        if (!item.renderOperationId) throw fail('A done decision must identify its current saved render and prepared whole-Film review.');
        await validateReview(value, item.renderOperationId, item.reviewIds, { feedbackId: existing.feedbackId });
      } else if (item.renderOperationId || item.reviewIds?.length) {
        if (!item.renderOperationId) throw fail('A cited review must identify its current saved render.');
        await validateReview(value, item.renderOperationId, item.reviewIds, { latestRequired: false });
      }
      const decision = { id: randomUUID(), requestId: input.requestId, projectId: id, actionId: item.id, feedbackId: existing.feedbackId || null,
        fromState: existing.state, state: item.state, reason: item.reason, renderOperationId: item.renderOperationId || null, reviewIds: item.reviewIds || [],
        actor: sanitizeMcpActor(actor) || null, kind: 'client-declared-resolution', humanAttestationVerifiedByServer: false, createdAt: new Date().toISOString() };
      if (input.repairDecisions) decision.repairDecisions = copy(input.repairDecisions);
      decisions.push(decision); Object.assign(existing, { state: item.state, resolutionId: decision.id });
    }
    const latest = project(id); latest.authoring.film = { ...directorFilmEdit(latest), nextActions: edit.nextActions };
    const response = mutation(latest, input, 'next-actions', original, () => persist(decisions), actor);
    return response.reused ? response : { ...response,
      decisions: decisions.map(item => ({ id: item.id, actionId: item.actionId, state: item.state, renderOperationId: item.renderOperationId, reviewIds: copy(item.reviewIds) })) };
  }
  async function assertResolved(value) {
    const manual = directorFilmEdit(value).nextActions.filter(item => !directorFilmAutomaticAction(item));
    const pending = manual.filter(item => !item.resolutionId || item.state !== 'done' && !isResolvedAction(value, item));
    if (pending.length) throw fail('Resolve retained feedback tasks explicitly before recording Film completion.', 'director_film_actions_unresolved', { missingItems: pending.map(item => item.id) });
    for (const item of manual) {
      const decision = read('decisions', item.resolutionId, value.id);
      if (item.state === 'withdrawn' && directorFilmWithdrawalCurrent(value, item, decision, read)) continue;
      if (decision.actionId !== item.id || decision.state !== 'done') throw fail('The exact retained task resolution does not match this Film.', 'director_film_actions_unresolved');
      await validateReview(value, decision.renderOperationId, decision.reviewIds, { feedbackId: item.feedbackId, latestRequired: false });
    }
  }
  function isResolvedAction(value, item) {
    try {
      const edit = directorFilmEdit(value);
      if (!item.resolutionId) return false;
      const decision = read('decisions', item.resolutionId, value.id);
      if (item.state === 'withdrawn') return directorFilmWithdrawalCurrent(value, item, decision, read);
      if (item.state !== 'done') return false;
      const op = read('operations', decision.renderOperationId, value.id);
        if (decision.actionId !== item.id || decision.state !== 'done' || edit.currentRenderOperationId !== op.id || op.status !== 'succeeded'
          || op.result?.saveStatus !== 'saved' || op.snapshot.renderPlanFingerprint !== directorFilmRenderFingerprint(value)) return false;
        const target = { kind: 'render', operationId: op.id };
        return decision.reviewIds.some(id => { const review = read('reviews', id, value.id);
          const fingerprint = directorFilmBasis(value, { target, source: op.result.source || { kind: 'asset', assetId: op.result.assetId }, sourceRevision: op.result.sourceRevision,
            range: { start: 0, end: op.result.measurement.duration }, ...(review.executionHistory ? { executionHistory: review.executionHistory } : {}) });
          return review.target.kind === 'render' && review.target.operationId === op.id && directorFilmReviewPrepared(review, fingerprint)
            && review.profile.items.every(item => review.items.some(row => row.id === item.id && row.result === 'pass'))
            && (!item.feedbackId || requestRevision(review.requestId) > requestRevision(read('feedback', item.feedbackId, value.id).requestId)); });
    } catch { return false; }
  }
  const resolutionsCurrent = value => directorFilmEdit(value).nextActions.filter(item => !directorFilmAutomaticAction(item)).every(item => isResolvedAction(value, item));
  function completeAutomatic(value, { requestId, renderOperationId, reviewIds, actor }) {
    const decisions = [], nextActions = directorFilmEdit(value).nextActions.map(item => {
      if (!directorFilmAutomaticAction(item)) return item;
      const decision = { id: randomUUID(), requestId, projectId: value.id, actionId: item.id, fromState: item.state, state: 'done',
        reason: 'Current required used-range and assembly observations passed. This derived gate is independent of optional artwork acceptance and never supplies missing audio or AV evidence.', renderOperationId, reviewIds: copy(reviewIds),
        actor: sanitizeMcpActor(actor) || null, kind: 'required-review-gate', createdAt: new Date().toISOString() };
      decisions.push(decision); return { ...item, state: 'done', resolutionId: decision.id };
    });
    return { decisions, nextActions };
  }
  return { save, assertResolved, isResolvedAction, resolutionsCurrent, completeAutomatic, persist, prepareFeedbackResolutions };
}
