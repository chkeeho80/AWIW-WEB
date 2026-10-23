import { randomUUID } from 'node:crypto';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { DIRECTOR_FILM_REVIEW_PROFILE, directorFilmEdit, directorFilmRenderFingerprint, directorFilmReviewProfile, directorFilmReviewPrepared } from './director-mcp-film-policy.mjs';
import { validateDirectorFilmAudio } from './director-mcp-film-audio.mjs';
import { isMcpOperationExecution } from './mcp-operations.mjs';
import { directorFilmResultDescription } from './director-mcp-film-description.mjs';
import { directorProductionComplete } from './director-mcp-production.mjs';
import { assertDirectorSoundMix } from './director-mcp-sound-plan.mjs';

const copy = value => structuredClone(value);
const fail = (message, code = 'director_film_approval_blocked', extra = {}) => Object.assign(Error(message), { statusCode: 409, code, ...extra });
const label = item => item.requirementText || ({ 'visual-integrity': 'Picture integrity / 화면 이상', 'intended-action': 'Intended action / 장면 동작',
  'identity-and-cast': 'Character continuity / 인물 일관성', 'edit-continuity': 'Cut continuity / 장면 연결', 'story-and-edit': 'Story and editing / 이야기와 편집',
  ending: 'Ending / 끝맺음', 'request-interpretation': 'Request coverage / 요청 반영', 'audio-intent': 'Sound and intent / 소리와 의도',
  'dialogue-and-acting': 'Dialogue and performance / 대사와 연기', 'audiovisual-synchrony': 'Picture/sound synchronization / 화면과 소리 동기',
  'audio-continuity': 'Sound continuity / 소리 연결', 'audio-overall': 'Music, sound and ending / 음악·소리·끝맺음',
  'required-audio-stream': 'Required audio track present / 필요한 오디오 트랙 존재' })[item.id] || item.id;

