import * as z from 'zod/v4';
import { createHash, randomUUID } from 'node:crypto';
import { isExternalDirector, parseDirectorMcp, verifyDirectorMcpReferenceSources } from './director-mcp-authoring.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { createDirectorMcpFilmReferences } from './director-mcp-film-references.mjs';
import { createDirectorMcpFilmActions, directorFilmAutomaticAction } from './director-mcp-film-actions.mjs';
import { directorFilmEditImpact } from './director-mcp-film-impact.mjs';
import { DIRECTOR_EVIDENCE_METHOD, normalizeDirectorEvidenceRange } from './director-mcp-evidence.mjs';
import { directorRequestTrace } from './director-mcp-requirements.mjs';
import { directorMcpAppliedGuidanceSchema, directorMcpRepairDecisionSchema, assertDirectorMcpAppliedGuidance } from './director-mcp-guidance.mjs';
import { createDirectorFilmRepairPolicy, directorMcpFilmRepairsSchema } from './director-mcp-film-repair.mjs';
import { directorMcpFilmAudioMixSchema, validateDirectorFilmAudio, directorMcpFilmAudioObservationSchema } from './director-mcp-film-audio.mjs';
import { createDirectorMcpAudioMeasurementReceipts } from './director-mcp-audio-measurement-receipts.mjs';
import { directorTimingRun, directorTimingStart, directorTimingLinks } from './director-timing.mjs';
import { waitForDirectorOperation, directorOperationWaitMs, directorOperationPollAfterMs } from './director-operation-wait.mjs';
import { createDirectorFilmAcceptance } from './director-mcp-film-acceptance.mjs';
import { directorFilmStageCoverage } from './director-mcp-film-stage-coverage.mjs';
import { directorFilmReviewSubmissionContext, directorFilmReviewRecoveryContext } from './director-mcp-review-submission.mjs';
import { createDirectorFilmFeedbackWithdrawal } from './director-mcp-film-withdrawal.mjs';
import { directorFilmRenderPreparation, assertDirectorFilmRenderPreparation } from './director-mcp-film-preparation.mjs';
import { directorFilmWorkflowContext, directorFilmWorkflowContinuation } from './director-mcp-film-workflow.mjs';
import { directorFilmStatusSummary } from './director-mcp-film-status-summary.mjs';
import { createDirectorMcpEvidenceIssuance } from './director-mcp-evidence-issuance.mjs';
import { createDirectorReferenceEvidence } from './director-mcp-reference-evidence.mjs';
import { readDirectorEvidenceBatch } from './director-evidence-batch.mjs';
import { directorMcpIdentityComparisonsSchema, directorIdentityComparisonContext, validateDirectorIdentityComparisons, directorIdentityScopeResolutions } from './director-mcp-identity-comparison.mjs';
import { directorMcpConnectionObservationsSchema, directorSceneConnectionContext, directorSceneConnectionGenerationIntent, directorSceneConnectionRetainedPredecessor, validateDirectorConnectionObservations } from './director-mcp-scene-connection.mjs';
import { directorMcpConnectionResolutionsSchema, directorSceneConnectionFailureScope, directorSceneConnectionUnresolved,
  directorSceneConnectionFailureContext, validateDirectorConnectionFailureResolutions } from './director-mcp-scene-connection-failures.mjs';
import { directorAudioInvestigationSchema, validateDirectorAudioInvestigation,
  directorAudioInvestigationSummary } from './director-mcp-audio-investigation.mjs';
