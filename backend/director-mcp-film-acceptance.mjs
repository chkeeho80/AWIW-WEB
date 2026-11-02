import { randomUUID } from 'node:crypto';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { DIRECTOR_FILM_REVIEW_PROFILE, directorFilmEdit, directorFilmRenderFingerprint, directorFilmReviewProfile } from './director-mcp-film-policy.mjs';
import { validateDirectorFilmAudio } from './director-mcp-film-audio.mjs';
import { isMcpOperationExecution } from './mcp-operations.mjs';
import { directorFilmResultDescription } from './director-mcp-film-description.mjs';
import { directorProductionComplete } from './director-mcp-production.mjs';
import { assertDirectorSoundMix } from './director-mcp-sound-plan.mjs';
import { directorFilmStageCoverage, directorFilmOutputChecks } from './director-mcp-film-stage-coverage.mjs';

const copy = value => structuredClone(value);
const fail = (message, code = 'director_film_approval_blocked', extra = {}) => Object.assign(Error(message), { statusCode: 409, code, ...extra });
const label = item => item.requirementText || ({ 'visual-integrity': 'Picture integrity / 화면 이상', 'intended-action': 'Intended action / 장면 동작',
  'identity-and-cast': 'Subject and reference continuity / 대상·참조 일관성', 'edit-continuity': 'Cut continuity / 장면 연결', 'story-and-edit': 'Story and editing / 이야기와 편집',
  ending: 'Ending / 끝맺음', 'request-interpretation': 'Request coverage / 요청 반영', 'audio-intent': 'Sound and intent / 소리와 의도',
  'dialogue-and-acting': 'Dialogue and performance / 대사와 연기', 'audiovisual-synchrony': 'Picture/sound synchronization / 화면과 소리 동기',
  'audio-continuity': 'Sound continuity / 소리 연결', 'audio-overall': 'Music, sound and ending / 음악·소리·끝맺음',
  'required-audio-stream': 'Required audio track present / 필요한 오디오 트랙 존재' })[item.id] || item.id;

