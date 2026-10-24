import * as z from 'zod/v4';
import { createHash, randomUUID } from 'node:crypto';
import { isExternalDirector, parseDirectorMcp, verifyDirectorMcpReferenceSources } from './director-mcp-authoring.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { createDirectorMcpFilmReferences } from './director-mcp-film-references.mjs';
import { createDirectorMcpFilmActions, directorFilmAutomaticAction } from './director-mcp-film-actions.mjs';
import { directorFilmEditImpact } from './director-mcp-film-impact.mjs';
import { normalizeDirectorEvidenceRange } from './director-mcp-evidence.mjs';
import { directorRequestTrace } from './director-mcp-requirements.mjs';
import { directorMcpAppliedGuidanceSchema, directorMcpRepairDecisionSchema, assertDirectorMcpAppliedGuidance } from './director-mcp-guidance.mjs';
import { createDirectorFilmRepairPolicy, directorMcpFilmRepairsSchema } from './director-mcp-film-repair.mjs';
import { directorMcpFilmAudioMixSchema, validateDirectorFilmAudio, directorMcpFilmAudioObservationSchema } from './director-mcp-film-audio.mjs';
import { createDirectorMcpAudioMeasurementReceipts } from './director-mcp-audio-measurement-receipts.mjs';
import { directorTimingRun, directorTimingStart, directorTimingLinks } from './director-timing.mjs';
import { createDirectorFilmAcceptance } from './director-mcp-film-acceptance.mjs';
import { createDirectorFilmFeedbackWithdrawal } from './director-mcp-film-withdrawal.mjs';
import { directorFilmRenderPreparation, assertDirectorFilmRenderPreparation } from './director-mcp-film-preparation.mjs';
import { directorFilmWorkflowContext, directorFilmWorkflowContinuation } from './director-mcp-film-workflow.mjs';
import { createDirectorMcpEvidenceIssuance } from './director-mcp-evidence-issuance.mjs';
import { createDirectorReferenceEvidence } from './director-mcp-reference-evidence.mjs';
import { readDirectorEvidenceBatch } from './director-evidence-batch.mjs';
import { directorMcpIdentityComparisonsSchema, directorIdentityComparisonContext, validateDirectorIdentityComparisons } from './director-mcp-identity-comparison.mjs';
import { directorMcpPublicError } from './director-mcp-errors.mjs';
import { directorFilmVisualReuseCandidate, verifyDirectorFilmVisualReuse } from './director-mcp-film-visual-reuse.mjs';
import { directorFilmAudioWorkflow } from './director-mcp-film-audio-workflow.mjs';
import { parseDirectorFilmNarration, prepareDirectorFilmNarration, narrationInputError } from './director-mcp-film-narration.mjs';
import { assertDirectorProductionGeneration, directorProductionWorkflow, directorProductionComplete, directorProductionGenerationContext, directorProductionShotBasis } from './director-mcp-production.mjs';
import { directorStoryFingerprint } from './director-story.mjs';
import { assertDirectorSoundMix } from './director-mcp-sound-plan.mjs';
export { directorMcpFilmFeedbackWithdrawalSchema } from './director-mcp-film-withdrawal.mjs';
import { DIRECTOR_FILM_REVIEW_PROFILE, directorFilmEdit, directorFilmCriteria, directorFilmRenderFingerprint, directorFilmActorKey,
  directorFilmRangeCovers, directorFilmReviewProfile, directorFilmBasis, directorFilmEvidenceSupports,
  directorFilmReviewPrepared, directorFilmLocate } from './director-mcp-film-policy.mjs';

const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const text = maximum => z.string().max(maximum).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const time = z.number().finite().min(0).max(14400);
const range = z.strictObject({ start: time, end: time }).refine(value => value.end > value.start);
const mutation = { requestId: uuid, expectedRevision: integer.min(1) };
export const directorMcpFilmTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('candidate'), operationId: uuid }),
  z.strictObject({ kind: z.literal('placement'), placementId: identity }),
  z.strictObject({ kind: z.literal('render'), operationId: uuid }),
  z.strictObject({ kind: z.literal('boundary'), renderOperationId: uuid, leftPlacementId: identity, rightPlacementId: identity }),
]);
export const directorMcpFilmEvidenceSchema = z.strictObject({ ...mutation,
  target: z.union([directorMcpFilmTargetSchema, z.strictObject({ kind: z.literal('reference'), referenceId: identity })]),
  kind: z.enum(['frames', 'temporal', 'audio', 'image']), range: range.optional() })
  .refine(value => value.target.kind === 'reference' ? value.kind === 'image' && value.range === undefined : value.kind !== 'image',
    'Reference targets use image evidence without a time range; video targets retain their actual temporal/audio range.');
export const directorMcpFilmFeedbackResolutionsSchema = z.array(z.strictObject({ feedbackId: uuid, reason: text(4000).min(1) }))
  .min(1).max(64).refine(items => new Set(items.map(item => item.feedbackId)).size === items.length);
export const directorMcpFilmRevisionFeedbackSchema = z.union([
  z.strictObject({ existingFeedbackId: uuid }),
  z.strictObject({ deliveryId: uuid, renderOperationId: uuid, sourceRevision: hash, text: text(12000).min(1), time: time.optional() }),
]);
export const directorMcpFilmReviewSchema = z.strictObject({ ...mutation, target: directorMcpFilmTargetSchema,
  appliedGuidance: directorMcpAppliedGuidanceSchema.optional(), repairDecisions: z.array(directorMcpRepairDecisionSchema).min(1).max(64).optional(),
  repairs: directorMcpFilmRepairsSchema.optional(),
  feedbackResolutions: directorMcpFilmFeedbackResolutionsSchema.optional(),
  audioObservations: z.array(directorMcpFilmAudioObservationSchema).max(32).optional(),
  identityComparisons: directorMcpIdentityComparisonsSchema.optional(),
  visualReuse: z.strictObject({ reviewId: uuid }).optional().describe('Optional prior whole visual evidence only. Use the exact same-client workflow candidate; server must prove unchanged criteria, source/edit/output and complete video stream/timing identity. Submit every CURRENT judgment explicitly; this is neither new viewing, an audio/AV pass nor approval inheritance. On rejection use fresh current evidence.'),
  basisFingerprint: hash, profileVersion: z.enum(['external-film-review-v1', 'external-film-review-v2', 'external-film-review-v3', 'external-film-review-v4', DIRECTOR_FILM_REVIEW_PROFILE])
    .describe('Use the current server-provided profile. The retained v1 value is accepted only for exact replay of an already committed request; new v1 judgments are rejected.'), evidenceIds: z.array(uuid).max(64),
  consumption: z.strictObject({ method: z.enum(['native-images', 'ordered-frames', 'native-audio', 'mixed']), modelSelfReported: text(180).optional(),
    parts: z.array(z.strictObject({ evidenceId: uuid, partIndices: z.array(integer).min(1).max(10000) })).max(64) }),
  items: z.array(z.strictObject({ id: text(240).min(1), result: z.enum(['pass', 'fail', 'uncertain', 'not-evaluated']),
    observed: text(4000).min(1), nextAction: text(2000).optional(), reason: text(2000).optional(), measurementConcern: text(2000).optional() })).min(1).max(80),
});
export const directorMcpFilmEditSchema = z.strictObject({ ...mutation, repairs: directorMcpFilmRepairsSchema.optional(),
  revisionFeedback: directorMcpFilmRevisionFeedbackSchema.optional(), reason: text(4000).min(1), audioMix: directorMcpFilmAudioMixSchema.optional(), placements: z.array(z.strictObject({
  id: identity, shotId: identity, operationId: uuid, sourceRevision: hash, sourceIn: time, sourceOut: time,
})).min(1).max(96) }).refine(value => new Set(value.placements.map(item => item.id)).size === value.placements.length
  && value.placements.every(item => item.sourceOut > item.sourceIn));
export const directorMcpFilmRenderSchema = z.strictObject({ ...mutation, repairs: directorMcpFilmRepairsSchema.optional(), options: z.strictObject({ format: z.enum(['mp4', 'webm', 'avi']),
  width: integer.min(1).max(16384).optional(), height: integer.min(1).max(16384).optional(), fps: z.number().finite().min(1).max(120).optional() }) });
export const directorMcpFilmDeliverSchema = z.strictObject({ ...mutation, renderOperationId: uuid });
export const directorMcpFilmApprovalSchema = z.strictObject({ ...mutation, deliveryId: uuid, renderOperationId: uuid, sourceRevision: hash,
  disclosureDigest: hash.optional().describe('Copy the current reviewSummary.disclosureDigest after explaining its server-scoped creative uncertainties. Required when any such items remain; never a human-attestation flag.') });
export const directorMcpFilmFeedbackSchema = z.strictObject({ ...mutation, deliveryId: uuid, text: text(12000).min(1), time: time.optional() });
export const directorMcpFilmCancelSchema = z.strictObject(mutation);
export const directorMcpFilmSaveSchema = directorMcpFilmCancelSchema;
export const directorMcpFilmAdoptSchema = z.strictObject({ ...mutation, assetId: identity, sourceRevision: hash, shotId: identity, candidateId: identity, purpose: text(1600).min(1) });
export const directorMcpFilmReferenceSchema = z.strictObject({ ...mutation, placementId: identity, referenceId: identity, edge: z.enum(['start', 'end']), targetShotId: identity, purpose: text(1600).min(1) });
export const directorMcpFilmNextActionsSchema = z.strictObject({ ...mutation, items: z.array(z.strictObject({ id: identity,
  state: z.enum(['planned', 'blocked', 'awaiting-ai', 'done']), reason: text(4000).refine(value => value.trim().length > 0),
  reviewIds: z.array(uuid).max(64).optional(), renderOperationId: uuid.optional(),
})).min(1).max(256), repairDecisions: z.array(directorMcpRepairDecisionSchema).min(1).max(64).optional() }).refine(value => new Set(value.items.map(item => item.id)).size === value.items.length
  && value.items.every(item => new Set(item.reviewIds || []).size === (item.reviewIds || []).length));
const copy = value => structuredClone(value), stamp = () => new Date().toISOString();
const fail = (statusCode, message, code = 'director_film_invalid', extra = {}) => Object.assign(Error(message), { statusCode, code, ...extra });
const candidateReferenceFailure = (statusCode, field) => fail(statusCode,
  'Use a candidate registered for this exact Film work.', statusCode === 404
    ? 'director_film_candidate_reference_missing' : 'director_film_candidate_owner_mismatch',
  { candidateIssue: { field, reason: statusCode === 404 ? 'missing-current-work-candidate' : 'candidate-work-mismatch',
    nextAction: 'read-current-work-candidates-and-adopt' } });
const active = new Set(['queued', 'running', 'canceling', 'unknown']);
const size = (value, maximum = 450000) => { if (Buffer.byteLength(JSON.stringify(value)) > maximum) throw fail(413, 'Read a smaller exact Film page or media part.', 'director_film_response_too_large'); return value; };