/** Presentation is not acceptance; client execution permission is not artwork approval. */
export function createDirectorFilmAcceptance({ db, project, current, read, save, parsed, mutation, media, resolveTarget, basis, repairs, actions, approvalSchema, deliverSchema }) {
  const reviewUrl = (id, deliveryId) => `#director/film?project=${encodeURIComponent(id)}&delivery=${encodeURIComponent(deliveryId)}`;
  const retained = id => db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? ORDER BY rowid DESC').all(id).map(row => JSON.parse(row.payload));
  function resultDescription(value, operation) {
    const rows = table => db.prepare(`SELECT payload FROM ${table} WHERE project_id=? ORDER BY rowid DESC`).all(value.id).map(row => JSON.parse(row.payload));
    const operations = rows('director_external_film_operations'), index = operations.findIndex(item => item.id === operation.id);
    const previousOperation = index < 0 ? null : operations.slice(index + 1).find(item => item.status === 'succeeded' && item.result?.saveStatus === 'saved');
    return directorFilmResultDescription({ project: value, operation, previousOperation,
      feedback: rows('director_external_feedback'), decisions: rows('director_external_action_decisions'), deliveries: rows('director_external_deliveries') });
  }
  const targets = (value, op) => [...directorFilmEdit(value).placements.map(item => ({ kind: 'placement', placementId: item.id })),
    ...op.compiled.timeMap.slice(0, -1).map((item, index) => ({ kind: 'boundary', renderOperationId: op.id, leftPlacementId: item.placementId, rightPlacementId: op.compiled.timeMap[index + 1].placementId })),
    { kind: 'render', operationId: op.id }];
  function exactRender(value, operationId) {
    const op = read('operations', operationId, value.id), edit = directorFilmEdit(value);
    if (edit.currentRenderOperationId !== op.id || op.status !== 'succeeded' || !op.result?.assetId || op.result.saveStatus !== 'saved'
      || op.snapshot.renderPlanFingerprint !== directorFilmRenderFingerprint(value))
      throw fail('Use the current saved render. The old file and its history remain preserved.', 'director_film_delivery_not_current');
    return op;
  }
  async function inspect(value, op) {
    const reviews = retained(value.id), reviewIds = [], reviewTargets = [], automatic = [], user = [], problems = []; let output, wholeReview;
    if (!directorProductionComplete(value)) problems.push({ id: 'production-scenes-pending', kind: 'production-choice',
      result: 'not-evaluated', reasonCode: 'scene-choices-required', nextAction: 'present-and-choose-current-scene',
      label: 'Scene direction / 장면 확인과 선택', message: 'This is a working cumulative preview. Finish the planned current scene choices before separate final artwork approval.' });
    for (const target of targets(value, op)) {
      const resolved = await resolveTarget(value, target), fingerprint = basis(value, resolved), profile = directorFilmReviewProfile({ project: value, ...resolved });
      const found = reviews.find(item => item.basisFingerprint === fingerprint && digest(item.target) === digest(target));
      const valid = directorFilmReviewPrepared(found, fingerprint) && found.items.length === profile.items.length
        && profile.items.every(item => found.items.some(row => row.id === item.id));
      if (valid) reviewIds.push(found.id);
      reviewTargets.push({ target: copy(target), basisFingerprint: fingerprint, source: copy(resolved.source), sourceRevision: resolved.sourceRevision,
        range: copy(resolved.range), profileVersion: profile.id, profile: copy(profile), reviewId: found?.id || null, prepared: Boolean(valid),
        requiredItemIds: profile.items.map(item => item.id),
        missingItemIds: valid ? [] : profile.items.filter(item => !found?.items.some(row => row.id === item.id
          && (row.result === 'pass' || row.delegationReady === true && item.userAcceptanceEligible === true && row.result !== 'fail'))).map(item => item.id) });
      if (target.kind === 'render') { output = resolved; wholeReview = found; }
      for (const item of profile.items) {
        const observed = found?.items.find(row => row.id === item.id), result = item.serverCheck?.result === 'fail' ? 'fail'
          : found?.profileVersion === profile.id ? observed?.result || 'not-evaluated' : 'not-evaluated';
        const row = { id: digest(target).slice(0, 12) + ':' + item.id, label: label(item), result, target: copy(target),
          checkKind: item.checkKind || 'technical', ...(found ? { judgmentId: found.id } : {}) };
        const delegated = result !== 'fail' && item.serverCheck?.result !== 'fail' && item.userAcceptanceEligible === true
          && observed?.delegationReady === true && (item.reviewer === 'user' && ['not-evaluated', 'uncertain'].includes(result) || result === 'uncertain');
        if (delegated) user.push({ ...row, observed: observed.observed, message: 'Judge this disclosed creative item against this exact whole result / 현재 결과를 보고 이 창작 항목을 판단해주세요.',
          acceptanceScope: 'exact-result-creative-uncertainty-not-ai-pass', nativeAudioVerified: false });
        else if (item.reviewer !== 'user') automatic.push(row);
        if (!delegated && result !== 'pass') {
          const kind = result === 'fail' ? 'actual-defect' : !found || result === 'not-evaluated' && item.reviewer !== 'user' ? 'ai-review' : 'technical-evidence';
          const reasonCode = kind === 'actual-defect' ? 'actual-defect' : kind === 'ai-review' ? 'review-missing'
            : item.modality === 'unclassified' ? 'unknown-requirement' : item.requirementId ? 'requirement-evidence-missing' : 'review-evidence-missing';
          const nextAction = kind === 'actual-defect' ? 'repair-recorded-defect' : kind === 'ai-review' ? 'review-current-version'
            : reasonCode === 'unknown-requirement' ? 'classify-requirement-before-execution' : item.requirementId ? 'link-requirement-evidence' : 'collect-technical-evidence';
          problems.push({ ...row, kind, reasonCode, nextAction, message: item.serverCheck?.result === 'fail' ? item.serverCheck.reason || 'A server check failed / 서버 확인에서 문제를 찾았어요.'
            : observed?.observed || 'This required check has not finished / 필요한 확인이 아직 끝나지 않았어요.' });
        }
      }
    }
    const repairState = repairs.status(value, wholeReview);
    for (const judgmentId of repairState.unresolvedObservationIds) {
      const actualFailure = reviews.find(item => item.id === judgmentId)?.items.some(item => item.result === 'fail');
      problems.push({ id: judgmentId, label: actualFailure ? 'Unresolved observed defect / 해결되지 않은 결함' : 'Unresolved technical observation / 확인이 필요한 기술 근거',
        result: actualFailure ? 'fail' : 'uncertain', kind: actualFailure ? 'actual-defect' : 'technical-evidence',
        reasonCode: actualFailure ? 'actual-defect' : 'requirement-evidence-missing', nextAction: actualFailure ? 'repair-recorded-defect' : 'link-requirement-evidence',
        message: 'Preserved failure or technical uncertainty needs repair and reassessment / 기록된 결함 또는 기술 근거 부족을 확인해야 해요.' });
    }
    try { await actions.assertResolved(value); }
    catch (error) { problems.push({ id: error.code || 'feedback', label: 'Revision request / 수정 요청', result: 'not-evaluated', kind: 'revision-request',
      reasonCode: 'revision-request-open', nextAction: 'resolve-or-explicitly-withdraw-feedback', message: 'Resolve this feedback after the current review, or withdraw only after its explicit cancellation / 검수 후 수정 요청을 처리하거나 명시적으로 취소한 요청만 철회해주세요.' }); }
    const latest = project(value.id);
    if (latest.revision !== value.revision) throw fail('The work changed during inspection. Read the new result before approving.', 'director_revision_conflict');
    // A second media read protects the gap after per-target inspection.
    const actual = await media.readRendered(op);
    if (actual.assetId !== op.result.assetId || actual.sourceRevision !== op.result.sourceRevision || actual.sourceRevision !== output.sourceRevision
      || digest(actual.source || { kind: 'asset', assetId: actual.assetId }) !== digest(output.source))
      throw fail('The exact saved result changed during inspection.', 'director_film_source_changed');
    if (directorFilmEdit(value).audioMix) await validateDirectorFilmAudio({ project: value, audioMix: directorFilmEdit(value).audioMix,
      duration: actual.measurement.duration, probeAudio: media.probeAudio?.bind(media) });
    let soundIssue, soundProblemId = 'sound-direction-pending';
    try {
      // Inspect the actual bound prefix first. A shorter, valid working mix is
      // unfinished final work, not a conflicting mix that blocks the next scene.
      // Real control/role/range conflicts still throw before this classification.
      const sound = assertDirectorSoundMix(value, directorFilmEdit(value).audioMix,
        { duration: actual.measurement.duration, requireBoundOriginal: true });
      if (sound.applicable && !sound.finalReady) soundIssue = 'director_sound_plan_incomplete';
    } catch (error) {
      soundIssue = error.code || 'director_sound_plan_incomplete';
      soundProblemId = 'sound-direction-binding';
    }
    if (soundIssue) problems.push({ id: soundProblemId, kind: 'technical-evidence', result: 'not-evaluated',
      reasonCode: soundIssue, nextAction: 'reconcile-current-sound-plan-and-mix',
      label: 'Planned sound / 계획된 소리', message: 'Complete the explicit current sound roles and bound cue settings before final approval.' });
    if (user.length > 160) problems.push({ id: 'disclosure-overflow', kind: 'ai-review', reasonCode: 'review-missing', nextAction: 'review-current-version',
      label: 'Disclosure page limit / 검토 항목 범위', result: 'not-evaluated', message: 'The complete user decision list must be available before acceptance.' });
    const disclosureDigest = digest({ policy: 'server-scoped-creative-disclosure-v1', projectId: value.id, renderOperationId: op.id,
      sourceRevision: actual.sourceRevision, renderPlanFingerprint: op.snapshot.renderPlanFingerprint, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, user });
    return { output: actual, reviewIds, reviewTargets, wholeReview, repairState, ready: problems.length === 0,
      reviewSummary: { automatic: automatic.slice(0, 160), user: user.slice(0, 160), problems: problems.slice(0, 160),
        automaticCount: automatic.length, userCount: user.length, problemCount: problems.length,
        disclosureDigest, userTruncated: user.length > 160,
        // Display metadata is separate from the hashed creative observations.
        // Reading or improving a label must not revoke an unchanged approval.
        resultDescription: resultDescription(value, op),
        scope: 'automatic-observations-and-separate-whole-result-user-decision', playbackVerified: false } };
  }
  function approvalFor(value, delivery) {
    if (!delivery || delivery.profileVersion !== DIRECTOR_FILM_REVIEW_PROFILE || delivery.renderPlanFingerprint !== directorFilmRenderFingerprint(value)) return null;
    const row = db.prepare("SELECT payload FROM director_external_film_approvals WHERE project_id=? AND json_extract(payload,'$.deliveryId')=? AND json_extract(payload,'$.status')='accepted' ORDER BY rowid DESC LIMIT 1").get(value.id, delivery.id);
    const result = row && JSON.parse(row.payload);
    return result && result.renderOperationId === delivery.renderOperationId && result.sourceRevision === delivery.sourceRevision
      && result.renderPlanFingerprint === delivery.renderPlanFingerprint ? result : null;
  }
  const acceptedCount = id => db.prepare("SELECT count(DISTINCT json_extract(payload,'$.deliveryId')) AS count FROM director_external_film_approvals WHERE project_id=? AND json_extract(payload,'$.status')='accepted'").get(id).count;
  const projection = (value, delivery) => ({ ...copy(delivery), reviewUrl: reviewUrl(value.id, delivery.id),
    reviewSummary: { ...copy(delivery.reviewSummary), resultDescription: resultDescription(value, read('operations', delivery.renderOperationId, value.id)) },
    previewUrl: `/api/gallery/images/${encodeURIComponent(delivery.assetId)}/file`,
    versionLabel: delivery.versionNumber ? `V${delivery.versionNumber}` : `Render ${delivery.renderOperationId.slice(0, 8)} · ${delivery.sourceRevision.slice(0, 12)}` });
  async function present(id, body, actor) {
    const { input, original, reused } = parsed(deliverSchema, id, body, 'deliver'); if (reused) return reused;
    const value = current(id, input.expectedRevision), op = exactRender(value, input.renderOperationId), assessed = await inspect(value, op), output = assessed.output;
    const versionNumber = db.prepare('SELECT count(*) AS count FROM director_external_deliveries WHERE project_id=?').get(id).count + 1;
    const delivery = { id: randomUUID(), requestId: input.requestId, projectId: id, renderOperationId: op.id, versionNumber,
      renderPlanFingerprint: op.snapshot.renderPlanFingerprint, assetId: output.assetId, source: output.source || { kind: 'asset', assetId: output.assetId }, sourceRevision: output.sourceRevision,
      measurement: copy(output.measurement), outputOptions: copy(op.compiled.outputOptions), timeMap: copy(op.compiled.timeMap), reviewIds: assessed.reviewIds,
      profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, kind: 'review-copy', completed: false, userApproved: false,
      reviewSummary: assessed.reviewSummary, createdAt: new Date().toISOString(), actor: sanitizeMcpActor(actor) || null, perceptionVerifiedByServer: false };
    value.authoring.film = { ...directorFilmEdit(value), currentDeliveryId: delivery.id };
    return { ...mutation(value, input, 'deliver', original, () => save('deliveries', delivery), actor), delivery: projection(value, delivery) };
  }
  async function approve(id, body, actor, { requestOnly = false, clientSubmission = false, operationExecution } = {}) {
    // Only the execution owner can issue this capability for its currently
    // running, exact protected intent. Actor metadata, copied JSON, confirm:true
    // and a generic successful operation never authorize artwork acceptance.
    const protectedApprovalCurrent = () => isMcpOperationExecution(operationExecution)
      && operationExecution.toolName === 'awiw_app_director_approval_submit'
      && operationExecution.intentDigest === digest({ name: 'awiw_app_director_approval_submit', input: { ...body, projectId: id } })
      && digest(operationExecution.actor || null) === digest(sanitizeMcpActor(actor) || null);
    const assertProtectedApproval = () => { if (clientSubmission && !protectedApprovalCurrent())
      throw Object.assign(fail('Use the exact protected artwork approval submission.', 'director_film_protected_approval_required'), { statusCode: 403 }); };
    assertProtectedApproval();
    const kind = clientSubmission ? 'client-approval' : requestOnly || actor ? 'approval-request' : 'approval';
    const { input, original, reused } = parsed(approvalSchema, id, body, kind);
    const recoverApproval = response => {
      const prior = response.records.find(item => item.kind === 'approvals'), approval = prior && read('approvals', prior.id, id);
      return { ...response, ...(approval ? { approval, approvalAccepted: approval.status === 'accepted', completed: response.film.completed,
        reviewUrl: reviewUrl(id, approval.deliveryId) } : {}) };
    };
    if (reused) return recoverApproval(reused);
    const value = current(id, input.expectedRevision), edit = directorFilmEdit(value), delivery = read('deliveries', input.deliveryId, id);
    if (edit.currentDeliveryId !== delivery.id || input.renderOperationId !== delivery.renderOperationId || input.sourceRevision !== delivery.sourceRevision
      || delivery.profileVersion !== DIRECTOR_FILM_REVIEW_PROFILE) throw fail('This approval targets an older result. Open the exact current review copy.', 'director_film_approval_stale');
    const op = exactRender(value, input.renderOperationId), assessed = await inspect(value, op);
    if (assessed.output.assetId !== delivery.assetId || assessed.output.sourceRevision !== delivery.sourceRevision
      || digest(assessed.output.source || { kind: 'asset', assetId: assessed.output.assetId }) !== digest(delivery.source)) throw fail('The saved result changed after presentation.', 'director_film_approval_stale');
    const pending = !clientSubmission && (requestOnly || Boolean(actor));
    if (!pending && !assessed.ready) throw fail('Resolve automatic checks and recorded issues before final approval. The review copy remains playable.', 'director_film_approval_blocked', {
      projectId: id, deliveryId: delivery.id, renderOperationId: op.id, sourceRevision: delivery.sourceRevision, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
      approvalBlockerCount: assessed.reviewSummary.problemCount,
      approvalBlockers: assessed.reviewSummary.problems.map(({ id, kind, reasonCode, nextAction }) => ({ id, kind, reasonCode, nextAction })) });
    if (!pending && (assessed.reviewSummary.userCount > 0 || input.disclosureDigest !== undefined) && input.disclosureDigest !== assessed.reviewSummary.disclosureDigest)
      throw fail('Explain the current server-scoped creative uncertainties and use its exact disclosure digest before final acceptance.', 'director_film_approval_disclosure_required', {
        projectId: id, deliveryId: delivery.id, renderOperationId: op.id,
        approvalBlockers: [{ id: 'current-creative-disclosure', kind: 'ai-review', reasonCode: 'review-missing', nextAction: 'read-current-review-copy' }] });
    const record = { id: randomUUID(), requestId: input.requestId, projectId: id, deliveryId: delivery.id, renderOperationId: op.id,
      sourceRevision: delivery.sourceRevision, renderPlanFingerprint: delivery.renderPlanFingerprint, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
      status: pending ? 'pending-user-review' : 'accepted', source: pending ? 'client-approval-request' : clientSubmission ? 'client-confirmation-policy' : 'local-web-request',
      ...(clientSubmission ? { execution: { operationId: operationExecution.operationId, toolName: operationExecution.toolName,
        intentDigest: operationExecution.intentDigest, confirmationSource: operationExecution.confirmationSource } } : {}),
      actor: sanitizeMcpActor(actor) || null, wholeResult: true, includesVideoAndSound: true, playbackVerified: false,
      humanAttestationVerifiedByServer: false, chatTextVerifiedByServer: false, nativeAudioVerified: false, reviewIds: assessed.reviewIds,
      reviewSummary: assessed.reviewSummary, disclosureDigest: assessed.reviewSummary.disclosureDigest,
      acceptedCreativeUncertainties: pending ? [] : copy(assessed.reviewSummary.user),
      creativeDecisionSource: pending ? null : clientSubmission ? 'client-confirmation-policy' : 'local-web-request',
      creativeUncertaintiesAreAiPass: false, createdAt: new Date().toISOString() };
    const resolved = pending ? null : actions.completeAutomatic(value, { requestId: input.requestId, renderOperationId: op.id, reviewIds: assessed.reviewIds, actor });
    if (resolved) value.authoring.film = { ...edit, nextActions: resolved.nextActions };
    const response = mutation(value, input, kind, original, () => { save('approvals', record); if (resolved) actions.persist(resolved.decisions); }, actor, null, assertProtectedApproval);
    // A simultaneous identical request may commit while asynchronous source
    // checks run. Return its actual immutable record, never the unused draft ID.
    if (response.reused) return recoverApproval(response);
    return { ...response, approval: record, approvalAccepted: !pending, completed: !pending,
      reviewUrl: reviewUrl(id, delivery.id), message: pending ? 'This exact review request remains pending. After presenting it and receiving an explicit completion request, use the separate protected approval submission or the optional web review screen / 이 확인본은 검토 대기 중이에요. 결과를 보여주고 명시적인 완료 요청을 받은 뒤 별도 보호 승인 도구나 선택적인 웹 검토 화면을 사용하세요.'
        : clientSubmission ? 'Artwork acceptance for this exact whole result was conveyed through the existing execution confirmation policy. The server did not independently verify the chat text, a human gesture or playback/listening.'
          : 'This exact whole result was accepted through a direct web request; playback/listening was not attested.' };
  }
  return { inspect, present, approve, approvalFor, acceptedCount, projection, exactRender, resultDescription };
}