/** Presentation is not acceptance; client execution permission is not artwork approval. */
export function createDirectorFilmAcceptance({ db, project, current, read, save, parsed, mutation, media, resolveTarget, basis, repairs, actions, approvalSchema, deliverSchema, resolveProductionAssessment, retainedProgressiveCoverage, resolveRetainedStageTarget, readCurrentCompletion }) {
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
    const reviews = retained(value.id), reviewIds = [], reviewTargets = [], automatic = [], unverified = [], problems = []; let output, wholeReview;
    let stageCoverage = await directorFilmStageCoverage(value, { read, assess: resolveProductionAssessment });
    if (!stageCoverage.applicable && typeof retainedProgressiveCoverage === 'function') {
      const retained = await retainedProgressiveCoverage(value, op);
      if (retained?.complete && retained.visualReferenceReuse) stageCoverage = retained;
    }
    const progressive = stageCoverage.applicable;
    if (progressive) problems.push(...stageCoverage.issues);
    if (!directorProductionComplete(value) && !stageCoverage.visualReferenceReuse) problems.push({ id: 'production-scenes-pending', kind: 'production-choice',
      result: 'not-evaluated', reasonCode: 'scene-choices-required', nextAction: 'present-and-choose-current-scene',
      label: 'Scene direction / 장면 확인과 선택', message: 'This is a saved working preview. Finish the current scene assessment and direction; user acceptance cannot replace those checks.' });
    // Current production decisions already bind exact original-actor temporal
    // judgments and source connections. Do not demand a second placement or
    // encoded-boundary judgment merely to close ordinary sequential assembly.
    // Existing current output judgments remain authoritative if present.
    const selectedTargets = progressive ? [...stageCoverage.targets, { kind: 'render', operationId: op.id },
      ...targets(value, op).filter(target => target.kind !== 'render' && reviews.some(review => digest(review.target) === digest(target)))] : targets(value, op);
    const uniqueTargets = selectedTargets.filter((target, index, values) => values.findIndex(item => digest(item) === digest(target)) === index);
    if (stageCoverage.visualReferenceReuse) reviewIds.push(...new Set([...stageCoverage.sceneRefs, ...stageCoverage.connectionRefs].map(item => item.reviewId)));
    for (const target of uniqueTargets) {
      const originalTarget = stageCoverage.visualReferenceReuse?.visualReferences.some(item => digest(item.target) === digest(target));
      const resolved = originalTarget ? await resolveRetainedStageTarget(value, target, stageCoverage) : await resolveTarget(value, target);
      const fingerprint = basis(value, resolved), profile = directorFilmReviewProfile({ project: value, ...resolved });
      const found = reviews.find(item => item.basisFingerprint === fingerprint && digest(item.target) === digest(target));
      if (progressive && target.kind !== 'render' && !stageCoverage.targets.some(item => digest(item) === digest(target)) && !found) continue;
      const retained = stageCoverage.visualReferenceReuse?.visualReferences.find(item => digest(item.target) === digest(target)
        && digest(item.source) === digest(resolved.source) && item.sourceRevision === resolved.sourceRevision && digest(item.range) === digest(resolved.range));
      const results = profile.items.map(item => {
        const observed = found?.profileVersion === profile.id ? found.items.find(row => row.id === item.id) : null;
        const modalities = item.modalities || [item.modality];
        const retainedVisual = !observed && retained?.visualItemIds.includes(item.id) && item.reviewer === 'automatic'
          && modalities.length > 0 && modalities.every(value => ['pixels', 'temporal'].includes(value));
        return { item, observed, retainedVisual, result: item.serverCheck?.result || observed?.result || 'not-evaluated' };
      });
      const missingItems = results.filter(({ item, result, retainedVisual }) => result === 'fail' || !retainedVisual && item.reviewer !== 'observer' && result !== 'pass');
      const valid = missingItems.length === 0;
      if (valid && found) reviewIds.push(found.id);
      reviewTargets.push({ target: copy(target), basisFingerprint: fingerprint, source: copy(resolved.source), sourceRevision: resolved.sourceRevision,
        range: copy(resolved.range), profileVersion: profile.id, profile: copy(profile), reviewId: found?.id || null, prepared: Boolean(valid),
        verified: results.every(({ result }) => result === 'pass'),
        ...(retained ? { retainedVisualReference: copy(retained) } : {}),
        serverAssessed: valid && !found, reviewRecordRequired: profile.items.some(item => item.reviewer !== 'observer' && !item.serverCheck),
        requiredItemIds: profile.items.map(item => item.id), missingItemIds: missingItems.map(({ item }) => item.id),
        unverifiedItemIds: results.filter(({ item, result }) => item.reviewer === 'observer' && result !== 'pass').map(({ item }) => item.id) });
      if (target.kind === 'render') { output = resolved; wholeReview = found; }
      for (const { item, observed, result, retainedVisual } of results) {
        if (retainedVisual) {
          automatic.push({ id: digest(target).slice(0, 12) + ':' + item.id + ':reference', label: 'Retained visual reference / 보존된 시각 근거',
            result: 'pass', checkKind: 'technical', judgmentId: retained.reviewId, target: copy(target),
            checkScope: 'exact-original-reference-validation-not-new-visual-observation', originalItemId: item.id,
            originalBasisFingerprint: retained.basisFingerprint, originalActorKey: retained.actorKey,
            currentViewingInherited: false, audioVerified: false, audiovisualVerified: false });
          continue;
        }
        const row = { id: digest(target).slice(0, 12) + ':' + item.id, label: label(item), result, target: copy(target),
          checkKind: item.checkKind || 'technical', ...(found ? { judgmentId: found.id } : {}) };
        const unknownObservation = item.reviewer === 'observer' && ['not-evaluated', 'uncertain', 'unknown'].includes(result);
        if (unknownObservation) unverified.push({ ...row, observed: observed?.observed || 'No supported current audio/AV judgment is recorded.',
          responsibility: 'director-with-supported-observation-tools',
          message: 'This observation is unverified. The saved file is available, but production or optional acceptance cannot verify it / 이 관찰은 미확인입니다. 저장 파일은 제공되지만 제작 또는 선택적 수용으로 검증되지는 않습니다.',
          nextAction: 'inspect-supported-observation-and-repair-path', nativeAudioVerified: false });
        else automatic.push(row);
        if (!unknownObservation && result !== 'pass') {
          const kind = result === 'fail' ? 'actual-defect' : !found || result === 'not-evaluated' && item.reviewer !== 'observer' ? 'ai-review' : 'technical-evidence';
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
    if (progressive) for (const check of directorFilmOutputChecks(value, op, actual)) {
      automatic.push(copy(check));
      if (check.result !== 'pass') problems.push(copy(check));
    }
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
      label: 'Planned sound / 계획된 소리', message: 'Finish the current planned sound roles and bound cue settings. Saving or optional acceptance does not finish this work.' });
    const disclosureDigest = digest({ policy: 'production-observation-coverage-v1', projectId: value.id, renderOperationId: op.id,
      sourceRevision: actual.sourceRevision, renderPlanFingerprint: op.snapshot.renderPlanFingerprint, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, unverified });
    const productionCoverage = { ...copy(stageCoverage), targets: undefined,
      completionBasis: progressive ? 'current-stage-judgments-and-measured-output-not-new-whole-viewing' : 'legacy-target-reviews',
      unsupportedObservationBlocksProduction: !progressive };
    delete productionCoverage.targets;
    return { output: actual, reviewIds, reviewTargets, wholeReview, repairState, stageCoverage: productionCoverage,
      assessmentMode: stageCoverage.mode,
      productionReady: problems.length === 0, ready: problems.length === 0 && (progressive || unverified.length === 0),
      verified: problems.length === 0 && unverified.length === 0,
      reviewSummary: { automatic: automatic.slice(0, 160), user: [], userCount: 0, problems: problems.slice(0, 160),
        unverified: unverified.slice(0, 160), unverifiedCount: unverified.length, unverifiedTruncated: unverified.length > 160,
        automaticCount: automatic.length, problemCount: problems.length,
        disclosureDigest, userTruncated: false,
        // Display metadata is separate from the hashed creative observations.
        // Reading or improving a label must not revoke an unchanged approval.
        resultDescription: resultDescription(value, op),
        productionCoverage,
        scope: progressive ? 'stage-observations-and-output-technical-checks-not-quality-guarantee' : 'current-production-observations-not-quality-guarantee',
        requestFulfillment: problems.length ? 'issues' : unverified.length ? 'unverified' : 'observed',
        qualityGuaranteed: false, playbackVerified: false } };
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
    const completion = assessed.assessmentMode === 'progressive-production' && readCurrentCompletion
      ? await readCurrentCompletion(id, actor) : null;
    const completed = assessed.ready && (assessed.assessmentMode === 'progressive-production'
      ? completion?.completed === true : assessed.verified);
    const versionNumber = db.prepare('SELECT count(*) AS count FROM director_external_deliveries WHERE project_id=?').get(id).count + 1;
    const delivery = { id: randomUUID(), requestId: input.requestId, projectId: id, renderOperationId: op.id, versionNumber,
      renderPlanFingerprint: op.snapshot.renderPlanFingerprint, assetId: output.assetId, source: output.source || { kind: 'asset', assetId: output.assetId }, sourceRevision: output.sourceRevision,
      measurement: copy(output.measurement), outputOptions: copy(op.compiled.outputOptions), timeMap: copy(op.compiled.timeMap), reviewIds: assessed.reviewIds,
      profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, kind: completed ? 'production-result' : 'working-preview',
      completed, userApproved: false,
      reviewSummary: assessed.reviewSummary, createdAt: new Date().toISOString(), actor: sanitizeMcpActor(actor) || null, perceptionVerifiedByServer: false };
    const resolved = delivery.completed
      ? actions.completeAutomatic(value, { requestId: input.requestId, renderOperationId: op.id, reviewIds: assessed.reviewIds, actor }) : null;
    value.authoring.film = { ...directorFilmEdit(value), currentDeliveryId: delivery.id,
      ...(resolved ? { nextActions: resolved.nextActions } : {}) };
    return { ...mutation(value, input, 'deliver', original, () => { save('deliveries', delivery); if (resolved) actions.persist(resolved.decisions); }, actor), delivery: projection(value, delivery) };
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
    if (!pending && (!assessed.ready || !assessed.verified)) throw fail('Required observations are unresolved or unverified. Optional acceptance cannot supply them; the saved result remains playable.', 'director_film_approval_blocked', {
      projectId: id, deliveryId: delivery.id, renderOperationId: op.id, sourceRevision: delivery.sourceRevision, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
      approvalBlockerCount: assessed.reviewSummary.problemCount + assessed.reviewSummary.unverifiedCount,
      approvalBlockers: [...assessed.reviewSummary.problems.map(({ id, kind, reasonCode, nextAction }) => ({ id, kind, reasonCode, nextAction })),
        ...assessed.reviewSummary.unverified.map(({ id, nextAction }) => ({ id, kind: 'unverified-observation', reasonCode: 'required-observation-unverified', nextAction }))] });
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
      acceptedCreativeUncertainties: pending ? [] : copy(assessed.reviewSummary.unverified || []),
      creativeDecisionSource: pending ? null : clientSubmission ? 'client-confirmation-policy' : 'local-web-request',
      creativeUncertaintiesAreAiPass: false, createdAt: new Date().toISOString() };
    const resolved = pending ? null : actions.completeAutomatic(value, { requestId: input.requestId, renderOperationId: op.id, reviewIds: assessed.reviewIds, actor });
    if (resolved) value.authoring.film = { ...edit, nextActions: resolved.nextActions };
    const response = mutation(value, input, kind, original, () => { save('approvals', record); if (resolved) actions.persist(resolved.decisions); }, actor, null, assertProtectedApproval);
    // A simultaneous identical request may commit while asynchronous source
    // checks run. Return its actual immutable record, never the unused draft ID.
    if (response.reused) return recoverApproval(response);
    return { ...response, approval: record, approvalAccepted: !pending,
      completed: response.film.completed === true && assessed.ready === true && assessed.verified === true,
      reviewUrl: reviewUrl(id, delivery.id), message: pending ? 'This exact review request remains pending. After presenting it and receiving an explicit completion request, use the separate protected approval submission or the optional web review screen / 이 확인본은 검토 대기 중이에요. 결과를 보여주고 명시적인 완료 요청을 받은 뒤 별도 보호 승인 도구나 선택적인 웹 검토 화면을 사용하세요.'
        : clientSubmission ? 'Artwork acceptance for this exact whole result was conveyed through the existing execution confirmation policy. The server did not independently verify the chat text, a human gesture or playback/listening.'
          : 'This exact whole result was accepted through a direct web request; playback/listening was not attested.' };
  }
  return { inspect, present, approve, approvalFor, acceptedCount, projection, exactRender, resultDescription };
}