/** Film metadata shares the existing Director DB; media remains with its owner. */
export function createDirectorMcpFilm({ db, persist, stored, assertOpen, execution, media, evidence, readSourceImage, readGuidanceRecipe = async () => undefined, onActivity = () => {}, pollMs = 1500 }) {
  const available = Boolean(execution && ['probeSource', 'compileRender', 'startRender', 'inspectRender', 'cancelRender', 'saveRender', 'readRendered'].every(name => typeof media?.[name] === 'function')
    && ['prepare', 'read', 'capabilities'].every(name => typeof evidence?.[name] === 'function'));
  db.exec(`CREATE TABLE IF NOT EXISTS director_external_evidence(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_evidence_issued(evidence_id TEXT NOT NULL,actor_key TEXT NOT NULL,part_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(evidence_id,actor_key,part_index));
    CREATE TABLE IF NOT EXISTS director_external_reviews(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_film_operations(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,status TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_deliveries(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_film_candidates(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,candidate_id TEXT NOT NULL,payload TEXT NOT NULL,UNIQUE(project_id,candidate_id));
    CREATE TABLE IF NOT EXISTS director_external_feedback(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_film_approvals(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_action_decisions(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_film_impacts(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_film_impact_items(impact_id TEXT NOT NULL,project_id TEXT NOT NULL,item_index INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(impact_id,item_index));`);
  const tables = { evidence: 'director_external_evidence', reviews: 'director_external_reviews', operations: 'director_external_film_operations', deliveries: 'director_external_deliveries', feedback: 'director_external_feedback', approvals: 'director_external_film_approvals', candidates: 'director_external_film_candidates', impacts: 'director_external_film_impacts', decisions: 'director_external_action_decisions' };
  const audioMeasurements = createDirectorMcpAudioMeasurementReceipts({ db });
  const evidenceIssuance = createDirectorMcpEvidenceIssuance({ db });
  const referenceEvidence = createDirectorReferenceEvidence({ db, readSourceImage, current, project, mutation, read, save, issuance: evidenceIssuance });
  const journal = db.prepare('SELECT * FROM director_authoring_requests WHERE request_id=?');
  const insertJournal = db.prepare('INSERT INTO director_authoring_requests(request_id,project_id,kind,intent_digest,applied_revision,created_at,input_json,operation_id) VALUES(?,?,?,?,?,?,?,?)');
  let closing = false; const pending = new Set(), workers = new Map(), timers = new Map();
  const track = task => { pending.add(task); task.then(() => pending.delete(task), () => pending.delete(task)); return task; };
  const open = () => { assertOpen(); if (closing) throw fail(503, 'Film is stopping.'); };
  const supported = () => { open(); if (!available) throw fail(503, 'The exact Film media and evidence adapters are unavailable.', 'director_film_unavailable'); };
  function project(id, options) { open(); const value = stored(id, options); if (!isExternalDirector(value) || value.authoring.genre !== 'film') throw fail(409, 'Use a saved external Film work.'); directorTimingLinks({ projectId: value.id }); return value; }
  function current(id, revision) { const value = project(id); if (value.revision !== revision) throw fail(409, 'Read the current Film revision.', 'director_revision_conflict', { currentRevision: value.revision }); return value; }
  function audioMeasurementResponse(value, response) {
    if (response.source.kind !== 'asset') return response;
    const cues = (directorFilmEdit(value).audioMix?.cues || []).filter(cue => digest(cue.source) === digest(response.source)
      && cue.sourceRevision === response.sourceRevision && directorFilmRangeCovers({ start: cue.sourceIn, end: cue.sourceOut }, response.range));
    return { ...response, reviewObservation: { ...response.reviewObservation, cueIds: cues.map(cue => cue.cueId) },
      reviewObservationBinding: { status: cues.length ? 'current-cue-association' : 'no-current-cue-association', cueCount: cues.length,
        scope: 'Existing authored source/range linkage only, not measured mix coverage, creative quality or listening.',
        instruction: cues.length ? 'Copy the current server observation unchanged; review_save rechecks these exact current cues.'
          : 'This remains a standalone technical source measurement. A current Film review requires an explicitly authored matching cue; do not invent cue IDs or relabel its role.' } };
  }
  async function audioMeasurementGet(id, receiptId) {
    supported(); const value = project(id);
    const selection = audioMeasurements.selection({ projectId: id, environmentId: value.environmentId, receiptId });
    if (typeof media.probeAudio !== 'function') throw fail(503, 'Registered audio inspection is unavailable.', 'director_film_audio_unavailable');
    const measured = await media.probeAudio(value.environmentId, { source: selection.source, sourceRevision: selection.sourceRevision });
    current(id, value.revision);
    const sourceRevision = measured.sourceRevision || measured.revision;
    if (sourceRevision !== selection.sourceRevision || !Number.isFinite(measured.duration) || selection.range.end > measured.duration)
      throw fail(409, 'Read the current source before recovering this issued measurement.', 'director_film_audio_observation_stale');
    const response = audioMeasurements.read({ projectId: id, environmentId: value.environmentId, receiptId, ...selection, sourceRevision });
    if (measured.sampleRate !== response.coverage.sampleRate)
      throw fail(409, 'The current audio sample clock does not match the issued measurement.', 'director_film_audio_observation_stale');
    return size(audioMeasurementResponse(value, response));
  }
  function read(kind, id, projectId, candidateField = 'candidateOperationId') { if (!uuid.safeParse(id).success) throw fail(400, 'Use the exact Film record ID.'); const row = db.prepare(`SELECT project_id,payload FROM ${tables[kind]} WHERE id=?`).get(id);
    if (!row) throw kind === 'candidates' ? candidateReferenceFailure(404, candidateField) : fail(404, 'This retained Film record was not found.');
    if (projectId && row.project_id !== projectId) throw kind === 'candidates' ? candidateReferenceFailure(403, candidateField) : fail(403, 'This Film record belongs to another work.'); return JSON.parse(row.payload); }
  function save(kind, value) { size(value, 8 * 1024 * 1024); if (kind === 'operations') db.prepare(`INSERT INTO ${tables[kind]}(id,project_id,status,payload) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload`).run(value.id, value.projectId, value.status, JSON.stringify(value));
    else if (kind === 'candidates') db.prepare(`INSERT INTO ${tables[kind]}(id,project_id,candidate_id,payload) VALUES(?,?,?,?)`).run(value.id, value.projectId, value.candidateId, JSON.stringify(value));
    else db.prepare(`INSERT INTO ${tables[kind]}(id,project_id,payload) VALUES(?,?,?)`).run(value.id, value.projectId, JSON.stringify(value)); }
  function transaction(callback) { db.exec('BEGIN IMMEDIATE'); try { const result = callback(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; } }
  function operationReference(value) { if (value.origin === 'registered-asset-adoption') return { id: value.id, projectId: value.projectId, status: value.status, origin: value.origin, shotId: value.shotId, candidateId: value.candidateId, candidateReadId: value.id, completed: false };
    return { id: value.id, projectId: value.projectId, status: value.status, statusVersion: value.statusVersion, phase: value.phase, receipt: copy(value.receipt),
    stale: directorFilmRenderFingerprint(project(value.projectId, { includeDeleted: true })) !== value.snapshot.renderPlanFingerprint, completed: false }; }
  function replay(requestId, intent) { const row = journal.get(requestId); if (!row) return null; if (row.intent_digest !== intent) throw fail(409, 'This request ID belongs to another Director change.', 'director_external_request_conflict');
    return { project: { id: row.project_id, revision: project(row.project_id, { includeDeleted: true }).revision }, receipt: { requestId, kind: row.kind, appliedRevision: row.applied_revision, operationId: row.operation_id }, reused: true,
      ...(row.operation_id ? { operation: operationReference(read(row.kind === 'film-adopt' ? 'candidates' : 'operations', row.operation_id, row.project_id)) } : {}),
      records: Object.entries(tables).flatMap(([kind, table]) => db.prepare(`SELECT id FROM ${table} WHERE project_id=? AND json_extract(payload,'$.requestId')=?`).all(row.project_id, requestId).map(value => ({ kind, id: value.id }))), film: state(row.project_id) }; }
  function mutation(projectValue, input, kind, original, apply, actor, operationId = null, check = () => {}) {
    const intent = digest({ kind: 'film-' + kind, projectId: projectValue.id, input: JSON.parse(original) });
    const prior = replay(input.requestId, intent); if (prior) return prior;
    const row = { requestId: input.requestId, projectId: projectValue.id, kind: 'film-' + kind, appliedRevision: input.expectedRevision + 1, createdAt: stamp(), operationId };
    try { directorTimingRun('save', { projectId: projectValue.id, requestId: input.requestId, ...(operationId ? { operationId } : {}) }, () => persist(projectValue, { beforeWrite: () => { if (journal.get(input.requestId)) throw fail(409, 'The original request already committed.', 'director_film_replayed'); current(projectValue.id, input.expectedRevision); check(); },
      afterWrite: () => { insertJournal.run(row.requestId, row.projectId, row.kind, intent, row.appliedRevision, row.createdAt, original, operationId); apply(); } }));
    } catch (error) { if (error.code === 'director_film_replayed') return replay(input.requestId, intent); throw error; }
    return { project: { id: projectValue.id, revision: projectValue.revision }, receipt: row, reused: false, film: state(projectValue.id), actor: sanitizeMcpActor(actor) || null };
  }
  function parsed(schema, id, body, kind) { const end = directorTimingStart('validation', { projectId: id });
    try { const input = parseDirectorMcp(schema, body), original = JSON.stringify(body), intent = digest({ kind: 'film-' + kind, projectId: id, input: JSON.parse(original) });
      directorTimingLinks({ projectId: id, requestId: input.requestId }); const result = { input, original, reused: replay(input.requestId, intent) }; end(true); return result;
    } catch (error) { end(false); throw error; } }
  function generation(id, operationId, field = 'operationId') { let op; try { op = execution.operationGet(operationId).operation; } catch (error) { if (error.statusCode !== 404) throw error; op = read('candidates', operationId, id, field); }
    if (op.projectId !== id) throw candidateReferenceFailure(403, field); if (op.status !== 'succeeded' || !op.source && (!op.result?.promptId || !Number.isSafeInteger(op.result.fileIndex))) throw fail(409, 'Choose an exact succeeded candidate with a recorded video file.'); return op; }
  function candidateSource(op) { return op.origin === 'registered-asset-adoption' ? copy(op.source) : { kind: 'job', environmentId: op.snapshot.environmentId, promptId: op.result.promptId, fileIndex: op.result.fileIndex }; }
  function endPartIssued(record, actor) {
    const last = record.manifest.parts.at(-1);
    if (!last) return false;
    const state = evidenceIssuance.inspect({ record, actor, offset: last.index, limit: 1,
      expected: { projectId: record.projectId, target: record.target, basisFingerprint: record.basisFingerprint,
        source: record.source, sourceRevision: record.sourceRevision, kind: 'temporal', range: record.manifest.requestedRange ?? record.manifest.range } });
    return state.current === true && state.parts[0]?.status === 'issued-not-perception';
  }
  async function validateIdentityPredecessor(pin) {
    const value = project(pin.projectId), selected = value.authoring.production?.selections?.find(item => item.shotId === pin.shotId && item.action === 'keep');
    if (!selected || selected.operationId !== pin.operationId || selected.sourceRevision !== pin.sourceRevision
      || digest(selected.source) !== digest(pin.source) || digest(selected.range) !== digest(pin.range)
      || selected.assessment?.reviewId !== pin.reviewId || digest(selected.assessment.temporalEvidenceIds) !== digest(pin.evidenceIds)) return { valid: false };
    // Revalidate the historical assessment using its original actor. The
    // current actor must separately receive the applicable preceding end page;
    // neither issuance nor this consistency check asserts actual perception.
    await resolveProductionAssessment(value, selected, pin.reviewId, selected.actor, selected.authority);
    for (const evidenceId of pin.evidenceIds) {
      const record = read('evidence', evidenceId, value.id);
      if (!endPartIssued(record, pin.actor)) return { valid: false };
    }
    return { valid: true, shotId: pin.shotId, operationId: pin.operationId, source: copy(pin.source), sourceRevision: pin.sourceRevision,
      range: copy(pin.range), reviewId: pin.reviewId, evidenceIds: copy(pin.evidenceIds) };
  }
  function comparisonContext(value, resolved, actor) {
    const context = directorIdentityComparisonContext(value, resolved, { actor });
    if (!context) return null;
    return { ...context, previousReads: context.subjects.filter(item => item.previous).map(item => ({ subjectId: item.subjectId,
      parts: item.previous.evidenceIds.map(evidenceId => {
        const record = read('evidence', evidenceId, value.id), last = record.manifest.parts.at(-1);
        return { projectId: value.id, evidenceId, partIndex: last.index,
          alreadyIssuedToActor: endPartIssued(record, actor) };
      }) })), referenceReads: context.subjects.flatMap(item => item.references).map(item => ({ referenceId: item.referenceId,
        ...(item.evidenceId ? { projectId: value.id, evidenceId: item.evidenceId, partIndex: 0 } : {
          prepare: { projectId: value.id, target: { kind: 'reference', referenceId: item.referenceId }, kind: 'image', requiresCurrentRevisionAndNewRequestId: true } }) })) };
  }
  async function resolveProductionAssessment(value, shown, reviewId, actor, authority = 'ai-director') {
    const invalid = () => fail(409, 'Use the same connection exact current scene review with complete issued temporal evidence. Preserve any failed or uncertain judgment.', 'director_production_assessment_required');
    if (!uuid.safeParse(reviewId).success) throw invalid();
    const review = read('reviews', reviewId, value.id);
    if (!['candidate', 'placement'].includes(review.target?.kind)) throw invalid();
    const resolved = await resolveTarget(value, review.target), expectedBasis = basis(value, resolved);
    const operationId = resolved.placement?.operationId || review.target.operationId;
    const latest = db.prepare('SELECT id FROM director_external_reviews WHERE project_id=? AND json_extract(payload,\'$.basisFingerprint\')=? ORDER BY rowid DESC LIMIT 1').get(value.id, expectedBasis);
    if (operationId !== shown.operationId || resolved.shot?.id !== shown.shotId || latest?.id !== review.id
      || review.sourceRevision !== shown.sourceRevision || digest(review.source) !== digest(shown.source) || digest(review.range) !== digest(shown.range)
      || directorFilmActorKey(review.actor) !== directorFilmActorKey(sanitizeMcpActor(actor))
      || !directorFilmReviewPrepared(review, expectedBasis)
      || authority === 'ai-director' && review.profile.items.some(item => {
        const result = review.items.find(row => row.id === item.id)?.result;
        return item.reviewer === 'observer' ? result === 'fail' : result !== 'pass';
      })) throw invalid();
    const temporalEvidenceIds = review.evidenceIds.filter(id => {
      const record = read('evidence', id, value.id), declaration = review.consumption.parts.find(item => item.evidenceId === id);
      return record.basisFingerprint === expectedBasis && record.sourceRevision === shown.sourceRevision
        && digest(record.source) === digest(shown.source) && directorFilmEvidenceSupports(record, 'temporal', shown.range)
        && record.manifest.parts.every(part => declaration?.partIndices.includes(part.index)
          && db.prepare('SELECT 1 FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=? AND part_index=?').get(id, directorFilmActorKey(actor), part.index));
    });
    if (!temporalEvidenceIds.length) throw invalid();
    return { valid: true, projectId: value.id, shotId: shown.shotId, operationId: shown.operationId, source: copy(shown.source),
      sourceRevision: shown.sourceRevision, range: copy(shown.range), reviewId, basisFingerprint: expectedBasis,
      profileVersion: review.profileVersion, temporalEvidenceIds };
  }
  async function resolveProductionPresentation(value, input, actor, { choiceAction, reviewId, authority } = {}) {
    const op = generation(value.id, input.operationId);
    if (op.shotId !== input.shotId || !value.plan?.shots?.some(shot => shot.id === input.shotId))
      throw fail(409, 'Present a candidate owned by this exact planned scene.', 'director_production_presentation_invalid');
    const directionChanged = op.snapshot.productionContractVersion === 2
      ? op.snapshot.productionShotBasis !== directorProductionShotBasis(value, input.shotId)
      : op.snapshot.shotFingerprint && (op.snapshot.shotFingerprint !== digest(value.plan.shots.find(shot => shot.id === input.shotId))
        || op.snapshot.storyFingerprint !== directorStoryFingerprint(value.story));
    if (directionChanged || op.snapshot.productionBasis && digest(op.snapshot.productionBasis) !== digest(directorProductionGenerationContext(value, input.shotId)))
      throw fail(409, 'This completed candidate belongs to an earlier scene direction. Preserve it without adopting it into the changed plan.', 'director_production_presentation_stale');
    const source = candidateSource(op), measured = await probeSource(value.environmentId, { source, sourceRevision: input.sourceRevision });
    const sourceRevision = measured.sourceRevision || measured.revision;
    if (sourceRevision !== input.sourceRevision || !directorFilmRangeCovers({ start: 0, end: measured.duration }, input.range))
      throw fail(409, 'The shown source revision or range changed. Present its current result.', 'director_production_presentation_stale');
    const resolved = { projectId: value.id, shotId: input.shotId, operationId: op.id, status: op.status,
      source, sourceRevision, range: copy(input.range), measurement: copy(measured) };
    if (choiceAction === 'keep') {
      await repairs.validate(value, {}, { kind: 'selection', operationId: op.id, source, sourceRevision, range: input.range });
      resolved.assessment = await resolveProductionAssessment(value, resolved, reviewId, actor, authority);
    }
    if (input.cumulativeRenderId) {
      const rendered = read('operations', input.cumulativeRenderId, value.id);
      if (rendered.status !== 'succeeded' || rendered.result?.saveStatus !== 'saved'
        || directorFilmEdit(value).currentRenderOperationId !== rendered.id
        || rendered.snapshot.renderPlanFingerprint !== directorFilmRenderFingerprint(value))
        throw fail(409, 'Use the current saved cumulative prefix render.', 'director_production_cumulative_preview_required');
      const actual = await media.readRendered(rendered);
      if (actual.sourceRevision !== input.cumulativeSourceRevision || actual.assetId !== rendered.result.assetId)
        throw fail(409, 'The cumulative preview source changed.', 'director_production_presentation_stale');
      resolved.cumulativeRender = { id: rendered.id, status: rendered.status, source: copy(actual.source || { kind: 'asset', assetId: actual.assetId }),
        sourceRevision: actual.sourceRevision, range: { start: 0, end: actual.measurement.duration }, renderPlanFingerprint: rendered.snapshot.renderPlanFingerprint,
        assetId: actual.assetId };
    }
    return resolved;
  }
  async function requirementExecutionHistory(value, measurement) {
    const required = (value.authoring.requirements || []).filter(item => item.kind === 'required' && item.evidence?.modalities?.includes('execution-history'));
    if (!required.length) return undefined;
    const operations = db.prepare('SELECT payload FROM director_external_operations WHERE project_id=? ORDER BY rowid').all(value.id).map(row => JSON.parse(row.payload));
    const policy = typeof execution.summary === 'function' ? execution.summary(value.id, { includeItems: false }).policy : null;
    const spent = operations.filter(item => item.accounting === 'spent').length, reserved = operations.filter(item => item.accounting === 'reserved').length;
    const requirements = [];
    for (const requirement of required) {
      const checks = [];
      for (const check of requirement.evidence.executionChecks || []) {
        let observation = { ...copy(check), result: 'unknown', reason: 'The exact owner evidence is unavailable.' };
        if (check.kind === 'audio-stream-absence') {
          observation = { ...copy(check), result: measurement?.hasAudio === false ? 'pass' : measurement?.hasAudio === true ? 'fail' : 'unknown',
            actualHasAudio: measurement?.hasAudio ?? null, reason: 'The exact current render owner measurement reports audio stream presence; this is not a listening or amplitude judgment.' };
        } else if (check.kind === 'max-native-submissions') {
          const coherent = policy && Number.isSafeInteger(policy.spent) && Number.isSafeInteger(policy.reserved)
            && policy.spent === spent && policy.reserved === reserved;
          observation = { ...copy(check), result: coherent ? spent + reserved <= check.maximum ? 'pass' : 'fail' : 'unknown',
            actualSpent: policy?.spent ?? null, actualReserved: policy?.reserved ?? null,
            operationIds: operations.map(item => item.id), countingBasis: 'exact-work-durable-native-submission-attempts-and-reservations',
            reason: coherent ? 'Compared the execution owner policy with its retained operation accounting.' : 'Owner accounting is unavailable or does not match retained operations.' };
        } else if (check.kind === 'preserve-candidate') {
          try {
            const op = generation(value.id, check.operationId), source = candidateSource(op);
            const originalRevision = op.sourceRevision || op.result?.measurement?.revision;
            if (!hash.safeParse(originalRevision).success || originalRevision !== check.sourceRevision)
              throw fail(409, 'The preservation check must retain the exact original candidate revision.', 'director_film_source_changed');
            const current = await probeSource(value.environmentId, { source, sourceRevision: originalRevision });
            observation = { ...copy(check), result: 'pass', source, actualSourceRevision: current.sourceRevision, reason: 'The same work candidate and its exact retained source bytes remain accessible.' };
          } catch (error) { observation.reason = error.code === 'director_film_source_changed' || error.statusCode === 409 ? 'The exact preserved candidate source changed or is unavailable.' : 'The exact same-work candidate could not be verified.'; }
        } else if (check.kind === 'preserve-reference') {
          try {
            const reference = (value.references || []).find(item => item.id === check.referenceId);
            const receipt = (value.authoring.referenceReceipts || []).find(item => item.referenceId === check.referenceId && item.sourceId === reference?.sourceId && item.environmentId === value.environmentId);
            if (!reference || !receipt || receipt.revision !== check.sourceRevision || typeof readSourceImage !== 'function') throw Error('Unverified original reference.');
            const image = await readSourceImage(value.environmentId, receipt.sourceId);
            if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length || image.id !== receipt.sourceId || image.kind !== 'source' || image.size !== image.buffer.length) throw Error('Unverified source bytes.');
            const revision = createHash('sha256').update(image.buffer).digest('hex');
            if (revision !== receipt.revision || image.digest !== revision || image.width !== receipt.width || image.height !== receipt.height) throw Error('Changed original reference.');
            observation = { ...copy(check), result: 'pass', sourceId: receipt.sourceId, actualSourceRevision: revision, reason: 'The same work reference remains accessible with its original pinned bytes; no image perception is claimed.' };
          } catch { observation.reason = 'The exact same-work reference and its original pinned bytes could not be verified.'; }
        } else if (check.kind === 'budget') observation.reason = 'No authoritative budget meter exists for this unit; an AI budget assertion cannot establish pass.';
        checks.push(observation);
      }
      requirements.push({ requirementId: requirement.id, result: checks.length && checks.every(item => item.result === 'pass') ? 'pass' : checks.some(item => item.result === 'fail') ? 'fail' : 'unknown', checks });
    }
    return { owner: 'director-execution-and-media-owners', projectId: value.id, requirements };
  }
  async function probeSource(environmentId, input) {
    if (!identity.safeParse(environmentId).success) throw fail(409, 'Bind this work to a registered ComfyUI environment before reading its media.', 'director_settings_incomplete');
    const value = await media.probeSource(environmentId, input), measurement = value.measurement || value;
    const normalized = { ...measurement, ...value, duration: measurement.duration, sourceRevision: value.sourceRevision || measurement.revision };
    if (!hash.safeParse(normalized.sourceRevision).success || input.sourceRevision && normalized.sourceRevision !== input.sourceRevision) throw fail(409, 'The exact Film source revision changed.', 'director_film_source_changed'); return normalized; }
  async function candidateSourceGet(id, assetId) {
    supported(); const value = project(id);
    if (!identity.safeParse(assetId).success) throw fail(400, 'Choose an existing registered video asset identity.');
    const source = { kind: 'asset', assetId }, measured = await probeSource(value.environmentId, { source });
    return size({ projectId: id, environmentId: value.environmentId, source, sourceRevision: measured.sourceRevision,
      measurement: Object.fromEntries(['width', 'height', 'fps', 'duration', 'hasAudio'].map(key => [key, measured[key]])),
      revisionKind: 'opaque-media-owner-source-revision' });
  }
  async function adopt(id, body, actor) {
    supported(); const { input, original, reused } = parsed(directorMcpFilmAdoptSchema, id, body, 'adopt'); if (reused) return reused;
    const value = current(id, input.expectedRevision); if (!value.plan?.shots?.some(shot => shot.id === input.shotId)) throw fail(409, 'Choose a current authored shot for adoption.');
    const source = { kind: 'asset', assetId: input.assetId }, measured = await probeSource(value.environmentId, { source, sourceRevision: input.sourceRevision });
    const record = { id: randomUUID(), requestId: input.requestId, projectId: id, shotId: input.shotId, candidateId: input.candidateId, purpose: input.purpose,
      status: 'succeeded', origin: 'registered-asset-adoption', source, sourceRevision: input.sourceRevision, measurement: measured.measurement || measured,
      snapshot: { environmentId: value.environmentId, visibleRange: { start: 0, end: measured.duration } }, createdAt: stamp(), actor: sanitizeMcpActor(actor) || null, reviewStatus: 'not-evaluated' };
    const check = () => { if (db.prepare('SELECT id FROM director_external_operations WHERE project_id=? AND candidate_id=?').get(id, input.candidateId)
      || db.prepare('SELECT id FROM director_external_film_candidates WHERE project_id=? AND candidate_id=?').get(id, input.candidateId)) throw fail(409, 'This logical candidate ID is already retained.', 'director_external_candidate_conflict'); };
    const response = mutation(project(id), input, 'adopt', original, () => save('candidates', record), actor, record.id, check);
    return response.reused ? response : { ...response, candidateOperationId: record.id, candidate: record };
  }
  async function resolveTarget(value, target) {
    const edit = directorFilmEdit(value);
    if (['candidate', 'placement'].includes(target.kind)) {
      const placement = target.kind === 'placement' ? edit.placements.find(item => item.id === target.placementId) : null;
      if (target.kind === 'placement' && !placement) throw fail(404, 'Choose a current Film placement.');
      const op = generation(value.id, placement?.operationId || target.operationId), shot = value.plan?.shots?.find(item => item.id === op.shotId);
      if (!shot) throw fail(409, 'The current plan no longer contains this candidate target.');
      const source = candidateSource(op), revision = placement?.sourceRevision || op.sourceRevision || op.result?.measurement?.revision;
      const measured = await probeSource(value.environmentId, { source, ...(revision ? { sourceRevision: revision } : {}) });
      const selectedRange = placement ? { start: placement.sourceIn, end: placement.sourceOut } : copy(op.snapshot.visibleRange);
      if (!directorFilmRangeCovers({ start: 0, end: measured.duration }, selectedRange)) throw fail(409, 'The actual source does not cover this exact displayed range.');
      return { target: copy(target), source, sourceRevision: measured.sourceRevision || measured.revision, range: selectedRange, measurement: measured.measurement || measured, shot, placement };
    }
    const render = read('operations', target.kind === 'render' ? target.operationId : target.renderOperationId, value.id);
    if (render.status !== 'succeeded' || !render.result?.assetId) throw fail(409, 'Save this exact rendered Film before requesting its output evidence.');
    const output = await media.readRendered(render), source = output.source || { kind: 'asset', assetId: output.assetId };
    let selectedRange = { start: 0, end: output.measurement.duration };
    if (target.kind === 'boundary') {
      const map = render.compiled.timeMap, index = map.findIndex(item => item.placementId === target.leftPlacementId), left = map[index], right = map[index + 1];
      if (!left || !right || right.placementId !== target.rightPlacementId) throw fail(409, 'Choose an actual adjacent pair in this exact render.');
      selectedRange = { start: left.timelineStart, end: right.timelineEnd };
    }
    return { target: copy(target), source, sourceRevision: output.sourceRevision, range: selectedRange, measurement: output.measurement, render,
      ...(target.kind === 'render' ? { executionHistory: await requirementExecutionHistory(value, output.measurement) } : {}) };
  }
  const basis = (value, resolved) => directorFilmBasis(value, resolved);
  function state(id, { compact = false, actor } = {}) { const value = project(id, { includeDeleted: true }), edit = directorFilmEdit(value);
    const previewRender = edit.currentRenderOperationId ? read('operations', edit.currentRenderOperationId, id) : null;
    const preview = previewRender?.status === 'succeeded' && previewRender.result?.saveStatus === 'saved' && previewRender.result?.assetId
      && previewRender.snapshot.renderPlanFingerprint === directorFilmRenderFingerprint(value)
      ? { assetId: previewRender.result.assetId, sourceRevision: previewRender.result.sourceRevision, renderOperationId: previewRender.id,
        previewUrl: `/api/gallery/images/${encodeURIComponent(previewRender.result.assetId)}/file`,
        status: 'working-preview-review-in-progress', finalApproval: false } : null;
    const delivery = edit.currentDeliveryId ? read('deliveries', edit.currentDeliveryId, id) : null;
    const approval = acceptance.approvalFor(value, delivery), reviewIds = delivery?.reviewIds || [];
    const retainedCompletedDeliveryCount = db.prepare("SELECT count(*) AS count FROM director_external_deliveries WHERE project_id=? AND json_extract(payload,'$.completed')=1").get(id).count + acceptance.acceptedCount(id);
    const reviewsCurrent = delivery ? delivery.profileVersion === DIRECTOR_FILM_REVIEW_PROFILE && reviewIds.length > 0 && reviewIds.every(reviewId => {
      const original = read('reviews', reviewId, id);
      const latest = db.prepare("SELECT payload FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.basisFingerprint')=? AND json_extract(payload,'$.target')=? ORDER BY rowid DESC LIMIT 1")
        .get(id, original.basisFingerprint, JSON.stringify(original.target));
      return latest && directorFilmReviewPrepared(JSON.parse(latest.payload), original.basisFingerprint);
    }) : false;
    const wholeOriginal = reviewIds.map(reviewId => read('reviews', reviewId, id)).find(item => item.target.kind === 'render');
    const wholeLatest = wholeOriginal && db.prepare("SELECT payload FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.basisFingerprint')=? AND json_extract(payload,'$.target')=? ORDER BY rowid DESC LIMIT 1")
      .get(id, wholeOriginal.basisFingerprint, JSON.stringify(wholeOriginal.target));
    const repairState = repairs.summary(value, wholeLatest && JSON.parse(wholeLatest.payload));
    const ready = Boolean(delivery && reviewsCurrent && !repairState.unresolvedObservationIds.length && actions.resolutionsCurrent(value)
      && !edit.nextActions.some(item => !directorFilmAutomaticAction(item) && !actions.isResolvedAction(value, item)) && delivery.renderPlanFingerprint === directorFilmRenderFingerprint(value));
    const productionComplete = directorProductionComplete(value);
    // A stored production result can be complete without an artwork acceptance.
    // The asynchronous currentState below rechecks every required observation;
    // this synchronous projection never promotes an unverified preview.
    const completed = Boolean(productionComplete && delivery?.completed === true && ready
      && !edit.nextActions.some(item => !directorFilmAutomaticAction(item) && !actions.isResolvedAction(value, item)));
    const current = compact ? { schemaVersion: edit.schemaVersion, editVersion: edit.editVersion, placementCount: edit.placements.length,
      currentRenderOperationId: edit.currentRenderOperationId, currentDeliveryId: edit.currentDeliveryId,
      nextActionCount: edit.nextActions.filter(item => directorFilmAutomaticAction(item) ? item.state !== 'done' : !actions.isResolvedAction(value, item)).length, nextActionTotal: edit.nextActions.length } : edit;
    return size({ available, ...current, projectId: id, projectRevision: value.revision,
    ...(!compact ? { renderPreparation: directorFilmRenderPreparation(value) } : {}),
    ...(!compact ? { mediaCapabilities: evidence?.capabilities ? copy(evidence.capabilities(sanitizeMcpActor(actor))) : null } : {}),
    renderPlanFingerprint: directorFilmRenderFingerprint(value), profileVersion: DIRECTOR_FILM_REVIEW_PROFILE,
    ...(delivery ? { delivery: { ...acceptance.projection(value, delivery), duration: delivery.measurement.duration } } : {}),
    production: directorProductionWorkflow(value), preview, approval, approvalAvailable: ready && productionComplete && delivery?.reviewSummary?.unverifiedCount === 0,
    reviewSummary: delivery?.reviewSummary || { automatic: [], user: [], unverified: [], unverifiedCount: 0, problems: [] },
    reviewStage: completed ? 'completed' : !delivery ? 'not-ready' : edit.nextActions.some(item => item.feedbackId && !actions.isResolvedAction(value, item)) ? 'changes-requested' : ready ? 'current-file-check-required' : 'blocked',
    acceptancePolicy: 'required-observations-not-mandatory-user-acceptance', artworkAcceptanceRequired: false,
    legacyAudioPolicy: edit.audioAcceptancePolicy === 'pending-owner-review' ? 'retained-historical-policy-not-current-verification' : null,
    reviewReconfirmationRequired: Boolean(delivery && (!reviewsCurrent || repairState.unresolvedObservationIds.length)),
    recordedCompleted: retainedCompletedDeliveryCount > 0, recordedCompletionScope: 'any-retained-delivery',
    retainedCompletedDeliveryCount, hasCompletedDeliveryHistory: retainedCompletedDeliveryCount > 0,
    ...repairState,
    completionScope: 'retained-delivery-and-review-records', currentOutput: { status: 'not-checked', accessible: null, revisionMatches: null, valid: null },
    counts: Object.fromEntries(Object.entries(tables).map(([name, table]) => [name, db.prepare(`SELECT count(*) AS count FROM ${table} WHERE project_id=?`).get(id).count])),
    completed }); }
  async function currentState(id, options = {}) {
    const result = state(id, options), value = project(id, { includeDeleted: true }), edit = directorFilmEdit(value);
    let assessedCurrent;
    const finish = () => workflowState(value, result, options, assessedCurrent);
    result.completionScope = 'current-file-and-required-observations-not-artwork-acceptance-or-quality-guarantee';
    const delivery = edit.currentDeliveryId ? read('deliveries', edit.currentDeliveryId, id) : null;
    result.fileReady = false; result.productionReady = false; result.reviewComplete = false;
    result.completion = { status: 'in-progress', approvalRequired: false, fileReady: false, productionReady: false,
      reviewComplete: false, requestFulfillment: 'unverified', qualityGuaranteed: false };
    if (!edit.currentRenderOperationId) { result.completed = false; result.approvalAvailable = false; result.reviewStage = 'not-ready'; result.currentOutput = { status: 'no-current-render', accessible: null, revisionMatches: null, valid: false, checkedAt: stamp() }; return finish(); }
    let output, op;
    try { op = acceptance.exactRender(value, edit.currentRenderOperationId); output = await media.readRendered(op); }
    catch (error) {
      result.completed = false; result.approvalAvailable = false; result.reviewStage = 'blocked'; result.currentOutput = { status: error.statusCode === 404 ? 'unavailable' : error.statusCode === 409 ? 'changed-or-unavailable' : 'inspection-failed',
        accessible: error.statusCode === 404 ? false : null, revisionMatches: null, valid: false, deliveryId: delivery?.id || null, renderOperationId: edit.currentRenderOperationId, checkedAt: stamp() };
      result.completion.status = 'blocked'; return finish();
    }
    const expected = op.result;
    const matches = output.assetId === expected.assetId && digest(output.source) === digest(expected.source || { kind: 'asset', assetId: expected.assetId })
      && output.sourceRevision === expected.sourceRevision;
    const latest = project(id, { includeDeleted: true });
    const projectUnchanged = latest.revision === value.revision;
    result.currentOutput = { status: !projectUnchanged ? 'work-changed-during-inspection' : !matches ? 'revision-mismatch' : 'verified',
      accessible: true, revisionMatches: matches, reviewsMatch: false, valid: matches && projectUnchanged,
      deliveryId: delivery?.id || null, renderOperationId: op.id, sourceRevision: output.sourceRevision, checkedAt: stamp() };
    result.fileReady = result.currentOutput.valid;
    result.completed = false;
    if (matches && projectUnchanged) {
      try {
        const assessed = await acceptance.inspect(value, op);
        assessedCurrent = assessed;
        result.reviewSummary = assessed.reviewSummary;
        if (result.delivery) result.delivery.reviewSummary = copy(assessed.reviewSummary);
        result.currentOutput.reviewsMatch = assessed.ready === true;
        result.productionReady = result.fileReady && assessed.productionReady === true;
        result.reviewComplete = result.fileReady && assessed.verified === true;
        result.approvalAvailable = Boolean(delivery && delivery.renderOperationId === op.id && assessed.ready && result.currentOutput.valid);
        // Completion is independent of acceptance, but every required check
        // must really pass. Unknown audio/AV can never satisfy this condition.
        result.completed = result.fileReady && assessed.ready === true && assessed.verified === true;
        const technicalOrActualIssue = assessed.reviewSummary.problems.some(item => ['actual-defect', 'technical-evidence'].includes(item.kind));
        result.completion = { status: result.completed ? 'complete' : technicalOrActualIssue ? 'blocked'
          : assessed.reviewSummary.unverifiedCount > 0 ? 'unverified-observations' : 'in-progress',
          approvalRequired: false, fileReady: result.fileReady, productionReady: result.productionReady,
          reviewComplete: result.reviewComplete, requestFulfillment: assessed.reviewSummary.requestFulfillment,
          qualityGuaranteed: false, unverifiedCount: assessed.reviewSummary.unverifiedCount,
          problemCount: assessed.reviewSummary.problemCount, perceptionVerifiedByServer: false };
      } catch {
        result.approvalAvailable = false; result.completed = false;
        result.reviewSummary = copy(result.reviewSummary);
        result.reviewSummary.problems = [...(result.reviewSummary.problems || []), { id: 'current-result', label: 'Current result / 현재 결과', result: 'uncertain',
          kind: 'technical-evidence', reasonCode: 'technical-check-missing', nextAction: 'collect-technical-evidence',
          message: 'The current result or its sources could not be verified; this is not a finding of a media defect / 현재 결과와 원본 상태를 확인하지 못했어요. 결과물 결함이 확인된 뜻은 아니에요.' }];
        result.reviewSummary.problemCount = result.reviewSummary.problems.length;
        result.completion.status = 'blocked';
      }
    } else result.approvalAvailable = false;
    result.reviewStage = result.completed ? 'completed' : !result.currentOutput.valid || result.completion.status === 'blocked' ? 'blocked'
      : directorFilmEdit(value).nextActions.some(item => item.feedbackId && !actions.isResolvedAction(value, item)) ? 'changes-requested'
        : result.reviewSummary.unverifiedCount > 0 ? 'unverified-observations' : 'not-ready';
    if (project(id, { includeDeleted: true }).revision !== value.revision) {
      result.completed = false; result.approvalAvailable = false; result.reviewStage = 'blocked';
      result.preview = null;
      result.currentOutput = { ...result.currentOutput, status: 'work-changed-during-inspection', valid: false };
      result.fileReady = false; result.productionReady = false; result.reviewComplete = false;
      result.completion = { ...result.completion, status: 'blocked', fileReady: false, productionReady: false, reviewComplete: false };
    }
    return finish();
  }
  async function workflowState(value, result, options, assessed) {
    const edit = directorFilmEdit(value), records = kind => db.prepare(`SELECT payload FROM ${tables[kind]} WHERE project_id=? ORDER BY rowid DESC`).all(value.id).map(row => JSON.parse(row.payload));
    // Before a delivery exists, reuse the same current-render assessment owner.
    // This query never saves a judgment, edits the work or executes a next step.
    if (!assessed && edit.currentRenderOperationId) {
      try { assessed = await acceptance.inspect(value, acceptance.exactRender(value, edit.currentRenderOperationId)); }
      catch (error) {
        const safe = directorMcpPublicError(error, { path: `/api/director/mcp/projects/${value.id}/film`, status: error.statusCode || 503 });
        result.workflowInspection = { status: 'unavailable', code: safe?.code || 'director_film_inspection_unavailable',
          next: 'Inspect the original current render and its exact sources; this is not evidence that the media is defective.' };
      }
    }
    if (assessed) result.reviewSummary = assessed.reviewSummary;
    if (!result.reviewSummary?.resultDescription && result.delivery?.reviewSummary?.resultDescription)
      result.reviewSummary = { ...result.reviewSummary, resultDescription: copy(result.delivery.reviewSummary.resultDescription) };
    const actionRows = edit.nextActions.map(item => ({ ...item, resolved: directorFilmAutomaticAction(item) ? item.state === 'done' : actions.isResolvedAction(value, item) }));
    result.workflow = directorFilmWorkflowContext({ project: value, film: result, operations: records('operations'), candidates: records('candidates'),
      reviewTargets: assessed?.reviewTargets || [], feedback: records('feedback'), actions: actionRows,
      preparation: directorFilmRenderPreparation(value) });
    const exactEvidence = [];
    for (const target of assessed?.reviewTargets || []) for (const kind of ['temporal', 'frames', 'audio']) {
      const methodVersion = evidence.capabilities(sanitizeMcpActor(options.actor))?.methodVersion;
      const found = evidenceIssuance.findExact({ projectId: value.id, ...target, kind, methodVersion, actor: options.actor });
      if (found) exactEvidence.push({ target: target.target, reviewAlreadyPrepared: target.prepared,
        readReference: { toolName: 'awiw_app_director_evidence_get', arguments: { projectId: value.id, evidenceId: found.record.id, offset: 0, limit: 10 } },
        issuance: found.issuance });
    }
    result.workflow.evidence = { items: exactEvidence.slice(0, 12), total: exactEvidence.length, returned: Math.min(exactEvidence.length, 12),
      truncated: exactEvidence.length > 12, scope: 'exact-current-basis-and-same-authenticated-actor-issuance-not-perception',
      fullRead: { toolName: 'awiw_app_director_film_history_list', arguments: { projectId: value.id, kind: 'evidence', offset: 0, limit: 50 },
        then: 'Match current workflow review target/basis and read each exact evidence_get issuance page. Never infer perception or review validity from issuance.' } };
    const currentOperation = edit.currentRenderOperationId ? records('operations').find(item => item.id === edit.currentRenderOperationId) : null;
    let audioOutput = assessed?.output, audioSource, audioOutputInvalid = false;
    try {
      if (!audioOutput && currentOperation?.status === 'succeeded' && currentOperation.result?.saveStatus === 'saved')
        audioOutput = await media.readRendered(currentOperation);
      if (audioOutput?.measurement.hasAudio === true && typeof media.probeAudio === 'function') {
        audioSource = await media.probeAudio(value.environmentId, { source: { kind: 'video-audio', assetId: audioOutput.assetId }, sourceRevision: audioOutput.sourceRevision });
        const checkedOutput = await media.readRendered(currentOperation);
        if (checkedOutput.assetId !== audioOutput.assetId || checkedOutput.sourceRevision !== audioOutput.sourceRevision
          || digest(checkedOutput.source) !== digest(audioOutput.source)) {
          audioOutput = null;
          audioOutputInvalid = true;
          result.completed = false; result.approvalAvailable = false; result.reviewStage = 'blocked';
          result.currentOutput = { ...result.currentOutput, status: 'revision-mismatch-during-audio-guidance', valid: false };
        }
      }
    } catch (error) {
      // A missing signal adapter is not a missing stream. A stale/missing file,
      // however, must not leave an actionable template for the previous bytes.
      if (audioSource || error.statusCode === 409 || error.statusCode === 404) {
        audioOutput = null;
        audioOutputInvalid = true;
        result.completed = false; result.approvalAvailable = false; result.reviewStage = 'blocked';
        result.currentOutput = { ...result.currentOutput, status: 'unavailable-during-audio-guidance', valid: false };
      }
    }
    result.workflow.audio = directorFilmAudioWorkflow({ project: value, currentOperation, output: audioOutput, audioSource });
    if (result.workflow.audio.available) {
      const receipts = audioMeasurements.listReferences({ projectId: value.id, environmentId: value.environmentId,
        source: { kind: 'video-audio', assetId: audioOutput.assetId }, sourceRevision: audioOutput.sourceRevision });
      result.workflow.audio.receiptPage = { ...receipts, returned: receipts.items.length,
        items: receipts.items.map(item => ({ ...item,
          readReference: { toolName: 'awiw_app_director_film_record_get', arguments: { projectId: value.id, kind: 'audio-measurement', recordId: item.receiptId } } })),
        scope: 'Existing server-issued measurements for this exact current output; reference availability is not listening or a review pass.',
        instruction: 'Read the exact retained receipt and copy its reviewObservation unchanged into review_save.audioObservations. Do not remeasure a valid retained range merely to reconstruct its citation. A truncated scan is not complete history; a known issued receipt UUID can be read directly.' };
    }
    result.workflow.visualReuse = directorFilmVisualReuseCandidate({ project: value, currentOperation, reviews: records('reviews'), actor: options.actor });
    if (result.workflow.visualReuse.available) {
      const prior = read('reviews', result.workflow.visualReuse.reviewId, value.id);
      result.workflow.visualReuse.reviewRead = { toolName: 'awiw_app_director_film_record_get', arguments: { projectId: value.id, kind: 'review', recordId: prior.id } };
      const declarations = prior.consumption.parts;
      result.workflow.visualReuse.priorEvidence = { evidenceIds: prior.evidenceIds.slice(0, 12), evidenceTotal: prior.evidenceIds.length,
        consumption: { method: prior.consumption.method, parts: declarations.slice(0, 12).map(item => ({ evidenceId: item.evidenceId,
          partIndices: item.partIndices.slice(0, 128), partTotal: item.partIndices.length, truncated: item.partIndices.length > 128 })) },
        declarationTotal: declarations.length, truncated: prior.evidenceIds.length > 12 || declarations.length > 12 || declarations.some(item => item.partIndices.length > 128),
        fullRead: copy(result.workflow.visualReuse.reviewRead),
        instruction: 'Use only retained visual parts actually available in this same client context. Issuance is not perception. If unavailable, read the missing original part or use fresh current evidence.' };
      result.workflow.visualReuse.currentProfile = assessed?.reviewTargets.find(item => item.target.kind === 'render')?.profile || null;
      result.workflow.visualReuse.instruction = 'Optional candidate, NOT verified identity or a copied pass. For an applicable current visual judgment you may supply visualReuse:{reviewId} with retained visual evidence and explicit current items. The server compares exact files at admission; rejected or uncertain comparison requires fresh current evidence. Re-measure changed audio and retain current audio/AV uncertainty and feedback settlement. Optional artwork acceptance cannot provide a missing observation.';
    }
    if (edit.lastEditImpactId) {
      try { result.workflow.changeImpact = impactGet(value.id, edit.lastEditImpactId); }
      catch { result.workflow.changeImpact = { id: edit.lastEditImpactId, status: 'unavailable',
        readReference: { toolName: 'awiw_app_director_film_record_get', arguments: { projectId: value.id, kind: 'impact', recordId: edit.lastEditImpactId } } }; }
    }
    const projectChanged = project(value.id, { includeDeleted: true }).revision !== value.revision;
    if (projectChanged || audioOutputInvalid) {
      const reason = projectChanged ? 'work-changed-during-inspection' : 'current-output-changed-or-unavailable-during-audio-guidance';
      result.completed = false; result.approvalAvailable = false; result.reviewStage = 'blocked';
      result.fileReady = false; result.productionReady = false; result.reviewComplete = false;
      result.completion = { ...result.completion, status: 'blocked', fileReady: false, productionReady: false, reviewComplete: false };
      result.currentOutput = { ...result.currentOutput, status: projectChanged ? reason : result.currentOutput.status, valid: false };
      result.workflow = { ...result.workflow, currentSnapshot: false, completed: false, approvalAvailable: false,
        visualReuse: { available: false, reason, instruction: 'Read the exact current Film before choosing evidence.' },
        audio: directorFilmAudioWorkflow({ project: value, currentOperation: null }),
        next: { items: [{ toolName: 'awiw_app_director_film_get', arguments: { projectId: value.id }, reason }],
          total: 1, returned: 1, truncated: false, complete: true } };
      result.reviewSummary = { ...result.reviewSummary, resultDescription: null };
      if (result.delivery) result.delivery.reviewSummary = { ...result.delivery.reviewSummary, resultDescription: null };
    } else result.workflow.currentSnapshot = true;
    result.workflow.continuation = directorFilmWorkflowContinuation(result.workflow);
    result.continuation = copy(result.workflow.continuation);
    return size(result);
  }
  function page(id, kind, { offset = 0, limit = 10 } = {}) { project(id, { includeDeleted: true }); if (!Object.hasOwn(tables, kind) || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose a bounded Film record page.');
    const items = db.prepare(`SELECT payload FROM ${tables[kind]} WHERE project_id=? ORDER BY rowid DESC LIMIT ? OFFSET ?`).all(id, limit, offset).map(row => { const value = JSON.parse(row.payload);
      return { id: value.id, target: value.target, status: value.status, createdAt: value.createdAt, profileVersion: value.profileVersion, basisFingerprint: value.basisFingerprint, renderOperationId: value.renderOperationId,
        ...(kind === 'decisions' ? { actionId: value.actionId, feedbackId: value.feedbackId, state: value.state, kind: value.kind,
          reason: value.reason, reviewIds: value.reviewIds, requestId: value.requestId,
          ...(value.kind === 'explicit-user-withdrawal' ? { deliveryId: value.deliveryId, sourceRevision: value.sourceRevision,
            source: value.source, repairCompleted: false, defectResolved: false } : {}) } : {}),
        ...(kind === 'impacts' ? { changed: value.changed, total: value.total, totals: value.totals, fromRevision: value.fromRevision, toRevision: value.toRevision,
          readReference: { projectId: id, kind: 'impact', recordId: value.id, offset: 0, limit: 20 } } : {}) }; });
    return size({ offset, limit, total: db.prepare(`SELECT count(*) AS count FROM ${tables[kind]} WHERE project_id=?`).get(id).count, items }); }
  async function evidencePrepare(id, body, actor) {
    supported(); const { input, original, reused } = parsed(directorMcpFilmEvidenceSchema, id, body, 'evidence'); if (reused) return reused;
    if (input.target.kind === 'reference') return referenceEvidence.prepare(current(id, input.expectedRevision), input, original, actor);
    const value = current(id, input.expectedRevision), resolved = await resolveTarget(value, input.target), requested = input.range || resolved.range;
    if (!directorFilmRangeCovers(resolved.range, requested)) throw fail(400, 'Keep evidence inside its exact target range.');
    const manifest = await evidence.prepare({ environmentId: value.environmentId, source: resolved.source, sourceRevision: resolved.sourceRevision, range: requested, kind: input.kind });
    if (manifest.sourceRevision !== resolved.sourceRevision || manifest.kind !== input.kind
      || digest(manifest.range) !== digest(normalizeDirectorEvidenceRange(requested, resolved.measurement.duration))
      || digest(manifest.requestedRange ?? manifest.range) !== digest(requested) || !Array.isArray(manifest.parts)
      || !manifest.parts.length || manifest.parts.some((part, index) => part.index !== index || !hash.safeParse(part.recipeDigest).success)) throw fail(502, 'The evidence owner returned an incomplete exact media manifest.');
    const record = { id: randomUUID(), requestId: input.requestId, projectId: id, target: input.target, basisFingerprint: basis(value, resolved), targetRange: resolved.range,
      source: resolved.source, sourceRevision: resolved.sourceRevision, manifest: copy(manifest), measurement: resolved.measurement,
      profile: directorFilmReviewProfile({ project: value, ...resolved }), createdAt: stamp(), actor: sanitizeMcpActor(actor) || null };
    const latest = project(id);
    const response = mutation(latest, input, 'evidence', original, () => save('evidence', record), actor);
    return { ...response, evidence: { id: record.id, target: record.target, basisFingerprint: record.basisFingerprint, partCount: manifest.parts.length,
      profile: directorFilmReviewProfile({ project: latest, ...resolved }), readReference: { projectId: id, evidenceId: record.id },
      comparisonContext: comparisonContext(latest, resolved, actor),
      issuance: evidenceIssuance.inspect({ record, actor }) } };
  }
  function evidenceGet(id, evidenceId, { offset = 0, limit = 10, actor } = {}) { const value = project(id), record = read('evidence', evidenceId, id); if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose a bounded evidence manifest page.');
    const { parts, ...manifest } = record.manifest; return size({ ...record, manifest: { ...manifest, parts: parts.slice(offset, offset + limit), partPage: { offset, limit, total: parts.length } },
      comparisonContext: comparisonContext(value, { target: record.target, source: record.source, sourceRevision: record.sourceRevision,
        range: record.targetRange, shot: record.target.kind === 'candidate' ? value.plan.shots.find(item => item.id === generation(id, record.target.operationId).shotId)
          : record.target.kind === 'placement' ? value.plan.shots.find(item => item.id === directorFilmEdit(value).placements.find(placement => placement.id === record.target.placementId)?.shotId) : null }, actor),
      issuance: evidenceIssuance.inspect({ record, actor, offset, limit }) }); }
  async function loadEvidencePart(record, index, actor) {
    const evidenceId = record.id, expected = record.manifest.parts[index];
    if (!Number.isSafeInteger(index) || index < 0 || !expected) throw fail(400, 'Choose an existing exact evidence part.');
    const response = record.target.kind === 'reference' ? await referenceEvidence.readPart(record, index) : await evidence.read(record.manifest, index);
    if (response.sourceRevision !== record.sourceRevision || response.part?.recipeDigest !== expected.recipeDigest || !hash.safeParse(response.part?.mediaDigest).success || !Array.isArray(response.content) || !response.content.length)
      throw fail(502, 'The evidence part does not match its retained source manifest.');
    open(); const issued = { evidenceId, index, recipeDigest: expected.recipeDigest, mediaDigest: response.part.mediaDigest, actor: sanitizeMcpActor(actor) || null, issuedAt: stamp(), status: 'issued-not-perception' };
    return { response, issued, basisFingerprint: record.basisFingerprint };
  }
  function issueEvidenceParts(receipts) {
    transaction(() => { for (const issued of receipts) {
      const actorKey = directorFilmActorKey(issued.actor);
      const previous = db.prepare('SELECT payload FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=? AND part_index=?').get(issued.evidenceId, actorKey, issued.index);
      if (previous && (JSON.parse(previous.payload).mediaDigest !== issued.mediaDigest || JSON.parse(previous.payload).recipeDigest !== issued.recipeDigest))
        throw fail(409, 'This exact evidence part changed. Preserve its earlier receipt.');
      if (!previous) db.prepare('INSERT INTO director_external_evidence_issued(evidence_id,actor_key,part_index,payload) VALUES(?,?,?,?)')
        .run(issued.evidenceId, actorKey, issued.index, JSON.stringify(issued));
    } });
  }
  async function evidencePart(id, evidenceId, index, actor) {
    supported(); project(id); const record = read('evidence', evidenceId, id), value = await loadEvidencePart(record, index, actor);
    issueEvidenceParts([value.issued]);
    return { evidenceId, basisFingerprint: record.basisFingerprint, part: value.response.part, issued: value.issued, content: value.response.content };
  }
  async function evidenceParts(id, evidenceId, indices, actor) {
    supported(); project(id); const record = read('evidence', evidenceId, id);
    return readDirectorEvidenceBatch({ projectId: id, evidenceId, indices,
      load: index => loadEvidencePart(record, index, actor), issue: issueEvidenceParts });
  }
  function reviewResponse(response, originalRecord) {
    const record = originalRecord || read('reviews', response.records.find(item => item.kind === 'reviews').id, response.project.id);
    return { ...response, judgment: { id: record.id, target: record.target, basisFingerprint: record.basisFingerprint,
      profileVersion: record.profileVersion, items: record.items.map(item => ({ id: item.id, result: item.result })),
      ...(record.visualEvidenceReuse ? { visualEvidenceReuse: copy(record.visualEvidenceReuse) } : {}),
      perceptionVerifiedByServer: false, readReference: { projectId: record.projectId, judgmentId: record.id } },
      ...(record.feedbackResolution ? { feedbackResolution: copy(record.feedbackResolution) } : {}) };
  }
  async function reviewSave(id, body, actor) {
    supported(); const { input, original, reused } = parsed(directorMcpFilmReviewSchema, id, body, 'review'); if (reused) return reviewResponse(reused);
    const value = current(id, input.expectedRevision), resolved = await resolveTarget(value, input.target), expectedBasis = basis(value, resolved);
    if (input.basisFingerprint !== expectedBasis) throw fail(409, 'The review target or current criteria changed. Read new exact evidence.', 'director_film_evidence_stale');
    const profile = directorFilmReviewProfile({ project: value, ...resolved }), wanted = profile.items.map(item => item.id);
    if (input.profileVersion !== profile.id) throw fail(409, 'Use the current Film review profile for a new judgment. Older accepted requests remain recoverable by their original identity.', 'director_film_evidence_stale');
    if (new Set(input.items.map(item => item.id)).size !== wanted.length || input.items.length !== wanted.length || wanted.some(id => !input.items.some(item => item.id === id)))
      throw fail(400, 'Judge every applicable profile item exactly once; required items cannot be removed.');
    if (new Set(input.evidenceIds).size !== input.evidenceIds.length || new Set(input.consumption.parts.map(item => item.evidenceId)).size !== input.consumption.parts.length)
      throw fail(400, 'Use distinct evidence and consumption identities.');
    const records = input.evidenceIds.map(evidenceId => read('evidence', evidenceId, id)), capabilities = evidence.capabilities(sanitizeMcpActor(actor));
    let visualReuse = null, priorVisualReview = null;
    if (input.visualReuse) {
      priorVisualReview = read('reviews', input.visualReuse.reviewId, id);
      const reviews = db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? ORDER BY rowid DESC').all(id).map(row => JSON.parse(row.payload));
      const verification = await verifyDirectorFilmVisualReuse({ project: value, resolved, review: priorVisualReview,
        previousOperation: priorVisualReview.target.kind === 'render' ? read('operations', priorVisualReview.target.operationId, id) : null,
        currentOperation: resolved.render, actor, media, reviews });
      if (!verification.verified) throw fail(409, 'Visual equivalence is not established. Retain the original request and use fresh current temporal evidence; no observation or approval was copied.',
        'director_film_visual_reuse_unavailable', { reason: verification.reason });
      visualReuse = verification.receipt;
    }
    const reusedVisual = record => Boolean(visualReuse && priorVisualReview.evidenceIds.includes(record.id)
      && record.basisFingerprint === priorVisualReview.basisFingerprint && digest(record.target) === digest(priorVisualReview.target)
      && record.sourceRevision === priorVisualReview.sourceRevision && ['frames', 'temporal'].includes(record.manifest.kind));
    if (records.some(record => !reusedVisual(record) && (record.basisFingerprint !== expectedBasis || digest(record.target) !== digest(input.target) || record.sourceRevision !== resolved.sourceRevision)))
      throw fail(409, 'Use evidence bound to these exact current criteria, source and target.', 'director_film_evidence_stale');
    const actorKey = directorFilmActorKey(actor);
    const consumed = record => {
      const declaration = input.consumption.parts.find(item => item.evidenceId === record.id), indices = declaration?.partIndices || [];
      return indices.length === record.manifest.parts.length && new Set(indices).size === indices.length
        && record.manifest.parts.every(part => indices.includes(part.index) && db.prepare('SELECT 1 FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=? AND part_index=?').get(record.id, actorKey, part.index));
    };
    if (input.consumption.parts.some(declaration => { const record = records.find(item => item.id === declaration.evidenceId);
      return !record || new Set(declaration.partIndices).size !== declaration.partIndices.length || declaration.partIndices.some(index => !record.manifest.parts[index]
        || !db.prepare('SELECT 1 FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=? AND part_index=?').get(record.id, actorKey, index)); }))
      throw fail(409, 'Declared consumption must identify exact parts issued to this connection.', 'director_film_review_evidence_missing');
    const missing = [];
    for (const item of profile.items) if (input.items.find(value => value.id === item.id).result === 'pass') {
      if (item.reviewer === 'user') throw fail(409, 'This creative sound/AV item belongs to whole-result user acceptance, not an AI pass. Leave it not-evaluated.', 'director_film_user_judgment_required');
      if (item.modality === 'request-mapping') { if (item.serverCheck?.result !== 'pass') missing.push(item.id); continue; }
      const modalities = item.modalities || [item.modality];
      if (!modalities.length) { missing.push(item.id); continue; }
      for (const modality of modalities) {
        if (modality === 'execution-history') { if (item.serverCheck?.result !== 'pass') missing.push(item.id); continue; }
        const method = input.consumption.method;
        const methodValid = method === 'mixed' || modality === 'pixels' && ['native-images', 'ordered-frames'].includes(method)
          || modality === 'temporal' && method === 'ordered-frames' || modality === 'audio' && method === 'native-audio';
        const supports = evidenceModality => records.some(record => (record.basisFingerprint === expectedBasis && digest(record.target) === digest(input.target)
          && record.sourceRevision === resolved.sourceRevision || ['pixels', 'temporal'].includes(evidenceModality) && reusedVisual(record))
          && directorFilmEvidenceSupports(record, evidenceModality, resolved.range) && consumed(record));
        const proof = modality === 'audiovisual' ? supports('temporal') && supports('audio') : supports(modality);
        if (!methodValid || capabilities?.[modality] !== 'verified' || ['audio', 'audiovisual'].includes(modality) && !resolved.measurement.hasAudio || !proof) missing.push(item.id);
      }
    }
    if (missing.length) throw fail(409, 'Pass requires exact issued media, complete target coverage and a verified client consumption capability.', 'director_film_review_evidence_missing', { missingItems: missing });
    const identityContext = directorIdentityComparisonContext(value, resolved, { actor });
    if (identityContext && input.items.some(item => item.id === 'identity-and-cast' && item.result === 'pass')) {
      const pins = [...new Map(identityContext.subjects.flatMap(item => item.references).map(item => [item.referenceId, item])).values()];
      if (pins.length) await referenceEvidence.validateReferenceChecks({ project: value, checks: pins, actor });
    }
    const identityComparisons = await validateDirectorIdentityComparisons(value, input, { context: identityContext, actor,
      validatePreviousSelection: validateIdentityPredecessor });
    const declaredGuidance = input.appliedGuidance || value.authoring.appliedGuidance;
    if (!declaredGuidance || !declaredGuidance.topics?.some(item => item.topic === 'film-review')
    ) throw fail(409, 'Apply the current Film review guidance before recording a structured judgment. Failure observation does not require a repair decision.', 'director_film_guidance_required');
    const appliedGuidance = assertDirectorMcpAppliedGuidance(declaredGuidance,
      { recipe: declaredGuidance.recipeRules ? await readGuidanceRecipe(value) : undefined, requiredTopics: ['film-review'] });
    await repairs.validate(value, input, { kind: 'review' });
    const preparedItems = input.items.map(item => ({ ...item, ...(['uncertain', 'not-evaluated'].includes(item.result)
      ? { delegationReady: false, observationVerified: false } : {}) }));
    const record = { id: randomUUID(), requestId: input.requestId, projectId: id, target: input.target, basisFingerprint: expectedBasis,
      reviewCriteriaFingerprint: digest(directorFilmCriteria(value)), source: copy(resolved.source), sourceRevision: resolved.sourceRevision, range: copy(resolved.range),
      profileVersion: profile.id, profile, evidenceIds: input.evidenceIds, items: preparedItems, consumption: input.consumption,
      clientCapabilities: copy(capabilities), actor: sanitizeMcpActor(actor) || null, createdAt: stamp(), perceptionVerifiedByServer: false };
    if (identityContext) record.identityComparison = { contextFingerprint: identityContext.fingerprint, items: identityComparisons,
      authority: 'structured-client-comparison-not-server-image-recognition', perceptionVerifiedByServer: false };
    if (visualReuse) {
      const applied = records.filter(item => reusedVisual(item) && consumed(item));
      record.visualEvidenceReuse = { ...copy(visualReuse), eligibleEvidenceIds: records.filter(reusedVisual).map(item => item.id),
        evidenceIds: applied.map(item => item.id),
        itemIds: profile.items.filter(item => input.items.find(row => row.id === item.id).result === 'pass'
          && (item.modalities || [item.modality]).length > 0
          && (item.modalities || [item.modality]).every(modality => ['pixels', 'temporal'].includes(modality)
            && applied.some(record => directorFilmEvidenceSupports(record, modality, resolved.range)))).map(item => item.id),
        currentJudgmentsSubmittedByClient: true, currentMediaViewingRequiredForVisualReuse: false, newPerceptionVerified: false,
        audioOrAvJudgmentTransferred: false, feedbackOrApprovalTransferred: false };
    }
    if (input.audioObservations) {
      const observations = [];
      for (const observation of input.audioObservations) {
        const cues = observation.cueIds.map(cueId => directorFilmEdit(value).audioMix?.cues.find(cue => cue.cueId === cueId));
        if (cues.some(cue => !cue)) throw fail(409, 'Observer records must retain exact current cue identities.', 'director_film_audio_observation_stale');
        if (!observation.measurementReference) {
          if (observation.sourceRevision !== resolved.sourceRevision || !directorFilmRangeCovers(resolved.range, observation.range))
            throw fail(409, 'Observer declarations must refer to this exact current source revision and target range.', 'director_film_audio_observation_stale');
          observations.push(copy(observation)); continue;
        }
        const technical = audioMeasurements.verify({ projectId: id, environmentId: value.environmentId, observation });
        const videoAudio = technical.source.kind === 'video-audio' && resolved.source.kind === 'asset' && technical.source.assetId === resolved.source.assetId;
        const cueAudio = cues.length > 0 && cues.every(cue => digest(cue.source) === digest(technical.source)
          && cue.sourceRevision === technical.sourceRevision && directorFilmRangeCovers({ start: cue.sourceIn, end: cue.sourceOut }, technical.range));
        if (!videoAudio && !cueAudio || cues.length > 0 && !cueAudio)
          throw fail(409, 'The measurement must bind this exact registered video audio stream and every cited cue must use that same source revision and range.', 'director_film_audio_measurement_invalid',
            { measurementIssue: { field: 'source', reason: 'target-mismatch', nextAction: 'read-issued-measurement-citation' } });
        if (typeof media.probeAudio !== 'function') throw fail(503, 'Current registered audio inspection is unavailable.', 'director_film_audio_unavailable');
        const measured = await media.probeAudio(value.environmentId, { source: technical.source, sourceRevision: technical.sourceRevision });
        if ((measured.sourceRevision || measured.revision) !== technical.sourceRevision || !Number.isFinite(measured.duration)
          || technical.range.end > measured.duration || measured.sampleRate !== technical.coverage.sampleRate)
          throw fail(409, 'The issued measurement audio source changed or no longer covers its exact sample range.', 'director_film_audio_observation_stale');
        observations.push({ ...copy(observation), serverMeasurement: { ...technical, association: {
          kind: videoAudio ? 'same-registered-video-audio-stream' : 'retained-audio-cues', cueIds: copy(observation.cueIds),
          targetSource: copy(resolved.source), targetSourceRevision: resolved.sourceRevision, targetRange: copy(resolved.range),
          measurementClock: 'decoded-audio-first-sample', targetTemporalCoverage: 'not-established-by-technical-measurement' } } });
      }
      record.audioObservations = { schemaVersion: 1, acceptancePolicy: 'production-observation-not-user-substitute',
        verification: observations.some(item => item.serverMeasurement) ? 'contains-server-verified-technical-measurements-not-consumption'
          : 'client-declared-observation-not-verified-consumption', items: observations };
    }
    record.requestTrace = directorRequestTrace(value);
    record.completionContext = repairs.context(value, resolved);
    if (appliedGuidance) record.appliedGuidance = copy(appliedGuidance);
    if (input.repairDecisions) record.repairDecisions = copy(input.repairDecisions);
    if (input.repairs) record.repairs = copy(input.repairs);
    const completionImpact = repairs.impact(value, resolved, preparedItems);
    if (completionImpact) record.completionImpact = completionImpact;
    if (resolved.executionHistory) record.executionHistory = copy(resolved.executionHistory);
    let settlement;
    if (input.feedbackResolutions) {
      try { settlement = await actions.prepareFeedbackResolutions(value, input.feedbackResolutions,
        { review: record, reviewRevision: input.expectedRevision + 1, actor }); record.feedbackResolution = settlement.receipt; }
      catch (error) { record.feedbackResolution = { status: 'blocked',
        scope: 'original-explicit-feedback-links-not-current-validity-or-artwork-acceptance',
        reasonCode: /^director_film_[a-z0-9_]+$/.test(error.code || '') ? error.code : 'director_film_feedback_resolution_blocked',
        feedbackIds: input.feedbackResolutions.map(item => item.feedbackId), reviewId: record.id,
        nextAction: 'The observation was retained unchanged. Inspect the current whole review and exact pending feedback; do not infer resolution or artwork approval.' }; }
    }
    const latest = project(id);
    if (settlement) latest.authoring.film = { ...directorFilmEdit(latest), nextActions: settlement.nextActions };
    const assertReuseCurrent = () => {
      if (!visualReuse) return;
      const latestPrior = db.prepare("SELECT payload FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.basisFingerprint')=? AND json_extract(payload,'$.target')=? ORDER BY rowid DESC LIMIT 1")
        .get(id, priorVisualReview.basisFingerprint, JSON.stringify(priorVisualReview.target));
      if (!latestPrior || digest(JSON.parse(latestPrior.payload)) !== digest(priorVisualReview))
        throw fail(409, 'The prior visual judgment changed during comparison. Use current exact evidence.', 'director_film_visual_reuse_unavailable');
      for (const expected of [visualReuse.previous, visualReuse.current]) {
        const actual = read('operations', expected.renderOperationId, id);
        if (actual.status !== 'succeeded' || actual.result?.sourceRevision !== expected.sourceRevision || digest(actual.result?.source) !== digest(expected.source)
          || actual.snapshot.reviewCriteriaFingerprint !== record.reviewCriteriaFingerprint)
          throw fail(409, 'A retained visual source/render changed during comparison.', 'director_film_visual_reuse_unavailable');
      }
    };
    if (visualReuse) {
      assertReuseCurrent();
      await media.readRendered(read('operations', priorVisualReview.target.operationId, id));
      await media.readRendered(resolved.render);
    }
    const response = mutation(latest, input, 'review', original, () => { save('reviews', record); if (settlement) actions.persist(settlement.decisions); }, actor, null, assertReuseCurrent);
    return reviewResponse(response, response.reused ? undefined : record);
  }
  async function prepareRevisionFeedback(value, selection, requestId, actor) {
    if (!selection) return null;
    const edit = directorFilmEdit(value), existing = selection.existingFeedbackId ? read('feedback', selection.existingFeedbackId, value.id) : null;
    const delivery = read('deliveries', existing?.deliveryId || selection.deliveryId, value.id);
    if (edit.currentDeliveryId !== delivery.id || !existing && (selection.renderOperationId !== delivery.renderOperationId || selection.sourceRevision !== delivery.sourceRevision))
      throw fail(409, 'Bind this revision request to the exact currently presented version.', 'director_film_feedback_version_stale');
    const op = acceptance.exactRender(value, delivery.renderOperationId), output = await media.readRendered(op);
    if (output.assetId !== delivery.assetId || output.sourceRevision !== delivery.sourceRevision || digest(output.source) !== digest(delivery.source))
      throw fail(409, 'The presented source changed before revision admission.', 'director_film_feedback_version_stale');
    const pending = item => edit.nextActions.some(action => action.id === item.id && action.feedbackId === item.id
      && action.state !== 'withdrawn' && !actions.isResolvedAction(value, action));
    if (existing && !pending(existing)) throw fail(409, 'Reuse only an existing unresolved feedback task from this exact version.', 'director_film_feedback_not_pending');
    const matching = existing || db.prepare("SELECT payload FROM director_external_feedback WHERE project_id=? AND json_extract(payload,'$.deliveryId')=? ORDER BY rowid DESC")
      .all(value.id, delivery.id).map(row => JSON.parse(row.payload)).find(item => pending(item)
        && directorFilmActorKey(item.actor) === directorFilmActorKey(sanitizeMcpActor(actor)) && item.text === selection.text && item.time === (selection.time ?? null));
    const at = matching?.location || (selection.time === undefined ? null : directorFilmLocate(delivery, selection.time));
    if (!matching && selection.time !== undefined && !at) throw fail(400, 'Choose a feedback time inside this exact delivered version.');
    const record = matching || { id: randomUUID(), requestId, projectId: value.id, deliveryId: delivery.id,
      renderOperationId: delivery.renderOperationId, sourceRevision: delivery.sourceRevision, text: selection.text, time: selection.time ?? null,
      location: at, createdAt: stamp(), actor: sanitizeMcpActor(actor) || null, source: 'client-declared-inline-edit-feedback', humanAttestationVerifiedByServer: false };
    return { record, created: !matching, reference: { feedbackId: record.id, actionId: record.id, deliveryId: delivery.id,
      renderOperationId: delivery.renderOperationId, sourceRevision: delivery.sourceRevision, created: !matching, reused: Boolean(matching),
      scope: 'revision-intent-linked-before-edit-admission-not-proof-of-repair-or-user-acceptance' } };
  }
  async function editSave(id, body, actor) {
    supported(); const { input, original, reused } = parsed(directorMcpFilmEditSchema, id, body, 'edit');
    if (reused) { const impacts = db.prepare('SELECT id FROM director_external_film_impacts WHERE id=? AND project_id=?').get(input.requestId, id)
      ? impactGet(id, input.requestId) : { available: false, reason: 'older-edit-has-no-retained-impact-manifest', originalsPreserved: true };
      return { ...reused, impacts, ...(impacts.revisionFeedback ? { revisionFeedback: copy(impacts.revisionFeedback) } : {}) }; }
    return applyEdit(id, input, original, actor);
  }
  async function narrationBind(id, body, actor) {
    supported(); const input = directorTimingRun('validation', { projectId: id }, () => parseDirectorFilmNarration(body)), original = JSON.stringify(body);
    directorTimingLinks({ projectId: id, requestId: input.requestId });
    const reused = replay(input.requestId, digest({ kind: 'film-narration-bind', projectId: id, input: JSON.parse(original) }));
    if (reused) { const impacts = impactGet(id, input.requestId); return { ...reused, impacts, narration: copy(impacts.narrationBinding) }; }
    const before = current(id, input.expectedRevision), authored = prepareDirectorFilmNarration(before, input);
    const observed = await verifyDirectorMcpReferenceSources(authored.project, readSourceImage);
    if (digest(observed) !== digest(before.authoring.referenceReceipts)) throw fail(409, 'The exact original cached references changed.', 'director_external_reference_changed');
    const concurrent = replay(input.requestId, digest({ kind: 'film-narration-bind', projectId: id, input: JSON.parse(original) }));
    if (concurrent) { const impacts = impactGet(id, input.requestId); return { ...concurrent, impacts, narration: copy(impacts.narrationBinding) }; }
    current(id, input.expectedRevision);
    return applyEdit(id, authored.input, original, actor, { ...authored, before });
  }
  const applyEdit = (id, input, original, actor, authored) => directorTimingRun('edit-compose', { projectId: id, requestId: input.requestId }, () => applyEditInner(id, input, original, actor, authored));
  async function applyEditInner(id, input, original, actor, authored) {
    const value = authored?.project || current(id, input.expectedRevision), revisionFeedback = await prepareRevisionFeedback(value, input.revisionFeedback, input.requestId, actor), placements = [];
    for (const placement of input.placements) {
      const op = generation(id, placement.operationId, 'placements.operationId'); if (op.shotId !== placement.shotId || !value.plan?.shots?.some(shot => shot.id === placement.shotId)) throw fail(409, 'Each placement must use a candidate from its saved shot.');
      const source = candidateSource(op), measured = await probeSource(value.environmentId, { source, sourceRevision: placement.sourceRevision });
      if (!directorFilmRangeCovers({ start: 0, end: measured.duration }, { start: placement.sourceIn, end: placement.sourceOut })) throw fail(400, 'Keep trims strictly inside actual source duration.');
      placements.push({ ...placement, source });
    }
    const audioSourceReceipts = [];
    const audioMix = await validateDirectorFilmAudio({ project: value,
      audioMix: input.audioMix === undefined ? directorFilmEdit(value).audioMix : input.audioMix,
      duration: placements.reduce((total, item) => total + item.sourceOut - item.sourceIn, 0),
      probeAudio: typeof media.probeAudio === 'function' ? async (environmentId, selected) => {
        let measured;
        try { measured = await media.probeAudio(environmentId, selected); }
        catch (error) { if (authored && selected.source.assetId === authored.binding.source.assetId && [404, 409].includes(error.statusCode)) throw narrationInputError('cue.sourceRevision', 'source-changed'); throw error; }
        if (authored && selected.source.assetId === authored.binding.source.assetId && (measured.sourceRevision || measured.revision) !== selected.sourceRevision) throw narrationInputError('cue.sourceRevision', 'source-changed');
        if (authored && selected.source.assetId === authored.binding.source.assetId && authored.binding.sourceRange.end > measured.duration + 1e-6)
          throw narrationInputError('cue.sourceOut', 'source-range-exceeded');
        audioSourceReceipts.push({ source: copy(selected.source), sourceRevision: measured.sourceRevision || measured.revision,
          duration: measured.duration, sampleRate: measured.sampleRate ?? null, channels: measured.channels ?? null,
          verification: 'registered-source-bytes-and-audio-stream-only', attribution: 'client-declared-not-proven-by-source-inspection' });
        return measured;
      } : undefined });
    assertDirectorSoundMix(value, audioMix, { final: false, duration: placements.reduce((total, item) => total + item.sourceOut - item.sourceIn, 0) });
    await repairs.validate(value, input, repairs.editEffects(value, placements, audioMix));
    const concurrent = replay(input.requestId, digest({ kind: authored ? 'film-narration-bind' : 'film-edit', projectId: id, input: JSON.parse(original) }));
    if (concurrent) { const impacts = impactGet(id, input.requestId); return { ...concurrent, impacts,
      ...(authored ? { narration: copy(impacts.narrationBinding) } : {}), ...(impacts.revisionFeedback ? { revisionFeedback: copy(impacts.revisionFeedback) } : {}) }; }
    current(id, input.expectedRevision);
    const latest = authored ? copy(authored.project) : project(id), before = authored ? copy(authored.before) : copy(latest), old = directorFilmEdit(latest);
    latest.authoring.film = { ...old, editVersion: old.editVersion + 1, placements,
      ...(audioMix !== undefined ? { audioMix, audioSourceReceipts, audioAcceptancePolicy: 'user-accepts-exact-result-v1' } : {}), lastEditImpactId: input.requestId };
    if (revisionFeedback?.created) latest.authoring.film.nextActions = [...old.nextActions, { id: revisionFeedback.record.id,
      feedbackId: revisionFeedback.record.id, target: revisionFeedback.record.location?.placementId || 'film', purpose: 'Read the exact saved user feedback.',
      state: 'awaiting-ai', nextAction: 'Apply this retained revision intent, finish the current review, and resolve this exact feedback before asking for final acceptance.' }];
    const changed = directorFilmRenderFingerprint(before) !== directorFilmRenderFingerprint(latest);
    if (changed) Object.assign(latest.authoring.film, { currentRenderOperationId: null, currentDeliveryId: null,
      nextActions: [...latest.authoring.film.nextActions.filter(item => !directorFilmAutomaticAction(item)),
        { id: 'review-current-edit', target: 'film', purpose: input.reason, state: 'awaiting-ai', nextAction: 'Read this edit impact, preserve good originals, then inspect changed uses, actual boundaries and the whole new output.' }] });
    function* records(table) { for (const row of db.prepare(`SELECT payload FROM ${table} WHERE project_id=? ORDER BY rowid`).iterate(id)) yield JSON.parse(row.payload); }
    const manifest = directorFilmEditImpact({ before, after: latest, requestId: input.requestId, reason: input.reason, createdAt: stamp(), actor: sanitizeMcpActor(actor) || null,
      reviews: records(tables.reviews), renders: records(tables.operations), deliveries: records(tables.deliveries), generations: records('director_external_operations') });
    if (revisionFeedback) manifest.header.revisionFeedback = copy(revisionFeedback.reference);
    if (authored) manifest.header.narrationBinding = copy(authored.binding);
    const response = mutation(latest, input, authored ? 'narration-bind' : 'edit', original, () => {
      if (revisionFeedback?.created) save('feedback', revisionFeedback.record);
      save('impacts', manifest.header);
      const insert = db.prepare('INSERT INTO director_external_film_impact_items(impact_id,project_id,item_index,payload) VALUES(?,?,?,?)');
      manifest.items.forEach((item, index) => insert.run(input.requestId, id, index, JSON.stringify(item)));
    }, actor);
    const impacts = impactGet(id, input.requestId);
    return { ...response, impacts, ...(authored ? { narration: copy(impacts.narrationBinding) } : {}), ...(impacts.revisionFeedback ? { revisionFeedback: copy(impacts.revisionFeedback) } : {}) };
  }
  function impactGet(id, impactId, { offset = 0, limit = 20 } = {}) {
    project(id, { includeDeleted: true }); const header = read('impacts', impactId, id);
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose a bounded exact edit impact page.');
    const items = db.prepare('SELECT payload FROM director_external_film_impact_items WHERE impact_id=? AND project_id=? ORDER BY item_index LIMIT ? OFFSET ?')
      .all(impactId, id, limit, offset).map(row => JSON.parse(row.payload));
    const nextOffset = offset + items.length < header.total ? offset + items.length : null;
    return size({ ...header, items, offset, limit, hasMore: nextOffset !== null, nextOffset, truncated: offset > 0 || nextOffset !== null, fullManifestRetained: true,
      readReference: { projectId: id, kind: 'impact', recordId: impactId, offset: nextOffset ?? offset, limit },
      pageNote: nextOffset === null ? 'This page reaches the end of this immutable exact impact list.' : 'This page is partial. Follow nextOffset; totals include all retained impact items.' });
  }
  function emit(op) { try { onActivity({ kind: 'director-operation', data: { id: op.id, operationId: op.id, projectId: op.projectId, title: op.title, status: op.status, phase: op.phase, createdAt: op.createdAt, updatedAt: op.updatedAt, finishedAt: op.finishedAt || '', cancelRequested: op.cancelRequested } }); } catch { /* SQL is authoritative. */ } }
  function updateOperation(id, callback) { if (closing) return read('operations', id); const op = directorTimingRun('save', { operationId: id, renderId: id }, () => transaction(() => { const value = read('operations', id); directorTimingLinks({ projectId: value.projectId, requestId: value.requestId }); callback(value); value.statusVersion++; value.updatedAt = stamp(); if (!active.has(value.status)) value.finishedAt ||= value.updatedAt; save('operations', value); return value; })); emit(op); return op; }
  function observe(id, observation) { return updateOperation(id, op => {
    if (!active.has(op.status)) return;
    if (!observation || !['queued', 'running', 'canceling', 'succeeded', 'failed', 'canceled', 'unknown'].includes(observation.status)) throw fail(502, 'The render owner returned an invalid observation.');
    if (observation.receipt) {
      if (op.receipt && digest(op.receipt) !== digest(observation.receipt)) throw fail(409, 'The exact render receipt changed.'); op.receipt = copy(observation.receipt);
    }
    if (observation.result) op.result = copy(observation.result);
    op.status = op.cancelRequested && active.has(observation.status) && observation.status !== 'unknown' ? 'canceling' : observation.status;
    op.phase = op.status; op.error = observation.error ? { code: String(observation.error.code || 'director_film_render_unknown').slice(0, 120), message: 'Inspect the exact retained render owner.' } : null;
  }); }
  function schedule(id, dispatch = false) { if (closing || timers.has(id) || workers.has(id)) return;
    const timer = setTimeout(() => { timers.delete(id); void worker(id, dispatch); }, dispatch ? 0 : Math.max(50, pollMs)); timer.unref?.(); timers.set(id, timer); }
  async function worker(id, dispatch) {
    if (closing || workers.has(id)) return;
    const task = (async () => { let op = read('operations', id); if (!active.has(op.status)) return;
      directorTimingLinks({ projectId: op.projectId, requestId: op.requestId, operationId: op.id, renderId: op.id });
      try {
        let observation;
        if (dispatch && op.phase === 'accepted' && !op.cancelRequested) observation = await media.startRender(op, { onPrepared: async () => { open(); return updateOperation(id, next => { if (next.cancelRequested) throw fail(409, 'The exact render was canceled.'); next.dispatchPrepared = true; next.status = 'running'; next.phase = 'render-prepared'; }); } });
        else observation = op.cancelRequested ? await media.cancelRender(op) : await media.inspectRender(op);
        if (closing) return;
        if (observation.status === 'succeeded') {
          updateOperation(id, next => { if (observation.receipt) next.receipt = copy(observation.receipt); next.result = copy(observation.result); next.phase = 'render-complete-saving'; });
          op = read('operations', id); observation = await media.saveRender(op);
          if (closing) return;
          if (observation.status === 'succeeded' && !observation.result?.assetId) throw fail(502, 'Rendered Film has no exact saved asset receipt.');
        }
        observe(id, observation);
      } catch { if (!closing) updateOperation(id, next => { if (!active.has(next.status)) return; next.status = 'unknown'; next.phase = 'render-owner-inspection-required'; next.error = { code: 'director_film_render_unknown', message: 'Inspect this exact render; do not create another operation to recover it.' }; }); }
    })();
    workers.set(id, task); try { await task; } finally { workers.delete(id); if (!closing && active.has(read('operations', id).status)) schedule(id); }
  }
  async function render(id, body, actor) {
    supported(); const { input, original, reused } = parsed(directorMcpFilmRenderSchema, id, body, 'render'); if (reused) return reused;
    const value = current(id, input.expectedRevision), edit = directorFilmEdit(value); if (!edit.placements.length) throw fail(409, 'Save the explicit Film placements first.');
    assertDirectorFilmRenderPreparation(value);
    assertDirectorSoundMix(value, edit.audioMix, { final: directorProductionComplete(value), requireBoundOriginal: true, duration: edit.placements.reduce((total, item) => total + item.sourceOut - item.sourceIn, 0) });
    if (edit.audioMix !== undefined) await validateDirectorFilmAudio({ project: value, audioMix: edit.audioMix,
      duration: edit.placements.reduce((total, item) => total + item.sourceOut - item.sourceIn, 0),
      probeAudio: typeof media.probeAudio === 'function' ? (...args) => media.probeAudio(...args) : undefined });
    await repairs.validate(value, input, { kind: 'render' });
    if (db.prepare("SELECT id FROM director_external_film_operations WHERE project_id=? AND status IN ('queued','running','canceling','unknown')").get(id)) throw fail(409, 'Inspect the active or unknown Film render before admitting another.', 'director_film_render_active');
    const snapshot = { schemaVersion: 1, projectId: id, environmentId: value.environmentId, renderPlanFingerprint: directorFilmRenderFingerprint(value),
      reviewCriteriaFingerprint: digest(directorFilmCriteria(value)),
      clips: edit.placements.map(item => ({ placementId: item.id, shotId: item.shotId, candidateOperationId: item.operationId, source: item.source, sourceRevision: item.sourceRevision, sourceIn: item.sourceIn, sourceOut: item.sourceOut })),
      ...(edit.audioMix !== undefined ? { audioMix: copy(edit.audioMix) } : {}), options: input.options };
    const compiled = await media.compileRender(snapshot), now = stamp(), op = { id: randomUUID(), requestId: input.requestId, projectId: id, title: value.name, snapshot, snapshotFingerprint: digest(snapshot), compiled,
      status: 'queued', statusVersion: 1, phase: 'accepted', dispatchPrepared: false, cancelRequested: false, receipt: null, result: null, error: null, actor: sanitizeMcpActor(actor) || null, createdAt: now, updatedAt: now };
    directorTimingLinks({ operationId: op.id, renderId: op.id });
    const latest = project(id); latest.authoring.film = { ...directorFilmEdit(latest), currentRenderOperationId: op.id, currentDeliveryId: null };
    const response = mutation(latest, input, 'render', original, () => save('operations', op), actor, op.id, () => {
      if (db.prepare("SELECT id FROM director_external_film_operations WHERE project_id=? AND status IN ('queued','running','canceling','unknown')").get(id)) throw fail(409, 'Another render already owns this Film.');
    });
    if (response.reused) return response; emit(op); schedule(op.id, true); return { ...response, operation: operationReference(op) };
  }
  function operationGet(id, operationId) { project(id, { includeDeleted: true }); const op = read('operations', operationId, id); if (active.has(op.status)) schedule(op.id); return size({ operation: { ...copy(op), ...operationReference(op) } }); }
  function cancel(id, operationId, body, actor) {
    open(); const kind = 'cancel:' + operationId, { input, original, reused } = parsed(directorMcpFilmCancelSchema, id, body, kind); if (reused) return reused;
    const value = current(id, input.expectedRevision); read('operations', operationId, id);
    const response = mutation(value, input, kind, original, () => { const op = read('operations', operationId, id); if (!active.has(op.status)) return;
      op.cancelRequested = true; op.updatedAt = stamp(); op.statusVersion++; if (op.phase === 'accepted' && !op.dispatchPrepared) { op.status = 'canceled'; op.phase = 'canceled-before-render'; } else if (op.status !== 'unknown') op.status = 'canceling'; save('operations', op); }, actor, operationId);
    schedule(operationId); return { ...response, operation: operationReference(read('operations', operationId, id)) };
  }
  async function saveRendered(id, operationId, body, actor) {
    supported(); const kind = 'save:' + operationId, { input, original, reused } = parsed(directorMcpFilmSaveSchema, id, body, kind);
    if (reused) return reused;
    current(id, input.expectedRevision); const op = read('operations', operationId, id), inspected = await media.inspectRender(op);
    if (inspected.status !== 'succeeded') throw fail(409, 'The exact rendered file is not proven available. Preserve its operation without rendering again.');
    const observed = await media.saveRender(op);
    if (!['succeeded', 'failed'].includes(observed.status) || observed.status === 'succeeded' && !observed.result?.assetId) throw fail(502, 'The exact Film save returned no retained asset outcome.');
    const response = mutation(project(id), input, kind, original, () => {
      const latest = read('operations', operationId, id);
      if (latest.status === 'succeeded' && latest.result?.assetId && observed.status !== 'succeeded') return;
      if (latest.receipt && observed.receipt && digest(latest.receipt) !== digest(observed.receipt)) throw fail(409, 'The exact render save receipt changed.');
      latest.status = observed.status; latest.phase = observed.status === 'succeeded' ? 'saved-unreviewed' : 'asset-save-failed'; latest.statusVersion++;
      latest.result = copy(observed.result); latest.error = observed.status === 'failed' ? { code: 'director_film_asset_save_failed', message: 'The rendered original was preserved; retry this exact save.' } : null;
      latest.updatedAt = stamp(); save('operations', latest);
    }, actor, operationId);
    return { ...response, operation: operationReference(read('operations', operationId, id)) };
  }
  async function deliver(id, body, actor) { supported(); return acceptance.present(id, body, actor); }
  function locate(id, deliveryId, time) { project(id, { includeDeleted: true }); const delivery = read('deliveries', deliveryId, id), result = directorFilmLocate(delivery, time); if (!result) throw fail(400, 'Choose a time inside this exact delivered film.'); return result; }
  function feedback(id, body, actor) {
    open(); const { input, original, reused } = parsed(directorMcpFilmFeedbackSchema, id, body, 'feedback');
    if (reused) { const retained = reused.records.find(item => item.kind === 'feedback');
      return { ...reused, ...(retained ? { feedback: read('feedback', retained.id, id) } : {}) }; }
    const value = current(id, input.expectedRevision), delivery = read('deliveries', input.deliveryId, id), at = input.time === undefined ? null : directorFilmLocate(delivery, input.time);
    if (input.time !== undefined && !at) throw fail(400, 'Choose a feedback time inside the exact delivered version.');
    const film = directorFilmEdit(value);
    const duplicate = film.currentDeliveryId === delivery.id && db.prepare("SELECT payload FROM director_external_feedback WHERE project_id=? AND json_extract(payload,'$.deliveryId')=? ORDER BY rowid DESC")
      .all(id, delivery.id).map(row => JSON.parse(row.payload)).find(item => item.text === input.text && item.time === (input.time ?? null)
        && directorFilmActorKey(item.actor) === directorFilmActorKey(sanitizeMcpActor(actor))
        && film.nextActions.some(action => action.id === item.id && action.feedbackId === item.id && action.state !== 'withdrawn' && !actions.isResolvedAction(value, action)));
    if (duplicate) throw fail(409, 'Reuse the exact pending feedback instead of registering the same request under another identity.', 'director_film_feedback_duplicate', {
      projectId: id, currentRevision: value.revision, requestId: input.requestId, existingFeedbackId: duplicate.id,
      deliveryId: delivery.id, renderOperationId: delivery.renderOperationId, sourceRevision: delivery.sourceRevision, requestCommitted: false,
      reuseReference: { toolName: 'awiw_app_director_film_record_get', arguments: { projectId: id, kind: 'feedback', recordId: duplicate.id } },
    });
    const record = { id: randomUUID(), requestId: input.requestId, projectId: id, deliveryId: delivery.id, text: input.text, time: input.time ?? null, location: at, createdAt: stamp(), actor: sanitizeMcpActor(actor) || null };
    value.authoring.film = { ...film, nextActions: [...film.nextActions, { id: record.id, feedbackId: record.id, target: at?.placementId || 'film', purpose: 'Read the exact saved user feedback.', state: 'awaiting-ai', nextAction: 'Preserve this result and connect the requested revision, changed result and required reassessment before reporting the request as handled.' }] };
    return { ...mutation(value, input, 'feedback', original, () => save('feedback', record), actor), feedback: record };
  }
  async function handle({ method, path, body = {}, query, actor, operationExecution }) {
    const measurementPath = /^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/audio\/measurements\/([a-fA-F0-9-]{36})$/.exec(path);
    const match = measurementPath ? [path, measurementPath[1], 'audio', 'measurements', measurementPath[2]]
      : /^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/(film|narration|audio|evidence|judgments|edit|renders|deliver|feedback|feedback-withdrawals|client-feedback-withdrawal|approval|approval-requests|client-approval|approvals|next-actions|next-action-decisions|film-operations|deliveries|candidates|candidate-sources|references|impacts)(?:\/([^/]+))?(?:\/(parts|cancel|save|locate)(?:\/(\d+))?)?$/.exec(path);
    if (!match) return null;
    const [id, action, recordId, sub, part] = match.slice(1), values = query?.entries ? Object.fromEntries(query.entries()) : query || {};
    const checked = fields => { if (Object.keys(values).some(key => !fields.includes(key))) throw fail(400, 'Use only the exact Film query fields.'); };
    const pagination = () => ({ offset: values.offset === undefined ? 0 : Number(values.offset), limit: values.limit === undefined ? 10 : Number(values.limit) });
    // Return the same authoritative read projection after decisive records,
    // without running its suggested work or inventing a client judgment.
    const continueResponse = async response => {
      try {
        const film = await currentState(id, { actor });
        return size({ ...response, film, continuation: { ...copy(film.continuation),
          ...(response.receipt ? { originalReceipt: copy(response.receipt) } : {}),
          ...(response.operation ? { originalOperationId: response.operation.id } : {}) } });
      } catch (error) {
        const safe = directorMcpPublicError(error, { path: `/api/director/mcp/projects/${id}/film`, status: error.statusCode || 503 });
        // Preserve committed receipt/operation history, never stale readiness
        // from the synchronous pre-inspection mutation projection.
        const { film: retainedFilm, ...retained } = response;
        return size({ ...retained, ...(retainedFilm ? { film: {
          projectId: id, completed: false, approvalAvailable: false, reviewStage: 'blocked',
          currentOutput: { status: 'inspection-failed', valid: false, accessible: null, revisionMatches: null },
          retainedStateAvailable: true, currentStateReadRequired: true,
        } } : {}), continuation: {
          ...directorFilmWorkflowContinuation({ projectId: id, currentSnapshot: false }),
          ownerResponseRetained: true, stateRead: { status: 'unavailable', code: safe?.code || 'director_film_inspection_unavailable' },
          ...(response.receipt ? { originalReceipt: copy(response.receipt) } : {}),
          ...(response.operation ? { originalOperationId: response.operation.id } : {}) } });
      }
    };
    if (method === 'POST' && action === 'narration' && recordId === 'bind' && !sub) {
      checked([]); return { data: await continueResponse(await narrationBind(id, body, actor)) };
    }
    if (method === 'GET') {
      if (action === 'audio' && recordId === 'measurements' && sub && part === undefined) {
        checked([]); return { data: await audioMeasurementGet(id, sub) };
      }
      if (action === 'audio' && recordId === 'source' && !sub) {
        checked(['assetId', 'sourceKind', 'sourceRevision']); const value = project(id);
        const selection = parseDirectorMcp(z.strictObject({ assetId: identity.max(128), sourceKind: z.enum(['asset', 'video-audio']).default('asset'), sourceRevision: hash.optional() }), values);
        if (typeof media.probeAudio !== 'function') throw fail(503, 'Registered audio inspection is unavailable.', 'director_film_audio_unavailable');
        return { data: size({ ...await media.probeAudio(value.environmentId, { source: { kind: selection.sourceKind, assetId: selection.assetId },
          ...(selection.sourceRevision ? { sourceRevision: selection.sourceRevision } : {}) }),
        attribution: 'registered-source-bytes-and-audio-stream-only-not-creative-provenance', completed: false }) };
      }
      if (action === 'audio' && recordId === 'measure' && !sub) {
        try {
        checked(['assetId', 'sourceKind', 'sourceRevision', 'start', 'end']); const value = project(id);
        const selection = parseDirectorMcp(z.strictObject({ assetId: identity.max(128), sourceKind: z.enum(['asset', 'video-audio']).default('asset'), sourceRevision: hash,
          range: range.refine(item => item.end - item.start <= 120) }),
        { assetId: values.assetId, sourceKind: values.sourceKind, sourceRevision: values.sourceRevision, range: { start: Number(values.start), end: Number(values.end) } });
        if (typeof media.measureAudio !== 'function') throw fail(503, 'Audio signal inspection is unavailable.', 'director_film_audio_unavailable');
        const source = { kind: selection.sourceKind, assetId: selection.assetId };
        const measured = await media.measureAudio(value.environmentId, { source, sourceRevision: selection.sourceRevision, range: selection.range });
        supported(); const latest = current(id, value.revision);
        if (latest.deletedAt || latest.environmentId !== value.environmentId) throw fail(409, 'This Film changed or was removed before measurement receipt issuance.', 'director_film_audio_measurement_invalid');
        return { data: size(audioMeasurementResponse(latest, directorTimingRun('save', { projectId: id }, () => audioMeasurements.issue({ projectId: id, environmentId: value.environmentId, source,
          sourceRevision: selection.sourceRevision, range: selection.range, result: measured, actor: sanitizeMcpActor(actor) || null })))) };
        } catch (error) {
          if (error.statusCode === 400) throw fail(400, 'Read the exact current Film audio measurement template and source revision; do not guess or repeat the invalid request.', 'director_film_audio_measure_request_invalid');
          throw error;
        }
      }
      if (action === 'film' && !recordId) { checked(['kind', 'offset', 'limit']); return { data: values.kind ? page(id, values.kind, pagination()) : await currentState(id, { actor }) }; }
      if (action === 'evidence' && recordId && !sub) { checked(['offset', 'limit']); return { data: evidenceGet(id, recordId, { ...pagination(), actor }) }; }
      if (action === 'evidence' && recordId && sub === 'parts' && part !== undefined) {
        checked(['partIndices']);
        if (values.partIndices === undefined) return { data: await evidencePart(id, recordId, Number(part), actor) };
        if (typeof values.partIndices !== 'string' || !/^(?:0|[1-9]\d*)(?:,(?:0|[1-9]\d*)){0,3}$/.test(values.partIndices))
          throw fail(400, 'Choose one to four distinct ascending evidence part indices.', 'director_film_evidence_batch_invalid');
        const indices = values.partIndices.split(',').map(Number);
        if (indices[0] !== Number(part)) throw fail(400, 'The first batch part must match this exact read path.', 'director_film_evidence_batch_invalid');
        return { data: await evidenceParts(id, recordId, indices, actor) };
      }
      if (action === 'film-operations' && recordId && !sub) { checked([]); return { data: await continueResponse(operationGet(id, recordId)) }; }
      if (action === 'candidates' && recordId && !sub) { checked([]); project(id); return { data: size(read('candidates', recordId, id)) }; }
      if (action === 'candidate-sources' && recordId && !sub) { checked([]); return { data: await candidateSourceGet(id, recordId) }; }
      if (action === 'references' && recordId && !sub) { checked([]); return { data: size(references.get(id, recordId)) }; }
      if (action === 'next-action-decisions' && recordId && !sub) { checked([]); project(id, { includeDeleted: true }); return { data: size(read('decisions', recordId, id)) }; }
      if (action === 'impacts' && recordId && !sub) { checked(['offset', 'limit']); return { data: impactGet(id, recordId, pagination()) }; }
      if (action === 'deliveries' && recordId && sub === 'locate') { checked(['time']); return { data: locate(id, recordId, Number(values.time)) }; }
      if (action === 'judgments' && recordId && !sub) { checked(['offset', 'limit']); project(id, { includeDeleted: true });
        const value = read('reviews', recordId, id), { offset, limit } = pagination();
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose an exact judgment item page.');
        return { data: size({ ...value, items: value.items.slice(offset, offset + limit), profile: { ...value.profile, items: value.profile.items.slice(offset, offset + limit) }, itemPage: { offset, limit, total: value.items.length } }) };
      }
      if (['deliveries', 'feedback', 'approvals'].includes(action) && recordId && !sub) { checked([]); project(id, { includeDeleted: true }); return { data: size(read(action, recordId, id)) }; }
    }
    if (method === 'POST') {
      checked([]);
      if (action === 'film-operations' && recordId && sub === 'cancel') return { data: cancel(id, recordId, body, actor) };
      if (action === 'film-operations' && recordId && sub === 'save') return { data: await continueResponse(await saveRendered(id, recordId, body, actor)) };
      if (!recordId) {
        if (action === 'evidence') return { status: 201, data: await evidencePrepare(id, body, actor) };
        if (action === 'judgments') return { data: await continueResponse(await reviewSave(id, body, actor)) };
        if (action === 'edit') return { data: await continueResponse(await editSave(id, body, actor)) };
        if (action === 'renders') return { status: 202, data: await continueResponse(await render(id, body, actor)) };
        if (action === 'deliver') return { data: await continueResponse(await deliver(id, body, actor)) };
        if (action === 'feedback') return { data: await continueResponse(feedback(id, body, actor)) };
        if (action === 'approval') return { data: await acceptance.approve(id, body, actor) };
        if (action === 'approval-requests') return { data: await acceptance.approve(id, body, actor, { requestOnly: true }) };
        if (action === 'client-approval') return { data: await acceptance.approve(id, body, actor, { clientSubmission: true, operationExecution }) };
        if (action === 'feedback-withdrawals') return { data: await withdrawal.withdraw(id, body, actor) };
        if (action === 'client-feedback-withdrawal') return { data: await withdrawal.withdraw(id, body, actor, { clientSubmission: true, operationExecution }) };
        if (action === 'candidates') return { data: await adopt(id, body, actor) };
        if (action === 'references') return { data: await references.prepare(id, body, actor) };
        if (action === 'next-actions') return { data: await continueResponse(await actions.save(id, body, actor)) };
      }
    }
    throw fail(405, 'Use an exact supported Film action and method.');
  }
  const references = createDirectorMcpFilmReferences({ db, schema: directorMcpFilmReferenceSchema, parsed, project, current, mutation, resolveTarget, media });
  const actions = createDirectorMcpFilmActions({ db, schema: directorMcpFilmNextActionsSchema, parsed, current, project, mutation, read, resolveTarget });
  const withdrawal = createDirectorFilmFeedbackWithdrawal({ parsed, current, read, mutation, media, actions });
  const repairs = createDirectorFilmRepairPolicy({ db, resolveTarget, generation, readGuidanceRecipe });
  const acceptance = createDirectorFilmAcceptance({ db, project, current, read, save, parsed, mutation, media, resolveTarget, basis, repairs, actions,
    approvalSchema: directorMcpFilmApprovalSchema, deliverSchema: directorMcpFilmDeliverSchema });
  execution?.setFilmRepairGate?.((value, input) => repairs.validate(value, input, { kind: 'generation', shotId: input.shotId }));
  execution?.setProductionGate?.(async (value, input, actor) => {
    if (value.authoring.production && !value.authoring.soundPlan)
      throw fail(409, 'Save the explicit native sound and cue plan before generating the first scene.', 'director_sound_plan_incomplete');
    const generationAttempts = db.prepare('SELECT count(*) AS total FROM director_external_operations WHERE project_id=? AND json_extract(payload,\'$.shotId\')=? AND id<>?').get(value.id, input.shotId, input.operationId || '').total;
    const production = await assertDirectorProductionGeneration(value, input.shotId, { actor, generationAttempts, operationGet: operationId => generation(value.id, operationId),
      resolveSource: async (selection, op) => { const source = candidateSource(op), actual = await probeSource(value.environmentId, { source, sourceRevision: selection.sourceRevision });
        await resolveProductionAssessment(value, selection, selection.assessment?.reviewId, selection.actor, selection.authority);
        return { source, sourceRevision: actual.sourceRevision || actual.revision }; } }, input.executionInput);
    for (const selection of production.continuityContext?.selections || []) await repairs.validate(value, {}, { kind: 'selection', operationId: selection.operationId,
      source: selection.source, sourceRevision: selection.sourceRevision, range: selection.range });
    return production;
  });
  for (const row of db.prepare("SELECT payload FROM director_external_film_operations WHERE status IN ('queued','running','canceling','unknown')").all()) { const op = JSON.parse(row.payload); if (available) schedule(op.id, op.phase === 'accepted' && !op.cancelRequested); }
  return { available, state, resolveProductionPresentation, validateReferenceChecks: referenceEvidence.validateReferenceChecks,
    currentState: (...args) => track(currentState(...args)), page, impactGet, evidencePrepare: (...args) => track(evidencePrepare(...args)), evidenceGet,
    evidencePart: (...args) => track(evidencePart(...args)), evidenceParts: (...args) => track(evidenceParts(...args)), reviewSave: (...args) => track(reviewSave(...args)),
    editSave: (...args) => track(editSave(...args)), narrationBind: (...args) => track(narrationBind(...args)), render: (...args) => track(render(...args)), operationGet, cancel, deliver: (...args) => track(deliver(...args)), locate, feedback, adopt: (...args) => track(adopt(...args)),
    approve: (...args) => track(acceptance.approve(...args)), approvalRequest: (id, body, actor) => track(acceptance.approve(id, body, actor, { requestOnly: true })),
    clientApprove: (id, body, actor, operationExecution) => track(acceptance.approve(id, body, actor, { clientSubmission: true, operationExecution })),
    feedbackWithdraw: (id, body, actor) => track(withdrawal.withdraw(id, body, actor)),
    clientFeedbackWithdraw: (id, body, actor, operationExecution) => track(withdrawal.withdraw(id, body, actor, { clientSubmission: true, operationExecution })),
    candidateSourceGet: (...args) => track(candidateSourceGet(...args)),
    referencePrepare: (...args) => track(references.prepare(...args)), referenceGet: references.get,
    nextActionsSave: (...args) => track(actions.save(...args)),
    saveRendered: (...args) => track(saveRendered(...args)),
    requestOperation: requestId => { const row = journal.get(requestId); return row?.kind?.startsWith('film-') && row.operation_id ? operationReference(read(row.kind === 'film-adopt' ? 'candidates' : 'operations', row.operation_id, row.project_id)) : undefined; },
    hasActive: id => Boolean(db.prepare("SELECT id FROM director_external_film_operations WHERE project_id=? AND status IN ('queued','running','canceling','unknown')").get(id)),
    activityJobs: () => db.prepare("SELECT payload FROM director_external_film_operations WHERE status IN ('queued','running','canceling','unknown')").all().map(row => { const op = JSON.parse(row.payload); return { ...operationReference(op), title: op.title, phase: op.phase, createdAt: op.createdAt, updatedAt: op.updatedAt }; }),
    handle: input => track(handle(input)),
    async close() { closing = true; for (const timer of timers.values()) clearTimeout(timer); timers.clear(); await Promise.allSettled([...pending]); },
  };
}
