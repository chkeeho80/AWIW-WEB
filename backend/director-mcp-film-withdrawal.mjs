import * as z from 'zod/v4';
import { randomUUID } from 'node:crypto';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';
import { isMcpOperationExecution } from './mcp-operations.mjs';

const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const intent = z.string().min(1).max(4000).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/).refine(value => value.trim().length > 0);
export const directorMcpFilmFeedbackWithdrawalSchema = z.strictObject({ requestId: uuid,
  expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), feedbackId: uuid,
  deliveryId: uuid, renderOperationId: uuid, sourceRevision: hash, withdrawalIntent: intent });
const fail = (message, code = 'director_film_feedback_withdrawal_stale', statusCode = 409) => Object.assign(Error(message), { statusCode, code });

/** A cancellation is version-specific user intent, never a repaired observation. */
export function directorFilmWithdrawalCurrent(value, item, decision, read) {
  if (item.state !== 'withdrawn' || !item.feedbackId || !item.resolutionId || decision?.id !== item.resolutionId
    || decision.projectId !== value.id || decision.actionId !== item.id || decision.feedbackId !== item.feedbackId
    || decision.state !== 'withdrawn' || decision.kind !== 'explicit-user-withdrawal' || !decision.withdrawalIntent?.trim()
    || !['client-confirmation-policy', 'local-web-request'].includes(decision.source)) return false;
  const edit = directorFilmEdit(value), delivery = read('deliveries', decision.deliveryId, value.id), feedback = read('feedback', item.feedbackId, value.id),
    op = read('operations', decision.renderOperationId, value.id);
  return feedback.id === decision.feedbackId && feedback.deliveryId === decision.originalFeedbackDeliveryId
    && edit.currentDeliveryId === delivery.id && edit.currentRenderOperationId === op.id
    && decision.renderOperationId === delivery.renderOperationId && decision.sourceRevision === delivery.sourceRevision
    && decision.renderPlanFingerprint === delivery.renderPlanFingerprint && decision.renderPlanFingerprint === directorFilmRenderFingerprint(value)
    && op.status === 'succeeded' && op.result?.saveStatus === 'saved' && op.result?.assetId === delivery.assetId
    && op.result?.sourceRevision === delivery.sourceRevision && op.snapshot.renderPlanFingerprint === decision.renderPlanFingerprint;
}

/** Uses the existing operation owner; no caller flag or quote proves a human gesture. */
export function createDirectorFilmFeedbackWithdrawal({ parsed, current, read, mutation, media, actions }) {
  async function withdraw(id, body, actor, { clientSubmission = false, operationExecution } = {}) {
    const protectedCurrent = () => isMcpOperationExecution(operationExecution)
      && operationExecution.toolName === 'awiw_app_director_feedback_withdraw'
      && operationExecution.intentDigest === digest({ name: 'awiw_app_director_feedback_withdraw', input: { ...body, projectId: id } })
      && digest(operationExecution.actor || null) === digest(sanitizeMcpActor(actor) || null);
    const assertSource = () => {
      if (clientSubmission ? !protectedCurrent() : Boolean(actor))
        throw fail('Use the dedicated protected feedback withdrawal after an explicit request to cancel that exact revision request.', 'director_film_protected_withdrawal_required', 403);
    };
    assertSource();
    const kind = clientSubmission ? 'client-feedback-withdrawal' : 'feedback-withdrawal';
    const { input, original, reused } = parsed(directorMcpFilmFeedbackWithdrawalSchema, id, body, kind);
    const recover = response => {
      const retained = response.records.find(item => item.kind === 'decisions');
      return { ...response, ...(retained ? { withdrawal: read('decisions', retained.id, id), feedbackWithdrawn: true,
        repairCompleted: false, defectResolved: false } : {}) };
    };
    if (reused) return recover(reused);
    const value = current(id, input.expectedRevision), edit = directorFilmEdit(value), feedback = read('feedback', input.feedbackId, id),
      existing = edit.nextActions.find(item => item.feedbackId === feedback.id && item.id === feedback.id),
      delivery = read('deliveries', input.deliveryId, id), op = read('operations', input.renderOperationId, id);
    if (!existing || existing.state === 'done') throw fail('Withdraw only the exact retained open user revision request, not a completed repair or automatic check.', 'director_film_feedback_withdrawal_invalid');
    if (existing.state === 'withdrawn' && actions.isResolvedAction(value, existing))
      throw fail('This exact version already has a retained withdrawal. Recover its original request instead of declaring it again.', 'director_film_feedback_already_withdrawn');
    const decision = { id: randomUUID(), requestId: input.requestId, projectId: id, actionId: existing.id, feedbackId: feedback.id,
      originalFeedbackDeliveryId: feedback.deliveryId, fromState: existing.state, state: 'withdrawn', kind: 'explicit-user-withdrawal',
      reason: input.withdrawalIntent, withdrawalIntent: input.withdrawalIntent, deliveryId: delivery.id, renderOperationId: op.id,
      sourceRevision: input.sourceRevision, renderPlanFingerprint: delivery.renderPlanFingerprint, reviewIds: [],
      source: clientSubmission ? 'client-confirmation-policy' : 'local-web-request',
      ...(clientSubmission ? { execution: { operationId: operationExecution.operationId, toolName: operationExecution.toolName,
        intentDigest: operationExecution.intentDigest, confirmationSource: operationExecution.confirmationSource } } : {}),
      actor: sanitizeMcpActor(actor) || null, chatTextVerifiedByServer: false, humanAttestationVerifiedByServer: false,
      playbackVerified: false, nativeAudioVerified: false, repairCompleted: false, defectResolved: false, createdAt: new Date().toISOString() };
    const withdrawn = { ...existing, state: 'withdrawn', resolutionId: decision.id };
    if (input.renderOperationId !== delivery.renderOperationId || input.sourceRevision !== delivery.sourceRevision
      || !directorFilmWithdrawalCurrent(value, withdrawn, decision, read))
      throw fail('The withdrawal must identify the exact current displayed delivery, render and source revision. Present the new version first.');
    const actual = await media.readRendered(op);
    if (actual.assetId !== delivery.assetId || actual.sourceRevision !== delivery.sourceRevision
      || digest(actual.source || { kind: 'asset', assetId: actual.assetId }) !== digest(delivery.source))
      throw fail('The saved result changed after presentation. Refresh the exact version before withdrawing its revision request.');
    value.authoring.film = { ...edit, nextActions: edit.nextActions.map(item => item.id === existing.id ? withdrawn : item) };
    const response = mutation(value, input, kind, original, () => actions.persist([decision]), actor, null, assertSource);
    if (response.reused) return recover(response);
    return { ...response, withdrawal: decision, feedbackWithdrawn: true, repairCompleted: false, defectResolved: false,
      message: 'Only this revision request was withdrawn for this exact result. Original feedback and defects remain preserved; final artwork approval is separate.' };
  }
  return { withdraw };
}