import { createDirectorFilmAudioAnalysis, directorAudioAnalysisOptionsSchema, directorAudioAnalysisIntentMatches, directorAudioAnalysisRangePlan, directorAudioAnalysisTargetEquivalent } from './director-mcp-film-audio-analysis.mjs';
import { directorMcpPublicError } from './director-mcp-errors.mjs';
import { directorFilmVisualReuseCandidate, verifyDirectorFilmVisualReuse } from './director-mcp-film-visual-reuse.mjs';
import { directorFilmProgressiveVisualReuseCandidate, verifyDirectorFilmProgressiveVisualReuse } from './director-mcp-film-progressive-visual-reuse.mjs';
import { directorFilmAudioWorkflow } from './director-mcp-film-audio-workflow.mjs';
import { parseDirectorFilmNarration, prepareDirectorFilmNarration, narrationInputError } from './director-mcp-film-narration.mjs';
import { assertDirectorProductionGeneration, directorProductionWorkflow, directorProductionComplete, directorProductionGenerationContext, directorProductionShotBasis } from './director-mcp-production.mjs';
import { directorStoryFingerprint } from './director-story.mjs';
import { assertDirectorSoundMix } from './director-mcp-sound-plan.mjs';
import { normalizeVideoColorTransform } from './comfy-video-color-transform.mjs';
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
  z.strictObject({ kind: z.literal('boundary'), renderOperationId: uuid, leftPlacementId: identity, rightPlacementId: identity,
    windowSeconds:z.number().finite().positive().max(5).optional() }),
  z.strictObject({ kind:z.literal('scene-connection'),operationId:uuid,windowSeconds:z.number().finite().positive().max(5).default(1) }),
]);
export const directorMcpFilmEvidenceSchema = z.strictObject({ ...mutation,
  target: z.union([directorMcpFilmTargetSchema, z.strictObject({ kind: z.literal('reference'), referenceId: identity })]),
  kind: z.enum(['frames', 'temporal', 'audio', 'image']).describe('Scene-connection targets require temporal with purpose:connection. Omit range for both exact windows; request detail frames through the individual source targets instead.'), range: range.optional().describe('Optional evidence preparation interval only; this does not narrow the review target or its profile. Omit range to prepare the full current target range. Compare evidence_get.targetRange and profile.items[].evidencePlan.range with manifest.range; fullFrameCoverage applies only to that prepared interval. For a partial edited use, save explicit sourceIn/sourceOut and review its placement target instead of passing the whole candidate.'),
  purpose:z.enum(['identity','event','connection','detail']).optional(),frameTimes:z.array(time).min(1).max(8).optional() })
  .refine(value => value.target.kind === 'reference' ? value.kind === 'image' && value.range === undefined && value.frameTimes===undefined
    &&(value.purpose===undefined||value.purpose==='identity') : value.kind !== 'image',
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
  connectionObservations: directorMcpConnectionObservationsSchema.optional().describe('Only target.kind:scene-connection. Omit for rendered boundary, candidate, placement and render targets. Use the returned reviewSubmission field policy.'),
  connectionResolutions: directorMcpConnectionResolutionsSchema.optional().describe('Only target.kind:scene-connection. Retain unresolved failure links; omit this field for rendered boundaries and all other targets.'),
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
  colorTransform: z.strictObject({ schemaVersion: z.literal(1),
    gain: z.tuple([z.number().finite().min(0.5).max(2), z.number().finite().min(0.5).max(2), z.number().finite().min(0.5).max(2)]),
    offset: z.tuple([z.number().finite().min(-32).max(32), z.number().finite().min(-32).max(32), z.number().finite().min(-32).max(32)]),
    gamma: z.tuple([z.number().finite().min(0.5).max(2), z.number().finite().min(0.5).max(2), z.number().finite().min(0.5).max(2)]).optional(),
    curves: z.tuple([z.array(z.number().finite().min(0).max(255)).length(17),z.array(z.number().finite().min(0).max(255)).length(17),z.array(z.number().finite().min(0).max(255)).length(17)]).optional().describe('Optional three monotone channel curves sampled at 17 uniformly spaced input values from 0 to 255. Bounded fixed picture correction; never proof of continuity.'),
  }).optional().describe('Optional RGB gain/offset for this placed picture only. Does not change original source, timing or audio. Inspect actual rendered pixels; source evidence is not graded output.'),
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
export const directorMcpFilmAudioAnalysisSchema=z.strictObject({...mutation,target:directorMcpFilmTargetSchema,sourceRevision:hash,
  ...directorAudioAnalysisOptionsSchema.shape});
export const directorMcpFilmAudioInvestigationSchema=directorAudioInvestigationSchema.safeExtend(mutation);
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
export function createDirectorMcpFilm({ db, persist, stored, assertOpen, execution, media, evidence, voice, readSourceImage, readGuidanceRecipe = async () => undefined, onActivity = () => {}, pollMs = 1500 }) {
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
  const audioAnalysis=createDirectorFilmAudioAnalysis({voice,media});
  const journal = db.prepare('SELECT * FROM director_authoring_requests WHERE request_id=?');
  const insertJournal = db.prepare('INSERT INTO director_authoring_requests(request_id,project_id,kind,intent_digest,applied_revision,created_at,input_json,operation_id) VALUES(?,?,?,?,?,?,?,?)');
  let closing = false; const pending = new Set(), workers = new Map(), timers = new Map();
  const retainedVisualContexts = new WeakMap();
  const authoringInputCalls = new WeakMap(), authoringInputRejections = new WeakMap();
  const authoringInputRequests = new Map();
  const authoringInputCall = (id, body) => {
    const call = {};
    if (body && typeof body === 'object') {
      authoringInputCalls.set(body, call);
      if (uuid.safeParse(body.requestId).success) {
        const key = id + ':' + body.requestId;
        authoringInputRequests.delete(key); authoringInputRequests.set(key, call);
        // Ephemeral correction proof is not durable recovery authority. Aging
        // it out fails closed without retaining request bodies or errors.
        if (authoringInputRequests.size > 128) authoringInputRequests.delete(authoringInputRequests.keys().next().value);
      }
    }
    return call;
  };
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
  function analysisBinding(id,requestId){
    const value=project(id),binding=directorFilmEdit(value).audioAnalyses?.find(item=>item.requestId===requestId);
    if(!binding)throw fail(404,'This work has no retained analysis with that exact request.','director_film_audio_analysis_missing');
    return binding;
  }
  async function assertAnalysisCurrent(id,binding){
    const value=project(id),resolved=await resolveTarget(value,binding.target);
    if(value.environmentId!==binding.environmentId||resolved.sourceRevision!==binding.sourceRevision||digest(resolved.source)!==digest(binding.source)
      ||!directorFilmRangeCovers(resolved.range,binding.range)||!directorAudioAnalysisIntentMatches(value,resolved,binding))
      throw fail(409,'The current result or planned sound changed; retain this historical analysis without applying it to the new version.','director_film_audio_analysis_stale');
    return {value,resolved};
  }
  const investigationError=(field,reason,statusCode=409)=>fail(statusCode,'Read the exact current analysis and its investigation references before changing its disposition.',
    'director_film_audio_investigation_invalid',{audioInvestigationIssue:{field,reason,nextAction:'read-current-audio-findings-investigation-context'}});
  const audioNegative=record=>record.items?.some(item=>item.result==='fail'&&record.profile?.items?.some(profile=>profile.id===item.id
    &&(profile.modalities||[profile.modality]).some(kind=>['audio','audiovisual'].includes(kind))));
  function audioInvestigationState(value,binding,analysis,actor){
    const summary=directorAudioInvestigationSummary({binding,analysis,records:directorFilmEdit(value).audioInvestigations||[],
      actorKey:directorFilmActorKey(sanitizeMcpActor(actor)||null),defectResolution:reviewId=>repairs.resolutionFor(value,reviewId).resolved===true});
    return {...summary,reviewReference:{toolName:'awiw_app_director_audio_analysis_review',
      argumentTemplate:{projectId:value.id,expectedRevision:value.revision,...summary.argumentTemplate},
      stillRequired:['requestId','classification','reason','support',...(summary.repairRequired?['existing defect review and repair result']:[])]},
      readReference:{toolName:'awiw_app_director_audio_analysis_get',arguments:{projectId:value.id,requestId:binding.requestId}},
      ...(summary.repairRequired||summary.actionablePromptRisk?{repairReference:{toolName:'awiw_app_director_guidance_get',arguments:{topic:'repair-choice'}}}:{}),
      ...(summary.repairRequired?{
        defectReadReference:{toolName:'awiw_app_director_film_record_get',arguments:{projectId:value.id,kind:'review',recordId:summary.currentRecord.defectReviewId}}}:{})};
  }
  async function audioAnalysisReview(id,body,actor){
    supported();const{input,original,reused}=parsed(directorMcpFilmAudioInvestigationSchema,id,body,'audio-investigation');
    if(reused){const retained=directorFilmEdit(project(id)).audioInvestigations?.find(item=>item.requestId===input.requestId);
      return {...reused,audioInvestigation:copy(retained)};}
    const value=current(id,input.expectedRevision),binding=analysisBinding(id,input.analysisRequestId);
    const {resolved}=await assertAnalysisCurrent(id,binding);const analysis=await audioAnalysis.read(binding),actorKey=directorFilmActorKey(sanitizeMcpActor(actor)||null);
    const film=directorFilmEdit(value),{requestId,expectedRevision,...investigation}=input;
    const prior=(film.audioInvestigations||[]).find(item=>item.actorKey===actorKey&&Object.keys(investigation).every(key=>digest(item[key])===digest(investigation[key])));
    if(prior)throw investigationError('analysisRequestId','reuse-current-investigation-record');
    if((film.audioInvestigations||[]).length>=128)throw investigationError('input','preserve-bounded-investigation-history');
    const sameNegative=record=>digest(record.target)===digest(binding.target)&&digest(record.source)===digest(binding.source)&&record.sourceRevision===binding.sourceRevision
      &&directorFilmRangeCovers(record.range,binding.range)&&audioNegative(record)&&!repairs.resolutionFor(value,record.id).resolved;
    const record=await validateDirectorAudioInvestigation({binding,analysis,input:investigation,actorKey,
      hasUnresolvedDefect:()=>db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=?').all(id)
        .some(row=>sameNegative(JSON.parse(row.payload))),
      validateDefectReview:reviewId=>{const review=read('reviews',reviewId,id);return sameNegative(review)
        &&digest(review.target)===digest(binding.target)&&review.basisFingerprint===basis(value,resolved)
        &&directorFilmActorKey(review.actor)===actorKey;},
      validateSupport:async ref=>{
        if(ref.kind==='audio-evidence'){
          const evidenceRecord=read('evidence',ref.evidenceId,id);
          return digest(evidenceRecord.source)===digest(binding.source)&&evidenceRecord.sourceRevision===binding.sourceRevision
            &&evidenceRecord.basisFingerprint===basis(value,resolved)
            &&directorFilmEvidenceSupports(evidenceRecord,'audio',binding.range)
            &&evidenceIssuance.inspect({record:evidenceRecord,actor,expected:{projectId:id,target:evidenceRecord.target,
              basisFingerprint:evidenceRecord.basisFingerprint,source:binding.source,sourceRevision:binding.sourceRevision,
              kind:'audio',range:evidenceRecord.manifest.requestedRange??evidenceRecord.manifest.range}}).allPartsIssued===true;
        }
        if(ref.kind==='analysis-crosscheck'){
          const other=analysisBinding(id,ref.analysisRequestId);await assertAnalysisCurrent(id,other);
          if(other.actorKey!==actorKey||other.modelId===binding.modelId||digest(other.source)!==digest(binding.source)
            ||other.sourceRevision!==binding.sourceRevision||digest(other.range)!==digest(binding.range)||digest(other.intent)!==digest(binding.intent))return false;
          const result=await audioAnalysis.read(other);
          return result.status==='complete'&&result.transcript!==analysis.transcript
            &&!result.findings.some(item=>item.severity==='suspected-not-confirmed');
        }
        return false;
      }});
    await assertAnalysisCurrent(id,binding);current(id,expectedRevision);
    const saved={...record,id:randomUUID(),requestId,createdAt:stamp()};
    value.authoring.film={...film,audioInvestigations:[...(film.audioInvestigations||[]),saved]};
    if(Buffer.byteLength(JSON.stringify(value.authoring.film.audioInvestigations))>500000)throw investigationError('input','preserve-bounded-investigation-history');
    return {...mutation(value,input,'audio-investigation',original,()=>{},actor),audioInvestigation:saved};
  }
  async function audioAnalysisGet(id,requestId,actor){
    supported();const binding=analysisBinding(id,requestId),result=await audioAnalysis.read(binding);
    let currentBasis=true;try{await assertAnalysisCurrent(id,binding);}catch{currentBasis=false;}
    return size({...result,currentBasis,historical:!currentBasis,readReference:{projectId:id,requestId},
      investigation:audioInvestigationState(project(id),binding,{...result,currentBasis,historical:!currentBasis},actor),
      ...(!currentBasis?{nextAction:'read-current-audio-context-retain-historical-analysis'}:{})});
  }
  const missingAnalysisRun=error=>error.statusCode===404&&error.audioAnalysisIssue?.reason==='original-voice-run-missing';
  const preparedAnalysisSource=binding=>({projectId:binding.projectId,requestId:binding.requestId,voiceSourceId:binding.voiceSource.id,
    sourceRevision:binding.voiceSource.revision,bytes:binding.input.bytes,preserve:true});
  function originalAnalysisInput(id,binding,actor){
    if(binding.actorKey!==directorFilmActorKey(sanitizeMcpActor(actor)||null))throw fail(403,
      'Preserve this original analysis. Its execution actor cannot be established for this recovery.','director_film_audio_analysis_invalid',
      {audioAnalysisIssue:{field:'binding',reason:'original-request-actor-mismatch'}});
    const row=journal.get(binding.requestId);let original,input;
    try{original=JSON.parse(row?.input_json);input=directorMcpFilmAudioAnalysisSchema.parse(original);}catch{}
    if(!input||row.project_id!==id||row.kind!=='film-audio-analysis'||input.requestId!==binding.requestId
      ||row.intent_digest!==digest({kind:'film-audio-analysis',projectId:id,input:original})
      ||digest(input.target)!==digest(binding.target)||input.sourceRevision!==binding.sourceRevision
      ||digest(input.range)!==digest(binding.range)||input.modelId!==binding.modelId||input.language!==binding.language)
      throw fail(409,'Preserve this analysis and its original journal; do not construct replacement execution arguments.','director_film_audio_analysis_invalid',
        {audioAnalysisIssue:{field:'binding',reason:'original-journal-input-mismatch'}});
    return original;
  }
  async function recoverAnalysis(id,input,actor,response,preparedSource){
    try{
      let analysis;
      try{analysis=await audioAnalysisGet(id,input.requestId,actor);}
      catch(error){if(!missingAnalysisRun(error))throw error;
        const originalBinding=analysisBinding(id,input.requestId);originalAnalysisInput(id,originalBinding,actor);
        analysis=await audioAnalysis.submit(originalBinding,{assertCurrent:()=>assertAnalysisCurrent(id,originalBinding)});}
      return {...response,analysis,...(preparedSource?{audioAnalysisPreparedSource:preparedSource}:{})};
    }catch(error){if(preparedSource)error.audioAnalysisPreparedSource=preparedSource;throw error;}
  }
  async function audioAnalysisStart(id,body,actor){
    supported();const{input,original,reused}=parsed(directorMcpFilmAudioAnalysisSchema,id,body,'audio-analysis');
    if(reused)return recoverAnalysis(id,input,actor,reused);
    const value=current(id,input.expectedRevision),resolved=await resolveTarget(value,input.target);
    if(resolved.sourceRevision!==input.sourceRevision)throw fail(409,'Use the exact current audio source revision.','director_film_audio_analysis_stale');
    if(resolved.target.kind==='scene-connection')throw fail(400,'Analyze each actual source audio separately; a visual pair is not a mixed audio file.','director_film_audio_analysis_invalid');
    const film=directorFilmEdit(value);
    const duplicate=film.audioAnalyses?.find(item=>digest(item.target)===digest(resolved.target)&&item.sourceRevision===resolved.sourceRevision
      &&digest(item.source)===digest(resolved.source)&&digest(item.range)===digest(input.range)&&item.modelId===input.modelId&&item.language===input.language
      &&directorAudioAnalysisIntentMatches(value,resolved,item,input.range));
    if(duplicate)throw fail(409,'Recover the original exact analysis instead of creating another extraction or model call.','director_film_audio_analysis_duplicate',
      {projectId:id,audioAnalysisIssue:{field:'requestId',reason:'same-current-input-already-bound',nextAction:'read-original-audio-analysis'},
        existingRequestId:duplicate.requestId,reuseReference:{toolName:'awiw_app_director_audio_analysis_get',arguments:{projectId:id,requestId:duplicate.requestId}}});
    if((film.audioAnalyses||[]).length>=64)throw fail(409,'This work retains its bounded analysis history. Recover existing analyses; do not create repeated jobs.','director_film_audio_analysis_limit');
    const guard=async()=>{current(id,input.expectedRevision);const fresh=await resolveTarget(project(id),input.target);
      if(fresh.sourceRevision!==input.sourceRevision||digest(fresh.source)!==digest(resolved.source))throw fail(409,'The exact audio source changed.','director_film_audio_analysis_stale');
      current(id,input.expectedRevision);};
    let binding;
    try{binding=await audioAnalysis.prepare({project:value,resolved,requestId:input.requestId,modelId:input.modelId,language:input.language,range:input.range,
      assertCurrent:guard,actorKey:directorFilmActorKey(sanitizeMcpActor(actor)||null)});}
    catch(error){let prior;
      try{prior=replay(input.requestId,digest({kind:'film-audio-analysis',projectId:id,input:JSON.parse(original)}));}
      catch(conflict){if(error.audioAnalysisPreparedSource)conflict.audioAnalysisPreparedSource=error.audioAnalysisPreparedSource;throw conflict;}
      if(prior)return recoverAnalysis(id,input,actor,prior,error.audioAnalysisPreparedSource);
      throw error;}
    value.authoring.film={...film,audioAnalyses:[...(film.audioAnalyses||[]),binding]};
    let response;
    try{if(Buffer.byteLength(JSON.stringify(value.authoring.film.audioAnalyses))>160000)
      throw fail(409,'Preserve the existing analysis history and recover its exact runs; this work reached its bounded metadata capacity.','director_film_audio_analysis_limit');
      response=mutation(value,input,'audio-analysis',original,()=>{},actor);}
    catch(error){error.audioAnalysisPreparedSource=preparedAnalysisSource(binding);throw error;}
    if(response.reused)return recoverAnalysis(id,input,actor,response,preparedAnalysisSource(binding));
    return {...response,analysis:await audioAnalysis.submit(binding,{assertCurrent:()=>assertAnalysisCurrent(id,binding)})};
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
    pollAfterMs: directorOperationPollAfterMs(value.status, pollMs),
    readReference: { toolName: 'awiw_app_director_film_operation_get', arguments: { projectId: value.projectId, operationId: value.id,
      ...(directorOperationWaitMs(value.status) ? { waitMs: directorOperationWaitMs(value.status) } : {}) } },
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
    const detail=(target,range)=>({toolName:'awiw_app_director_evidence_prepare',arguments:{projectId:value.id,expectedRevision:value.revision,
      target,kind:'frames',purpose:'identity',range:copy(range),frameTimes:[range.start,(range.start+range.end)/2,Math.max(range.start,range.end-0.001)]},requiresNewRequestId:true});
    const retained = db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? ORDER BY rowid DESC').all(value.id).map(row=>JSON.parse(row.payload));
    const currentReview = retained.find(review=>digest(review.target)===digest(resolved.target) && review.basisFingerprint===basis(value,resolved)
      &&review.sourceRevision===resolved.sourceRevision&&digest(review.source)===digest(resolved.source)&&digest(review.range)===digest(resolved.range)
      &&directorFilmActorKey(review.actor)===directorFilmActorKey(actor));
    const priorUncertain = new Set();
    const prior = retained
      .filter(review => digest(review.target) === digest(resolved.target)
        && review.sourceRevision === resolved.sourceRevision && digest(review.source) === digest(resolved.source) && digest(review.range) === digest(resolved.range)
        && review.items.some(item => item.id === 'identity-and-cast' && ['uncertain', 'fail'].includes(item.result)))
      .filter(review=>{
        if(review.items.some(item=>item.result==='fail'))return true;
        if(priorUncertain.has(review.basisFingerprint))return false;
        priorUncertain.add(review.basisFingerprint);return true;
      });
    return { ...context, scopeReview: { appliesTo: 'current-shot-identity-expectations-not-whole-story-registry',
      sourceBinding: { target: copy(resolved.target), sourceRevision: resolved.sourceRevision, range: copy(resolved.range), basisFingerprint: basis(value,resolved),sourceVerification:'pending-current-owner-recheck' },
      currentPreparedReview:currentReview&&directorFilmReviewPrepared(currentReview,basis(value,resolved))?
        {reviewId:currentReview.id,read:{toolName:'awiw_app_director_film_record_get',arguments:{projectId:value.id,kind:'review',recordId:currentReview.id}},
          instruction:'Reuse this exact current judgment if its scope and source remain valid; do not submit another judgment merely to recover a reply. The owner rechecks it at selection.'}:null,
      planPatch: { toolName: 'awiw_app_director_plan_save', arguments: { projectId:value.id, expectedRevision:value.revision,
        planPatch:{ reason:null, shots:[{shotId:resolved.shot.id,changes:{materialIds:copy(resolved.shot.materialIds||[]),materialStates:copy(resolved.shot.materialStates||[])}}] } },
        requiresNewRequestId:true, instruction:'Only if the current story and actual result establish a wrongly included future material, author the corrected arrays and reason. Keep the story material and its later scene bindings. This template itself makes no change or judgment.' },
      observations:prior.slice(0,8).map(review=>({judgmentId:review.id,basisFingerprint:review.basisFingerprint,
        items:review.identityComparison?.items?.map(item=>({subjectId:item.subjectId,result:item.result})),
        read:{toolName:'awiw_app_director_film_record_get',arguments:{projectId:value.id,kind:'review',recordId:review.id}},
        ...(directorFilmActorKey(review.actor)===directorFilmActorKey(actor)&&review.items.find(item=>item.id==='identity-and-cast')?.result==='uncertain'
          &&review.identityComparison?.items?.length&&!review.identityComparison.items.some(item=>item.result==='mismatch'||item.traits?.some(trait=>trait.result==='mismatch'))
          &&review.profile.items.every(item=>item.id==='identity-and-cast'||item.reviewer==='observer'
            ?review.items.find(row=>row.id===item.id)?.result!=='fail':review.items.find(row=>row.id===item.id)?.result==='pass')
          ?{scopeCorrectionCandidate:true,reassessmentRepair:{judgmentId:review.id,chosenAction:'reuse',requires:['current repair-choice guidance','compared alternatives and a concrete scope-correction reason','fresh current temporal evidence and full current judgments']}}
          :{scopeCorrectionCandidate:false,repairChoiceRead:{toolName:'awiw_app_director_guidance_get',arguments:{topic:'repair-choice'}}})})),
      observationCount:prior.length, observationsTruncated:prior.length>8,
      historyRead:{toolName:'awiw_app_director_film_history_list',arguments:{projectId:value.id,kind:'reviews',offset:0,limit:20}},
      nextAction:'Compare the actual scene intent before generating a repair. After an authorized shot-scope correction read the current evidence/comparisonContext and submit a fresh review with exact prior judgment repairs. A plan change or reuse declaration is not a pass; actual failures keep their repair path.' },
      detailComparisons:{current:detail(resolved.target,resolved.range),previous:context.subjects.filter(item=>item.previous).map(item=>({subjectId:item.subjectId,
      prepare:detail(read('reviews',item.previous.reviewId,value.id).target,item.previous.range)})),
      display:'Compare exact native image blocks together in reference/current/preceding order. Existing source detail is capped at2048; this is not a new composite or proof of perception.'},
      previousReads: context.subjects.filter(item => item.previous).map(item => ({ subjectId: item.subjectId,
      parts: item.previous.evidenceIds.map(evidenceId => {
        const record = read('evidence', evidenceId, value.id), last = record.manifest.parts.at(-1);
        return { projectId: value.id, evidenceId, partIndex: last.index,
          alreadyIssuedToActor: endPartIssued(record, actor) };
      }) })), referenceReads: context.subjects.flatMap(item => item.references).map(item => ({ referenceId: item.referenceId,
        ...(item.evidenceId ? { projectId: value.id, evidenceId: item.evidenceId, partIndex: 0 } : {
          prepare: { projectId: value.id, target: { kind: 'reference', referenceId: item.referenceId }, kind: 'image', requiresCurrentRevisionAndNewRequestId: true } }) })) };
  }
  function identityScopeChanges(value, resolved, review) {
    const observed = db.prepare('SELECT applied_revision FROM director_authoring_requests WHERE project_id=? AND request_id=?').get(value.id,review.requestId)?.applied_revision;
    if(!Number.isSafeInteger(observed))return {verified:false,requestIds:[]};
    const rows=db.prepare('SELECT request_id,kind,input_json FROM director_authoring_requests WHERE project_id=? AND applied_revision>? AND applied_revision<=? ORDER BY applied_revision')
      .all(value.id,observed,value.revision),requestIds=[];
    for(const row of rows){
      const input=JSON.parse(row.input_json);
      if(!input||row.kind==='execution-settings'||['story','plan','soundPlan','requirements','requestInterpretation'].some(key=>input[key]!==undefined))return {verified:false,requestIds:[]};
      if(!input.planPatch)continue;
      if(input.planPatch.shots.some(shot=>shot.shotId!==resolved.shot.id
        ||Object.keys(shot.changes).some(key=>!['materialIds','materialStates'].includes(key))))return {verified:false,requestIds:[]};
      requestIds.push(row.request_id);
    }
    return {verified:requestIds.length>0,requestIds};
  }
  async function resolveConnectionAssessment(value,shown,reviewId,actor){
    const invalid=()=>fail(409,'Inspect and judge the exact preceding/current connection before keeping this scene.','director_production_connection_required');
    if(!uuid.safeParse(reviewId).success)throw invalid();
    const review=read('reviews',reviewId,value.id);
    if(review.target.kind!=='scene-connection'||review.target.operationId!==shown.operationId)throw invalid();
    const resolved=await resolveTarget(value,review.target),expected=basis(value,resolved);
    const latest=db.prepare("SELECT id FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.basisFingerprint')=? ORDER BY rowid DESC LIMIT 1").get(value.id,expected);
    if(review.basisFingerprint!==expected||review.sourceRevision!==resolved.sourceRevision||digest(review.source)!==digest(resolved.source)
      ||digest(resolved.rightRange)!==digest(shown.range)||latest?.id!==review.id||directorFilmActorKey(review.actor)!==directorFilmActorKey(actor)
      ||!directorFilmReviewPrepared(review,expected)||review.items.find(item=>item.id==='edit-continuity')?.result!=='pass'
      ||!review.connectionObservation)throw invalid();
    if(connectionFailureState(value,resolved).failures.length)throw invalid();
    const manifests=review.evidenceIds.map(id=>read('evidence',id,value.id));
    const ids=manifests.filter(record=>record.basisFingerprint===expected&&record.sourceRevision===resolved.sourceRevision
      &&digest(record.source)===digest(resolved.source)&&directorFilmEvidenceSupports(record,'temporal',resolved.range)
      &&evidenceIssuance.inspect({record,actor,expected:{projectId:value.id,target:review.target,basisFingerprint:expected,
        source:resolved.source,sourceRevision:resolved.sourceRevision,kind:'temporal',range:resolved.range}}).allPartsIssued).map(item=>item.id);
    if(!ids.length)throw invalid();
    return {valid:true,reviewId,basisFingerprint:expected,leftSelectionId:resolved.connection.leftSelectionId,rightOperationId:shown.operationId,
      sourceRevision:resolved.sourceRevision,range:copy(resolved.range),target:copy(review.target),evidenceIds:ids,
      observation:copy(review.connectionObservation),perceptionVerifiedByServer:false};
  }
  async function resolveProductionAssessment(value, shown, reviewId, actor, authority = 'ai-director',connectionReviewId=shown.assessment?.connection?.reviewId) {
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
        && evidenceIssuance.inspect({ record, actor, expected: { projectId: value.id, target: review.target,
          basisFingerprint: expectedBasis, source: shown.source, sourceRevision: shown.sourceRevision,
          kind: 'temporal', range: record.manifest.requestedRange ?? record.manifest.range } }).allPartsIssued
        && record.manifest.parts.every(part => declaration?.partIndices.includes(part.index)
          && db.prepare('SELECT 1 FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=? AND part_index=?').get(id, directorFilmActorKey(actor), part.index));
    });
    if (!temporalEvidenceIds.length) throw invalid();
    const needsConnection=value.authoring.production?.contractVersion===2&&value.authoring.production.connectionReviewVersion===1
      &&value.plan.shots.findIndex(shot=>shot.id===shown.shotId)>0;
    const connection=needsConnection?await resolveConnectionAssessment(value,shown,connectionReviewId,actor):null;
    return { valid: true, projectId: value.id, shotId: shown.shotId, operationId: shown.operationId, source: copy(shown.source),
      sourceRevision: shown.sourceRevision, range: copy(shown.range), reviewId, basisFingerprint: expectedBasis,
      profileVersion: review.profileVersion, temporalEvidenceIds,...(connection?{connection}:{}) };
  }
  function retainedProgressiveHistory(value) {
    // Authoritative owner records only; one extra row makes truncation explicit.
    const previousOperations = db.prepare('SELECT payload FROM director_external_film_operations WHERE project_id=? ORDER BY rowid DESC LIMIT 1025').all(value.id).map(row => JSON.parse(row.payload));
    const requests = db.prepare('SELECT * FROM director_authoring_requests WHERE project_id=? AND applied_revision<=? ORDER BY applied_revision DESC LIMIT 2049').all(value.id, value.revision);
    return { previousOperations, requests };
  }
  async function retainedProgressiveCoverage(value, operation) {
    const { previousOperations, requests } = retainedProgressiveHistory(value);
    const reviews = db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? ORDER BY rowid DESC LIMIT 1025').all(value.id).map(row => JSON.parse(row.payload));
    const result = await verifyDirectorFilmProgressiveVisualReuse({ project: value, currentOperation: operation, previousOperations, requests, reviews,
      read, assess: resolveProductionAssessment, media });
    current(value.id, value.revision);
    if (!result.verified) return null;
    retainedVisualContexts.set(result.coverage, result.contextProject);
    return result.coverage;
  }
  function resolveRetainedStageTarget(value, target, coverage) {
    const context = retainedVisualContexts.get(coverage), receipt = coverage.visualReferenceReuse;
    if (!context || receipt.projectId !== value.id || receipt.projectRevision !== value.revision
      || !receipt.visualReferences.some(ref => digest(ref.target) === digest(target)))
      throw fail(409, 'Read the current exact retained stage references.', 'director_production_assessment_required');
    return resolveTarget(context, target);
  }
  async function resolveProductionPresentation(value, input, actor, { choiceAction, reviewId, authority,connectionReviewId } = {}) {
    const op = generation(value.id, input.operationId);
    if (op.shotId !== input.shotId || !value.plan?.shots?.some(shot => shot.id === input.shotId))
      throw fail(409, 'Present a candidate owned by this exact planned scene.', 'director_production_presentation_invalid');
    const directionChanged = op.snapshot.productionContractVersion === 2
      ? op.snapshot.productionShotBasis !== directorProductionShotBasis(value, input.shotId)
      : op.snapshot.shotFingerprint && (op.snapshot.shotFingerprint !== digest(value.plan.shots.find(shot => shot.id === input.shotId))
        || op.snapshot.storyFingerprint !== directorStoryFingerprint(value.story));
    const predecessorContextChanged = Boolean(op.snapshot.productionBasis
      && digest(op.snapshot.productionBasis) !== digest(directorProductionGenerationContext(value, input.shotId)));
    const reassessmentPreview = op.snapshot.productionContractVersion === 2 && value.authoring.production?.contractVersion === 2;
    // An older v2 generation may be inspected as retained media under the current
    // plan. Presenting it grants no selection or assessment: explicit keep still
    // resolves the exact current review, issued media, connection and repair gate.
    // The immutable generation snapshot and legacy admission rules stay intact.
    if ((directionChanged || predecessorContextChanged) && !reassessmentPreview)
      throw fail(409, 'This completed candidate belongs to an earlier scene direction. Preserve it without adopting it into the changed plan.', 'director_production_presentation_stale');
    const source = candidateSource(op), measured = await probeSource(value.environmentId, { source, sourceRevision: input.sourceRevision });
    const sourceRevision = measured.sourceRevision || measured.revision;
    if (sourceRevision !== input.sourceRevision || !directorFilmRangeCovers({ start: 0, end: measured.duration }, input.range))
      throw fail(409, 'The shown source revision or range changed. Present its current result.', 'director_production_presentation_stale');
    const resolved = { projectId: value.id, shotId: input.shotId, operationId: op.id, status: op.status,
      source, sourceRevision, range: copy(input.range), measurement: copy(measured) };
    if (reassessmentPreview && (directionChanged || predecessorContextChanged)) resolved.generationDirection = {
      status: 'earlier-direction-reassessment-preview',
      shotBasisChanged: Boolean(directionChanged), predecessorContextChanged,
      originalOperationPreserved: true, assessmentInherited: false };
    if (choiceAction === 'keep') {
      await repairs.validate(value, {}, { kind: 'selection', operationId: op.id, source, sourceRevision, range: input.range });
      resolved.assessment = await resolveProductionAssessment(value, resolved, reviewId, actor, authority,connectionReviewId);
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
  function assertPlacementPictureSource(resolved) {
    if (!normalizeVideoColorTransform(resolved.placement?.colorTransform)) return;
    throw fail(409,
      'This placement has a picture color transform. Original source evidence cannot show its rendered color. Render the current edit, then inspect its exact render color-transform item and adjacent boundary; the original candidate and audio remain available for source-only inspection.',
      'director_film_transformed_placement_render_required', { colorTransformIssue: { placementId: resolved.placement.id,
        scope: 'original-source-is-not-transformed-output', nextAction: 'render-current-edit-and-inspect-affected-output' } });
  }
  async function resolveTarget(value, target) {
    const edit = directorFilmEdit(value);
    if(target.kind==='scene-connection'){
      const op=generation(value.id,target.operationId),index=value.plan.shots.findIndex(shot=>shot.id===op.shotId);
      if(index<1)throw fail(409,'A scene connection needs a current scene and its accepted preceding scene.','director_scene_connection_invalid',
        {connectionIssue:{field:'target',reason:'preceding-scene-required',nextAction:'read-current-production-connection-reference'}});
      let selected,predecessorBinding;
      try{
        const previous=directorProductionGenerationContext(value,op.shotId).continuityContext?.selections.at(-1);
        selected=value.authoring.production.selections.find(row=>row.id===previous?.choiceId);
      }catch(error){
        if(error.code!=='director_production_previous_choice_required')throw error;
        const retained=directorSceneConnectionRetainedPredecessor(value,op);selected=retained.selection;predecessorBinding=retained.binding;
        const priorOperation=generation(value.id,selected.operationId);
        if(priorOperation.shotId!==selected.shotId||digest(candidateSource(priorOperation))!==digest(selected.source))
          throw fail(409,'The retained predecessor no longer resolves to that exact owned scene source.','director_film_source_changed');
      }
      if(!selected)throw fail(409,'Keep the exact preceding scene before comparing this connection.','director_production_previous_choice_required');
      const presentation=value.authoring.production.presentations.find(row=>row.operationId===op.id&&row.shotId===op.shotId);
      const placed=edit.placements.find(row=>row.operationId===op.id&&row.shotId===op.shotId);
      const rightSource=candidateSource(op);
      if(predecessorBinding&&(presentation&&digest(presentation.source)!==digest(rightSource)
        ||edit.placements.some(row=>row.shotId===op.shotId&&(row.operationId!==op.id||digest(row.source)!==digest(rightSource)
          ||presentation&&row.sourceRevision!==presentation.sourceRevision))))
        throw fail(409,'The current scene uses different material from this admitted candidate. Read the exact current saved boundary instead of substituting an older source.','director_film_source_changed');
      // An edit may legitimately shorten or trim the same right-hand source.
      // Observe its current used range without refreshing the historical choice.
      const rightRange=predecessorBinding&&placed?{start:placed.sourceIn,end:placed.sourceOut}
        :presentation?.range||(placed?{start:placed.sourceIn,end:placed.sourceOut}:op.snapshot.visibleRange);
      const rightSourceRevision=placed?.sourceRevision||(predecessorBinding?presentation?.sourceRevision:null)||op.sourceRevision;
      const leftMeasured=await probeSource(value.environmentId,{source:selected.source,sourceRevision:selected.sourceRevision});
      const rightMeasured=await probeSource(value.environmentId,{source:rightSource,...(rightSourceRevision?{sourceRevision:rightSourceRevision}:{})});
      const leftRevision=leftMeasured.sourceRevision||leftMeasured.revision,rightRevision=rightMeasured.sourceRevision||rightMeasured.revision;
      if(leftRevision!==selected.sourceRevision||!directorFilmRangeCovers({start:0,end:leftMeasured.duration},selected.range)
        ||!directorFilmRangeCovers({start:0,end:rightMeasured.duration},rightRange))
        throw fail(409,'The selected connection source changed. Preserve its original record and read the current sources.','director_film_source_changed');
      const window=target.windowSeconds||1,leftRange={start:Math.max(selected.range.start,selected.range.end-window),end:selected.range.end};
      const rightWindow={start:rightRange.start,end:Math.min(rightRange.end,rightRange.start+window)};
      const source={kind:'scene-connection',left:{source:copy(selected.source),sourceRevision:leftRevision,range:leftRange},
        right:{source:rightSource,sourceRevision:rightRevision,range:rightWindow}};
      const leftShot=value.plan.shots[index-1],rightShot=value.plan.shots[index];
      return {target:copy(target),source,sourceRevision:digest(source),range:{start:0,end:leftRange.end-leftRange.start+rightWindow.end-rightWindow.start},
        measurement:{width:rightMeasured.width,height:rightMeasured.height,fps:rightMeasured.fps,duration:leftRange.end-leftRange.start+rightWindow.end-rightWindow.start,
          hasAudio:leftMeasured.hasAudio||rightMeasured.hasAudio},
        connection:{leftShot:copy(leftShot),rightShot:copy(rightShot),leftSelectionId:selected.id,rightOperationId:op.id,
          transitionPlanContext:{leftEnd:leftShot.endState,rightStart:rightShot.startState,rightPurpose:rightShot.purpose,
            leftUsedRange:copy(selected.range),rightUsedRange:copy(rightRange),
            leftEventId:leftShot.beatId,rightEventId:rightShot.beatId}},leftSelection:copy(selected),rightRange:copy(rightRange),
        preGenerationIntent:directorSceneConnectionGenerationIntent(op,selected),...(predecessorBinding?{predecessorBinding}:{})};
    }
    if (['candidate', 'placement'].includes(target.kind)) {
      const placement = target.kind === 'placement' ? edit.placements.find(item => item.id === target.placementId) : null;
      if (target.kind === 'placement' && !placement) throw fail(404, 'Choose a current Film placement.');
      const op = generation(value.id, placement?.operationId || target.operationId), shot = value.plan?.shots?.find(item => item.id === op.shotId);
      if (!shot) throw fail(409, 'The current plan no longer contains this candidate target.');
      const source = candidateSource(op), revision = placement?.sourceRevision || op.sourceRevision || op.result?.measurement?.revision;
      const measured = await probeSource(value.environmentId, { source, ...(revision ? { sourceRevision: revision } : {}) });
      const selectedRange = placement ? { start: placement.sourceIn, end: placement.sourceOut } : copy(op.snapshot.visibleRange);
      if (!directorFilmRangeCovers({ start: 0, end: measured.duration }, selectedRange)) throw fail(409, 'The actual source does not cover this exact displayed range.');
      const resolved = { target: copy(target), source, sourceRevision: measured.sourceRevision || measured.revision, range: selectedRange, measurement: measured.measurement || measured, shot, placement };
      // Private analysis input, deliberately non-enumerable: never spread a
      // generation prompt into evidence, media records or general responses.
      Object.defineProperty(resolved, 'generationPrompt', { value: { operationId: op.id,
        text: op.snapshot?.promptAudit?.finalPrompt ?? op.snapshot?.scene?.settings?.prompt ?? null,
        nativeSound: op.snapshot?.nativeSound || null } });
      return resolved;
    }
    const render = read('operations', target.kind === 'render' ? target.operationId : target.renderOperationId, value.id);
    if (render.status !== 'succeeded' || !render.result?.assetId) throw fail(409, 'Save this exact rendered Film before requesting its output evidence.');
    const output = await media.readRendered(render), source = output.source || { kind: 'asset', assetId: output.assetId };
    let selectedRange = { start: 0, end: output.measurement.duration },boundaryContext;
    if (target.kind === 'boundary') {
      const map = render.compiled.timeMap, index = map.findIndex(item => item.placementId === target.leftPlacementId), left = map[index], right = map[index + 1];
      if (!left || !right || right.placementId !== target.rightPlacementId) throw fail(409, 'Choose an actual adjacent pair in this exact render.');
      const window=target.windowSeconds||1,cutTime=right.timelineStart;
      selectedRange = { start: Math.max(left.timelineStart,cutTime-window), end:Math.min(right.timelineEnd,cutTime+window) };
      const leftClip=render.snapshot.clips.find(item=>item.placementId===left.placementId),rightClip=render.snapshot.clips.find(item=>item.placementId===right.placementId);
      boundaryContext={cutTime,windowSeconds:window,coverage:'actual-output-cut-window-not-both-whole-scenes',
        left:{shotId:leftClip?.shotId,placementId:left.placementId,sourceRange:{start:leftClip?.sourceIn,end:leftClip?.sourceOut}},
        right:{shotId:rightClip?.shotId,placementId:right.placementId,sourceRange:{start:rightClip?.sourceIn,end:rightClip?.sourceOut}},sourceJudgment:null};
      const selected=value.authoring.production?.selections?.find(item=>item.shotId===rightClip?.shotId&&item.operationId===rightClip?.candidateOperationId);
      if(selected?.assessment?.connection?.reviewId){
        try{const proof=await resolveConnectionAssessment(value,selected,selected.assessment.connection.reviewId,selected.actor);
          boundaryContext.sourceJudgment={reviewId:proof.reviewId,basisFingerprint:proof.basisFingerprint,
            scope:'retained-source-state-judgment-only-new-output-timing-transition-audio-still-require-review',
            currentViewingInherited:false,outputBoundaryPassInherited:false};}catch{/* Full current boundary judgment remains required. */}
      }
    }
    return { target: copy(target), source, sourceRevision: output.sourceRevision, range: selectedRange, measurement: output.measurement, render,
      ...(boundaryContext?{boundaryContext}:{}),
      ...(target.kind === 'render' ? { executionHistory: await requirementExecutionHistory(value, output.measurement) } : {}) };
  }
  const basis = (value, resolved) => directorFilmBasis(value, resolved);
  // Notification metadata is derived from existing owners, not a second work
  // model. It neither selects a candidate nor prepares/consumes review media.
  async function eventReady(id) {
    const value = project(id), production = directorProductionWorkflow(value);
    if (!production.enabled || production.phase === 'stopped' || production.normalChoiceWait) return null;
    const currentRenderId = directorFilmEdit(value).currentRenderOperationId;
    if (!production.complete && currentRenderId) {
      const operation = read('operations', currentRenderId, id);
      const candidate = directorFilmProgressiveVisualReuseCandidate({ project: value, currentOperation: operation, ...retainedProgressiveHistory(value) });
      if (candidate.eligible) {
        const deliveryId = directorFilmEdit(value).currentDeliveryId;
        if (deliveryId) {
          const delivery = read('deliveries', deliveryId, id);
          if (delivery.renderOperationId === operation.id && delivery.completed === true) return null;
        }
        // A notification is only a prompt to inspect this saved checkpoint.
        // Do not probe media, compare video packets, or claim retained visual
        // references valid on every Events poll; film_get owns that check.
        current(id, value.revision);
        return { projectId: id, projectRevision: value.revision, operationId: operation.id,
          sourceRevision: operation.result.sourceRevision, basisFingerprint: digest({
            currentOperationId: operation.id, sourceRevision: operation.result.sourceRevision,
            criteria: operation.snapshot.reviewCriteriaFingerprint, retainedDelivery: candidate.deliveryDelta.fingerprint }),
          read: { toolName: 'awiw_app_director_film_get', arguments: { projectId: id } }, evidenceReads: [] };
      }
    }
    if (production.complete) {
      const edit = directorFilmEdit(value);
      if (!edit.currentRenderOperationId) return null;
      const rendered = acceptance.exactRender(value, edit.currentRenderOperationId);
      if (edit.currentDeliveryId) {
        const delivery = read('deliveries', edit.currentDeliveryId, id);
        if (delivery.renderOperationId === rendered.id && delivery.completed === true) return null;
      }
      const resolved = await resolveTarget(value, { kind: 'render', operationId: rendered.id });
      current(id, value.revision);
      return { projectId: id, projectRevision: value.revision, phase: 'final-result-ready', operationId: rendered.id,
        sourceRevision: resolved.sourceRevision, basisFingerprint: basis(value, resolved),
        read: { toolName: 'awiw_app_director_film_get', arguments: { projectId: id } }, evidenceReads: [] };
    }
    if (!production.nextShotId) return null;
    const candidates = [
      ...db.prepare('SELECT payload FROM director_external_film_candidates WHERE project_id=? ORDER BY rowid DESC LIMIT 50').all(id),
      ...db.prepare("SELECT payload FROM director_external_operations WHERE project_id=? AND status='succeeded' ORDER BY rowid DESC LIMIT 50").all(id),
    ].map(row => JSON.parse(row.payload)).filter(op => op.shotId === production.nextShotId)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    if (!candidates.length) return null;
    // Alternatives are not silently substituted when the newest owned source
    // is unavailable. The ordinary current Film workflow explains recovery.
    const op = candidates[0], resolved = await resolveTarget(value, { kind: 'candidate', operationId: op.id });
    current(id, value.revision);
    const fingerprint = basis(value, resolved);
    const retained = db.prepare('SELECT payload FROM director_external_evidence WHERE project_id=? ORDER BY rowid DESC LIMIT 50').all(id)
      .map(row => JSON.parse(row.payload)).filter(row => row.target.kind === 'candidate' && row.target.operationId === op.id
        && row.basisFingerprint === fingerprint && row.sourceRevision === resolved.sourceRevision);
    return { projectId: id, projectRevision: value.revision, operationId: op.id, sourceRevision: resolved.sourceRevision,
      basisFingerprint: fingerprint, range: copy(resolved.range),
      read: { toolName: 'awiw_app_director_film_get', arguments: { projectId: id } },
      evidenceReads: retained.slice(0, 8).map(row => ({ toolName: 'awiw_app_director_evidence_get',
        arguments: { projectId: id, evidenceId: row.id, offset: 0, limit: 10 } })) };
  }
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
    let assessedCurrent, assessmentAttempted = false;
    const finish = async () => {
      const finished = await workflowState(value, result, options, assessedCurrent, assessmentAttempted);
      return size({ statusSummary: directorFilmStatusSummary(finished, { reviewTargets: assessedCurrent?.reviewTargets }), ...finished });
    };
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
        assessmentAttempted = true;
        const assessed = await acceptance.inspect(value, op);
        assessedCurrent = assessed;
        result.reviewSummary = assessed.reviewSummary;
        if (result.delivery) result.delivery.reviewSummary = copy(assessed.reviewSummary);
        result.currentOutput.reviewsMatch = assessed.ready === true;
        result.productionReady = result.fileReady && assessed.productionReady === true;
        result.reviewComplete = result.fileReady && assessed.verified === true;
        result.approvalAvailable = Boolean(delivery && delivery.renderOperationId === op.id && assessed.ready && assessed.verified && result.currentOutput.valid);
        // Production completion reuses valid stage judgments, never unknown
        // audio/AV as a pass. Outstanding supported analysis is checked below.
        result.completed = result.fileReady && assessed.ready === true
          && (assessed.assessmentMode === 'progressive-production' || assessed.verified === true);
        if(assessed.assessmentMode==='progressive-production')result.completionScope='current-production-and-output-checks-not-artwork-acceptance-or-quality-guarantee';
        const technicalOrActualIssue = assessed.reviewSummary.problems.some(item => ['actual-defect', 'technical-evidence'].includes(item.kind));
        result.completion = { status: result.completed ? 'complete' : technicalOrActualIssue ? 'blocked'
          : assessed.reviewSummary.unverifiedCount > 0 ? 'unverified-observations' : 'in-progress',
          approvalRequired: false, fileReady: result.fileReady, productionReady: result.productionReady,
          reviewComplete: result.reviewComplete, requestFulfillment: assessed.reviewSummary.requestFulfillment,
          assessmentMode: assessed.assessmentMode, observationComplete: assessed.verified === true,
          qualityGuaranteed: false, unverifiedCount: assessed.reviewSummary.unverifiedCount,
          problemCount: assessed.reviewSummary.problemCount, perceptionVerifiedByServer: false };
      } catch (error) {
        result.approvalAvailable = false; result.completed = false;
        const safe = directorMcpPublicError(error, { path: `/api/director/mcp/projects/${value.id}/film`, status: error.statusCode || 503 });
        result.workflowInspection = { status: 'unavailable', code: safe?.code || 'director_film_inspection_unavailable',
          next: 'Inspect the original current render and its exact sources; this is not evidence that the media is defective.' };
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
    if (result.completed && result.preview) result.preview.status = 'saved-production-result';
    if (project(id, { includeDeleted: true }).revision !== value.revision) {
      result.completed = false; result.approvalAvailable = false; result.reviewStage = 'blocked';
      result.preview = null;
      result.currentOutput = { ...result.currentOutput, status: 'work-changed-during-inspection', valid: false };
      result.fileReady = false; result.productionReady = false; result.reviewComplete = false;
      result.completion = { ...result.completion, status: 'blocked', fileReady: false, productionReady: false, reviewComplete: false };
    }
    return finish();
  }
  async function workflowState(value, result, options, assessed, assessmentAttempted = false) {
    const edit = directorFilmEdit(value), records = kind => db.prepare(`SELECT payload FROM ${tables[kind]} WHERE project_id=? ORDER BY rowid DESC`).all(value.id).map(row => JSON.parse(row.payload));
    // Before a delivery exists, reuse the same current-render assessment owner.
    // An attempted failed inspection must not run twice in this response; the
    // next fresh read still revalidates it. This query saves no judgment.
    if (!assessed && !assessmentAttempted && edit.currentRenderOperationId) {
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
    const nativeCandidates=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='director_external_operations'").get()
      ?db.prepare('SELECT payload FROM director_external_operations WHERE project_id=? ORDER BY rowid DESC').all(value.id)
        .map(row=>JSON.parse(row.payload)).filter(item=>item.status==='succeeded'):[];
    const sceneCandidates=records('candidates').concat(nativeCandidates);
    const executionSummary = typeof execution.summary === 'function' ? execution.summary(value.id, { includeItems: false }) : null;
    result.workflow = directorFilmWorkflowContext({ project: value, film: result, operations: records('operations'), candidates: sceneCandidates,
      reviewTargets: assessed?.reviewTargets || [], feedback: records('feedback'), actions: actionRows,
      preparation: directorFilmRenderPreparation(value), execution: executionSummary });
    if (assessed?.stageCoverage) result.workflow.productionCoverage = copy(assessed.stageCoverage);
    if (assessed?.stageCoverage?.visualReferenceReuse && result.workflow.production?.generationAdmissionUnchanged === true)
      result.production = copy(result.workflow.production);
    if (result.workflow.production?.generationAttempts) {
      const { generationAttempts, nextAction, nextGenerationInput } = result.workflow.production;
      result.production = { ...result.production, generationAttempts: copy(generationAttempts), nextAction,
        nextGenerationInput: copy(nextGenerationInput) };
    }
    const pendingScene = result.workflow.production?.pendingPresentation;
    if (pendingScene?.operationId && pendingScene.source && pendingScene.sourceRevision && pendingScene.range) {
      const shot = value.plan.shots.find(item=>item.id===pendingScene.shotId);
      if (shot) result.workflow.production.scopeReview = comparisonContext(value,{target:{kind:'candidate',operationId:pendingScene.operationId},
        source:pendingScene.source,sourceRevision:pendingScene.sourceRevision,range:pendingScene.range,shot},options.actor)?.scopeReview || null;
    }
    if(result.production&&result.workflow.production?.connectionReview)
      result.production.connectionReview=copy(result.workflow.production.connectionReview);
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
    if(audioAnalysis.available){
      try{
        const targetRefs=[],seenShots=new Set(),candidateRows=records('candidates');
        let candidateScanTruncated=false,nativeReadReference=null;
        // v2 sound content belongs to exact scene production. Reuse those
        // analyses rather than launch another whole-render transcription after
        // every cumulative assembly. Explicit/known findings still flow below.
        if(audioOutput?.measurement.hasAudio&&currentOperation&&value.authoring.production?.contractVersion!==2)targetRefs.push({kind:'render',operationId:currentOperation.id});
        else{
          // A saved render or presentation is not a prerequisite to examining
          // generated sound. Prefer the actual edited use, then one current
          // owned candidate per still-unplaced shot; do not repeat old takes.
          for(const placement of edit.placements){targetRefs.push({kind:'placement',placementId:placement.id});seenShots.add(placement.shotId);}
          // Only an undecided presentation owns this priority. A retained
          // revise/stop decision must not hide its newer unpresented repair.
          const pending=result.workflow.production?.pendingPresentation;
          if(pending){const op=generation(value.id,pending.operationId);if(!seenShots.has(op.shotId)){
            targetRefs.push({kind:'candidate',operationId:op.id});seenShots.add(op.shotId);}}
          for(const choice of result.workflow.production?.choices||[])if(choice.current===true&&!seenShots.has(choice.shotId)){
            targetRefs.push({kind:'candidate',operationId:choice.operationId});seenShots.add(choice.shotId);}
          const native=typeof execution.summary==='function'?execution.summary(value.id,{limit:100}):null;
          candidateScanTruncated=(native?.operationPage?.total||0)>(native?.operations?.length||0);
          nativeReadReference=native?.readReference||null;
          const latest=[...candidateRows,...(native?.operations||[])].sort((left,right)=>(right.createdAt||'').localeCompare(left.createdAt||''));
          for(const op of latest){
            const shot=value.plan?.shots?.find(item=>item.id===op.shotId);
            if(!shot||seenShots.has(shot.id)||op.status!=='succeeded'||op.stale===true)continue;
            if(op.snapshot?.productionContractVersion===2&&op.snapshot.productionShotBasis!==directorProductionShotBasis(value,shot.id))continue;
            targetRefs.push({kind:'candidate',operationId:op.id});seenShots.add(shot.id);
          }
        }
        const retained=edit.audioAnalyses||[];
        // Existing final-output findings must remain visible even when stage
        // analysis is reused; no new whole-output analysis is implied here.
        if(value.authoring.production?.contractVersion===2&&currentOperation&&audioOutput?.measurement.hasAudio
          &&retained.some(item=>item.target?.kind==='render'&&item.target.operationId===currentOperation.id)
          &&!targetRefs.some(item=>item.kind==='render'))targetRefs.push({kind:'render',operationId:currentOperation.id});
        const models=targetRefs.length?await audioAnalysis.models():[];
        const plans=[],statuses=[],recoveryReferences=[],targetErrors=[];
        for(const target of targetRefs.slice(0,12)){
          let analysisTarget;
          try{analysisTarget=await resolveTarget(value,target);}
          catch(error){targetErrors.push({target:copy(target),error:directorMcpPublicError(error,{path:`/api/director/mcp/projects/${value.id}/film`,status:error.statusCode||503})});continue;}
          if(!analysisTarget.measurement.hasAudio)continue;
          const plan=directorAudioAnalysisRangePlan({project:value,resolved:analysisTarget,models,analyses:retained});
          if(value.authoring.production?.contractVersion===2&&target.kind==='render'){
            for(const range of plan.rangePage.items)range.startOptions=[];
            plan.supportedWorkRemaining=false;
          }
          if(analysisTarget.source.kind==='asset')plan.audioSourceReadReference={toolName:'awiw_app_director_audio_source_get',
            arguments:{projectId:value.id,assetId:analysisTarget.source.assetId,sourceKind:'video-audio'},
            instruction:'Read the exact audio-source revision and duration before technical audio_measure; do not substitute the video analysis revision for its audio owner revision.'};
          plans.push(plan);
          for(const item of retained.filter(item=>item.sourceRevision===analysisTarget.sourceRevision&&digest(item.source)===digest(analysisTarget.source)
            &&directorAudioAnalysisTargetEquivalent(value,item,analysisTarget)&&directorAudioAnalysisIntentMatches(value,analysisTarget,item))){
            try{const state=await audioAnalysis.read(item);statuses.push({requestId:item.requestId,status:state.status,findings:state.findings,
              promptInstructionComparison:state.promptInstructionComparison,
              bindingDigest:item.bindingDigest,sourceRevision:item.sourceRevision,range:copy(item.range),intentDigest:digest(item.intent),currentBasis:true,
              investigation:audioInvestigationState(value,item,state,options.actor),
              readReference:{toolName:'awiw_app_director_audio_analysis_get',arguments:{projectId:value.id,requestId:item.requestId}}});}
            catch(error){let recoveryReference=null;
              if(missingAnalysisRun(error))try{
                const original=originalAnalysisInput(value.id,item,options.actor);await assertAnalysisCurrent(value.id,item);
                if(models.some(model=>model.modelId===item.modelId&&model.ready)){
                  recoveryReference={toolName:'awiw_app_director_audio_analysis_start',arguments:{projectId:value.id,...copy(original)},
                    originalRequestId:item.requestId,instruction:'Replay this exact original journal request once. Reuse its already cached source; do not create a new request or import audio again.'};
                  recoveryReferences.push(recoveryReference);
                }
              }catch{/* Unknown actor/journal/source is not permission to execute another analysis. */}
              statuses.push({requestId:item.requestId,status:missingAnalysisRun(error)?'not-admitted-original-request':'unresolved-original-request',
                readReference:{toolName:'awiw_app_director_audio_analysis_get',arguments:{projectId:value.id,requestId:item.requestId}},
                ...(recoveryReference?{recoveryReference}:{})});}
          }
        }
        if(plans.length){
          const plan=plans.find(item=>item.supportedWorkRemaining)||plans[0];
          const pending=statuses.filter(item=>['queued','running'].includes(item.status));
          const scanTruncated=targetRefs.length>12||candidateScanTruncated;
          const recoveryBlocked=scanTruncated||targetErrors.length>0||statuses.some(item=>['failed','cancelled','error','unresolved-original-request'].includes(item.status)
            ||item.status==='not-admitted-original-request'&&!item.recoveryReference);
          result.workflow.audio.analysis={...plan,available:plans.some(item=>item.available),adapterAvailable:true,analyses:statuses,
            targets:plans.filter(item=>item!==plan),
            targetScan:{knownTotal:targetRefs.length,returned:Math.min(targetRefs.length,12),truncated:scanTruncated,
              currentWorkReadReference:{toolName:'awiw_app_director_project_get',arguments:{projectId:value.id}},
              candidateReadReference:{toolName:'awiw_app_director_film_history_list',arguments:{projectId:value.id,kind:'candidates',offset:0,limit:50}},
              nativeReadReference,
              scope:'Current edited ranges and latest current owned scene candidates; no rendering, presentation or keep is required to inspect sound.'},
            targetErrors:{items:targetErrors,total:targetErrors.length,truncated:false},
            pendingReadRefs:pending.map(item=>item.readReference),recoveryReferences,
            supportedWorkRemaining:plans.some(item=>item.rangePage.items.some(range=>range.startOptions?.length>0))||recoveryReferences.length>0,
            recoveryBlocked,blockedReason:scanTruncated?'analysis-target-history-truncated-inspect-before-termination'
              :targetErrors.length?'inspect-exact-failed-analysis-target-source':recoveryBlocked?'inspect-original-analysis-without-blind-retry':plan.blockedReason,
            actualListeningVerified:false};
        }else if(targetErrors.length||targetRefs.length>12||candidateScanTruncated)result.workflow.audio.analysis={available:false,supportedWorkRemaining:false,recoveryBlocked:true,
          targetErrors:{items:targetErrors,total:targetErrors.length,truncated:false},
          targetScan:{knownTotal:targetRefs.length,returned:Math.min(targetRefs.length,12),truncated:targetRefs.length>12||candidateScanTruncated,nativeReadReference},
          blockedReason:targetRefs.length>12||candidateScanTruncated?'analysis-target-history-truncated-inspect-before-termination':'inspect-exact-failed-analysis-target-source',actualListeningVerified:false};
      }catch{result.workflow.audio.analysis={available:false,supportedWorkRemaining:false,recoveryBlocked:true,
        blockedReason:'current-analysis-source-or-existing-asr-readiness-inspection-failed',actualListeningVerified:false};}
    }
    if(!result.workflow.audio.analysis)result.workflow.audio.analysis={available:false,supportedWorkRemaining:false,
      blockedReason:audioAnalysis.available?'no-current-sounding-analysis-target':'existing-voice-adapter-unavailable',actualListeningVerified:false};
    const retainedAudioDefects=(directorFilmEdit(value).audioInvestigations||[]).filter(item=>item.classification==='actual-defect')
      .filter(item=>!repairs.resolutionFor(value,item.defectReviewId).resolved)
      .map(item=>({analysisRequestId:item.analysisRequestId,bindingDigest:item.bindingDigest,sourceRevision:item.sourceRevision,range:copy(item.range),
        intentDigest:item.intentDigest,findingsDigest:item.findingsDigest,defectReviewId:item.defectReviewId,repairRequired:true,
        readReference:{toolName:'awiw_app_director_film_record_get',arguments:{projectId:value.id,kind:'review',recordId:item.defectReviewId}},
        repairReference:{toolName:'awiw_app_director_guidance_get',arguments:{topic:'repair-choice'}}}));
    result.workflow.audio.analysis.retainedDefects={items:retainedAudioDefects.slice(0,12),total:retainedAudioDefects.length,
      truncated:retainedAudioDefects.length>12,fullRead:{toolName:'awiw_app_director_project_get',arguments:{projectId:value.id}}};
    const investigations=result.workflow.audio.analysis.analyses||[];
    const investigationPending=investigations.some(item=>item.status==='complete'&&item.findings?.some(finding=>finding.severity==='suspected-not-confirmed')
      &&(!item.investigation||item.investigation.needsInvestigation||item.investigation.repairRequired));
    const analysisWaiting=(result.workflow.audio.analysis.pendingReadRefs?.length||0)>0;
    const analysisWork=result.workflow.audio.analysis.available===true&&result.workflow.audio.analysis.supportedWorkRemaining===true;
    if(investigationPending||retainedAudioDefects.length||result.workflow.audio.analysis.recoveryBlocked||analysisWaiting||analysisWork){
      result.completed=false;result.approvalAvailable=false;result.workflow.completed=false;
      result.productionReady=false;
      result.completion={...result.completion,status:retainedAudioDefects.length||result.workflow.audio.analysis.recoveryBlocked?'blocked':'in-progress'};
      result.completion.productionReady=false;
      result.reviewStage=retainedAudioDefects.length||result.workflow.audio.analysis.recoveryBlocked?'blocked':'not-ready';
      result.audioInvestigationComplete=false;result.workflow.audioInvestigationComplete=false;
    }else{result.audioInvestigationComplete=true;result.workflow.audioInvestigationComplete=true;}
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
    if(result.preview)result.preview.status=result.completed?'saved-production-result':'working-preview-review-in-progress';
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
    if (['frames', 'temporal'].includes(input.kind)) assertPlacementPictureSource(resolved);
    if(input.target.kind==='scene-connection'&&input.kind!=='temporal')throw fail(400,'Scene connection evidence uses both exact source windows as temporal material. Use the returned template; request individual source frames through their detail targets.',
      'director_scene_connection_invalid',{connectionIssue:{field:'kind',reason:'scene-connection-temporal-required',nextAction:'use-current-scene-connection-temporal-template',
        prepare:{arguments:{projectId:id,expectedRevision:value.revision,target:copy(input.target),kind:'temporal',purpose:'connection'}}}});
    if (!directorFilmRangeCovers(resolved.range, requested)) throw fail(400, 'Keep evidence inside its exact target range.');
    const manifest = await evidence.prepare({ environmentId: value.environmentId, source: resolved.source, sourceRevision: resolved.sourceRevision, range: requested, kind: input.kind,
      ...(input.purpose?{purpose:input.purpose}:{}),...(input.frameTimes?{frameTimes:input.frameTimes}:{}) });
    if (manifest.sourceRevision !== resolved.sourceRevision || manifest.kind !== input.kind
      || digest(manifest.range) !== digest(normalizeDirectorEvidenceRange(requested, resolved.measurement.duration))
      || digest(manifest.requestedRange ?? manifest.range) !== digest(requested) || !Array.isArray(manifest.parts)
      || !manifest.parts.length || manifest.parts.some((part, index) => part.index !== index || !hash.safeParse(part.recipeDigest).success)) throw fail(502, 'The evidence owner returned an incomplete exact media manifest.');
    const record = { id: randomUUID(), requestId: input.requestId, projectId: id, target: input.target, basisFingerprint: basis(value, resolved), targetRange: resolved.range,
      source: resolved.source, sourceRevision: resolved.sourceRevision, manifest: copy(manifest), measurement: resolved.measurement,
      profile: directorFilmReviewProfile({ project: value, ...resolved }), createdAt: stamp(), actor: sanitizeMcpActor(actor) || null };
    if (resolved.placement?.colorTransform) record.pictureEvidenceScope = 'audio-from-original-source-only-picture-transform-needs-render';
    if(resolved.connection){
      const pending=connectionFailureState(value,resolved);
      record.connectionContext={...directorSceneConnectionContext(value,resolved),
        unresolvedFailures:directorSceneConnectionFailureContext(pending.failures,pending.scope)};
    }
    if(resolved.boundaryContext)record.boundaryContext=copy(resolved.boundaryContext);
    const latest = project(id);
    const response = mutation(latest, input, 'evidence', original, () => save('evidence', record), actor);
    return { ...response, evidence: { id: record.id, target: record.target, basisFingerprint: record.basisFingerprint, partCount: manifest.parts.length,
      profile: directorFilmReviewProfile({ project: latest, ...resolved }), readReference: { projectId: id, evidenceId: record.id },
      reviewSubmission: directorFilmReviewSubmissionContext({ projectId: id, projectRevision: response.project.revision,
        target: record.target, basisFingerprint: record.basisFingerprint, profileVersion: record.profile.id,
        source: record.source, sourceRevision: record.sourceRevision, range: record.targetRange,
        evidenceIds: [record.id], currentBasisVerified: true }),
      comparisonContext: comparisonContext(latest, resolved, actor),
      ...(record.connectionContext?{connectionContext:copy(record.connectionContext)}:{}),
      ...(record.boundaryContext?{boundaryContext:copy(record.boundaryContext)}:{}),
      ...(record.pictureEvidenceScope ? { pictureEvidenceScope: record.pictureEvidenceScope } : {}),
      issuance: evidenceIssuance.inspect({ record, actor }) } };
  }
  function evidenceGet(id, evidenceId, { offset = 0, limit = 10, actor } = {}) { const value = project(id), record = read('evidence', evidenceId, id); if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose a bounded evidence manifest page.');
    const { parts, ...manifest } = record.manifest; return size({ ...record, manifest: { ...manifest, parts: parts.slice(offset, offset + limit), partPage: { offset, limit, total: parts.length } },
      comparisonContext: comparisonContext(value, { target: record.target, source: record.source, sourceRevision: record.sourceRevision,
        range: record.targetRange, shot: record.target.kind === 'candidate' ? value.plan.shots.find(item => item.id === generation(id, record.target.operationId).shotId)
          : record.target.kind === 'placement' ? value.plan.shots.find(item => item.id === directorFilmEdit(value).placements.find(placement => placement.id === record.target.placementId)?.shotId) : null }, actor),
      reviewSubmission: directorFilmReviewSubmissionContext({ projectId: id, projectRevision: value.revision,
        target: record.target, basisFingerprint: record.basisFingerprint, profileVersion: record.profile.id,
        source: record.source, sourceRevision: record.sourceRevision, range: record.targetRange,
        evidenceIds: [record.id], currentBasisVerified: false }),
      issuance: evidenceIssuance.inspect({ record, actor, offset, limit }) }); }
  // Internal continuation admission only. Historical reads remain available;
  // a delivered part is progress only while its exact source and criteria are
  // current and that part was issued to this authenticated actor. Preparation
  // alone checks its original actor/current source, never part consumption. No review,
  // media issuance or quality claim is produced by this predicate.
  async function isCurrentEvidence(id, evidenceId, basisFingerprint, actor, partIndex) {
    try {
      const preparation = partIndex === undefined;
      if (!preparation && (!Number.isSafeInteger(partIndex) || partIndex < 0)) return false;
      const value = project(id), record = read('evidence', evidenceId, id);
      if (record.basisFingerprint !== basisFingerprint || preparation && directorFilmActorKey(actor) !== directorFilmActorKey(record.actor)) return false;
      let expected;
      if (record.target.kind === 'reference') {
        const resolved = await referenceEvidence.resolve(value, record.target.referenceId);
        expected = { projectId: id, target: record.target, basisFingerprint: resolved.basisFingerprint,
          source: { kind: 'cached-image', sourceId: resolved.reference.sourceId }, sourceRevision: resolved.receipt.revision,
          kind: 'image', range: null, methodVersion: DIRECTOR_EVIDENCE_METHOD };
      } else {
        const resolved = await resolveTarget(value, record.target), range = record.manifest.requestedRange ?? record.manifest.range;
        if (!directorFilmRangeCovers(resolved.range, range) || digest(record.targetRange) !== digest(resolved.range)) return false;
        expected = { projectId: id, target: record.target, basisFingerprint: basis(value, resolved), source: resolved.source,
          sourceRevision: resolved.sourceRevision, kind: record.manifest.kind, range,
          methodVersion: evidence.capabilities(sanitizeMcpActor(actor))?.methodVersion };
      }
      const inspected = evidenceIssuance.inspect({ record, actor, expected, offset: preparation ? 0 : partIndex, limit: 1 });
      return project(id).revision === value.revision && inspected.current === true
        && (preparation || inspected.parts[0]?.index === partIndex && inspected.parts[0].status === 'issued-not-perception');
    } catch { return false; }
  }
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
      ...(record.identityScopeResolutions?.length ? { identityScopeResolutions: copy(record.identityScopeResolutions) } : {}),
      perceptionVerifiedByServer: false, readReference: { projectId: record.projectId, judgmentId: record.id } },
      responseLoss: directorFilmReviewRecoveryContext({ projectId: record.projectId, reviewId: record.id }),
      ...(record.feedbackResolution ? { feedbackResolution: copy(record.feedbackResolution) } : {}) };
  }
  function connectionFailureState(value,resolved){
    const scope=directorSceneConnectionFailureScope(value,resolved);
    const reviews=db.prepare("SELECT payload FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.target.kind')='scene-connection' ORDER BY rowid").all(value.id)
      .map(row=>JSON.parse(row.payload));
    const legacyShotId=review=>{try{return generation(value.id,review.target.operationId).shotId;}
      catch{return review.target.operationId===resolved.target.operationId?scope?.rightShotId:null;}};
    return {scope,failures:directorSceneConnectionUnresolved({reviews,scope,legacyShotId,
      current:{basisFingerprint:basis(value,resolved),source:resolved.source,sourceRevision:resolved.sourceRevision}})};
  }
  const reviewInputBinding = (value, resolved) => digest({ environmentId: value.environmentId,
    target: resolved.target, source: resolved.source, sourceRevision: resolved.sourceRevision,
    range: resolved.range, basisFingerprint: basis(value, resolved) });
  async function editInputBinding(value, retained) {
    const currentEdit = directorFilmEdit(value), placements = [], audio = [];
    for (const row of [...retained.placements, ...currentEdit.placements]) {
      const op = generation(value.id, row.operationId, 'placements.operationId'), source = candidateSource(op);
      if (op.shotId !== row.shotId || digest(source) !== digest(row.source)) throw fail(409, 'The exact edit source changed.');
      const measured = await probeSource(value.environmentId, { source, sourceRevision: row.sourceRevision });
      if (!directorFilmRangeCovers({ start: 0, end: measured.duration }, { start: row.sourceIn, end: row.sourceOut }))
        throw fail(409, 'The exact edit source range changed.');
      placements.push({ placement: row, sourceRevision: measured.sourceRevision, duration: measured.duration,
        width: measured.width, height: measured.height, fps: measured.fps, hasAudio: measured.hasAudio });
    }
    for (const cue of [...(retained.audioMix?.cues || []), ...(currentEdit.audioMix?.cues || [])]) {
      if (typeof media.probeAudio !== 'function') throw fail(503, 'The exact audio owner is unavailable.');
      const measured = await media.probeAudio(value.environmentId, { source: cue.source, sourceRevision: cue.sourceRevision });
      const revision = measured.sourceRevision || measured.revision;
      if (revision !== cue.sourceRevision || !Number.isFinite(measured.duration) || measured.duration <= 0 || cue.sourceOut > measured.duration + 1e-6)
        throw fail(409, 'The exact edit audio source changed.');
      audio.push({ cue, sourceRevision: revision, duration: measured.duration, sampleRate: measured.sampleRate, channels: measured.channels });
    }
    return digest({ environmentId: value.environmentId, currentEdit: directorFilmRenderFingerprint(value), placements,
      audioMix: retained.audioMix, audioSourceReceipts: retained.audioSourceReceipts, audio });
  }
  async function isCorrectablePreAdmissionRejection(id, request, error, actor) {
    const proof = error && typeof error === 'object' ? authoringInputRejections.get(error) : null;
    const exactCall = () => proof && authoringInputRejections.get(error) === proof && request?.method === 'POST' && ['review', 'edit'].includes(proof.kind)
      && request.path === '/api/director/mcp/projects/' + id + (proof.kind === 'edit' ? '/edit' : '/judgments')
      && proof.projectId === id && request.body === proof.body && authoringInputCalls.get(request.body) === proof.call
      && authoringInputRequests.get(id + ':' + proof.requestId) === proof.call && proof.call.commitStarted !== true
      && request.body.requestId === proof.requestId && request.body.expectedRevision === proof.revision
      && error.statusCode === proof.statusCode && error.code === proof.code && [400, 409].includes(error.statusCode)
      && directorFilmActorKey(actor) === proof.actorKey;
    if (!exactCall()) return false;
    try {
      supported(); const value = current(id, proof.revision);
      if (value.authoring.production?.stopped || journal.get(proof.requestId)
        || digest(request.body) !== proof.inputDigest) return false;
      const binding = proof.kind === 'edit' ? await editInputBinding(value, proof.edit)
        : reviewInputBinding(value, await resolveTarget(value, proof.target));
      const latest = current(id, proof.revision);
      return exactCall() && !latest.authoring.production?.stopped && !journal.get(proof.requestId)
        && digest(request.body) === proof.inputDigest && binding === proof.binding;
    } catch { return false; }
  }
  async function reviewSave(id, body, actor) {
    const call = authoringInputCall(id, body);
    try { return await reviewSaveInput(id, body, actor, call); }
    catch (error) {
      if (error && typeof error === 'object' && authoringInputRejections.get(error)?.call !== call) authoringInputRejections.delete(error);
      throw error;
    }
  }
  async function reviewSaveInput(id, body, actor, call) {
    supported(); const { input, original, reused } = parsed(directorMcpFilmReviewSchema, id, body, 'review'); if (reused) return reviewResponse(reused);
    const value = current(id, input.expectedRevision), resolved = await resolveTarget(value, input.target), expectedBasis = basis(value, resolved);
    // Only these direct, nonmutating input checks mint private authority. Errors
    // from source/owner ports, protection policy and mutation are never marked,
    // even if they reuse a prior error object or the same public error code.
    const rejectInput = (...args) => {
      const error = fail(...args);
      authoringInputRejections.set(error, { kind: 'review', projectId: id, requestId: input.requestId, revision: input.expectedRevision,
        body, call, inputDigest: digest(JSON.parse(original)), target: copy(input.target),
        actorKey: directorFilmActorKey(actor), binding: reviewInputBinding(value, resolved), statusCode: error.statusCode, code: error.code });
      throw error;
    };
    if (input.basisFingerprint !== expectedBasis) rejectInput(409, 'The review target or current criteria changed. Read new exact evidence.', 'director_film_evidence_stale',
      { reviewEvidenceIssue: { field: 'basisFingerprint', reason: 'current-basis-mismatch', nextAction: 'read-current-film-evidence' } });
    const profile = directorFilmReviewProfile({ project: value, ...resolved }), wanted = profile.items.map(item => item.id);
    if (profile.items.some(item => (item.modalities || [item.modality]).some(modality => ['pixels', 'temporal'].includes(modality))
      && input.items.find(observed => observed.id === item.id)?.result === 'pass')) assertPlacementPictureSource(resolved);
    if (input.profileVersion !== profile.id) rejectInput(409, 'Use the current Film review profile for a new judgment. Older accepted requests remain recoverable by their original identity.', 'director_film_evidence_stale',
      { reviewEvidenceIssue: { field: 'profileVersion', reason: 'current-profile-mismatch', nextAction: 'read-current-film-evidence' } });
    if (new Set(input.items.map(item => item.id)).size !== wanted.length || input.items.length !== wanted.length || wanted.some(id => !input.items.some(item => item.id === id)))
      rejectInput(400, 'Judge every applicable profile item exactly once; required items cannot be removed.');
    if (new Set(input.evidenceIds).size !== input.evidenceIds.length || new Set(input.consumption.parts.map(item => item.evidenceId)).size !== input.consumption.parts.length)
      rejectInput(400, 'Use distinct evidence and consumption identities.');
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
      rejectInput(409, 'Use evidence bound to these exact current criteria, source and target.', 'director_film_evidence_stale',
        { reviewEvidenceIssue: { field: 'evidenceIds', reason: 'current-target-source-or-basis-mismatch', nextAction: 'read-current-film-evidence' } });
    const actorKey = directorFilmActorKey(actor);
    const consumed = record => {
      const declaration = input.consumption.parts.find(item => item.evidenceId === record.id), indices = declaration?.partIndices || [];
      return indices.length === record.manifest.parts.length && new Set(indices).size === indices.length
        && record.manifest.parts.every(part => indices.includes(part.index) && db.prepare('SELECT 1 FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=? AND part_index=?').get(record.id, actorKey, part.index));
    };
    const rejectConsumption = (field, reason, declarationIndex, indices) => {
      const partIndices = indices && [...new Set(indices)].filter(index => Number.isSafeInteger(index) && index >= 0 && index <= 16383).slice(0, 64);
      rejectInput(409, 'Declared consumption must identify exact parts issued to this connection.', 'director_film_review_evidence_missing',
        { reviewEvidenceIssue: { field, reason, nextAction: 'read-current-evidence-issuance', declarationIndex,
          ...(partIndices ? { partIndices, ...(partIndices.length < new Set(indices).size ? { partIndicesTruncated: true } : {}) } : {}) } });
    };
    for (const [declarationIndex, declaration] of input.consumption.parts.entries()) {
      const record = records.find(item => item.id === declaration.evidenceId);
      if (!record) rejectConsumption('consumption.parts.evidenceId', 'not-in-declared-evidence', declarationIndex);
      const seenIndices = new Set();
      const duplicates = declaration.partIndices.filter(index => {
        if (seenIndices.has(index)) return true;
        seenIndices.add(index); return false;
      });
      if (duplicates.length) rejectConsumption('consumption.parts.partIndices', 'duplicate-index', declarationIndex, duplicates);
      const issued = index => db.prepare('SELECT 1 FROM director_external_evidence_issued WHERE evidence_id=? AND actor_key=? AND part_index=?').get(record.id, actorKey, index);
      const invalidIndex = declaration.partIndices.find(index => !record.manifest.parts[index] || !issued(index));
      if (invalidIndex !== undefined) {
        const unknown = !record.manifest.parts[invalidIndex];
        rejectConsumption('consumption.parts.partIndices', unknown ? 'unknown-part-index' : 'not-issued-to-current-actor', declarationIndex,
          declaration.partIndices.filter(index => unknown ? !record.manifest.parts[index] : record.manifest.parts[index] && !issued(index)));
      }
    }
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
    if (missing.length) rejectInput(409, 'Pass requires exact issued media, complete target coverage and a verified client consumption capability.', 'director_film_review_evidence_missing', { missingItems: missing });
    const identityContext = directorIdentityComparisonContext(value, resolved, { actor });
    if (identityContext && input.items.some(item => item.id === 'identity-and-cast' && item.result === 'pass')) {
      const pins = [...new Map(identityContext.subjects.flatMap(item => item.references).map(item => [item.referenceId, item])).values()];
      if (pins.length) await referenceEvidence.validateReferenceChecks({ project: value, checks: pins, actor });
    }
    const identityComparisons = await validateDirectorIdentityComparisons(value, input, { context: identityContext, actor,
      validatePreviousSelection: validateIdentityPredecessor });
    const priorIdentityReviews = identityContext ? db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? ORDER BY rowid DESC').all(id)
      .map(row=>JSON.parse(row.payload)) : [];
    const identityScopeResolutions = directorIdentityScopeResolutions(value,resolved,input,{context:identityContext,comparisons:identityComparisons,
      previousReviews:priorIdentityReviews,currentBasis:expectedBasis,currentProfile:profile,scopeChanges:review=>identityScopeChanges(value,resolved,review),
      actorKey:previousActor=>directorFilmActorKey(previousActor===undefined?actor:previousActor)});
    const connectionObservation=validateDirectorConnectionObservations(input,resolved);
    const connectionFailures=connectionFailureState(value,resolved);
    const connectionFailureResolution=validateDirectorConnectionFailureResolutions({input,resolved,...connectionFailures});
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
    if(identityScopeResolutions.length)record.identityScopeResolutions=identityScopeResolutions;
    if(connectionObservation)record.connectionObservation=connectionObservation;
    if(connectionFailures.scope)record.connectionScope=copy(connectionFailures.scope);
    if(connectionFailureResolution)record.connectionFailureResolution=connectionFailureResolution;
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
    const op = read('operations', delivery.renderOperationId, value.id);
    const presentedClips = edit.placements.map(item => ({ placementId: item.id, shotId: item.shotId, candidateOperationId: item.operationId,
      source: item.source, sourceRevision: item.sourceRevision, sourceIn: item.sourceIn, sourceOut: item.sourceOut,
      ...(normalizeVideoColorTransform(item.colorTransform) ? { colorTransform: normalizeVideoColorTransform(item.colorTransform) } : {}) }));
    // Revision intent belongs to the still-presented saved bytes and edit.
    // Desired story/sound changes need not already match the old render's
    // creative fingerprint. Final delivery/acceptance keep exactRender checks.
    if (edit.currentRenderOperationId !== op.id || op.projectId !== value.id || op.status !== 'succeeded'
      || !op.result?.assetId || op.result.saveStatus !== 'saved' || op.result.assetId !== delivery.assetId
      || op.result.sourceRevision !== delivery.sourceRevision || op.snapshot?.renderPlanFingerprint !== delivery.renderPlanFingerprint
      || !Array.isArray(op.snapshot?.clips) || digest(presentedClips) !== digest(op.snapshot.clips)
      || digest(edit.audioMix ?? null) !== digest(op.snapshot.audioMix ?? null))
      throw fail(409, 'Bind this revision request to the unchanged currently presented saved edit and output.', 'director_film_feedback_version_stale');
    const output = await media.readRendered(op);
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
    const call = authoringInputCall(id, body);
    try { return await editSaveInput(id, body, actor, call); }
    catch (error) {
      if (error && typeof error === 'object' && authoringInputRejections.get(error)?.call !== call) authoringInputRejections.delete(error);
      throw error;
    }
  }
  async function editSaveInput(id, body, actor, call) {
    supported(); const { input, original, reused } = parsed(directorMcpFilmEditSchema, id, body, 'edit');
    if (reused) { const impacts = db.prepare('SELECT id FROM director_external_film_impacts WHERE id=? AND project_id=?').get(input.requestId, id)
      ? impactGet(id, input.requestId) : { available: false, reason: 'older-edit-has-no-retained-impact-manifest', originalsPreserved: true };
      return { ...reused, impacts, ...(impacts.revisionFeedback ? { revisionFeedback: copy(impacts.revisionFeedback) } : {}) }; }
    return applyEdit(id, input, original, actor, undefined, { body, call });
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
  const applyEdit = (id, input, original, actor, authored, rejectionContext) => directorTimingRun('edit-compose', { projectId: id, requestId: input.requestId }, () => applyEditInner(id, input, original, actor, authored, rejectionContext));
  async function applyEditInner(id, input, original, actor, authored, rejectionContext) {
    const value = authored?.project || current(id, input.expectedRevision), revisionFeedback = await prepareRevisionFeedback(value, input.revisionFeedback, input.requestId, actor), placements = [];
    for (const placement of input.placements) {
      const op = generation(id, placement.operationId, 'placements.operationId'); if (op.shotId !== placement.shotId || !value.plan?.shots?.some(shot => shot.id === placement.shotId)) throw fail(409, 'Each placement must use a candidate from its saved shot.');
      const source = candidateSource(op), measured = await probeSource(value.environmentId, { source, sourceRevision: placement.sourceRevision });
      if (!directorFilmRangeCovers({ start: 0, end: measured.duration }, { start: placement.sourceIn, end: placement.sourceOut })) throw fail(400, 'Keep trims strictly inside actual source duration.');
      const { colorTransform: inputColor, ...rawPlacement } = placement, colorTransform = normalizeVideoColorTransform(inputColor);
      placements.push({ ...rawPlacement, source, ...(colorTransform ? { colorTransform } : {}) });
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
    // Validate the incoming owner-resolved timeline, not the previous edit's
    // duration when this edit adds or changes a selected source range.
    assertDirectorSoundMix({ ...value, authoring: { ...value.authoring, film: { ...directorFilmEdit(value), placements } } },
      audioMix, { final: false, duration: placements.reduce((total, item) => total + item.sourceOut - item.sourceIn, 0) });
    let rejectedInput;
    try {
      await repairs.validate(value, input, repairs.editEffects(value, placements, audioMix),
        rejectionContext ? { onInputRejected: error => { rejectedInput = error; } } : undefined);
    } catch (error) {
      if (rejectionContext && error === rejectedInput) {
        try {
          const edit = { placements: copy(placements), audioMix: copy(audioMix), audioSourceReceipts: copy(audioSourceReceipts) };
          const binding = await editInputBinding(value, edit), latest = current(id, input.expectedRevision);
          if (!latest.authoring.production?.stopped && !journal.get(input.requestId) && digest(rejectionContext.body) === digest(JSON.parse(original)))
            authoringInputRejections.set(error, { kind: 'edit', projectId: id, requestId: input.requestId, revision: input.expectedRevision,
              ...rejectionContext, inputDigest: digest(JSON.parse(original)), edit, binding, actorKey: directorFilmActorKey(actor),
              statusCode: error.statusCode, code: error.code });
        } catch { /* Source/owner uncertainty cannot create correction authority. Keep the original rejection. */ }
      }
      throw error;
    }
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
    if (rejectionContext) rejectionContext.call.commitStarted = true;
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
    // Finish current stage checks before committing the final assembly. A
    // partial/repair preview remains available without a creative preview pass.
    if(directorProductionComplete(value)&&value.authoring.production?.contractVersion===2){
      const coverage=await directorFilmStageCoverage(value,{read,assess:resolveProductionAssessment});
      if(coverage.applicable&&!coverage.complete)throw fail(409,'Recover the exact current scene and connection judgments before final assembly.','director_film_stage_review_required');
      const state=await currentState(id,{actor}),analysis=state.workflow?.audio?.analysis;
      if(analysis?.recoveryBlocked||analysis?.investigationPending||(analysis?.pendingReadRefs?.length||0)>0
        ||analysis?.available===true&&analysis.supportedWorkRemaining===true||state.audioInvestigationComplete===false)
        throw fail(409,'Finish the current stage sound analysis or its retained investigation before final assembly.','director_film_stage_audio_required');
    }
    assertDirectorSoundMix(value, edit.audioMix, { final: directorProductionComplete(value), requireBoundOriginal: true, duration: edit.placements.reduce((total, item) => total + item.sourceOut - item.sourceIn, 0) });
    if (edit.audioMix !== undefined) await validateDirectorFilmAudio({ project: value, audioMix: edit.audioMix,
      duration: edit.placements.reduce((total, item) => total + item.sourceOut - item.sourceIn, 0),
      probeAudio: typeof media.probeAudio === 'function' ? (...args) => media.probeAudio(...args) : undefined });
    await repairs.validate(value, input, { kind: 'render' });
    if (db.prepare("SELECT id FROM director_external_film_operations WHERE project_id=? AND status IN ('queued','running','canceling','unknown')").get(id)) throw fail(409, 'Inspect the active or unknown Film render before admitting another.', 'director_film_render_active');
    const snapshot = { schemaVersion: 1, projectId: id, environmentId: value.environmentId, renderPlanFingerprint: directorFilmRenderFingerprint(value),
      reviewCriteriaFingerprint: digest(directorFilmCriteria(value)),
      clips: edit.placements.map(item => ({ placementId: item.id, shotId: item.shotId, candidateOperationId: item.operationId, source: item.source, sourceRevision: item.sourceRevision, sourceIn: item.sourceIn, sourceOut: item.sourceOut,
        ...(normalizeVideoColorTransform(item.colorTransform) ? { colorTransform: normalizeVideoColorTransform(item.colorTransform) } : {}) })),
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
  async function handle({ method, path, body = {}, query, actor, operationExecution, signal }) {
    const investigationPath=/^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/audio\/analyses\/([a-f0-9-]{36})\/review$/.exec(path);
    const analysisPath=/^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/audio\/analyses\/([a-f0-9-]{36})$/.exec(path);
    if(analysisPath){if(method!=='GET'||Object.keys(query?.entries?Object.fromEntries(query.entries()):query||{}).length)throw fail(400,'Read this original analysis with GET and its exact work/request.');
      return {data:await audioAnalysisGet(analysisPath[1],analysisPath[2],actor)};}
    const measurementPath = /^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/audio\/measurements\/([a-fA-F0-9-]{36})$/.exec(path);
    const match = investigationPath ? [path,investigationPath[1],'audio','analyses',investigationPath[2]] : measurementPath ? [path, measurementPath[1], 'audio', 'measurements', measurementPath[2]]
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
    if(investigationPath){checked([]);if(method!=='POST'||body.analysisRequestId!==investigationPath[2])
      throw investigationError('analysisRequestId','invalid-investigation-route',400);
      return {data:await continueResponse(await audioAnalysisReview(id,body,actor))};}
    if (method === 'POST' && action === 'narration' && recordId === 'bind' && !sub) {
      checked([]); return { data: await continueResponse(await narrationBind(id, body, actor)) };
    }
    if(method==='POST'&&action==='audio'&&recordId==='analyses'&&!sub){checked([]);return {data:await continueResponse(await audioAnalysisStart(id,body,actor))};}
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
      if (action === 'film-operations' && recordId && !sub) {
        checked(['waitMs']); signal?.throwIfAborted();
        const response = values.waitMs === undefined ? operationGet(id, recordId)
          : await waitForDirectorOperation({ read: () => operationGet(id, recordId), waitMs: Number(values.waitMs), closing: () => closing, signal });
        signal?.throwIfAborted();
        return { data: await continueResponse(response) };
      }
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
    approvalSchema: directorMcpFilmApprovalSchema, deliverSchema: directorMcpFilmDeliverSchema, resolveProductionAssessment, retainedProgressiveCoverage, resolveRetainedStageTarget,
    readCurrentCompletion: (id, actor) => currentState(id, { actor }) });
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
  return { available, state, eventReady: id => track(eventReady(id)), resolveProductionPresentation, validateReferenceChecks: referenceEvidence.validateReferenceChecks,
    isCorrectablePreAdmissionRejection: (...args) => track(isCorrectablePreAdmissionRejection(...args)),
    audioAnalysisStart:(...args)=>track(audioAnalysisStart(...args)),audioAnalysisGet:(...args)=>track(audioAnalysisGet(...args)),
    audioAnalysisReview:(...args)=>track(audioAnalysisReview(...args)),
    currentState: (...args) => track(currentState(...args)), page, impactGet, evidencePrepare: (...args) => track(evidencePrepare(...args)), evidenceGet,
    isCurrentEvidence: (...args) => track(isCurrentEvidence(...args)),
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
