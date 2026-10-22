import { randomUUID } from 'node:crypto';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { DIRECTOR_FILM_REVIEW_PROFILE, directorFilmEdit, directorFilmRenderFingerprint, directorFilmReviewProfile, directorFilmReviewCurrent } from './director-mcp-film-policy.mjs';
import { validateDirectorFilmAudio } from './director-mcp-film-audio.mjs';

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
    const reviews = retained(value.id), reviewIds = [], automatic = [], user = [], problems = []; let output, wholeReview;
    for (const target of targets(value, op)) {
      const resolved = await resolveTarget(value, target), fingerprint = basis(value, resolved), profile = directorFilmReviewProfile({ project: value, ...resolved });
      const found = reviews.find(item => item.basisFingerprint === fingerprint && digest(item.target) === digest(target));
      const valid = directorFilmReviewCurrent(found, fingerprint) && found.items.length === profile.items.length
        && profile.items.every(item => found.items.some(row => row.id === item.id));
      if (valid) reviewIds.push(found.id);
      if (target.kind === 'render') { output = resolved; wholeReview = found; }
      for (const item of profile.items) {
        const observed = found?.items.find(row => row.id === item.id), result = item.serverCheck?.result === 'fail' ? 'fail'
          : found?.profileVersion === profile.id ? observed?.result || 'not-evaluated' : 'not-evaluated';
        const row = { id: digest(target).slice(0, 12) + ':' + item.id, label: label(item), result, target: copy(target) };
        if (item.reviewer === 'user') user.push(row);
        else automatic.push(row);
        if (['fail', 'uncertain'].includes(result) || item.reviewer !== 'user' && result !== 'pass')
          problems.push({ ...row, message: item.serverCheck?.result === 'fail' ? item.serverCheck.reason || 'A server check failed / 서버 확인에서 문제를 찾았어요.'
            : observed?.observed || 'This automatic check has not passed yet / 자동 확인이 아직 끝나지 않았어요.' });
      }
    }
    const repairState = repairs.status(value, wholeReview);
    for (const judgmentId of repairState.unresolvedObservationIds) problems.push({ id: judgmentId, label: 'Unresolved observed issue / 해결되지 않은 문제', result: 'fail', message: 'Preserved failure or uncertainty needs repair and reassessment / 기록된 문제를 수정하고 다시 확인해야 해요.' });
    try { await actions.assertResolved(value); }
    catch (error) { problems.push({ id: error.code || 'feedback', label: 'Revision request / 수정 요청', result: 'not-evaluated', message: 'A retained revision request still needs a current resolution / 이전 수정 요청을 처리하고 다시 확인해야 해요.' }); }
    const latest = project(value.id);
    if (latest.revision !== value.revision) throw fail('The work changed during inspection. Read the new result before approving.', 'director_revision_conflict');
    // A second media read protects the gap after per-target inspection.
    const actual = await media.readRendered(op);
    if (actual.assetId !== op.result.assetId || actual.sourceRevision !== op.result.sourceRevision || actual.sourceRevision !== output.sourceRevision
      || digest(actual.source || { kind: 'asset', assetId: actual.assetId }) !== digest(output.source))
      throw fail('The exact saved result changed during inspection.', 'director_film_source_changed');
    if (directorFilmEdit(value).audioMix) await validateDirectorFilmAudio({ project: value, audioMix: directorFilmEdit(value).audioMix,
      duration: actual.measurement.duration, probeAudio: media.probeAudio?.bind(media) });
    return { output: actual, reviewIds, wholeReview, repairState, ready: problems.length === 0,
      reviewSummary: { automatic: automatic.slice(0, 160), user: user.slice(0, 160), problems: problems.slice(0, 160),
        automaticCount: automatic.length, userCount: user.length, problemCount: problems.length,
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
  async function approve(id, body, actor, { requestOnly = false } = {}) {
    const kind = requestOnly || actor ? 'approval-request' : 'approval';
    const { input, original, reused } = parsed(approvalSchema, id, body, kind); if (reused) return reused;
    const value = current(id, input.expectedRevision), edit = directorFilmEdit(value), delivery = read('deliveries', input.deliveryId, id);
    if (edit.currentDeliveryId !== delivery.id || input.renderOperationId !== delivery.renderOperationId || input.sourceRevision !== delivery.sourceRevision
      || delivery.profileVersion !== DIRECTOR_FILM_REVIEW_PROFILE) throw fail('This approval targets an older result. Open the exact current review copy.', 'director_film_approval_stale');
    const op = exactRender(value, input.renderOperationId), assessed = await inspect(value, op);
    if (assessed.output.assetId !== delivery.assetId || assessed.output.sourceRevision !== delivery.sourceRevision
      || digest(assessed.output.source || { kind: 'asset', assetId: assessed.output.assetId }) !== digest(delivery.source)) throw fail('The saved result changed after presentation.', 'director_film_approval_stale');
    const pending = requestOnly || Boolean(actor);
    if (!pending && !assessed.ready) throw fail('Resolve automatic checks and recorded issues before final approval. The review copy remains playable.', 'director_film_approval_blocked', { reviewSummary: assessed.reviewSummary });
    const record = { id: randomUUID(), requestId: input.requestId, projectId: id, deliveryId: delivery.id, renderOperationId: op.id,
      sourceRevision: delivery.sourceRevision, renderPlanFingerprint: delivery.renderPlanFingerprint, profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
      status: pending ? 'pending-user-review' : 'accepted', source: pending ? 'client-approval-request' : 'local-web-request',
      actor: sanitizeMcpActor(actor) || null, wholeResult: true, includesVideoAndSound: true, playbackVerified: false,
      humanAttestationVerifiedByServer: false, nativeAudioVerified: false, reviewIds: assessed.reviewIds,
      reviewSummary: assessed.reviewSummary, createdAt: new Date().toISOString() };
    const resolved = pending ? null : actions.completeAutomatic(value, { requestId: input.requestId, renderOperationId: op.id, reviewIds: assessed.reviewIds, actor });
    if (resolved) value.authoring.film = { ...edit, nextActions: resolved.nextActions };
    const response = mutation(value, input, kind, original, () => { save('approvals', record); if (resolved) actions.persist(resolved.decisions); }, actor);
    return { ...response, approval: record, approvalAccepted: !pending, completed: !pending,
      reviewUrl: reviewUrl(id, delivery.id), message: pending ? 'Execution permission is not artwork approval. Open this exact result and choose Complete as is / 도구 실행 허용과 작품 승인은 달라요. 이 결과를 열어 이대로 완료를 선택해 주세요.' : 'This exact whole result was accepted; playback/listening was not attested.' };
  }
  return { inspect, present, approve, approvalFor, acceptedCount, projection, exactRender };
}
