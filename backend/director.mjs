import { DatabaseSync } from 'node:sqlite';
import { createDirectorProductionHistoryArchive } from './director-history-store.mjs';
import { createDirectorMcpAuthoring, assertDirectorLocalAuthoring, isExternalDirector } from './director-mcp-authoring.mjs';
import { createDirectorMcpExecution } from './director-mcp-execution.mjs';
import { createDirectorMcpFilm } from './director-mcp-film.mjs';
import { createDirectorMcpChangeHistory } from './director-mcp-change-history.mjs';
import { createDirectorMcpGuidance } from './director-mcp-guidance.mjs';
import { createDirectorWorkDelete } from './director-work-delete.mjs';
import { directorClientProject, directorClientProjectSummary } from './director-client-project.mjs';
import { directorStartPreviews } from './director-start-summary.mjs';
import { simplePlanSchema, simplePlanMessages, normalizeSimplePlan, simplePlanCurrent, simplePlanOutputBudget, combineSimplePlans } from './director-simple-plan.mjs';
import { simpleScenesSchema, simpleScenesMessages, normalizeSimpleScenes, simpleScenesOutputBudget } from './director-simple-scenes.mjs';

import { mkdir, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { captureComfyExecutionBinding, withComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { DIRECTOR_LIMITS, directorIdentity, directorText, directorRequestedShotCount, directorStorySchema, directorShotsSchema, normalizeDirectorStory, normalizeDirectorShots, normalizeDirectorPlan, normalizeDirectorReferences, directorStoryMessages, directorShotMessages, directorTimelineAuthorityDigest } from './director-plan.mjs';
import { directorStoryDraftSchema, normalizeDirectorStoryDraft, directorStoryDraftMessages, directorStoryFingerprint, directorStoryInputFingerprint, directorGeneratedStoryScriptDigest, directorGeneratedStoryInputAuthorityDigest, directorGeneratedStorySourceCurrent, storyContent } from './director-story.mjs';
import { directorNarrativeScope, normalizeDirectorNarrative } from './director-narrative.mjs';
import { directorFilmProgressionScope, normalizeDirectorFilmProgression,
  directorFilmProgressionReviewScope, normalizeDirectorFilmProgressionReview,
  directorFilmProgressionRepairProposal, directorFilmProgressionPrefix,
  directorFilmProgressionRepairScope, normalizeDirectorFilmProgressionRepair } from './director-film-progression.mjs';
import { directorNarrativePlanAllocation, directorNarrativeEventScope, normalizeDirectorNarrativeEvent, normalizeDirectorNarrativeStoryboard, directorNarrativeWorldTasks, directorNarrativeWorldScope, normalizeDirectorNarrativeWorld, applyDirectorNarrativeWorlds, directorNarrativeScheduleScope, normalizeDirectorNarrativeSchedule, directorNarrativeDirectionScope, normalizeDirectorNarrativeCameraDirection, directorNarrativeFirstPictureProjection, directorNarrativeFirstPictureScope, normalizeDirectorNarrativeFirstPicture, directorNarrativePlanReview, directorNarrativePlanRepair, directorNarrativeSourceConfirmationInput } from './director-narrative-plan.mjs';
import { directorNarrativePropExtractionScope, normalizeDirectorNarrativePropExtraction,
  directorNarrativePropCoverageScope, normalizeDirectorNarrativePropCoverage,
  directorNarrativePropOutputCorrectionScope,
  directorNarrativePropStartScope, normalizeDirectorNarrativePropStartStates } from './director-narrative-props.mjs';
import { directorSourceConfirmationScope, normalizeDirectorSourceConfirmation, directorSourceConfirmationDecision } from './director-source-confirmation.mjs';
import { directorReferenceAnalysisSchema, directorReferenceAnalysisMessages, normalizeDirectorReferenceAnalysis, prepareDirectorReference } from './director-reference-analysis.mjs';
import { directorPlanSemanticReviewGlobalScope, directorPlanSemanticReviewMessages, normalizeDirectorPlanSemanticReview, directorPlanSemanticReviewFingerprint,
  directorPlanSemanticReviewCheckpointScope, directorPlanSemanticReviewCheckpointMessages, directorPlanSemanticReviewCheckpointFingerprint,
  directorPlanSemanticReviewCheckpointCurrent, directorPlanSemanticReviewCurrent, directorPlanSemanticRepairFinding,
  directorPlanStoryCoverageScope, directorPlanStoryCoverageMessages, normalizeDirectorPlanStoryCoverage,
  directorPlanStoryCoverageMatches } from './director-plan-semantic-review.mjs';

import { directorMaterialState } from './director-materials.mjs';
import { directorNarrativeSourceRolesScope, directorNarrativeSourceRolesScopes, normalizeDirectorNarrativeSourceRoles, normalizeDirectorNarrativeSourceRolesBatch } from './director-narrative-plan.mjs';
import { directorNarrativePerformanceScope, normalizeDirectorNarrativePerformance } from './director-narrative-plan.mjs';
import { directorNoSpeech, directorTimelineCurrent } from './director-shot-contract.mjs';

import { directorShotStateReviewSchema, directorShotStateReviewMessages } from './director-shot-state-review.mjs';




import { directorReviewSchema, normalizeDirectorReview, directorDeterministicReview, directorReviewMessages, directorReviewScopes, directorReviewScope, directorReviewCategories, directorPlanFingerprint } from './director-review.mjs';

const PREFIX = '/api/director';
const AI_ACTIVE = new Set(['queued', 'running']);
const EXECUTION_ACTIVE = new Set(['queued', 'running', 'generating', 'stopping', 'exporting']);
const WRITABLE = new Set(['name', 'idea', 'script', 'style', 'targetSeconds', 'language', 'spokenLanguage', 'modelId', 'analysisModelId', 'environmentId', 'recipeId', 'videoSettings', 'references', 'story', 'plan', 'comments']);
const CREATIVE = [...WRITABLE].filter(key => !['name', 'comments'].includes(key));
const SUMMARY_FIELDS = { id: true, revision: true, name: true, saveKind: true, savedAt: true, deletedAt: true, createdAt: true, updatedAt: true,
  authoring: { mode: true, genre: true, state: true },
  ai: { status: true }, production: { status: true }, execution: { ownerId: true, status: true, run: { status: true }, exports: [{ status: true, assetId: true, deletedAt: true, fileAvailable: true }] } };
const ACTIVITY_FIELDS = { ...SUMMARY_FIELDS, environmentId: true, modelId: true,
  ai: Object.fromEntries(['id', 'status', 'phase', 'operation', 'createdAt', 'updatedAt', 'finishedAt', 'completedStages', 'totalStages',
    'error', 'errorCode', 'cancelRequested', 'executionEnvironmentId', 'modelId'].map(key => [key, true])) };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const clone = value => structuredClone(value);
const stamp = () => new Date().toISOString();
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const errorMessage = error => String(error?.message || 'Director could not complete the request.').slice(0, 1200);
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);
// Rebuilding a suffix invalidates later realizations, but a finding about an
// earlier rejected shot is not a direction for every subsequent source event.
// The full repair/rejected review remains in diagnostics; each writer receives
// only its own correction and explicit app-owned participant-onset obligation.
export function directorShotRepairContext(repair, shotId) {
  if (!repair) return undefined;
  const findings = (repair.findings || []).filter(finding => finding.shotIds?.length
    ? finding.shotIds.includes(shotId) : repair.firstAffectedShotId === shotId);
  const sourceParticipants = (repair.sourceParticipants || []).filter(participant => participant.firstShotId === shotId);
  if (!findings.length && !sourceParticipants.length) return undefined;
  return { source: repair.source, findings: findings.map(finding => ({ ...directorPlanSemanticRepairFinding(finding),
    ...Object.fromEntries(['severity', 'type', 'source', 'sourceConfirmationId', 'sourceEvidence'].filter(key => finding[key] !== undefined)
      .map(key => [key, clone(finding[key])])) })), firstAffectedShotId: shotId,
    ...(findings.some(finding => finding.rejectedFindings?.length) ? {
      rejectedFindings: findings.flatMap(finding => (finding.rejectedFindings || []).map(directorPlanSemanticRepairFinding)),
    } : {}),
    sourceParticipants: clone(sourceParticipants),
    failedContract: clone((repair.failedContracts || []).find(shot => shot.id === shotId)) };
}
export function directorShotStateReviewInputFingerprint(base, plan, scope, reviewer) {
  if (!object(reviewer) || typeof reviewer.id !== 'string' || !reviewer.id) throw new TypeError('Use an identified state-review model.');
  // The messages are the exact uncorrected review request, not a reduced
  // action-only key. The whole approved story is a conservative dependency:
  // even an omitted bible field must invalidate a prior review when edited.
  return createHash('sha256').update(JSON.stringify({ version: 1, reviewer,
    scope: { id: scope.id, start: scope.start, end: scope.end, check: scope.reviewCheck, shotId: scope.shot.id,
      contextTokens: scope.contextTokens, maxTokens: scope.maxTokens }, story: base.story,
    allocation: plan.shots.map(shot => ({ id: shot.id, beatId: shot.beatId, duration: shot.duration })),
    schema: directorShotStateReviewSchema(scope), messages: directorShotStateReviewMessages(base, plan, scope),
  })).digest('hex');
}
export function directorDeferredReferenceGroundingCoverage(project, story, deferredReferenceIds, reviews, { reviewerModelId } = {}) {
  if (!Array.isArray(deferredReferenceIds) || new Set(deferredReferenceIds).size !== deferredReferenceIds.length || !Array.isArray(reviews)) throw new TypeError('Provide distinct deferred reference IDs and completed server grounding reviews.');
  const fields = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
  const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const storyFingerprint = directorStoryFingerprint(story), inputFingerprint = directorStoryInputFingerprint(project);
  const candidates = [...(story.characters || []).map(entity => ({ role: 'character', entity: fields(entity, ['id', 'name', 'appearance', 'imagePrompt', 'referenceIds']) })),
    ...(story.locations || []).map(entity => ({ role: 'location', entity: fields(entity, ['id', 'name', 'description', 'imagePrompt', 'referenceIds']) }))];
  const references = deferredReferenceIds.map(referenceId => {
    const reference = project.references?.find(item => item.id === referenceId), analysis = project.referenceAnalysis?.find(item => item.referenceId === referenceId);
    const source = reference && analysis ? { ...fields(reference, ['id', 'role', 'label', 'description']),
      observed: fields(analysis, ['description', 'subjects', 'setting', 'style', 'uncertainties']) } : null;
    const authority = { mode: story.mode, idea: story.mode === 'random' ? '' : project.idea || '', suppliedScript: story.mode === 'script' ? project.script || '' : '',
      style: project.style || '', targetSeconds: project.targetSeconds, language: project.language, spokenLanguage: project.spokenLanguage || 'English', requestedShotCount: directorRequestedShotCount(project), references: source ? [source] : [] };
    const checked = new Set(), scopeIds = [];
    for (const review of reviews) {
      const scope = review.scope, result = review.result;
      if (!source || review.storyFingerprint !== storyFingerprint || review.inputFingerprint !== inputFingerprint
        || reviewerModelId && review.modelId !== reviewerModelId || scope?.kind !== 'reference-grounding'
        || !equal(scope.criteria, ['reference_grounding']) || !equal(scope.payload?.authority, authority)
        || result?.passed !== true || result.checks?.length !== 1 || result.checks[0].criterion !== 'reference_grounding' || result.checks[0].passed !== true) continue;
      const scopedCandidates = [...(scope.payload.story?.characters || []).map(entity => ({ role: 'character', entity })),
        ...(scope.payload.story?.locations || []).map(entity => ({ role: 'location', entity }))];
      if (scopedCandidates.some(target => !candidates.some(candidate => candidate.role === target.role && equal(candidate.entity, target.entity)))) continue;
      if (!scopedCandidates.length && candidates.length) continue;
      scopeIds.push(scope.id);
      for (const target of scopedCandidates) checked.add(target.role + ':' + target.entity.id);
    }
    const checkedEntities = candidates.filter(candidate => checked.has(candidate.role + ':' + candidate.entity.id)).map(candidate => ({ role: candidate.role, id: candidate.entity.id,
      inputFingerprint: fingerprint(candidate.entity) }));
    const missingEntities = candidates.filter(candidate => !checked.has(candidate.role + ':' + candidate.entity.id)).map(candidate => ({ role: candidate.role, id: candidate.entity.id }));
    return { referenceId, passed: Boolean(source && scopeIds.length && !missingEntities.length), sourceId: analysis?.sourceId || '', sha256: analysis?.sha256 || '',
      sourceFingerprint: source ? fingerprint({ authority, sourceId: analysis.sourceId, sha256: analysis.sha256 }) : '', scopeIds, checkedEntities, missingEntities };
  });
  return { passed: references.every(reference => reference.passed), storyFingerprint, inputFingerprint, deferredReferenceIds: [...deferredReferenceIds], references };
}
function saveKind(value = 'auto') {
  if (!['auto', 'manual'].includes(value)) throw fail(400, 'Choose automatic or manual saved work.');
  return value;
}
function savedProject(value) {
  value.saveKind = saveKind(value.saveKind);
  value.savedAt ??= value.updatedAt;
  value.deletedAt ??= null;
  if (!Number.isFinite(Date.parse(value.savedAt)) || value.deletedAt !== null && !Number.isFinite(Date.parse(value.deletedAt))) throw fail(500, 'The Director saved work metadata is invalid.');
  return value;
}
function semanticPlanReviewCurrent(project, receipt = project.planSemanticReview) {
  return directorPlanSemanticReviewCurrent(project, receipt);
}
const deletedProject = () => fail(409, 'This saved Director work was deleted. Restore it from Saved works before opening or changing it.', 'director_project_deleted');
function inputObject(value) {
  if (!object(value)) throw fail(400, 'Provide a Director project request.');
  try { return clone(value); } catch { throw fail(400, 'The Director request must contain serializable data.'); }
}
function settings(value) {
  if (!object(value) || JSON.stringify(value).length > 96000) throw fail(400, 'Provide valid video settings.');
  const keys = new Set(['recipeId', 'mode', 'prompt', 'negativePrompt', 'width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg', 'memoryMode', 'generateAudio', 'models', 'loras', 'sourceId', 'lastSourceId', 'guideSourceId', 'output', 'autoRelease', 'random', 'referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds', 'contextWindows', 'refImageSize', 'samplingProfileId', 'decodingProfileId']);
  if (Object.keys(value).some(key => !keys.has(key))) throw fail(400, 'Video settings cannot contain workflow graphs or jobs.');
  for (const key of ['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg']) if (value[key] !== undefined && (!Number.isFinite(value[key]) || value[key] < 0 || value[key] > Number.MAX_SAFE_INTEGER)) throw fail(400, `The video ${key} is invalid.`);
  for (const key of ['generateAudio', 'autoRelease', 'random']) if (value[key] !== undefined && typeof value[key] !== 'boolean') throw fail(400, `Choose a valid video ${key}.`);
  for (const key of ['recipeId', 'mode', 'prompt', 'negativePrompt', 'memoryMode', 'sourceId', 'lastSourceId', 'guideSourceId', 'samplingProfileId']) if (value[key] !== undefined) directorText(value[key], ['prompt', 'negativePrompt'].includes(key) ? 24000 : 256, `video ${key}`);
  if (value.decodingProfileId !== undefined) directorText(value.decodingProfileId, 200, 'video decoding profile');
  if (value.refImageSize !== undefined && !['match', 'max'].includes(value.refImageSize)) throw fail(400, 'Choose match or max reference image sizing.');
  if (value.referenceSourceIds !== undefined && (!Array.isArray(value.referenceSourceIds) || value.referenceSourceIds.length > 9 || value.referenceSourceIds.some(id => !directorIdentity(id)) || new Set(value.referenceSourceIds).size !== value.referenceSourceIds.length)) throw fail(400, 'Choose up to nine distinct saved reference images.');
  for (const field of ['referenceVideoSourceIds', 'referenceAudioSourceIds']) if (value[field] !== undefined
    && (!Array.isArray(value[field]) || value[field].length > 3 || value[field].some(id => !directorIdentity(id)) || new Set(value[field]).size !== value[field].length))
    throw fail(400, 'Choose up to three distinct prepared video or audio references per type.');
  const referenceIds = ['referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds'].flatMap(field => value[field] || []);
  if (referenceIds.length > 12 || new Set(referenceIds).size !== referenceIds.length) throw fail(400, 'Choose up to twelve distinct reference files.');
  if (value.recipeId && value.recipeId !== 'fasth3-omni' && (value.referenceVideoSourceIds?.length || value.referenceAudioSourceIds?.length))
    throw fail(400, 'Video and audio conditioning references require FastH3 Omni.');
  if (value.contextWindows !== undefined) {
    const context = value.contextWindows;
    if (!object(context) || Object.keys(context).length !== 5
      || Object.keys(context).some(key => !['contextLength', 'overlap', 'fuseMethod', 'freeNoise', 'splitConditionsToWindows'].includes(key))
      || !Number.isSafeInteger(context.contextLength) || context.contextLength < 22 || (context.contextLength - 5) % 17 !== 0
      || !Number.isSafeInteger(context.overlap) || context.overlap < 5 || (context.overlap - 5) % 17 !== 0 || context.overlap >= context.contextLength
      || !['pyramid', 'relative', 'flat', 'overlap-linear'].includes(context.fuseMethod)
      || typeof context.freeNoise !== 'boolean' || typeof context.splitConditionsToWindows !== 'boolean')
      throw fail(400, 'Choose a complete supported context-window setting.');
  }
  for (const key of ['models', 'output']) if (value[key] !== undefined && !object(value[key])) throw fail(400, `The video ${key} must be an object.`);
  if (value.models && Object.entries(value.models).some(([key, item]) => !['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae', 'videoDecoder'].includes(key) || typeof item !== 'string' || item.length > (key === 'videoDecoder' ? 1000 : 2048))) throw fail(400, 'Choose valid video model files.');
  if (value.output && Object.entries(value.output).some(([key, item]) => key === 'folder' ? typeof item !== 'string' || item.length > 2048 : key === 'embedWorkflow' ? typeof item !== 'boolean' : key === 'format' ? !['mp4', 'webm', 'avi', 'webp'].includes(item) : true)) throw fail(400, 'Choose valid video output settings.');
  if (value.loras !== undefined && (!Array.isArray(value.loras) || value.loras.length > 16 || value.loras.some(item => !object(item)
    || Object.keys(item).some(key => !['name', 'strengthModel', 'strengthClip', 'phase'].includes(key))
    || typeof item.name !== 'string' || !item.name || item.name.length > 2048
    || ['strengthModel', 'strengthClip'].some(key => item[key] !== undefined && (!Number.isFinite(item[key]) || Math.abs(item[key]) > 10))
    || item.phase !== undefined && !['both', 'high', 'low'].includes(item.phase)))) throw fail(400, 'Choose valid video LoRA settings.');
  return clone(value);
}
function normalizeSavedStory(value, project, previous) {
  const normalized = normalizeDirectorStoryDraft(value, project, { previous });
  if (previous?.pipeline) normalized.pipeline = previous.pipeline;
  if (typeof previous?.worldPrepared === 'boolean') normalized.worldPrepared = previous.worldPrepared;
  if (previous?.storyboard) normalized.storyboard = clone(previous.storyboard);
  // Production source is a server-written exact event record. Autosave may
  // retain its trusted predecessor but cannot forge a new source or approval.
  if (typeof previous?.productionScript === 'string') normalized.productionScript = previous.productionScript;
  if (previous?.manualStoryEdit) normalized.manualStoryEdit = true;
  return normalized;
}
function manualStoryContent(story) {
  const content = clone(storyContent(story));
  // Image prompts and resource links may be prepared independently of the
  // authored narrative. Confirmation and server receipts are not prose edits.
  for (const entity of [...(content.characters || []), ...(content.locations || [])]) {
    delete entity.imagePrompt; delete entity.referenceIds;
  }
  for (const beat of content.beats || []) delete beat.referenceIds;
  const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  return canonical(content);
}
function normalizeFields(input, previous = {}) {
  const result = clone(previous);
  for (const [key, limit] of Object.entries({ name: 180, idea: 8000, script: 32000, style: 4000 })) if (input[key] !== undefined) result[key] = directorText(input[key], limit, key);
  if (input.name !== undefined) result.name = result.name.trim() || 'Untitled Director';
  if (input.targetSeconds !== undefined) {
    if (!Number.isFinite(input.targetSeconds) || input.targetSeconds < 4 || input.targetSeconds > DIRECTOR_LIMITS.maxTargetSeconds) throw fail(400, 'Choose a target duration between 4 and 1440 seconds.');
    result.targetSeconds = Math.round(input.targetSeconds * 100) / 100;
  }
  if (input.language !== undefined) {
    if (!['English', 'Korean'].includes(input.language)) throw fail(400, 'Choose English or Korean for the story.');
    result.language = input.language;
  }
  if (input.spokenLanguage !== undefined) {
    if (!['English', 'Korean'].includes(input.spokenLanguage)) throw fail(400, 'Choose English or Korean for dialogue and narration.');
    result.spokenLanguage = input.spokenLanguage;
  }
  for (const key of ['environmentId', 'recipeId', 'modelId', 'analysisModelId']) if (input[key] !== undefined) {
    const valid = ['modelId', 'analysisModelId'].includes(key) ? typeof input[key] === 'string' && (input[key] === '' || /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(input[key])) : input[key] === '' || directorIdentity(input[key]);
    if (!valid) throw fail(400, `Choose a valid ${key}.`);
    result[key] = input[key];
  }
  if (input.videoSettings !== undefined) result.videoSettings = settings(input.videoSettings);
  if (input.references !== undefined) result.references = normalizeDirectorReferences(input.references);
  // A whole-document autosave may include the initial story:null. That is
  // unchanged absence, not permission to create or erase an authored story.
  if (input.story !== undefined && !(input.story === null && previous.story == null)) {
    if (!previous.story || input.story?.id !== previous.story.id) throw fail(400, 'Create a story with the story action before editing it.');
    result.story = normalizeSavedStory(input.story, result, previous.story);
    if (!equal(manualStoryContent(result.story), manualStoryContent(previous.story))) result.story.manualStoryEdit = true;
  }
  if (result.story && ['idea', 'script', 'style', 'targetSeconds', 'language', 'spokenLanguage', 'references'].some(key => input[key] !== undefined && !equal(result[key], previous[key]))) {
    result.story = { ...result.story, status: 'draft' }; delete result.story.confirmedAt;
    delete result.story.directionReview;
  }
  if (input.plan !== undefined) result.plan = normalizeDirectorPlan(input.plan, result.references || [], result.materials, result);
  else if (input.references !== undefined && result.plan) result.plan = normalizeDirectorPlan(result.plan, result.references, result.materials, result);
  if (input.plan !== undefined && result.plan) {
    // Review receipts belong to the server. A client may preserve a receipt but
    // cannot invent approval for edited prompts or a new plan.
    const same = previous.plan && directorPlanFingerprint(result.plan) === directorPlanFingerprint(previous.plan);
    if (same && previous.plan.review) result.plan.review = clone(previous.plan.review);
    else delete result.plan.review;
    if (same && previous.plan.progressReview) result.plan.progressReview = clone(previous.plan.progressReview);
    else delete result.plan.progressReview;
  }
  return result;
}
function normalizeComments(value, previous, plan, activeCommentIds) {
  if (!Array.isArray(value) || value.length > 300) throw fail(400, 'Keep at most 300 Director comments.');
  const ids = new Set(), old = new Map(previous.map(comment => [comment.id, comment]));
  const validShots = new Set(plan?.shots.map(shot => shot.id) || []);
  const result = value.map(item => {
    if (!object(item)) throw fail(400, 'Provide a valid Director comment.');
    const id = item.id || 'comment_' + randomUUID(), shotId = item.shotId || '';
    if (!directorIdentity(id) || ids.has(id)) throw fail(400, 'Each comment must have a unique identity.');
    if (shotId && !validShots.has(shotId) && old.get(id)?.shotId !== shotId) throw fail(400, 'Choose a shot from this Director plan for the comment.');
    ids.add(id);
    const text = directorText(item.text, 4000, 'comment', true).trim(), existing = old.get(id);
    if (activeCommentIds.has(id) && (!existing || text !== existing.text || shotId !== existing.shotId)) throw fail(409, 'Wait for the active AI revision before changing its selected comments.');
    return { id, shotId, text, status: existing?.text === text && existing?.shotId === shotId ? existing.status : 'pending' };
  });
  if ([...activeCommentIds].some(id => !ids.has(id))) throw fail(409, 'Wait for the active AI revision before removing its selected comments.');
  return result;
}
function executionActive(execution) { return EXECUTION_ACTIVE.has(execution?.status) || ['running', 'stopping'].includes(execution?.run?.status) || execution?.exports?.some(item => item.status === 'exporting'); }
// Startup must retain cancellation ownership even when the normal generation
// poll is no longer active. This marker does not change execution decisions.
const startupRecoveryPending = project => Boolean(AI_ACTIVE.has(project.ai?.status) || AI_ACTIVE.has(project.production?.status)
  || executionActive(project.execution) || project.execution?.exports?.some(item => item.status === 'canceling'));
function executionContext(project) {
  return { environmentId: project.environmentId, recipeId: project.recipeId, videoSettings: project.videoSettings, references: project.references, plan: project.plan };
}
function executionTarget(project, input) {
  const id = input.executionEnvironmentId ?? project.environmentId;
  if (id !== '' && !directorIdentity(id)) throw fail(400, 'Choose a valid ComfyUI execution environment.');
  return id;
}
function shotCallPolicy(model) {
  // Managed runtime launches use an 8192 context unless the catalog explicitly
  // specifies a larger one. Do not infer that limit for unknown native encoders.
  const context = Number.isFinite(model.context) ? model.context : model.provider === 'comfy' ? null : 8192;
  return context !== null && context <= 8192 ? { size: 1, maxTokens: 2200 } : { size: 2, maxTokens: 3000 };
}
function activity(project) {
  const ai = project.ai;
  return ai ? { id: ai.id, projectId: project.id, kind: 'director-ai', status: ai.status, phase: ai.phase || ai.status, title: project.name, operation: ai.operation,
    createdAt: ai.createdAt, updatedAt: ai.updatedAt, finishedAt: ai.finishedAt || '', completedStages: ai.completedStages || 0, totalStages: ai.totalStages || 1,
    error: ai.error || '', errorCode: ai.errorCode || '', cancelRequested: ai.cancelRequested === true, input: { environmentId: ai.executionEnvironmentId || project.environmentId, projectEnvironmentId: project.environmentId, modelId: ai.modelId || project.modelId },
  } : null;
}

export async function createDirectorService({ dataDir, runtime, textEncoderRuntime, modelState, getEnvironment, execution, simpleExecution, externalExecution, externalFilm, validateExecutionBinding, readSourceImage, cloneSourceImage, production, workDelete, onActivity = () => {}, pollMs = 1500 } = {}) {
  if (!path.isAbsolute(dataDir || '') || typeof runtime?.generate !== 'function' || (!modelState && typeof runtime?.status !== 'function')) throw fail(500, 'Director requires application storage and the shared local AI runtime.');
  if (!Number.isFinite(pollMs) || pollMs < 0) throw fail(500, 'Choose a valid Director polling interval.');
  const directory = path.join(dataDir, 'director');
  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory() || (await lstat(directory)).isSymbolicLink()) throw fail(403, 'Director storage must be an application-owned directory.');
  const canonicalDirectory = await realpath(directory), filename = path.join(canonicalDirectory, 'director.sqlite3');
  for (const suffix of ['', '-wal', '-shm']) { const info = await lstat(filename + suffix).catch(error => { if (error.code === 'ENOENT') return null; throw error; }); if (info?.isSymbolicLink()) throw fail(403, 'Director storage cannot use symbolic links.'); }
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS director_projects (id TEXT PRIMARY KEY, updated_at TEXT NOT NULL, payload TEXT NOT NULL, startup_pending INTEGER);');
  if (!db.prepare('PRAGMA table_info(director_projects)').all().some(column => column.name === 'startup_pending'))
    db.exec('ALTER TABLE director_projects ADD COLUMN startup_pending INTEGER');
  const historyArchive = createDirectorProductionHistoryArchive(db);
  const mcpChanges = createDirectorMcpChangeHistory({ db });
  let closed = false, closing;
  const activeAi = new Map(), aiStarting = new Set(), activeProduction = new Map(), operations = new Map(), timers = new Map(), polling = new Map(), pending = new Set();
  const workDeletion = createDirectorWorkDelete({ db, readProject: id => stored(id, { includeDeleted: true }), assertIdle: assertProjectIdle,
    assertAllIdle: () => { for (const project of listStored({ includeDeleted: true, includeHistory: false })) assertProjectIdle(project); }, services: workDelete });
  const bindingValidator = typeof validateExecutionBinding === 'function' ? validateExecutionBinding : textEncoderRuntime?.captureExecutionBinding?.bind(textEncoderRuntime);
  const assertOpen = () => { if (closed) throw fail(503, 'Director is stopping.'); };
  const executionFor = project => project.plan?.simplePlan?.version === 'source-scenes-v1' ? simpleExecution : execution;
  function stored(id, { includeDeleted = false } = {}) {
    if (!directorIdentity(id)) throw fail(404, 'This Director project could not be found.');
    const row = db.prepare('SELECT payload,current_data_format FROM director_projects WHERE id=?').get(id);
    if (!row) throw fail(404, 'This Director project could not be found.');
    const value = savedProject(historyArchive.hydrate(JSON.parse(row.payload), { currentDataFormat: row.current_data_format }));
    if (value.id !== id || value.execution && value.execution.ownerId !== id) throw fail(403, 'This execution does not belong to the Director project.');
    if (value.deletedAt && !includeDeleted) throw deletedProject();
    value.materialState = directorMaterialState(value);
    return value;
  }
  const listStored = ({ includeDeleted = false, includeHistory = true } = {}) => db.prepare('SELECT payload,current_data_format FROM director_projects ORDER BY updated_at DESC,rowid DESC').all().map(row => {
    const project = JSON.parse(row.payload);
    return savedProject(historyArchive.hydrate(project, { includeHistory, currentDataFormat: row.current_data_format }));
  }).filter(project => (!project.execution || project.execution.ownerId === project.id) && (includeDeleted || !project.deletedAt));
  // Browse and status reads need only metadata. Full editing/execution reads
  // continue to hydrate and validate their complete source and evidence.
  const selectStored = (row, fields) => savedProject(historyArchive.select(JSON.parse(row.payload), fields, { currentDataFormat: row.current_data_format }));
  const listSelected = (fields, { includeDeleted = false } = {}) => db.prepare('SELECT payload,current_data_format FROM director_projects ORDER BY updated_at DESC,rowid DESC').all()
    .map(row => selectStored(row, fields)).filter(project => (!project.execution || project.execution.ownerId === project.id) && (includeDeleted || !project.deletedAt));
  function readState(id) {
    assertOpen();
    if (!directorIdentity(id)) throw fail(404, 'This Director project could not be found.');
    const row = db.prepare('SELECT payload,current_data_format FROM director_projects WHERE id=?').get(id);
    if (!row) throw fail(404, 'This Director project could not be found.');
    const project = selectStored(row, SUMMARY_FIELDS);
    if (project.id !== id || project.execution && project.execution.ownerId !== id) throw fail(403, 'This execution does not belong to the Director project.');
    if (project.deletedAt) throw deletedProject();
    return { id: project.id, revision: project.revision, updatedAt: project.updatedAt,
      aiStatus: project.ai?.status || '', productionStatus: project.production?.status || '', executionStatus: project.execution?.status || '',
      active: aiStarting.has(id) || activeAi.has(id) || activeProduction.has(id) || operations.has(id)
        || AI_ACTIVE.has(project.ai?.status) || AI_ACTIVE.has(project.production?.status) || executionActive(project.execution)
        || project.execution?.exports?.some(item => item.status === 'canceling') || mcpExecution.hasActive(id) || mcpFilm.hasActive(id) || false };
  }
  function persist(project, { snapshot = true, beforeWrite, afterWrite } = {}) {
    workDeletion.assertWritable(project.id);
    const previous = db.prepare('SELECT payload,current_data_format FROM director_projects WHERE id=?').get(project.id);
    const old = previous ? historyArchive.hydrate(JSON.parse(previous.payload), { currentDataFormat: previous.current_data_format }) : null;
    const structuralReview = project.plan?.review;
    const structuralReviewBound = structuralReview?.scope === 'preproduction-contract'
      && structuralReview.status === 'passed' && structuralReview.semanticApproval === false
      && structuralReview.planFingerprint === directorPlanFingerprint(project.plan);
    let removedTimelineReceipt = false;
    for (const shot of project.plan?.shots || []) {
      if (shot.timelineProvenance && !directorTimelineCurrent(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) })) {
        delete shot.timelineProvenance;
        removedTimelineReceipt = true;
      }
    }
    // Removing server validity metadata changes no editable directing fact.
    // Keep an already exactly bound structural receipt attached to those same
    // facts; a previously unbound/edited plan cannot enter this path. Semantic
    // and pixel approval are independent and are never recreated by cleanup.
    if (structuralReviewBound && removedTimelineReceipt)
      structuralReview.planFingerprint = directorPlanFingerprint(project.plan);
    // Semantic findings are server-owned text-production evidence. An edited
    // story, human direction or plan cannot inherit an earlier passing verdict.
    if (project.planSemanticReview?.status === 'passed' && !semanticPlanReviewCurrent(project))
      project.planSemanticReview.status = 'stale';
    project.revision = (old?.revision || 0) + 1; project.updatedAt = stamp();
    if (!old || [...WRITABLE].some(key => !equal(project[key], old[key]))) project.savedAt = project.updatedAt;
    project.materialState = directorMaterialState(project);
    const archived = historyArchive.prepare(project), payload = archived.payload;
    if (Buffer.byteLength(payload) > 16 * 1024 * 1024) throw fail(413, 'This Director project is too large to save.');
    historyArchive.commit(archived, () => {
      if (beforeWrite) {
        const checked = beforeWrite();
        if (checked && typeof checked.then === 'function') throw new TypeError('Director admission checks must run synchronously inside the project transaction.');
      }
      const startupPending = startupRecoveryPending(project);
      const result = db.prepare('INSERT INTO director_projects(id,updated_at,payload,startup_pending) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,payload=excluded.payload,startup_pending=excluded.startup_pending').run(project.id, project.updatedAt, payload, Number(startupPending));
      if (afterWrite) {
        const committed = afterWrite();
        if (committed && typeof committed.then === 'function') throw new TypeError('Director authoring receipts must commit synchronously with their project.');
      }
      mcpChanges.record({ project, previous: old });
      return result;
    });
    if (project.ai && !equal(project.ai, old?.ai)) try { onActivity({ kind: 'director-ai', data: activity(project) }); } catch { /* Activity cannot block saved work. */ }
    return snapshot ? clone(project) : undefined;
  }
  function revision(project, body, required = false) {
    if ((required || body.revision !== undefined) && (!Number.isSafeInteger(body.revision) || body.revision !== project.revision)) throw fail(409, 'This Director project changed. Reload its latest version before saving.', 'director_revision_conflict');
  }
  function editable(project) {
    workDeletion.assertWritable(project.id);
    assertDirectorLocalAuthoring(project);
    if (AI_ACTIVE.has(project.ai?.status) || aiStarting.has(project.id)) throw fail(409, 'Wait for the active AI plan or cancel it before changing the story.');
    if (executionActive(project.execution) || operations.has(project.id)) throw fail(409, 'Stop the active video work before changing the production plan.');
    if (AI_ACTIVE.has(project.production?.status) || activeProduction.has(project.id)) throw fail(409, 'Wait for material production or cancel it before changing the story.');
  }
  function track(promise) {
    pending.add(promise); promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise;
  }
  async function catalog(environmentId) {
    // A local writer needs no Comfy environment. The shared video AI catalog
    // treats an empty environment as invalid, so omit that optional scope.
    const value = modelState ? await modelState(environmentId || undefined) : await runtime.status();
    let state = value?.runtime?.models ? { ...value.runtime, ...(value.textEncoders ? { textEncoders: value.textEncoders } : {}) } : value;
    if (!state || !Array.isArray(state.models)) state = { ready: false, models: [] };
    if (!modelState && environmentId && textEncoderRuntime?.status) {
      let textEncoders;
      try { textEncoders = await textEncoderRuntime.status(environmentId); } catch (error) { textEncoders = { ready: false, models: [], reason: errorMessage(error) }; }
      state = { ...state, models: [...state.models, ...(textEncoders.models || [])], textEncoders };
    }
    const localReady = !state.preparation?.status?.includes('running') && Boolean(state.ready || state.runtime?.installed || state.runtime?.fallbackInstalled);
    const models = state.models.map(model => {
      const available = model.provider === 'comfy' ? Boolean(model.available && model.environmentId === environmentId && textEncoderRuntime) : Boolean(model.installed && localReady);
      return { ...model, available, canAnalyze: Boolean(available && (model.provider === 'comfy' ? model.vision?.available : model.vision?.installed)) };
    });
    const defaults = [value?.textModelId, ...(state.selectedModelIds || state.defaultModelIds || [])].filter(Boolean);
    const preferred = defaults.map(id => models.find(model => model.id === id)).find(model => model?.available && model.compatibility !== 'unverified') || models.find(model => model.available && model.compatibility !== 'unverified');
    return { state, models, preferred };
  }
  async function status(environmentId) {
    assertOpen();
    if (environmentId !== undefined && environmentId !== '' && !directorIdentity(environmentId)) throw fail(400, 'Choose a valid ComfyUI environment.');
    const { state, models, preferred } = await catalog(environmentId);
    assertOpen();
    const available = models.some(model => model.available);
    const analysis = models.find(model => model.canAnalyze && model.compatibility !== 'unverified') || null;
    return clone({ models, ready: available, analysisReady: Boolean(analysis), analysisModelId: analysis?.id || '', requiresModelSelection: available && !preferred, textModelId: preferred?.id || '', message: preferred ? 'Ready to plan a Director project.' : available ? 'Select an available text encoder explicitly to try story planning.' : 'Prepare a local AI writer in Prompt AI, or start an environment with a compatible text encoder.', runtime: state, textEncoders: state.textEncoders || null, limits: DIRECTOR_LIMITS });
  }
  async function chooseModel(project, requestedId, executionEnvironmentId = project.environmentId) {
    const { state, models, preferred } = await catalog(executionEnvironmentId); assertOpen();
    const modelId = requestedId ?? project.modelId;
    const model = modelId ? models.find(model => model.id === modelId) : preferred;
    if (!model) throw fail(modelId ? 400 : 409, modelId ? 'Choose an AI model from the available catalog.' : 'Prepare a local AI writer in Prompt AI before planning the story.');
    if (!model.installed || !model.available) throw fail(409, model.provider === 'comfy' ? state.textEncoders?.reason || 'Start the selected ComfyUI environment before using its text encoder.' : 'Prepare the selected local AI writer in Prompt AI before planning the story.');
    if (model.provider === 'comfy' && (!textEncoderRuntime || model.environmentId !== executionEnvironmentId)) throw fail(409, 'Choose a text encoder from the current execution environment.');
    return model;
  }
  function newProject(body = {}) {
    const input = inputObject(body);
    const requestedKind = saveKind(input.saveKind);
    const createdAt = stamp(), project = normalizeFields(input, { id: 'director_' + randomUUID(), revision: 0, name: 'Untitled Director', idea: '', script: '', style: '', targetSeconds: 60, language: 'English', spokenLanguage: 'English', modelId: '', analysisModelId: '', environmentId: '', recipeId: 'minimax-h3', videoSettings: {}, references: [], referenceAnalysis: [], story: null, plan: null, comments: [], ai: null, execution: null, production: null, music: null, saveKind: requestedKind, savedAt: createdAt, deletedAt: null, createdAt, updatedAt: createdAt });
    if (input.comments !== undefined) project.comments = normalizeComments(input.comments, [], project.plan, new Set());
    return project;
  }
  async function create(body = {}) {
    assertOpen();
    if (listSelected(SUMMARY_FIELDS).length >= 300) throw fail(409, 'The Director project limit has been reached.');
    const project = newProject(body);
    return persist(project);
  }
  async function save(id, body) {
    assertOpen(); const input = inputObject(body), current = stored(id); revision(current, input, true);
    assertDirectorLocalAuthoring(current);
    const requestedKind = saveKind(input.saveKind);
    const project = normalizeFields(input, current);
    const creativeChange = CREATIVE.some(key => !equal(project[key], current[key]));
    if (creativeChange) editable(current);
    if (current.execution && project.environmentId !== current.environmentId) throw fail(409, 'Create a new Director project to use another environment; the existing clips belong to this environment.', 'director_environment_changed');
    if (input.comments !== undefined) project.comments = normalizeComments(input.comments, current.comments, project.plan, new Set(activeAi.get(id)?.commentIds || []));
    if (current.plan && project.plan && !equal(current.plan, project.plan)) {
      const ids = new Set(project.plan.shots.map(shot => shot.id));
      if (project.comments.some(comment => comment.shotId && !ids.has(comment.shotId))) throw fail(409, 'Move or remove comments on a deleted shot before saving the plan.');
    }
    // A manual save is a deliberate saved work marker. Later autosaves keep
    // that marker while continuing to preserve the newest authored content.
    if (requestedKind === 'manual') { project.saveKind = 'manual'; project.savedAt = stamp(); }
    else if (equal({ ...project, revision: 0, updatedAt: '' }, { ...current, revision: 0, updatedAt: '' })) return clone(current);
    return persist(project);
  }
  function assertProjectIdle(project) {
    const id = project.id;
    const video = project.execution?.videoProject;
    const pendingTake = take => AI_ACTIVE.has(take?.status);
    if (AI_ACTIVE.has(project.ai?.status) || aiStarting.has(id) || activeAi.has(id) || activeProduction.has(id) || AI_ACTIVE.has(project.production?.status) || operations.has(id)
      || executionActive(project.execution) || executionActive(video)
      || video?.scenes?.some(scene => scene.candidates?.some(pendingTake))
      || project.execution?.shots?.some(shot => shot.takes?.some(pendingTake)) || mcpExecution.hasActive(id) || mcpFilm.hasActive(id)) throw fail(409, 'Wait for this work’s AI planning, generation or export to finish before deleting or restoring it.', 'director_project_active');
  }
  async function setDeleted(id, body, deleted) {
    assertOpen(); workDeletion.assertWritable(id); const input = inputObject(body), project = stored(id, { includeDeleted: true }); revision(project, input, true);
    if (Object.keys(input).some(key => key !== 'revision')) throw fail(400, 'Provide only the current saved work revision.');
    assertProjectIdle(project);
    if (Boolean(project.deletedAt) === deleted) return clone(project);
    if (!deleted && listSelected(SUMMARY_FIELDS).length >= 300) throw fail(409, 'The Director project limit has been reached. Delete another work before restoring this one.');
    project.deletedAt = deleted ? stamp() : null;
    const timer = timers.get(id); if (timer) { clearTimeout(timer); timers.delete(id); }
    return persist(project);
  }
  async function refresh(id) {
    // Join an existing observation before hydrating and validating its full
    // material archive. A concurrent authoring/execution operation still needs
    // the latest stored record, rather than another observation's snapshot.
    if (polling.has(id) && !operations.has(id)) return polling.get(id);
    const current = stored(id);
    if (isExternalDirector(current)) return clone(current);
    const driver = executionFor(current);
    if (!current.execution || !driver?.snapshot || operations.has(id)) return clone(current);
    const task = track((async () => {
      let next;
      try {
        next = await driver.snapshot(clone(current));
        if (object(next)) next = { ...next, pollError: null };
      }
      catch (error) {
        const latest = stored(id, { includeDeleted: true });
        if (latest.deletedAt || !latest.execution) return clone(latest);
        next = { ...latest.execution, pollError: errorMessage(error) };
      }
      const latest = stored(id, { includeDeleted: true });
      if (latest.deletedAt || !next || !latest.execution || latest.execution.videoProjectId !== current.execution.videoProjectId) return clone(latest);
      // A snapshot can be awaiting media while a name/comment save or a new
      // run is admitted. Only merge snapshots for the still-current plan and
      // execution receipt; a later read observes any newer execution safely.
      if (!equal(executionContext(latest), executionContext(current)) || !equal(latest.execution, current.execution) || operations.has(id)) return clone(latest);
      if (next.ownerId !== id) throw fail(403, 'This execution does not belong to the Director project.');
      // Nothing can yield or write between this latest read and an unchanged
      // return. A changed receipt still needs the fresh read after persist.
      if (equal(next, latest.execution)) return clone(latest);
      latest.execution = clone(next); persist(latest, { snapshot: false });
      return clone(stored(id, { includeDeleted: true }));
    })());
    polling.set(id, task);
    try { return await task; } finally { if (polling.get(id) === task) polling.delete(id); }
  }
  function schedulePoll(id) {
    if (closed || timers.has(id)) return;
    const timer = setTimeout(async () => {
      timers.delete(id);
      if (closed) return;
      try { const project = await refresh(id); if (!project.deletedAt && executionActive(project.execution)) schedulePoll(id); }
      catch (error) { if (!closed && error.code !== 'director_project_deleted' && error.statusCode !== 404) schedulePoll(id); }
    }, pollMs);
    timer.unref?.(); timers.set(id, timer);
  }
  async function read(id) { assertOpen(); const project = await refresh(id); if (project.deletedAt) throw deletedProject(); if (executionActive(project.execution)) schedulePoll(id);
    if (isExternalDirector(project) && mcpFilm.available) project.externalFilm = await mcpFilm.currentState(id, { compact: true }); return project; }
  function list({ includeDeleted = false } = {}) {
    assertOpen(); if (typeof includeDeleted !== 'boolean') throw fail(400, 'Choose whether to include deleted saved works.');
    return { items: clone(listStored({ includeDeleted })) };
  }
  function checkAi(id, aiId, signal) {
    if (closed || signal.aborted || stored(id).ai?.id !== aiId) throw Object.assign(new Error('Director planning canceled.'), { name: 'AbortError' });
  }
  function updateAi(id, aiId, patch) {
    const project = stored(id); if (project.ai?.id !== aiId) return project;
    Object.assign(project.ai, patch, { updatedAt: stamp() }); persist(project, { snapshot: false }); return project;
  }
  async function generateAi(id, aiId, model, schema, messagesFor, normalize, signal, context = {}) {
    let correction, retryWithoutSampling = false;
    const attempts = context.maxCalls === 1 ? 1 : 2;
    for (let attempt = 0; attempt < attempts; attempt++) {
      checkAi(id, aiId, signal);
      let output;
      const phase = stored(id).ai.phase;
      try {
        const engine = model.provider === 'comfy' ? textEncoderRuntime : runtime;
        if (model.provider === 'comfy') await captureComfyExecutionBinding(bindingValidator, model.environmentId, model.executionBinding);
        checkAi(id, aiId, signal);
        output = await engine.generate({ modelId: model.id, messages: messagesFor(correction), schema, maxTokens: context.maxTokens || 4096, signal,
          ...(model.provider === 'comfy' ? withComfyExecutionBinding({ environmentId: model.environmentId, sourceId: context.sourceId || '', lastSourceId: '',
            ...(retryWithoutSampling ? { samplingMode: 'off' } : {}) }, model.executionBinding)
            // Consecutive text scopes can reuse the owned model. Native GPU
            // admission releases an idle AI worker through the shared manager;
            // visual inspections still unload before returning to generation.
            // Creative writers retain their default sampling. Meaning reviews
            // can reserve a bounded thought budget and grounded sampling for
            // this call without changing the writer or installed preferences.
            : { unloadAfter: Boolean(context.sourceId), reasoningTokens: context.reasoningTokens ?? 0,
              samplingProfile: context.samplingProfile ?? 'default' }),
        });
        if (model.provider === 'comfy') await captureComfyExecutionBinding(bindingValidator, model.environmentId, model.executionBinding);
        checkAi(id, aiId, signal);
        const normalized = normalize(output);
        if (attempt) updateAi(id, aiId, { phase });
        return normalized;
      } catch (error) {
        checkAi(id, aiId, signal);
        const truncated = error.code === 'ai-output-truncated';
        const identityRejected = error.code === 'director_causal_prop_identity_failed';
        const simpleOutputRejected = ['director_simple_plan_invalid', 'director_simple_scenes_invalid'].includes(error.code);
        const rejectedOutput = typeof error.rejectedOutput === 'string' ? error.rejectedOutput : undefined;
        if (truncated || rejectedOutput !== undefined || output !== undefined && (error.retryableOutput || error.code === 'invalid-ai-output' || identityRejected || simpleOutputRejected)) {
          updateAi(id, aiId, { outputRepairs: [...(stored(id).ai.outputRepairs || []), {
            phase, modelId: model.id, attempt: attempt + 1, reason: errorMessage(error),
            ...(output !== undefined ? { output: clone(output) } : {}),
            ...(rejectedOutput !== undefined ? { rejectedOutput, ...(typeof error.syntaxDetail === 'string' ? { syntaxDetail: error.syntaxDetail } : {}) } : {}),
            ...(truncated ? { incomplete: true, partialOutput: typeof error.partialOutput === 'string' ? error.partialOutput : '', reasoningCharacters: error.reasoningCharacters || 0 } : {}), rejectedAt: stamp(),
          }] });
        }
        if (identityRejected || attempt + 1 >= attempts || !truncated && !error.retryableOutput && error.code !== 'invalid-ai-output') throw error;
        // Retry a malformed native JSON response once without sampling. This
        // generates a fresh complete answer; it never repairs quoted values or
        // bypasses the trusted schema and subsequent semantic checks.
        retryWithoutSampling = model.provider === 'comfy' && error.code === 'invalid-ai-output' && typeof error.syntaxDetail === 'string';
        correction = truncated ? 'The previous answer did not finish within its output allowance and was discarded. Return only the complete requested JSON, using concise English field values within every schema character cap. No analysis, introductions, repeated facts or extra fields. Preserve all supplied facts and required states; do not truncate sentences or change the story to save space.' : errorMessage(error);
        updateAi(id, aiId, { phase: 'repairing' });
      }
    }
  }
  async function analyzeReferences(base, aiId, signal, executionEnvironmentId, requestedModelId) {
    const prepared = [];
    for (const reference of base.references || []) { prepared.push({ reference, source: await prepareDirectorReference(readSourceImage, base.environmentId, reference) }); checkAi(base.id, aiId, signal); }
    const cached = base.referenceAnalysis || [], output = [];
    let analysisModel;
    for (const [index, { reference, source }] of prepared.entries()) {
      const selectedAnalysisId = requestedModelId || base.analysisModelId;
      const known = cached.find(item => item.referenceId === reference.id && item.sourceId === source.sourceId && item.sha256 === source.sha256 && (!selectedAnalysisId || item.model?.id === selectedAnalysisId));
      if (known) { output.push(clone(known)); continue; }
      if (!analysisModel) {
        const { models } = await catalog(executionEnvironmentId); checkAi(base.id, aiId, signal);
        const selectedId = requestedModelId || base.analysisModelId;
        analysisModel = selectedId ? models.find(model => model.id === selectedId && model.canAnalyze) : models.find(model => model.canAnalyze && model.compatibility !== 'unverified');
        if (!analysisModel) throw fail(409, 'Choose and prepare an image-capable analysis model before creating a story from references.', 'director_analysis_model_unavailable');
        if (analysisModel.provider === 'comfy') analysisModel = withComfyExecutionBinding(clone(analysisModel), await captureComfyExecutionBinding(bindingValidator, analysisModel.environmentId));
      }
      updateAi(base.id, aiId, { phase: 'analyzing-references', role: 'image-analyst', referenceIndex: index + 1, referenceCount: prepared.length, analysisModelId: analysisModel.id });
      let nativeSourceId = source.sourceId;
      if (analysisModel.provider === 'comfy' && base.environmentId !== analysisModel.environmentId) {
        if (typeof cloneSourceImage !== 'function') throw fail(503, 'Director cannot copy this reference to the selected AI environment.', 'director_reference_clone_unavailable');
        await captureComfyExecutionBinding(bindingValidator, analysisModel.environmentId, analysisModel.executionBinding);
        const moved = await cloneSourceImage(base.environmentId, source.sourceId, analysisModel.environmentId);
        nativeSourceId = typeof moved === 'string' ? moved : moved?.id;
        if (!directorIdentity(nativeSourceId)) throw fail(502, 'The selected AI environment did not confirm a saved reference image.');
      }
      const observed = await generateAi(base.id, aiId, analysisModel, directorReferenceAnalysisSchema,
        correction => directorReferenceAnalysisMessages(source.dataUrl, reference, correction), normalizeDirectorReferenceAnalysis, signal, { sourceId: nativeSourceId, maxTokens: 2200 });
      const { dataUrl, ...sourceInfo } = source;
      output.push({ ...sourceInfo, ...observed, model: { id: analysisModel.id, name: analysisModel.name, provider: analysisModel.provider || 'managed' }, analyzedAt: stamp() });
      // Verified observations survive a later story failure, without changing a
      // reference's user-authored description or claiming generated assets were inspected.
      const latest = stored(base.id); latest.referenceAnalysis = [...output]; latest.analysisModelId = analysisModel.id; persist(latest, { snapshot: false });
    }
    const latest = stored(base.id);
    if (!equal(latest.referenceAnalysis, output)) { latest.referenceAnalysis = [...output]; persist(latest, { snapshot: false }); }
    return output;
  }
  async function buildStory(base, aiId, model, signal, planning) {
    const referenceAnalysis = await analyzeReferences(base, aiId, signal, planning.executionEnvironmentId, planning.analysisModelId);
    const project = { ...base, referenceAnalysis };
    const options = { mode: planning.mode, contextTokens: model.context || 8192, maxTokens: 4096 };
    const scope = directorNarrativeScope(project, options);
    updateAi(base.id, aiId, { phase: 'story', role: 'screenwriter', completedStages: referenceAnalysis.length,
      totalStages: referenceAnalysis.length + 1 });
    const generated = await generateAi(base.id, aiId, model, scope.schema,
      correction => directorNarrativeScope(project, { ...options, correction }).messages,
      output => normalizeDirectorNarrative(output, project, { mode: planning.mode }), signal, { ...scope, ...(simpleExecution ? { maxCalls: 1 } : {}) });
    return { ...generated, generatedSource: { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(generated.script),
      inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(project) } };
  }
  async function reviewPlan(base, plan, aiId, model, signal, limits) {
    let current = clone(plan), repairAttempts = 0, reviewed;
    const shotCalls = shotCallPolicy(model);
    for (;;) {
      updateAi(base.id, aiId, { phase: 'reviewing-plan', role: 'continuity-reviewer' });
      const contextTokens = model.provider === 'comfy' ? model.context || 8192 : Math.min(16384, model.context || 8192);
      const scopes = directorReviewScopes(base, current, { contextTokens, maxTokens: 2400, paged: true, pageSize: 2 }), issues = [], summaries = [];
      const progress = stored(base.id).ai;
      updateAi(base.id, aiId, { totalStages: Math.max(progress.totalStages, progress.completedStages + scopes.length) });
      for (let index = 0; index < scopes.length; index++) {
        const scope = scopes[index], scopedPlan = { ...current, shots: scope.shots }, findings = [], seen = new Map();
        let pageCount = 0;
        const signature = issue => JSON.stringify([issue.category, [...issue.shotIds].sort(), issue.message.trim(), issue.suggestion.trim()]);
        const incomplete = reason => fail(422, `The AI could not finish the continuity review: ${reason}. The saved story and existing plan were kept.`, 'director_review_incomplete');
        async function pages(outputPolicy) {
          for (let page = 0; page < 16; page++) {
            checkAi(base.id, aiId, signal);
            const reportedIssues = outputPolicy.categories ? findings.filter(issue => outputPolicy.categories.includes(issue.category)) : findings;
            const pageScope = directorReviewScope(base, current, { start: scope.start, end: scope.end, focus: scope.focus, contextTokens, maxTokens: scope.maxTokens,
              outputPolicy, reportedIssues });
            const latest = stored(base.id).ai;
            updateAi(base.id, aiId, { phase: 'reviewing-plan', role: 'continuity-reviewer', reviewIndex: index + 1, reviewCount: scopes.length,
              reviewPage: ++pageCount, reviewCategory: outputPolicy.categories?.join(',') || '', totalStages: Math.max(latest.totalStages, latest.completedStages + 1 + scopes.length - index - 1) });
            let result;
            try {
              result = await generateAi(base.id, aiId, model, directorReviewSchema(scopedPlan, outputPolicy),
                correction => directorReviewMessages(base, current, correction, pageScope), value => {
                  const normalized = normalizeDirectorReview(value, scopedPlan, outputPolicy), pageSeen = new Map(seen);
                  let strengthened = false;
                  normalized.issues = normalized.issues.filter(issue => {
                    const key = signature(issue), known = pageSeen.get(key);
                    if (known) {
                      // Repeated wording may strengthen a warning to an error;
                      // never discard that escalation or downgrade an error.
                      if (issue.severity === 'error' && known.severity !== 'error') { known.severity = 'error'; strengthened = true; }
                      return false;
                    }
                    pageSeen.set(key, issue); return true;
                  });
                  if (normalized.hasMore && !normalized.issues.length && !strengthened) throw Object.assign(fail(422,
                    'Report only NEW findings not in alreadyReportedIssues. Existing findings remain valid. If none remain, return issues:[] and hasMore:false.', 'director_review_nonprogress'), { retryableOutput: true });
                  return normalized;
                }, signal, { maxTokens: pageScope.maxTokens });
            } catch (error) {
              if (error.code === 'director_review_nonprogress' && outputPolicy.categories) throw incomplete('it repeated known findings without completing the requested category');
              throw error;
            }
            // A page is complete only when the model explicitly says so. Keep
            // every distinct finding and refuse non-progressing continuations;
            // a small output page is not permission to hide remaining defects.
            // A terminal echo does not erase an earlier warning/error. It only
            // contributes no new finding to the already retained review.
            if (findings.length + result.issues.length > 32) throw incomplete('it exceeded the bounded findings for this shot group');
            for (const issue of result.issues) { seen.set(signature(issue), issue); findings.push(issue); }
            summaries.push(result.summary);
            updateAi(base.id, aiId, { completedStages: stored(base.id).ai.completedStages + 1 });
            if (!result.hasMore) return;
          }
          throw incomplete('it still has unreported findings after the bounded review pages');
        }
        try { await pages(scope.outputPolicy); }
        catch (error) {
          if (!['ai-output-truncated', 'director_review_input_too_large', 'ai-context-too-large', 'director_review_nonprogress'].includes(error.code)) throw error;
          // Length failures contain no complete JSON findings. Recheck the
          // same full shot context one category at a time with smaller output
          // pages; never parse a truncated answer or treat it as approval.
          for (const category of scope.outputPolicy.categories || directorReviewCategories) await pages({ paged: true, pageSize: 1, categories: [category] });
        }
        issues.push(...findings.map((issue, findingIndex) => ({ ...issue, id: `scope${index + 1}_issue_${findingIndex + 1}` })));
      }
      reviewed = { summary: summaries.join('\n').slice(0, 2000), issues };
      const contract = directorDeterministicReview(base, current);
      reviewed.issues = [...contract, ...reviewed.issues];
      const errors = reviewed.issues.filter(issue => issue.severity === 'error');
      if (!errors.length || repairAttempts) break;
      updateAi(base.id, aiId, { phase: 'repairing-plan', role: 'shot-reviser' });
      const targets = new Set(errors.some(issue => !issue.shotIds.length) ? current.shots.map(shot => shot.id) : errors.flatMap(issue => issue.shotIds));
      const revised = new Map();
      for (let start = 0; start < current.shots.length; start += shotCalls.size) {
        const group = current.shots.slice(start, start + shotCalls.size).filter(shot => targets.has(shot.id)); if (!group.length) continue;
        const firstIndex = current.shots.findIndex(shot => shot.id === group[0].id), beat = base.story?.beats.find(beat => beat.id === group[0].beatId);
        const comments = errors.filter(issue => !issue.shotIds.length || issue.shotIds.some(id => group.some(shot => shot.id === id))).map((issue, index) => ({ id: 'repair_' + index, text: issue.message + ' ' + issue.suggestion }));
        const story = base.story || current, scene = { id: 'repair_' + start, scene: group[0].scene, title: beat?.title || group[0].title, description: beat?.description || group[0].description, beat, shots: group.map(shot => ({ id: shot.id, duration: shot.duration, beatId: shot.beatId })) };
        const previousShot = firstIndex ? revised.get(current.shots[firstIndex - 1].id) || current.shots[firstIndex - 1] : null;
        const profile = { ...limits, endingPrompt: story.endingPrompt, ...(base.story ? { story: base.story } : {}) };
        const progress = stored(base.id).ai;
        updateAi(base.id, aiId, { totalStages: Math.max(progress.totalStages, progress.completedStages + 1) });
        const fixed = await generateAi(base.id, aiId, model, directorShotsSchema(group, comments, profile, base.references, { fixedDurations: true }),
          correction => directorShotMessages(base, story, scene, previousShot, { currentShots: group, comments, repair: correction, limits: profile, fixedDurations: true, finalShotId: current.shots.at(-1).id }),
          value => normalizeDirectorShots(value, group, { language: base.language, authored: [base.idea, base.script, story.script].join('\n'), fixedDurations: true, first: firstIndex === 0, scene: group[0].scene, comments,
            limits, references: base.references, endingPrompt: story.endingPrompt, finalShotId: current.shots.at(-1).id, previousShot, ...(base.story ? { story: base.story } : {}) }), signal, { maxTokens: shotCalls.maxTokens });
        for (const shot of fixed.shots) revised.set(shot.id, shot);
        updateAi(base.id, aiId, { completedStages: stored(base.id).ai.completedStages + 1 });
      }
      current.shots = current.shots.map(shot => revised.get(shot.id) || shot); repairAttempts++;
    }
    current.review = { ...reviewed, status: reviewed.issues.some(issue => issue.severity === 'error') ? 'needs_changes' : 'passed', reviewedAt: stamp(), modelId: model.id, planFingerprint: directorPlanFingerprint(current), repairAttempts };
    return current;
  }
  async function buildStoryPlan(base, aiId, model, signal, planning) {
    // Freeze direct human ownership before a separate generatedEvents/world
    // draft is created. Recursive source repair must not replace this baseline
    // with its own generated proposal and thereby forget a saved human edit.
    planning = { ...planning, sourceAuthorityProject: planning.sourceAuthorityProject || clone(base) };
    const allocation = planning.allocation, contextTokens = model.context || 8192, progressOffset = planning.progressOffset || 0;
    // Allocate the whole story's progression before elaborating individual
    // events. Every detail writer gets its own incoming/development/result;
    // independent timed-plan review still owns final semantic approval.
    const options = { contextTokens, maxTokens: 1800 }, events = [], eventDiagnostics = [];
    const eventRepair = planning.productionEventRepair;
    updateAi(base.id, aiId, { phase: 'storyboard', role: 'film-planner', completedStages: progressOffset,
      totalStages: progressOffset + allocation.shots.length * 5 + 3, sceneCount: allocation.shots.length });
    const preservedProgression = eventRepair?.previousProgression;
    const preservedPrefix = preservedProgression && eventRepair.startIndex > 0
      ? directorFilmProgressionPrefix(base, allocation, preservedProgression, eventRepair.startIndex)
      : undefined;
    const fixedPrefixLength = preservedPrefix?.entries.length || 0;
    let progressionMap, reviewDirectedMap, progressionStages = 0, progressionCorrection = eventRepair ? {
      source: 'expanded-production-semantic-review', findings: eventRepair.findings,
      rejectedProgression: preservedProgression,
      ...(fixedPrefixLength ? { fixedPrefixLength, fixedPrefix: clone(preservedPrefix.entries) } : {}),
      instruction: 'Revise the affected development and subsequent consequences so the unchanged original story reaches its ending.'
        + (fixedPrefixLength ? ' Preserve only the explicitly identified completed prefix.' : '') } : undefined;
    for (let attempt = 0; attempt <= 2; attempt++) {
      progressionMap = reviewDirectedMap || (preservedPrefix ? clone(preservedPrefix) : undefined);
      reviewDirectedMap = undefined;
      while (!progressionMap?.complete) {
        updateAi(base.id, aiId, { phase: 'storyboard', role: 'film-planner', sceneIndex: (progressionMap?.entries.length || 0) + 1 });
        const scopedOptions = { contextTokens, previous: progressionMap, correction: progressionCorrection,
          ...(fixedPrefixLength && progressionMap?.entries.length === fixedPrefixLength ? { reassignSpeechOwnership: true } : {}) };
        const scope = directorFilmProgressionScope(base, allocation, scopedOptions);
        let rawOutput;
        const nextMap = await generateAi(base.id, aiId, model, scope.schema,
          correction => directorFilmProgressionScope(base, allocation, { ...scopedOptions,
            correction: progressionCorrection ? { ...clone(progressionCorrection),
              ...(correction ? { outputCorrection: correction } : {}) } : correction }).messages,
          output => { rawOutput = clone(output); return normalizeDirectorFilmProgression(output, base, allocation,
            { previous: progressionMap, scope, reassignSpeechOwnership: scopedOptions.reassignSpeechOwnership }); }, signal, scope);
        progressionMap = nextMap; progressionStages++;
        updateAi(base.id, aiId, { completedStages: progressOffset + progressionStages,
          progressionPlans: [...(stored(base.id).ai.progressionPlans || []), { modelId: model.id, attempt: attempt + 1,
            scope: 'film-progression-diagnostic', semanticApproval: false, pixelApproval: false,
            startIndex: scope.startIndex, endIndex: scope.endIndex, rawOutput, map: clone(progressionMap), completedAt: stamp() }] });
      }
      updateAi(base.id, aiId, { phase: 'reviewing-plan', role: 'film-progression-reviewer' });
      const reviewScope = directorFilmProgressionReviewScope(base, allocation, progressionMap, { contextTokens });
      let rawReview;
      const review = await generateAi(base.id, aiId, model, reviewScope.schema,
        correction => directorFilmProgressionReviewScope(base, allocation, progressionMap, { contextTokens, correction }).messages,
        output => { rawReview = clone(output); return normalizeDirectorFilmProgressionReview(output, base, allocation,
          progressionMap, { scope: reviewScope }); }, signal,
        { ...reviewScope, samplingProfile: 'grounded', reasoningTokens: 1024 });
      progressionStages++;
      updateAi(base.id, aiId, { completedStages: progressOffset + progressionStages,
        progressionReviews: [...(stored(base.id).ai.progressionReviews || []), { modelId: model.id, attempt: attempt + 1,
          inputFingerprint: progressionMap.inputFingerprint, map: clone(progressionMap), rawOutput: rawReview,
          review: clone(review), scope: 'film-progression-review-diagnostic', semanticApproval: false, pixelApproval: false, completedAt: stamp() }] });
      if (review.verdict === 'coherent') break;
      if (attempt === 2) throw fail(422, 'The film progression still needs changes after two automatic revisions: '
        + review.revisionInstructions, 'director_progression_revision_failed');
      const repair = directorFilmProgressionRepairProposal(base, allocation, progressionMap, review, { prefixLength: fixedPrefixLength });
      const directReview = repair.changes.length > 0 && !repair.requiresWriter;
      let additionalStages = 1;
      updateAi(base.id, aiId, { progressionRepairs: [...(stored(base.id).ai.progressionRepairs || []), {
        ...clone(repair), attempt: attempt + 1, completedAt: stamp(), nextRole: directReview ? 'film-progression-reviewer' : 'film-planner' }] });
      if (directReview) {
        // The critic's independently interpreted identities/occurrences form
        // another fallible proposal. They never confer semantic approval.
        reviewDirectedMap = clone(repair.proposal);
        progressionCorrection = undefined;
      } else {
        // A local finding becomes an addressed AI edit, not another complete
        // copy of the rejected map. The edited map remains unapproved until
        // the next independent whole-map comparison in this bounded loop.
        let currentProposal = clone(repair.proposal), completedEventIds = [];
        while (true) {
          updateAi(base.id, aiId, { phase: 'storyboard', role: 'film-progression-repair-writer' });
          const repairOptions = { contextTokens, prefixLength: fixedPrefixLength, currentProposal, completedEventIds };
          const scope = directorFilmProgressionRepairScope(base, allocation, progressionMap, review, repairOptions);
          let rawOutput, submittedScope = scope;
          const merged = await generateAi(base.id, aiId, model, scope.schema,
            correction => { submittedScope = directorFilmProgressionRepairScope(base, allocation, progressionMap, review,
              { ...repairOptions, requestedEventIds: scope.requestedEventIds, correction }); return submittedScope.messages; },
            output => { rawOutput = clone(output); return normalizeDirectorFilmProgressionRepair(output, base, allocation,
              progressionMap, review, { scope: submittedScope, currentProposal }); }, signal, scope);
          currentProposal = merged; completedEventIds = [...completedEventIds, ...scope.requestedEventIds];
          progressionStages++;
          additionalStages++;
          updateAi(base.id, aiId, { completedStages: progressOffset + progressionStages,
            progressionPlans: [...(stored(base.id).ai.progressionPlans || []), { modelId: model.id, attempt: attempt + 2,
              scope: 'focused-film-progression-repair-diagnostic', semanticApproval: false, pixelApproval: false,
              requestedEventIds: clone(scope.requestedEventIds), requestScope: clone(submittedScope), rawOutput,
              sourceMapFingerprint: scope.sourceMapFingerprint, sourceReviewFingerprint: scope.sourceReviewFingerprint,
              map: clone(currentProposal), completedAt: stamp() }] });
          if (scope.complete) break;
        }
        reviewDirectedMap = currentProposal;
        progressionCorrection = undefined;
      }
      updateAi(base.id, aiId, { totalStages: stored(base.id).ai.totalStages + additionalStages });
    }
    const eventProgressOffset = progressOffset + progressionStages;
    for (let index = 0; index < allocation.shots.length; index++) {
      updateAi(base.id, aiId, { phase: 'storyboard', role: 'storyboard-writer', sceneIndex: index + 1 });
      if (eventRepair && index < eventRepair.startIndex) {
        const previous = eventRepair.previousEvents[index];
        // Completed events include app metadata; the creative source fields
        // stay exact while the normalizer derives that metadata again.
        events.push(Object.fromEntries(['id', 'title', 'description', 'cause', 'result', 'characterIds', 'locationId', 'dialogue']
          .map(key => [key, clone(previous[key])])));
      }
      else {
        const repairCorrection = eventRepair ? { source: 'expanded-production-semantic-review',
          findings: eventRepair.findings, rejectedEvent: eventRepair.previousEvents[index],
          instruction: 'Revise this production event and its following consequences to realize the unchanged original story, preserving exact human instructions and speech.' } : undefined;
        const scopedOptions = { ...options, progressionMap, ...(repairCorrection ? { correction: repairCorrection } : {}) };
        const scope = directorNarrativeEventScope(base, allocation, index, events, scopedOptions);
        let rawOutput;
        events.push(await generateAi(base.id, aiId, model, scope.schema,
          correction => directorNarrativeEventScope(base, allocation, index, events, { ...scopedOptions,
            correction: repairCorrection ? { ...clone(repairCorrection),
              ...(correction ? { outputCorrection: correction } : {}) } : correction }).messages,
          output => { rawOutput = clone(output); return normalizeDirectorNarrativeEvent(output, base, allocation, index,
            { progressionMap }); }, signal, scope));
        eventDiagnostics.push({ shotId: allocation.shots[index].id, eventId: allocation.shots[index].beatId,
          modelId: model.id, scope: 'production-event-diagnostic', semanticApproval: false, pixelApproval: false,
          rawOutput, event: clone(events.at(-1)), completedAt: stamp() });
      }
      updateAi(base.id, aiId, { completedStages: eventProgressOffset + events.length, productionEvents: clone(eventDiagnostics) });
    }
    let story = normalizeDirectorNarrativeStoryboard({ events }, base, allocation);
    story.storyboard.progressionPlan = clone(progressionMap);
    updateAi(base.id, aiId, { storyboardDraft: { scope: 'expanded-production-source-diagnostic', semanticApproval: false,
      pixelApproval: false, originalStory: story.script, productionScript: story.productionScript,
      storyboard: clone(story.storyboard), events: clone(story.beats) } });
    let project = { ...base, story }, worlds = [];
    const tasks = directorNarrativeWorldTasks(story);
    let worldStages = 0;
    const inventoryDiagnostics = [], propRegistries = [];
    const preparationProgress = patch => updateAi(base.id, aiId, {
      completedStages: eventProgressOffset + events.length + worldStages,
      propInventoryStages: clone(inventoryDiagnostics), propRegistries: clone(propRegistries), ...patch });
    updateAi(base.id, aiId, { completedStages: eventProgressOffset + events.length, totalStages: eventProgressOffset + events.length + allocation.shots.length * 5 + tasks.length * 4 + 1 });
    for (const task of tasks) {
      // Identity/coverage and film-start custody have separate jobs. The set
      // writer receives their exact inventory rather than guessing a new
      // subset while simultaneously preparing scenery and every actor.
      const inventoryOptions = { contextTokens, worlds, allocation,
        authorityProject: planning.sourceAuthorityProject };
      async function inventoryStage(scope, normalize) {
        checkAi(base.id, aiId, signal);
        preparationProgress({ phase: 'preparing-scene', role: 'production-designer',
          sceneTitle: story.locations.find(location => location.id === task.locationId)?.name || '' });
        let rawOutput, submittedScope = scope;
        const inventoryOutput = ['extraction', 'coverage'].includes(scope.stage);
        const result = await generateAi(base.id, aiId, model, scope.schema, correction => {
          submittedScope = correction ? directorNarrativePropOutputCorrectionScope(scope, rawOutput, correction) : scope;
          return submittedScope.messages;
        }, value => { rawOutput = clone(value); return normalize(value, submittedScope); }, signal, { ...scope, maxCalls: inventoryOutput ? 2 : 1 });
        inventoryDiagnostics.push({ stage: scope.stage, groupId: task.id, locationId: task.locationId,
          sourceFingerprint: scope.sourceFingerprint, modelId: model.id, rawOutput,
          ...(submittedScope.outputCorrection ? { outputCorrection: clone(submittedScope.outputCorrection),
            correctionContext: { inputTokens: submittedScope.inputTokens, inputBudget: submittedScope.inputBudget,
              schemaTokens: submittedScope.schemaTokens, maxTokens: submittedScope.maxTokens, reasoningTokens: submittedScope.reasoningTokens } } : {}),
          result: clone(result), semanticApproval: false, pixelApproval: false, completedAt: stamp() });
        worldStages++; preparationProgress({});
        return result;
      }
      const extracted = await inventoryStage(directorNarrativePropExtractionScope(project, task, inventoryOptions), normalizeDirectorNarrativePropExtraction);
      const compared = await inventoryStage(directorNarrativePropCoverageScope(project, task, extracted, inventoryOptions), normalizeDirectorNarrativePropCoverage);
      const stateScope = directorNarrativePropStartScope(project, task, compared.registry, inventoryOptions);
      const stateRegistry = compared.registry.props.length
        ? await inventoryStage(stateScope, normalizeDirectorNarrativePropStartStates)
        : normalizeDirectorNarrativePropStartStates({ propStates: [] }, stateScope);
      const causalRegistry = { ...stateRegistry, locationId: task.locationId, groupId: task.id, coverage: compared.coverage };
      propRegistries.push(clone(causalRegistry));
      // Prepare the actual source-cited physical START directly. A separate
      // presence-mode label and re-audit cannot establish that state. The
      // independently reviewed timed shot below owns semantic admission and
      // can repair the draft setup without changing the confirmed screenplay.
      updateAi(base.id, aiId, { phase: 'preparing-scene', role: 'production-designer', sceneTitle: story.locations.find(location => location.id === task.locationId)?.name || '' });
      const scoped = { contextTokens, maxTokens: 1800, worlds, causalRegistry };
      const scope = directorNarrativeWorldScope(project, task, scoped);
      worlds.push(await generateAi(base.id, aiId, model, scope.schema,
        correction => directorNarrativeWorldScope(project, task, { ...scoped, correction }).messages,
        output => normalizeDirectorNarrativeWorld(output, story, task, { worlds, causalRegistry }), signal, scope));
      worldStages++;
      preparationProgress({ preparedWorlds: clone(worlds) });
    }
    story = { ...applyDirectorNarrativeWorlds(story, worlds), status: 'confirmed', confirmedAt: stamp() };
    project = { ...base, story };
    const reviewer = Object.fromEntries(['id', 'provider', 'context', 'modelPath', 'environmentId', 'sha256'].filter(key => model[key] !== undefined)
      .map(key => [key, clone(model[key])]));
    let shots = [];
    const checkpoints = new Map(), checkpointRepairCounts = new Map();
    let semanticRepairCount = planning.semanticRepairCount || 0;
    const candidatePlan = candidateShots => ({ title: story.title, synopsis: story.synopsis, bible: story.bible, script: story.script,
      endingPrompt: story.endingPrompt, storyId: story.id, storyFingerprint: story.fingerprint, shots: candidateShots });
    async function resolveUpstreamFindings(findings, rejectedReview, coverage) {
      // Omission is a source-to-Plan coverage finding, not a contradiction
      // between two source facts. Its independent, bound whole-Plan comparison
      // can request production repair without inventing a contrary story fact.
      const omissions = findings.filter(issue => issue.sourceCoverage?.verdict === 'missing'
        && rejectedReview.sourceCoverage?.issues.some(row => JSON.stringify(row) === JSON.stringify(issue)));
      const upstream = findings.filter(issue => !omissions.includes(issue) && ['shot_plan', 'production_plan', 'source_story'].includes(issue.origin));
      const resolved = findings.filter(issue => !omissions.includes(issue) && !upstream.includes(issue)).map(clone);
      resolved.push(...omissions.map(issue => ({ ...clone(issue), source: 'independent-story-plan-coverage',
        sourceCoverageFingerprint: rejectedReview.sourceCoverage.inputFingerprint,
        sourceEvidence: [clone(issue.sourceCoverage)] })));
      if (!upstream.length) return resolved;
      const positions = [...new Set(upstream.flatMap(issue => issue.shotIds.length
        ? issue.shotIds.map(id => allocation.shots.findIndex(slot => slot.id === id)) : [0]))];
      for (const index of positions) {
        if (index < 0) throw new TypeError('Confirm only an identified allocated production event.');
        const slot = allocation.shots[index], originalIssues = upstream.filter(issue => !issue.shotIds.length || issue.shotIds.includes(slot.id));
        const input = directorNarrativeSourceConfirmationInput(project, allocation, index, { authorityProject: planning.sourceAuthorityProject });
        const scope = directorSourceConfirmationScope(input, { contextTokens });
        const progress = stored(base.id).ai.completedStages;
        updateAi(base.id, aiId, { phase: 'reviewing-plan', role: 'continuity-reviewer', sceneIndex: index + 1,
          totalStages: stored(base.id).ai.totalStages + 1 });
        let rawOutput;
        const confirmation = await generateAi(base.id, aiId, model, scope.schema, () => scope.messages,
          output => { rawOutput = clone(output); return normalizeDirectorSourceConfirmation(output, scope); }, signal, scope);
        const decision = directorSourceConfirmationDecision({ issues: clone(originalIssues), coverage: clone(coverage) }, confirmation, scope);
        const diagnostic = { id: 'director_source_confirmation_' + randomUUID(), shotId: slot.id, eventId: slot.beatId,
          reviewer: clone(reviewer), originalIssues: clone(originalIssues), rejectedReview: clone(rejectedReview),
          request: { messages: clone(scope.messages), schema: clone(scope.schema) }, rawOutput, ...clone(decision), completedAt: stamp() };
        updateAi(base.id, aiId, { completedStages: progress + 1,
          sourceConfirmations: [...(stored(base.id).ai.sourceConfirmations || []), diagnostic] });
        if (decision.target === 'unresolved-source-check') throw fail(422,
          'The source interpretation remains unresolved: ' + confirmation.reason, 'director_source_confirmation_unresolved');
        if (decision.target === 'repair-current-shot') {
          // Keep the original rejected verdict intact. This separate source-only
          // direction repairs a realization; it does not approve that candidate.
          resolved.push({ shotIds: [slot.id], origin: 'shot_plan', reason: confirmation.reason,
            repairDirection: confirmation.shotRepairDirection, source: 'independent-source-confirmation',
            sourceConfirmationId: diagnostic.id, rejectedFindings: clone(originalIssues) });
        } else {
          const sourceConflict = confirmation.conflicts.some(conflict => [conflict.left.sourcePath, conflict.right.sourcePath]
            .every(value => value.startsWith('/originalStory/') || value.startsWith('/humanAuthority/')));
          resolved.push({ shotIds: [slot.id], origin: sourceConflict ? 'source_story' : 'production_plan',
            reason: confirmation.reason, repairDirection: 'Resolve only these evidenced source claims while preserving human instructions and exact speech.',
            source: 'independent-source-confirmation', sourceConfirmationId: diagnostic.id,
            sourceEvidence: clone(confirmation.conflicts) });
        }
      }
      return resolved;
    }
    async function stageSuffix(startIndex, repair, completedBase) {
      shots = shots.slice(0, startIndex);
      for (const [shotId] of checkpoints) if (allocation.shots.findIndex(slot => slot.id === shotId) >= startIndex) checkpoints.delete(shotId);
      for (let index = startIndex; index < allocation.shots.length; index++) {
        const automaticRepair = directorShotRepairContext(repair, allocation.shots[index].id);
        const nativeInputAdmission = model.provider !== 'comfy'
          && runtime.contextAdmission?.kind === 'native-template-tokenize'
          && runtime.contextAdmission.rejectBeforeGeneration === true;
        const scheduleOptions = { contextTokens, nativeInputAdmission, ...(automaticRepair ? { automaticRepair } : {}) };
        updateAi(base.id, aiId, { phase: 'interpreting-source-roles', role: 'source-state-editor', sceneIndex: index + 1, sceneTitle: story.beats[index].title });
        const roleScopes = directorNarrativeSourceRolesScopes(project, allocation, index, shots, scheduleOptions);
        let sourceRoles, rawRoles;
        const rawRoleBatches = [];
        if (roleScopes.length) {
          rawRoles = { cues: {} };
          for (const roleScope of roleScopes) {
            const batchOptions = { ...scheduleOptions, cueIndices: roleScope.cueIndices };
            const batch = await generateAi(base.id, aiId, model, roleScope.schema,
              correction => directorNarrativeSourceRolesScope(project, allocation, index, shots, { ...batchOptions, correction }).messages,
              output => normalizeDirectorNarrativeSourceRolesBatch(output, project, allocation, index, shots, batchOptions), signal, roleScope);
            Object.assign(rawRoles.cues, clone(batch.cues));
            rawRoleBatches.push({ cueIndices: clone(roleScope.cueIndices), rawOutput: clone(batch), completedAt: stamp() });
            updateAi(base.id, aiId, { sourceRoleBatches: [...(stored(base.id).ai.sourceRoleBatches || []),
              { shotId: allocation.shots[index].id, modelId: model.id, ...clone(rawRoleBatches.at(-1)) }] });
          }
          sourceRoles = normalizeDirectorNarrativeSourceRoles(rawRoles, project, allocation, index, shots, scheduleOptions);
        }
        updateAi(base.id, aiId, { completedStages: stored(base.id).ai.completedStages + 1,
          ...(sourceRoles ? { sourceRoleInterpretations: [...(stored(base.id).ai.sourceRoleInterpretations || []),
            { shotId: allocation.shots[index].id, modelId: model.id, completedAt: stamp(), rawOutput: rawRoles,
              batches: clone(rawRoleBatches), interpretation: clone(sourceRoles) }] } : {}) });
        if (sourceRoles) scheduleOptions.sourceRoles = sourceRoles;
        const performanceInput = directorNarrativePerformanceScope(project, allocation, index, shots, scheduleOptions);
        if (performanceInput) {
          const diagnosticId = 'director_event_performance_' + randomUUID();
          const diagnosticIndex = (stored(base.id).ai.performanceDraftDiagnostics || []).length;
          const archiveRef = { scope: 'operation-local-complete-canonical-input', aiId, receiptId: diagnosticId,
            path: '/ai/performanceDraftDiagnostics/' + diagnosticIndex + '/inputArchive',
            sha256: performanceInput.inputArchiveSha256 };
          const performanceOptions = { ...scheduleOptions, archiveRef };
          const performanceScope = directorNarrativePerformanceScope(project, allocation, index, shots, performanceOptions);
          const diagnostic = { id: diagnosticId, scope: 'event-performance-diagnostic', shotId: allocation.shots[index].id,
            eventId: allocation.shots[index].beatId, modelId: model.id, semanticApproval: false, pixelApproval: false,
            inputArchive: clone(performanceInput.inputArchive), inputArchiveSha256: performanceInput.inputArchiveSha256,
            archiveRef, responses: [], createdAt: stamp(),
            ...(automaticRepair ? { repairAttempt: repair.attempt || 1 } : {}) };
          updateAi(base.id, aiId, { phase: 'writing-performances', role: 'event-performance-writer',
            totalStages: stored(base.id).ai.totalStages + 1,
            performanceDraftDiagnostics: [...(stored(base.id).ai.performanceDraftDiagnostics || []), clone(diagnostic)] });
          let actualMessages = performanceScope.messages;
          const savePerformance = () => updateAi(base.id, aiId, {
            performanceDraftDiagnostics: (stored(base.id).ai.performanceDraftDiagnostics || [])
              .map(item => item.id === diagnosticId ? clone(diagnostic) : item),
          });
          const performanceDraft = await generateAi(base.id, aiId, model, performanceScope.schema,
            correction => {
              actualMessages = directorNarrativePerformanceScope(project, allocation, index, shots, { ...performanceOptions, correction }).messages;
              return actualMessages;
            }, output => {
              const response = { request: { messages: clone(actualMessages), schema: clone(performanceScope.schema) },
                rawOutput: clone(output), completedAt: stamp(), semanticApproval: false, pixelApproval: false };
              diagnostic.responses.push(response);
              try {
                const normalized = normalizeDirectorNarrativePerformance(output, project, allocation, index, shots, performanceOptions);
                response.normalization = { status: 'accepted', sourceDigest: normalized.sourceDigest, proposalDigest: normalized.proposalDigest };
                savePerformance(); return normalized;
              } catch (error) {
                response.normalization = { status: 'rejected', error: errorMessage(error), ...(error.code ? { errorCode: error.code } : {}) };
                savePerformance(); throw error;
              }
            }, signal, { ...performanceScope, samplingProfile: 'grounded', reasoningTokens: 1024 });
          updateAi(base.id, aiId, { completedStages: stored(base.id).ai.completedStages + 1,
            performanceDrafts: [...(stored(base.id).ai.performanceDrafts || []), { id: diagnosticId, shotId: allocation.shots[index].id,
              modelId: model.id, completedAt: stamp(), archiveRef: clone(archiveRef), draft: clone(performanceDraft),
              semanticApproval: false, pixelApproval: false }] });
          scheduleOptions.performanceDraft = performanceDraft;
          scheduleOptions.archiveRef = archiveRef;
        }
        updateAi(base.id, aiId, { phase: 'scheduling-shot', role: 'shot-time-editor' });
        const scheduleScope = directorNarrativeScheduleScope(project, allocation, index, shots, scheduleOptions);
        let timingRequestMessages = scheduleScope.messages;
        // Translating an already allocated event into physical START/END
        // states is grounded reasoning, not another creative story draft.
        const schedule = await generateAi(base.id, aiId, model, scheduleScope.schema,
          correction => {
            timingRequestMessages = directorNarrativeScheduleScope(project, allocation, index, shots, { ...scheduleOptions, correction }).messages;
            return timingRequestMessages;
          },
          output => {
            // Retain the actual timing claims before normalization so a
            // rejected reply can be distinguished from app-inferred timing.
            // generateAi already verifies the active request before this callback.
            const diagnostic = { id: 'director_timing_draft_' + randomUUID(), scope: 'timed-schedule-diagnostic',
              semanticApproval: false, pixelApproval: false, shotId: allocation.shots[index].id,
              eventId: allocation.shots[index].beatId, shotIndex: index, modelId: model.id, completedAt: stamp(),
              request: { schema: clone(scheduleScope.schema), messages: clone(timingRequestMessages) },
              rawOutput: clone(output), ...(automaticRepair ? { repairAttempt: repair.attempt || 1 } : {}) };
            const saveDiagnostic = () => updateAi(base.id, aiId, { timingDraftDiagnostics: [
              ...(stored(base.id).ai.timingDraftDiagnostics || []), clone(diagnostic) ] });
            try {
              const normalized = normalizeDirectorNarrativeSchedule(output, project, allocation, index, shots, scheduleOptions);
              diagnostic.normalization = { status: 'accepted', sourceDigest: normalized.sourceDigest, scheduleDigest: normalized.scheduleDigest };
              saveDiagnostic(); return normalized;
            } catch (error) {
              diagnostic.normalization = { status: 'rejected', error: errorMessage(error),
                ...(error.code ? { errorCode: error.code } : {}) };
              saveDiagnostic(); throw error;
            }
          }, signal, { ...scheduleScope, samplingProfile: 'grounded', reasoningTokens: 1024 });
        const completed = stored(base.id).ai.completedStages + 1;
        updateAi(base.id, aiId, { completedStages: completed,
          shotSchedules: [...(stored(base.id).ai.shotSchedules || []), { shotId: allocation.shots[index].id,
            modelId: model.id, completedAt: stamp(), ...(automaticRepair ? { repairAttempt: repair.attempt || 1 } : {}), schedule: clone(schedule) }] });
        updateAi(base.id, aiId, { phase: 'directing-shot', role: 'shot-director', sceneIndex: index + 1, sceneTitle: story.beats[index].title });
        const directionOptions = { contextTokens, nativeInputAdmission, schedule, deferFirstPicture: true, ...(sourceRoles ? { sourceRoles } : {}), ...(automaticRepair ? { automaticRepair } : {}) };
        const directionScope = directorNarrativeDirectionScope(project, allocation, index, shots, directionOptions);
        const direction = await generateAi(base.id, aiId, model, directionScope.schema,
          correction => directorNarrativeDirectionScope(project, allocation, index, shots, { ...directionOptions, correction }).messages,
          output => normalizeDirectorNarrativeCameraDirection(output, project, allocation, index, shots, directionOptions), signal, directionScope);
        // Completed responses remain inspectable when a later stage fails.
        // These diagnostics do not publish a shot or grant semantic/pixel approval.
        const directionDiagnostic = { id: 'director_shot_direction_' + randomUUID(), scope: 'shot-direction-diagnostic',
          semanticApproval: false, pixelApproval: false, shotId: allocation.shots[index].id, shotIndex: index,
          modelId: model.id, sourceDigest: schedule.sourceDigest, scheduleDigest: schedule.scheduleDigest,
          completedAt: stamp(), ...(automaticRepair ? { repairAttempt: repair.attempt || 1 } : {}), direction: clone(direction) };
        updateAi(base.id, aiId, { completedStages: completed + 1, phase: 'rendering-first-picture', role: 'first-picture-writer', sceneIndex: index + 1,
          shotDirections: [...(stored(base.id).ai.shotDirections || []), directionDiagnostic] });
        const pictureOptions = { ...directionOptions, direction };
        const pictureProjection = directorNarrativeFirstPictureProjection(project, allocation, index, shots, pictureOptions);
        let current;
        if (pictureProjection) {
          // The application renders this already chosen time-zero crop. The
          // independent Plan and pixel comparisons still own quality admission.
          current = normalizeDirectorNarrativeFirstPicture(pictureProjection, project, allocation, index, shots, pictureOptions);
        } else {
          const pictureScope = directorNarrativeFirstPictureScope(project, allocation, index, shots, pictureOptions);
          current = await generateAi(base.id, aiId, model, pictureScope.schema,
            correction => directorNarrativeFirstPictureScope(project, allocation, index, shots, { ...pictureOptions, correction }).messages,
            output => normalizeDirectorNarrativeFirstPicture(output, project, allocation, index, shots, pictureOptions), signal, pictureScope);
        }
        updateAi(base.id, aiId, { completedStages: completed + 2, phase: 'reviewing-plan', role: 'continuity-reviewer',
          firstPictureRenderings: [...(stored(base.id).ai.firstPictureRenderings || []), { shotId: current.id,
            renderer: pictureProjection ? 'physical-start-projection' : 'author-aware-ai', instantSeconds: 0,
            semanticApproval: false, pixelApproval: false, completedAt: stamp(),
            firstPicture: clone(current.timeline.firstPicture), camera: clone(current.timeline.segments[0].camera),
            opening: clone(current.timeline.opening) }],
          reviewIndex: index + 1, reviewCount: allocation.shots.length, sceneIndex: index + 1,
          shotDirections: (stored(base.id).ai.shotDirections || []).map(receipt => receipt.id === directionDiagnostic.id
            ? { ...receipt, firstPictureCompletedAt: stamp(), firstPicture: clone(current.timeline.firstPicture), shot: clone(current) } : receipt) });
        const candidate = candidatePlan([...shots, current]), scope = directorPlanSemanticReviewCheckpointScope(project, candidate, allocation, index, { contextTokens });
        let rawOutput;
        const reviewed = await generateAi(base.id, aiId, model, scope.schema,
          correction => directorPlanSemanticReviewCheckpointMessages(project, candidate, allocation, scope, { correction }),
          output => { rawOutput = clone(output); return normalizeDirectorPlanSemanticReview(output, scope); }, signal,
          { ...scope, samplingProfile: 'grounded', reasoningTokens: 1024 });
        const checkpoint = { version: 1, scopeId: scope.id, shotId: current.id, status: reviewed.passed ? 'passed' : 'needs_changes',
          ...reviewed, reviewer: clone(reviewer), inputFingerprint: directorPlanSemanticReviewCheckpointFingerprint(project, candidate, allocation, index, { reviewer }),
          coverage: clone(scope.coverage), rawOutput, reviewedAt: stamp() };
        updateAi(base.id, aiId, { completedStages: completed + 3,
          semanticCheckpoints: [...(stored(base.id).ai.semanticCheckpoints || []), clone(checkpoint)] });
        if (reviewed.passed) {
          // A provisional END is not inherited by another writer. This exact
          // current-shot review must pass before it enters the accepted prefix.
          shots.push(current); checkpoints.set(current.id, checkpoint); continue;
        }
        const rejectedReview = { scope: 'shot-checkpoint', status: 'needs_changes', reviews: [clone(checkpoint)] };
        updateAi(base.id, aiId, { rejectedSemanticPlan: { story: clone(story), plan: clone(candidate), review: clone(rejectedReview) } });
        const repairFindings = await resolveUpstreamFindings(reviewed.issues, rejectedReview, scope.coverage);
        if (repairFindings.some(issue => issue.origin === 'source_story')) throw Object.assign(fail(422,
          'The source requires a story-preserving revision before the next shot can inherit this state.', 'director_semantic_checkpoint_story_revision'),
          { semanticFindings: clone(repairFindings), rejectedReview, rejectedPlan: clone(candidate) });
        if (repairFindings.some(issue => issue.origin === 'production_plan')) throw Object.assign(fail(422,
          'The expanded production event needs a story-preserving revision before its timed shot can be approved.', 'director_semantic_checkpoint_production_revision'),
          { semanticFindings: clone(repairFindings), rejectedReview, rejectedPlan: clone(candidate) });
        const positions = repairFindings.flatMap(issue => issue.shotIds.length ? issue.shotIds.map(id => allocation.shots.findIndex(slot => slot.id === id)) : [index]);
        const affectedIndex = Math.min(index, ...positions.filter(position => position >= 0));
        const attempt = (checkpointRepairCounts.get(allocation.shots[affectedIndex].id) || 0) + 1;
        checkpointRepairCounts.set(allocation.shots[affectedIndex].id, attempt);
        if (attempt > 2) throw fail(422, 'The current shot still needs changes after two automatic repairs: '
          + reviewed.issues.map(issue => issue.reason).join(' '), 'director_semantic_plan_repair_failed');
        const checkpointRepair = { source: 'shot-checkpoint-semantic-review', attempt, repairNumber: attempt, startIndex: affectedIndex,
          firstAffectedShotId: allocation.shots[affectedIndex].id, findings: clone(repairFindings), sourceParticipants: [],
          failedContracts: clone(candidate.shots.slice(affectedIndex)) };
        const receipt = { id: 'director_checkpoint_repair_' + randomUUID(), ...clone(checkpointRepair), status: 'running', startedAt: stamp(), rejectedReview };
        const earlier = stored(base.id).ai.semanticRepairs || [], progressBase = stored(base.id).ai.completedStages;
        updateAi(base.id, aiId, { phase: 'repairing-plan', semanticRepairs: [...earlier, clone(receipt)],
          totalStages: progressBase + (allocation.shots.length - affectedIndex) * 5 + 1 });
        try {
          await stageSuffix(affectedIndex, checkpointRepair, progressBase);
          receipt.status = 'passed'; receipt.finishedAt = stamp();
          updateAi(base.id, aiId, { semanticRepairs: (stored(base.id).ai.semanticRepairs || []).map(item => item.id === receipt.id ? clone(receipt) : item) });
          return;
        } catch (error) {
          receipt.status = error.name === 'AbortError' ? 'canceled' : 'failed'; receipt.error = errorMessage(error); receipt.finishedAt = stamp();
          updateAi(base.id, aiId, { semanticRepairs: (stored(base.id).ai.semanticRepairs || []).map(item => item.id === receipt.id ? clone(receipt) : item) });
          throw error;
        }
      }
    }
    function compilePlan() {
      const candidate = normalizeDirectorPlan({ title: story.title, synopsis: story.synopsis, bible: story.bible, script: story.script,
        endingPrompt: story.endingPrompt, storyId: story.id, storyFingerprint: story.fingerprint, shots }, base.references, base.materials, project, { automaticCameraAuthority: true, automaticTimelineAuthority: true });
      candidate.review = { ...directorNarrativePlanReview(project, candidate, allocation), reviewedAt: stamp() };
      return candidate;
    }
    async function reviseProductionAndRebuild(findings, rejectedReview, rejectedPlan, attempt) {
      // Original source contradictions and missing source requirements have
      // different evidence. Neither permits changing the confirmed original.
      findings = findings.filter(issue => issue.origin === 'production_plan');
      const coverage = rejectedReview.sourceCoverage;
      const boundCoverage = directorPlanStoryCoverageMatches(project, rejectedPlan, coverage);
      const evidenced = issue => issue.source === 'independent-source-confirmation'
        && issue.sourceEvidence?.length && issue.sourceConfirmationId
        || issue.source === 'independent-story-plan-coverage' && boundCoverage
          && issue.sourceCoverageFingerprint === coverage.inputFingerprint && issue.sourceCoverage?.verdict === 'missing'
          && coverage.issues.some(row => JSON.stringify(row.sourceCoverage) === JSON.stringify(issue.sourceCoverage)
            && JSON.stringify(row.shotIds) === JSON.stringify(issue.shotIds) && row.repairDirection === issue.repairDirection);
      if (!findings.length || findings.some(issue => !evidenced(issue))) throw new TypeError('Confirm the exact source conflict or missing original requirement before revising production events.');
      if (attempt > 2) throw fail(422, 'The expanded production plan still needs changes after two automatic repairs.', 'director_semantic_plan_repair_failed');
      const positions = findings.flatMap(issue => issue.shotIds.length
        ? issue.shotIds.map(id => allocation.shots.findIndex(slot => slot.id === id)) : [0]).filter(index => index >= 0);
      const startIndex = positions.length ? Math.min(...positions) : 0;
      for (const index of positions) {
        const authority = directorNarrativeSourceConfirmationInput(project, allocation, index, { authorityProject: planning.sourceAuthorityProject }).humanAuthority;
        if (authority.humanEventDirections?.events?.some(event => event.id === allocation.shots[index].beatId))
          throw fail(422, 'The conflicting production event was directly edited. Resolve that event without changing the saved human directions.',
            'director_authored_event_revision_required');
      }
      const completed = stored(base.id).ai.completedStages;
      const receipt = { id: 'director_event_repair_' + randomUUID(), attempt, status: 'running', startedAt: stamp(),
        startIndex, previousEvents: clone(story.beats), originalStory: story.script,
        rejectedReview: clone(rejectedReview), rejectedPlan: clone(rejectedPlan), findings: clone(findings) };
      updateAi(base.id, aiId, { phase: 'repairing-plan', productionEventRepairs: [...(stored(base.id).ai.productionEventRepairs || []), clone(receipt)] });
      try {
        const result = await buildStoryPlan({ ...base, story }, aiId, model, signal, { ...planning,
          semanticRepairCount: attempt, progressOffset: completed,
          productionEventRepair: { startIndex, previousEvents: clone(story.beats),
            previousProgression: clone(story.storyboard.progressionPlan), findings: clone(findings) } });
        receipt.status = 'passed'; receipt.finishedAt = stamp();
        updateAi(base.id, aiId, { productionEventRepairs: (stored(base.id).ai.productionEventRepairs || []).map(item => item.id === receipt.id ? clone(receipt) : item) });
        return result;
      } catch (error) {
        receipt.status = error.name === 'AbortError' ? 'canceled' : 'failed'; receipt.error = errorMessage(error); receipt.finishedAt = stamp();
        updateAi(base.id, aiId, { productionEventRepairs: (stored(base.id).ai.productionEventRepairs || []).map(item => item.id === receipt.id ? clone(receipt) : item) });
        throw error;
      }
    }
    async function reviseSourceAndRebuild(findings, rejectedReview, rejectedPlan, attempt) {
      findings = findings.filter(issue => issue.origin === 'source_story');
      if (!findings.length || findings.some(issue => issue.source !== 'independent-source-confirmation'
        || !issue.sourceEvidence?.length || !issue.sourceConfirmationId)) throw new TypeError('Confirm the exact original-source conflict before proposing a story revision.');
      if (base.script?.trim() || story.manualStoryEdit || !directorGeneratedStorySourceCurrent(project, story)) throw fail(422,
        'The supplied story has a source contradiction that shot staging cannot repair: '
          + findings.filter(issue => issue.origin === 'source_story').map(issue => issue.reason).join(' '), 'director_semantic_story_revision_required');
      if (attempt > 2) throw fail(422, 'The generated story still has source contradictions after two automatic repairs.', 'director_semantic_plan_repair_failed');
      const previousStory = clone(story), previousPlan = clone(rejectedPlan), completed = stored(base.id).ai.completedStages;
      const revisionOptions = { mode: story.mode, previous: previousStory,
        comments: [...clone(project.comments || []), ...findings.map((issue, index) => ({ id: 'semantic_story_' + (index + 1),
          text: JSON.stringify({ source: 'independent-source-confirmation', reason: issue.reason,
            sourceEvidence: issue.sourceEvidence, instruction: issue.repairDirection }) }))],
        contextTokens, maxTokens: 4096 };
      const revisionScope = directorNarrativeScope(project, revisionOptions);
      updateAi(base.id, aiId, { phase: 'repairing-plan', role: 'screenwriter', completedStages: completed, totalStages: completed + 1 });
      let rawRevisionOutput;
      const generated = await generateAi(base.id, aiId, model, revisionScope.schema,
        correction => directorNarrativeScope(project, { ...revisionOptions, correction }).messages,
        output => { rawRevisionOutput = clone(output); return normalizeDirectorNarrative(output, project, { mode: story.mode, previous: previousStory }); }, signal, revisionScope);
      const revisedStory = { ...generated, generatedSource: { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(generated.script),
        inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(project) } };
      updateAi(base.id, aiId, { completedStages: completed + 1, semanticStoryRepairs: [...(stored(base.id).ai.semanticStoryRepairs || []),
        { attempt, previousStory, previousPlan, rejectedReview: clone(rejectedReview), rawRevisionOutput, revisedStory: clone(revisedStory), completedAt: stamp() }] });
      return buildStoryPlan({ ...base, story: revisedStory }, aiId, model, signal,
        { ...planning, semanticRepairCount: attempt, progressOffset: completed + 1 });
    }
    updateAi(base.id, aiId, { totalStages: eventProgressOffset + events.length + worldStages + allocation.shots.length * 5 + 1 });
    try { await stageSuffix(0, undefined, eventProgressOffset + events.length + worldStages); }
    catch (error) {
      if (error.code === 'director_semantic_checkpoint_production_revision') return reviseProductionAndRebuild(error.semanticFindings,
        error.rejectedReview, error.rejectedPlan, semanticRepairCount + 1);
      if (error.code === 'director_semantic_checkpoint_story_revision') return reviseSourceAndRebuild(error.semanticFindings, error.rejectedReview,
        error.rejectedPlan, semanticRepairCount + 1);
      throw error;
    }
    let plan = compilePlan();
    const repair = directorNarrativePlanRepair(project, plan, allocation);
    if (repair) {
      // A current structural finding initiates one source-aware suffix repair.
      // Preserve the rejected contracts as fallible diagnostics; neither the
      // story nor a missing state is silently changed into an approved fact.
      const completedBase = stored(base.id).ai.completedStages;
      const receipt = { attempt: 1, status: 'running', startedAt: stamp(), ...clone(repair),
        rejectedReview: clone(plan.review), rejectedPlanFingerprint: plan.review.planFingerprint };
      updateAi(base.id, aiId, { planRepairs: [receipt], totalStages: completedBase + (allocation.shots.length - repair.startIndex) * 5 + 1 });
      try {
        await stageSuffix(repair.startIndex, repair, completedBase);
        plan = compilePlan();
        receipt.status = plan.review.status;
        receipt.resultReview = clone(plan.review);
        receipt.finishedAt = stamp();
        updateAi(base.id, aiId, { planRepairs: [receipt] });
        if (plan.review.status === 'needs_changes') throw fail(422,
          'Automatic shot staging still conflicts with the confirmed source after one repair: '
            + plan.review.issues.filter(issue => issue.severity === 'error').map(issue => issue.message).join(' '),
          'director_narrative_plan_repair_failed');
      } catch (error) {
        if (receipt.status === 'running') receipt.status = error.name === 'AbortError' ? 'canceled' : 'failed';
        receipt.error = errorMessage(error); receipt.finishedAt = stamp();
        updateAi(base.id, aiId, { planRepairs: [receipt] });
        if (error.code === 'director_semantic_checkpoint_production_revision') return reviseProductionAndRebuild(error.semanticFindings,
          error.rejectedReview, error.rejectedPlan, semanticRepairCount + 1);
        if (error.code === 'director_semantic_checkpoint_story_revision') return reviseSourceAndRebuild(error.semanticFindings,
          error.rejectedReview, error.rejectedPlan, semanticRepairCount + 1);
        throw error;
      }
    }
    let semanticReview;
    for (;;) {
      const attempt = semanticRepairCount;
      checkAi(base.id, aiId, signal);
      if (plan.shots.some(shot => !directorPlanSemanticReviewCheckpointCurrent(project, plan, allocation, checkpoints.get(shot.id), { reviewer })))
        throw fail(409, 'A shot changed after its focused source and state review. Rebuild a current reviewed plan.', 'director_semantic_checkpoint_stale');
      const nativeInputAdmission = model.provider !== 'comfy'
        && runtime.contextAdmission?.kind === 'native-template-tokenize'
        && runtime.contextAdmission.rejectBeforeGeneration === true;
      const scopes = [directorPlanSemanticReviewGlobalScope(project, plan, { contextTokens, reviewer, nativeInputAdmission })];
      const coverageScope = directorPlanStoryCoverageScope(project, plan, { contextTokens, nativeInputAdmission });
      const completedBase = stored(base.id).ai.completedStages, reviews = [];
      updateAi(base.id, aiId, { phase: attempt ? 'rechecking-plan' : 'reviewing-plan', role: 'continuity-reviewer',
        sceneIndex: null, reviewAttempt: attempt + 1, reviewIndex: 0, reviewCount: scopes.length + 1,
        totalStages: completedBase + scopes.length + 1 });
      for (const [index, scope] of scopes.entries()) {
        updateAi(base.id, aiId, { reviewIndex: index + 1 });
        let rawOutput;
        const result = await generateAi(base.id, aiId, model, scope.schema,
          correction => directorPlanSemanticReviewMessages(project, plan, scope, { correction, nativeInputAdmission }),
          output => { rawOutput = clone(output); return normalizeDirectorPlanSemanticReview(output, scope); }, signal,
          { ...scope, samplingProfile: 'grounded', reasoningTokens: 1024 });
        reviews.push({ scopeId: scope.id, ...result, rawOutput });
        updateAi(base.id, aiId, { completedStages: completedBase + index + 1 });
      }
      updateAi(base.id, aiId, { role: 'story-coverage-reviewer', reviewIndex: scopes.length + 1 });
      let rawCoverageOutput;
      const sourceCoverage = await generateAi(base.id, aiId, model, coverageScope.schema,
        correction => directorPlanStoryCoverageMessages(project, plan, coverageScope, { correction, nativeInputAdmission }),
        output => { rawCoverageOutput = clone(output); return normalizeDirectorPlanStoryCoverage(output, coverageScope); }, signal,
        { ...coverageScope, samplingProfile: 'grounded', reasoningTokens: 1024 });
      updateAi(base.id, aiId, { completedStages: completedBase + scopes.length + 1,
        storyCoverageReviews: [...(stored(base.id).ai.storyCoverageReviews || []),
          { attempt: attempt + 1, ...clone(sourceCoverage), rawOutput: rawCoverageOutput, reviewedAt: stamp() }] });
      const localReviews = plan.shots.map(shot => clone(checkpoints.get(shot.id)));
      semanticReview = { version: 2, scope: 'whole-plan-preproduction', status: sourceCoverage.passed && reviews.every(review => review.passed) ? 'passed' : 'needs_changes',
        reviewer, inputFingerprint: directorPlanSemanticReviewFingerprint(project, plan, { reviewer }), globalReview: clone(reviews[0]),
        sourceCoverage: clone(sourceCoverage), allocation: clone(allocation), checkpoints: localReviews, reviews: [...reviews, ...localReviews], reviewedAt: stamp() };
      updateAi(base.id, aiId, { semanticReviews: [...(stored(base.id).ai.semanticReviews || []), { attempt: attempt + 1, ...clone(semanticReview) }] });
      if (semanticReview.status === 'passed') break;
      // Keep the actual rejected typed plan for diagnosis, while the published
      // story/plan stay intact until the complete bounded production pass ends.
      updateAi(base.id, aiId, { rejectedSemanticPlan: { story: clone(story), plan: clone(plan), review: clone(semanticReview) } });
      if (attempt === 2) throw fail(422,
        'The complete shot plan still needs changes after two automatic repairs: '
          + [...reviews.flatMap(review => review.issues), ...sourceCoverage.issues].map(issue => issue.reason).join(' '), 'director_semantic_plan_repair_failed');
      const findings = await resolveUpstreamFindings([...reviews.flatMap(review => review.issues), ...sourceCoverage.issues], semanticReview, scopes[0].coverage);
      if (findings.some(issue => issue.origin === 'production_plan')) return reviseProductionAndRebuild(findings, semanticReview, plan, attempt + 1);
      if (findings.some(issue => issue.origin === 'source_story')) {
        return reviseSourceAndRebuild(findings, semanticReview, plan, attempt + 1);
      }
      const positions = findings.flatMap(issue => issue.shotIds.length
        ? issue.shotIds.map(id => plan.shots.findIndex(shot => shot.id === id)) : [0]);
      const startIndex = Math.min(...positions);
      semanticRepairCount++;
      const repair = { source: 'whole-plan-semantic-review', attempt: attempt + 1, repairNumber: semanticRepairCount, startIndex,
        firstAffectedShotId: plan.shots[startIndex].id, findings: clone(findings), sourceParticipants: [],
        failedContracts: clone(plan.shots.slice(startIndex)) };
      const receipt = { id: 'director_global_repair_' + randomUUID(), attempt: attempt + 1, status: 'running', startedAt: stamp(), ...clone(repair), rejectedReview: clone(semanticReview) };
      const earlierRepairs = stored(base.id).ai.semanticRepairs || [], progressBase = stored(base.id).ai.completedStages;
      updateAi(base.id, aiId, { phase: 'repairing-plan', semanticRepairs: [...earlierRepairs, clone(receipt)],
        totalStages: progressBase + (allocation.shots.length - startIndex) * 5 + 1 });
      try {
        await stageSuffix(startIndex, repair, progressBase);
        plan = compilePlan();
        receipt.status = plan.review.status; receipt.resultReview = clone(plan.review); receipt.finishedAt = stamp();
        updateAi(base.id, aiId, { semanticRepairs: (stored(base.id).ai.semanticRepairs || []).map(item => item.id === receipt.id ? clone(receipt) : item) });
        if (plan.review.status !== 'passed') throw fail(422,
          'The repaired production plan has unresolved source or physical contract findings: '
            + plan.review.issues.filter(issue => issue.severity === 'error').map(issue => issue.message).join(' '), 'director_narrative_plan_repair_failed');
      } catch (error) {
        if (receipt.status === 'running') receipt.status = error.name === 'AbortError' ? 'canceled' : 'failed';
        receipt.error = errorMessage(error); receipt.finishedAt = stamp();
        updateAi(base.id, aiId, { semanticRepairs: (stored(base.id).ai.semanticRepairs || []).map(item => item.id === receipt.id ? clone(receipt) : item) });
        if (error.code === 'director_semantic_checkpoint_production_revision') return reviseProductionAndRebuild(error.semanticFindings,
          error.rejectedReview, error.rejectedPlan, semanticRepairCount + 1);
        if (error.code === 'director_semantic_checkpoint_story_revision') return reviseSourceAndRebuild(error.semanticFindings,
          error.rejectedReview, error.rejectedPlan, semanticRepairCount + 1);
        throw error;
      }
    }
    // Text review precedes production; it does not claim generated-pixel quality.
    // Actual materials and each generated take are inspected during production.
    return { story, plan, semanticReview };
  }
  async function executePlan(base, aiId, model, signal, selectedComments, planning) {
    const id = base.id;
    try {
      updateAi(id, aiId, { status: 'running', phase: 'story', role: 'story-planner', sceneIndex: null }); checkAi(id, aiId, signal);
      let plan, storyDraft, semanticReview, applied = new Set();
      if (base.ai.operation === 'story') storyDraft = await buildStory(base, aiId, model, signal, planning);
      else if (base.ai.operation === 'review') plan = await reviewPlan(base, base.plan, aiId, model, signal, planning.limits);
      else if (!selectedComments && simpleExecution) {
        updateAi(id, aiId, { phase: 'creating-outline', role: 'scene-planner', completedStages: 0, totalStages: 1 });
        const scenes = await generateAi(id, aiId, model, simpleScenesSchema(base, planning.allocation),
          () => simpleScenesMessages(base, planning.allocation),
          output => normalizeSimpleScenes(output, base, planning.allocation), signal,
          { maxCalls: 1, maxTokens: simpleScenesOutputBudget(planning.allocation) });
        const parts = [];
        updateAi(id, aiId, { phase: 'writing-scenes', role: 'scene-writer', completedStages: 1,
          totalStages: scenes.length + 1, sceneCount: scenes.length, sceneOutline: clone(scenes) });
        for (const [index, scene] of scenes.entries()) {
          checkAi(id, aiId, signal);
          const allocation = { ...planning.allocation, shots: scene.shotIds.map(shotId => planning.allocation.shots.find(shot => shot.id === shotId)) };
          const context = { scene, scenes, previousShot: parts.at(-1)?.plan.shots.at(-1) || null };
          updateAi(id, aiId, { sceneIndex: index + 1, phase: 'writing-scenes', role: 'scene-writer' });
          parts.push(await generateAi(id, aiId, model, simplePlanSchema(base, allocation, context),
            () => simplePlanMessages(base, allocation, context),
            output => normalizeSimplePlan(output, base, allocation, context), signal,
            { maxCalls: 1, maxTokens: simplePlanOutputBudget(allocation) }));
          updateAi(id, aiId, { completedStages: index + 2 });
        }
        checkAi(id, aiId, signal);
        const authored = combineSimplePlans(parts, base, planning.allocation, scenes);
        plan = normalizeDirectorPlan(authored.plan, base.references, base.materials, base, { serverIssuedSimple: true });
      }
      else if (!selectedComments) ({ plan, story: storyDraft, semanticReview } = await buildStoryPlan(base, aiId, model, signal, planning));
      else {
        const { limits } = planning;
        const globals = selectedComments.filter(comment => !comment.shotId), wanted = new Set(selectedComments.filter(comment => comment.shotId).map(comment => comment.shotId));
        const targetShots = globals.length ? base.plan.shots : base.plan.shots.filter(shot => wanted.has(shot.id));
        if (!targetShots.length) throw fail(409, 'The pending comments do not refer to current shots.');
        const groups = [];
        const shotCalls = shotCallPolicy(model);
        for (const shot of targetShots) {
          const previous = groups.at(-1);
          if (!previous || previous.length >= shotCalls.size || previous[0].beatId !== shot.beatId) groups.push([shot]);
          else previous.push(shot);
        }
        const scaffold = groups.map((shots, index) => ({ id: `scene_${index + 1}`, scene: shots[0].scene, seconds: shots.reduce((sum, shot) => sum + shot.duration, 0), shots: shots.map(({ id, duration }) => ({ id, duration })) }));
        updateAi(id, aiId, { totalStages: groups.length + (globals.length ? 1 : 0), phase: globals.length ? 'story' : 'revising', role: globals.length ? 'story-planner' : 'shot-reviser', completedStages: 0 });
        let revisedStory, revisedCanonicalStory;
        if (globals.length) {
          const previous = { title: base.plan.title, synopsis: base.plan.synopsis, bible: base.plan.bible, script: base.plan.script || base.script, endingPrompt: base.plan.endingPrompt || '',
            scenes: groups.map((shots, index) => ({ id: scaffold[index].id, title: shots[0].title, description: shots.map(shot => shot.description).join('\n') })),
          };
          if (base.story) {
            revisedCanonicalStory = await generateAi(id, aiId, model, directorStoryDraftSchema(base.references, base.targetSeconds, base.story.mode, { shotCount: directorRequestedShotCount(base), revisionTopology: base.story }), correction => directorStoryDraftMessages(base, base.story.mode, correction, { previous: base.story, comments: globals, revisionTopology: base.story }), output => {
              const story = normalizeDirectorStoryDraft(output, base, { output: true, mode: base.story.mode, previous: base.story, revisionTopology: base.story });
              if (['characters', 'locations', 'beats'].some(key => !equal(story[key].map(item => item.id), base.story[key].map(item => item.id)))) throw Object.assign(fail(422, 'Keep the existing character, location and causal beat IDs while applying comments.'), { retryableOutput: true });
              return { ...story, ...(base.story.pipeline ? { pipeline: base.story.pipeline } : {}),
                ...(base.story.manualStoryEdit ? { manualStoryEdit: true } : {}),
                ...(base.story.worldPrepared !== undefined ? { worldPrepared: base.story.worldPrepared } : {}),
                ...(base.story.storyboard ? { storyboard: clone(base.story.storyboard) } : {}), status: 'confirmed', confirmedAt: stamp() };
            }, signal);
            revisedStory = { ...revisedCanonicalStory, scenes: scaffold.map((scene, index) => ({ ...scene, title: revisedCanonicalStory.beats.find(beat => beat.id === groups[index][0].beatId)?.title || previous.scenes[index].title,
              description: revisedCanonicalStory.beats.find(beat => beat.id === groups[index][0].beatId)?.description || previous.scenes[index].description })) };
          } else revisedStory = await generateAi(id, aiId, model, directorStorySchema(scaffold), correction => directorStoryMessages(base, scaffold, { previous, comments: globals, repair: correction, limits }), output => normalizeDirectorStory(output, scaffold, base.language, base.references), signal);
          updateAi(id, aiId, { completedStages: 1, phase: 'revising', role: 'shot-reviser' });
        }
        const revised = new Map(), satisfied = new Map(selectedComments.map(comment => [comment.id, true]));
        for (let index = 0; index < groups.length; index++) {
          updateAi(id, aiId, { sceneIndex: index + 1, sceneCount: groups.length });
          const shots = groups[index], comments = selectedComments.filter(comment => !comment.shotId || shots.some(shot => shot.id === comment.shotId));
          const position = base.plan.shots.findIndex(shot => shot.id === shots[0].id);
          const previous = position > 0 ? revised.get(base.plan.shots[position - 1].id) || base.plan.shots[position - 1] : null;
          const story = revisedStory || { ...base.plan, ...(base.story || {}), scenes: base.plan.shots.map(shot => ({ id: shot.id, title: shot.title, description: shot.description })) };
          const scene = { ...(revisedStory?.scenes[index] || { id: 'revision_' + index, scene: shots[0].scene, title: shots[0].title, description: 'Revise the supplied existing shots within the complete story.' }),
            beat: (revisedCanonicalStory || base.story)?.beats.find(beat => beat.id === shots[0].beatId), shots: shots.map(({ id, duration, beatId }) => ({ id, duration, beatId })) };
          const finalShotId = base.plan.shots.at(-1).id;
          const profile = { ...limits, endingPrompt: story.endingPrompt, ...((revisedCanonicalStory || base.story) ? { story: revisedCanonicalStory || base.story } : {}) };
          const output = await generateAi(id, aiId, model, directorShotsSchema(shots, comments, profile, base.references), correction => directorShotMessages(base, story, scene, previous, { currentShots: shots, comments, repair: correction, limits: profile, finalShotId }),
            output => normalizeDirectorShots(output, shots, { language: base.language, authored: [base.idea, base.script, base.plan.script, revisedStory?.script || ''].join('\n'), first: position === 0, comments, limits, references: base.references, endingPrompt: story.endingPrompt, finalShotId, story: revisedCanonicalStory || base.story, previousShot: previous }), signal, { maxTokens: shotCalls.maxTokens });
          for (const shot of output.shots) revised.set(shot.id, shot);
          for (const comment of comments) if (!output.appliedCommentIds.includes(comment.id)) satisfied.set(comment.id, false);
          updateAi(id, aiId, { completedStages: index + 1 + (globals.length ? 1 : 0), phase: 'revising' });
        }
        applied = new Set([...satisfied].filter(([, successful]) => successful).map(([id]) => id));
        if (!applied.size) throw fail(422, 'The AI could not apply these comments. The existing plan and pending comments were kept.');
        plan = { ...base.plan, ...(revisedStory ? { title: revisedStory.title, synopsis: revisedStory.synopsis, bible: revisedStory.bible, script: revisedStory.script, endingPrompt: revisedStory.endingPrompt } : {}), shots: base.plan.shots.map(shot => revised.get(shot.id) || shot) };
        if (revisedCanonicalStory) { plan.storyFingerprint = revisedCanonicalStory.fingerprint; storyDraft = revisedCanonicalStory; }
        // Revision applies the user's notes directly. Keep optional continuity
        // review separate so a reviewer cannot prevent the revision being saved.
        delete plan.review;
        delete plan.progressReview;
      }
      checkAi(id, aiId, signal);
      const latest = stored(id);
      if (base.ai.operation === 'plan' && !selectedComments && latest.comments.some(comment => comment.shotId)) throw fail(409, 'Move or remove comments on the existing shots before replacing the whole plan. The existing plan was kept.');
      // Merge into the current record. Names and comments added while AI runs
      // survive, and failed/canceled runs never replace an existing plan.
      if (storyDraft) latest.story = storyDraft;
      if (plan) latest.plan = plan;
      if (semanticReview) latest.planSemanticReview = clone(semanticReview);
      else if (plan?.simplePlan) delete latest.planSemanticReview;
      latest.comments = latest.comments.map(comment => applied.has(comment.id) && selectedComments?.some(original => original.id === comment.id && original.text === comment.text && original.shotId === comment.shotId) ? { ...comment, status: 'applied' } : comment);
      Object.assign(latest.ai, { completedStages: latest.ai.totalStages, status: 'complete', phase: 'complete', error: '', updatedAt: stamp(), finishedAt: stamp() }); persist(latest, { snapshot: false });
    } catch (error) {
      const project = stored(id);
      if (project.ai?.id !== aiId) return;
      Object.assign(project.ai, { status: closed ? 'interrupted' : signal.aborted ? 'canceled' : 'failed', phase: closed ? 'interrupted' : signal.aborted ? 'canceled' : 'failed', error: closed ? 'AWIW stopped before planning finished. The saved story and existing plan were kept.' : signal.aborted ? '' : errorMessage(error), errorCode: String(error.code || '').slice(0, 100), updatedAt: stamp(), finishedAt: stamp() }); persist(project, { snapshot: false });
    }
  }
  async function startAi(id, body = {}, operation = 'plan') {
    assertOpen(); const input = inputObject(body), initial = stored(id); revision(initial, input); editable(initial);
    const executionEnvironmentId = executionTarget(initial, input);
    if (operation === 'plan' && (!initial.story || !initial.story.script?.trim())) throw fail(409, 'Create a story before planning its shots.', 'director_story_confirmation_required');
    if (operation === 'plan' && initial.comments.some(comment => comment.shotId)) throw fail(409, 'Move or remove comments on the existing shots before replacing the whole plan. Use comment revision to keep those shots.');
    if (operation === 'revise' && !initial.plan) throw fail(409, 'Create a production plan before applying comments.');
    if (operation === 'review' && !initial.plan) throw fail(409, 'Create a production plan before reviewing its continuity.');
    const mode = input.mode || (initial.script.trim() ? 'script' : initial.idea.trim() ? 'idea' : initial.references?.length ? 'references' : 'random');
    if (!['random', 'references', 'idea', 'script'].includes(mode)) throw fail(400, 'Choose random, references, an idea or a supplied script as the story source.');
    if (operation === 'story' && (mode === 'references' && !initial.references?.length || mode === 'script' && !initial.script.trim() || mode === 'idea' && !initial.idea.trim())) throw fail(400, 'Provide the requested story source, or use the random story option.');
    let comments;
    if (operation === 'revise') {
      if (input.commentIds !== undefined && (!Array.isArray(input.commentIds) || !input.commentIds.length || input.commentIds.some(id => !directorIdentity(id)) || new Set(input.commentIds).size !== input.commentIds.length)) throw fail(400, 'Choose valid pending comment identities.');
      comments = initial.comments.filter(comment => comment.status === 'pending' && (!input.commentIds || input.commentIds.includes(comment.id)));
      if (!comments.length || input.commentIds && comments.length !== input.commentIds.length) throw fail(409, 'Choose pending comments from this Director project.');
      const ids = new Set(initial.plan.shots.map(shot => shot.id));
      if (comments.some(comment => comment.shotId && !ids.has(comment.shotId))) throw fail(409, 'Move or remove comments that refer to an earlier production plan.');
    }
    aiStarting.add(id);
    try {
      // Recipe metadata is available without a running Comfy process. Split
      // shots to its frame/FPS limits before spending any AI inference time.
      const limits = { ...(execution?.durationLimits ? await execution.durationLimits(clone(initial)) : { minSeconds: 4, maxSeconds: 15, maxShots: 96 }),
        noSpeech: directorNoSpeech(initial), directorStyle: initial.style, audioEnabled: initial.videoSettings?.generateAudio !== false };
      const planning = { limits, executionEnvironmentId, mode, analysisModelId: input.analysisModelId,
        ...(operation === 'plan' ? { allocation: directorNarrativePlanAllocation(initial, { limits }) } : {}) };
      const chosen = await chooseModel(initial, input.modelId, executionEnvironmentId);
      const binding = chosen.provider === 'comfy' ? await captureComfyExecutionBinding(bindingValidator, chosen.environmentId, input.executionBinding) : undefined;
      const model = Object.freeze(withComfyExecutionBinding(clone(chosen), binding));
      if (['story', 'plan'].includes(operation) && !simpleExecution) {
        // Textual source, action and ending checks use the selected text model
        // in separate focused calls. Image-analysis selection is for pixels;
        // it is not evidence that a smaller vision model is a better editor.
        planning.reviewModel = model;
      }
      const project = stored(id); revision(project, { revision: initial.revision }, true); assertOpen();
      // Clicking Create shot plan adopts the current saved story. A separate
      // approval button is optional; it must not be a hidden prerequisite.
      if (operation === 'plan' && (project.story.status !== 'confirmed' || project.story.fingerprint !== directorStoryFingerprint(project.story))) {
        const confirmed = normalizeSavedStory(project.story, project, project.story);
        project.story = { ...confirmed, fingerprint: directorStoryFingerprint(confirmed),
          inputFingerprint: directorStoryInputFingerprint(project), status: 'confirmed', confirmedAt: stamp() };
      }
      const createdAt = stamp(), aiId = 'director_ai_' + randomUUID();
      project.ai = { id: aiId, status: 'queued', operation, phase: 'queued', modelId: model.id, ...(planning.reviewModel ? { reviewModelId: planning.reviewModel.id } : {}), ...(model.provider === 'comfy' ? withComfyExecutionBinding({ executionEnvironmentId: model.environmentId }, model.executionBinding) : {}), error: '', errorCode: '', createdAt, updatedAt: createdAt, finishedAt: '', completedStages: 0, totalStages: operation === 'plan' && !simpleExecution ? planning.allocation.shots.length * 5 + 1 : 1, cancelRequested: false };
      project.modelId = model.id; if (input.analysisModelId !== undefined) project.analysisModelId = directorText(input.analysisModelId, 200, 'analysis model');
      const queued = persist(project), controller = new AbortController();
      const task = Promise.resolve().then(() => executePlan(clone(project), aiId, model, controller.signal, comments, planning)).finally(() => { if (activeAi.get(id)?.aiId === aiId) activeAi.delete(id); });
      activeAi.set(id, { aiId, controller, task, commentIds: comments?.map(comment => comment.id) || [] }); track(task).catch(() => {});
      return queued;
    } finally { aiStarting.delete(id); }
  }
  function confirmStory(id, body = {}) {
    assertOpen(); const input = inputObject(body), project = stored(id); revision(project, input, true); editable(project);
    if (!project.story || input.storyId !== project.story.id) throw fail(409, 'Confirm the current story draft before continuing.', 'director_story_changed');
    const confirmed = normalizeSavedStory(project.story, project, project.story);
    project.story = { ...confirmed, fingerprint: directorStoryFingerprint(confirmed), inputFingerprint: directorStoryInputFingerprint(project), status: 'confirmed', confirmedAt: stamp() };
    return persist(project);
  }
  function mergeProduction(project, result) {
    if (!object(result)) return;
    if (result.materials) project.materials = clone(result.materials);
    if (result.references) project.references = normalizeDirectorReferences(result.references);
    if (result.story) {
      const prior = project.story;
      project.story = normalizeSavedStory(result.story, project, prior);
      // Preparing an approved entity's visual reference changes its resource
      // links, not the authored story. Keep that deliberate approval intact.
      project.story.status = prior.status;
      if (prior.confirmedAt) project.story.confirmedAt = prior.confirmedAt;
    }
    if (result.plan) {
      const next = normalizeDirectorPlan(result.plan, project.references, project.materials, project);
      if (project.story && next.storyId) { next.storyId = project.story.id; next.storyFingerprint = project.story.fingerprint; }
      if (!project.plan || directorPlanFingerprint(next) !== directorPlanFingerprint(project.plan)) delete next.review;
      project.plan = next;
    }
    if (result.music) project.music = clone(result.music);
  }
  async function productionCatalog(id, executionEnvironmentId) {
    assertOpen(); const project = stored(id);
    if (typeof production?.catalog !== 'function') throw fail(503, 'Director material production is unavailable.');
    const target = executionTarget(project, { executionEnvironmentId });
    return production.catalog(clone(project), target);
  }
  async function startProduction(id, body = {}) {
    assertOpen(); const input = inputObject(body), initial = stored(id); revision(initial, input, true); editable(initial);
    if (typeof production?.start !== 'function') throw fail(503, 'Director material production is unavailable.');
    if (!initial.story || initial.story.status !== 'confirmed') throw fail(409, 'Confirm the story before preparing references or a soundtrack.');
    if (!['images', 'music'].includes(input.action)) throw fail(400, 'Choose image references or music production.');
    const target = executionTarget(initial, input), token = randomUUID(), controller = new AbortController(), priorSnapshot = clone(initial);
    const project = stored(id);
    if (project.production) project.productionHistory = [...(project.productionHistory || []), clone(project.production)];
    project.production = { id: 'production_' + token, status: 'queued', phase: 'queued', action: input.action, environmentId: target, storyId: project.story.id, tasks: [], createdAt: stamp(), updatedAt: stamp() };
    const queued = persist(project), active = { token, controller };
    activeProduction.set(id, active);
    let published = false;
    const task = Promise.resolve().then(async () => {
      try {
        const result = await production.start(priorSnapshot, { ...input, executionEnvironmentId: target }, { signal: controller.signal,
          onUpdate: async patch => {
            if (activeProduction.get(id)?.token !== token) throw Object.assign(new Error('Director production was replaced.'), { name: 'AbortError' });
            published = true; const latest = stored(id); if (patch.state) latest.production = clone(patch.state); mergeProduction(latest, patch.result); persist(latest, { snapshot: false });
          } });
        if (activeProduction.get(id)?.token !== token) return;
        const latest = stored(id); mergeProduction(latest, result); latest.production = clone(result.production || latest.production); persist(latest, { snapshot: false });
      } catch (error) {
        if (activeProduction.get(id)?.token !== token) return;
        const latest = stored(id);
        const unresolved = [...(priorSnapshot.productionHistory || []), ...(priorSnapshot.production ? [priorSnapshot.production] : [])].reverse().find(receipt => receipt.storyId === priorSnapshot.story.id && receipt.action === input.action && receipt.tasks?.some(task => task.status === 'unknown' || task.status === 'submitting' && !task.promptId));
        if (!published && unresolved && error.code === 'director_material_submission_unknown') {
          latest.production = { ...clone(unresolved), admissionError: errorMessage(error), admissionErrorCode: String(error.code || '') };
          persist(latest, { snapshot: false }); return;
        }
        latest.production = { ...latest.production, status: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed', phase: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed', error: errorMessage(error), errorCode: String(error.code || ''), finishedAt: stamp(), updatedAt: stamp() };
        persist(latest, { snapshot: false });
      } finally { if (activeProduction.get(id)?.token === token) activeProduction.delete(id); }
    });
    active.task = task; track(task).catch(() => {});
    return queued;
  }
  async function startSimpleFilm(id, input, executionEnvironmentId) {
    const initial = stored(id), driver = executionFor(initial);
    if (!driver || !simplePlanCurrent(initial.plan, initial)) throw fail(409,
      'The authored scenes changed. Create a current shot plan before generating.', 'director_simple_plan_changed');
    await driver.preflight(clone(initial), { executionEnvironmentId, ...(input.shotIds ? { shotIds: input.shotIds } : {}) });
    revision(stored(id), { revision: initial.revision }, true);
    const token = randomUUID(), controller = new AbortController(), project = stored(id);
    if (project.production) project.productionHistory = [...(project.productionHistory || []), clone(project.production)];
    project.production = { id: 'production_' + token, status: 'queued', phase: 'preparing-shot', action: 'images', nextAction: 'generate',
      sequential: true, environmentId: executionEnvironmentId, storyId: project.story.id, tasks: [],
      shotIndex: 0, shotCount: project.plan.shots.length, completedShots: 0, createdAt: stamp(), updatedAt: stamp() };
    const queued = persist(project), active = { token, controller };
    activeProduction.set(id, active);
    const check = () => { if (closed || controller.signal.aborted || activeProduction.get(id)?.token !== token)
      throw Object.assign(new Error('Film production canceled.'), { name: 'AbortError' }); };
    const onUpdate = async value => {
      check(); const latest = stored(id);
      if (!object(value) || value.ownerId !== id || value.environmentId !== latest.environmentId)
        throw fail(403, 'This video execution does not belong to the Director project.');
      latest.execution = clone(value);
      const completed = value.shots?.filter(shot => shot.status === 'complete').length || 0;
      const currentId = value.run?.currentSceneId || value.progress?.sceneId;
      const index = latest.plan.shots.findIndex(shot => shot.id === currentId);
      latest.production = { ...latest.production, status: 'running', phase: value.progress?.phase || value.run?.phase || 'generating-shot',
        completedShots: completed, shotIndex: index >= 0 ? index + 1 : completed, ...(currentId ? { shotId: currentId } : {}), updatedAt: stamp() };
      persist(latest, { snapshot: false });
    };
    const task = Promise.resolve().then(async () => {
      try {
        const options = { executionEnvironmentId, signal: controller.signal, onUpdate, ...(input.shotIds ? { shotIds: input.shotIds } : {}) };
        const ensured = await driver.ensure(clone(stored(id)), options); await onUpdate(ensured); check();
        const result = await driver.generate(clone(stored(id)), options); await onUpdate(result); check();
        const latest = stored(id);
        const requested = input.shotIds || latest.plan.shots.map(shot => shot.id);
        if (requested.some(shotId => !result.shots?.some(shot => shot.id === shotId && shot.status === 'complete')))
          throw fail(422, result.run?.error?.message || result.run?.error || 'The shot sequence did not finish.', 'director_simple_generation_failed');
        latest.production = { ...latest.production, status: 'complete', phase: 'complete', completedShots: result.shots.filter(shot => shot.status === 'complete').length, finishedAt: stamp(), updatedAt: stamp() };
        persist(latest, { snapshot: false });
      } catch (error) {
        if (activeProduction.get(id)?.token !== token) return;
        if (controller.signal.aborted || closed) try {
          const latest = stored(id), stopped = await driver.stop(clone(latest));
          if (stopped?.ownerId === id) { latest.execution = clone(stopped); persist(latest, { snapshot: false }); }
        } catch { /* Retain the actual owned job for later observation. */ }
        const latest = stored(id);
        latest.production = { ...latest.production, status: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed',
          phase: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed', error: controller.signal.aborted ? '' : errorMessage(error),
          errorCode: String(error.code || ''), finishedAt: stamp(), updatedAt: stamp() };
        persist(latest, { snapshot: false });
      } finally { if (activeProduction.get(id)?.token === token) activeProduction.delete(id); }
    });
    active.task = task; track(task).catch(() => {});
    return queued;
  }
  async function startSequentialFilm(id, input, executionEnvironmentId) {
    const initial = stored(id), token = randomUUID(), controller = new AbortController();
    if (typeof production?.start !== 'function' || typeof execution.previousEndpoint !== 'function') throw fail(503, 'Sequential film production is unavailable.');
    const wanted = input.shotIds ? new Set(input.shotIds) : null;
    const lastIndex = wanted ? Math.max(...initial.plan.shots.map((shot, index) => wanted.has(shot.id) ? index : -1)) : initial.plan.shots.length - 1;
    const preflightShotIds = wanted ? initial.plan.shots.slice(0, lastIndex + 1)
      .filter(shot => wanted.has(shot.id) || initial.execution?.shots?.find(item => item.id === shot.id)?.status !== 'complete').map(shot => shot.id) : undefined;
    if (typeof execution.preflight === 'function') await execution.preflight(clone(initial), { executionEnvironmentId,
      ...(preflightShotIds ? { shotIds: preflightShotIds } : {}) });
    revision(stored(id), { revision: initial.revision }, true);
    const project = stored(id);
    if (project.production) project.productionHistory = [...(project.productionHistory || []), clone(project.production)];
    project.materials = { ...clone(project.materials || {}), sequential: true, artifacts: clone(project.materials?.artifacts || []) };
    project.production = { id: 'production_' + token, status: 'queued', phase: 'preparing-shot', action: 'images', nextAction: 'generate',
      sequential: true, environmentId: executionEnvironmentId, storyId: project.story.id, tasks: [],
      shotIndex: 0, shotCount: project.plan.shots.length, completedShots: 0, createdAt: stamp(), updatedAt: stamp() };
    const queued = persist(project), active = { token, controller };
    activeProduction.set(id, active);
    const check = () => { if (closed || controller.signal.aborted || activeProduction.get(id)?.token !== token) throw Object.assign(new Error('Film production canceled.'), { name: 'AbortError' }); };
    const update = patch => { check(); const latest = stored(id); latest.production = { ...latest.production, ...patch, updatedAt: stamp() }; return persist(latest); };
    const task = Promise.resolve().then(async () => {
      try {
        for (let index = 0; index <= lastIndex; index++) {
          check(); let current = await refresh(id); check();
          const shot = current.plan.shots[index], prior = current.execution?.shots?.find(item => item.id === shot.id);
          if (prior?.status === 'complete' && !wanted?.has(shot.id)) continue;
          update({ status: 'running', phase: 'preparing-shot', shotIndex: index + 1, shotId: shot.id, shotTitle: shot.title, tasks: [], error: '' });
          current = stored(id);
          const previousEndpoint = index ? await execution.previousEndpoint(clone(current), { shotId: shot.id, signal: controller.signal }) : undefined;
          check();
          const result = await production.start(clone(current), { action: 'images', sequential: true, shotIds: [shot.id], executionEnvironmentId }, {
            signal: controller.signal, previousEndpoint,
            onUpdate: async patch => {
              check(); const latest = stored(id); mergeProduction(latest, patch.result);
              if (patch.state) latest.production = { ...latest.production, ...clone(patch.state), id: queued.production.id,
                status: 'running', phase: patch.state.phase === 'complete' ? 'starting-video' : patch.state.phase,
                nextAction: 'generate', sequential: true, shotIndex: index + 1, shotCount: initial.plan.shots.length, shotId: shot.id, shotTitle: shot.title };
              persist(latest, { snapshot: false });
            },
          });
          check(); const prepared = stored(id); mergeProduction(prepared, result); persist(prepared, { snapshot: false });
          update({ phase: 'starting-video' });
          await performExecution(id, { shotIds: [shot.id], throughShotId: shot.id }, 'generate', executionEnvironmentId, controller.signal);
          update({ phase: 'generating-shot' });
          // Native generation owns bounded take repair and actual visual QA.
          // Only the current, passed displayed take permits the next iteration.
          for (;;) {
            check(); current = await refresh(id); check();
            const selected = current.execution?.shots?.find(item => item.id === shot.id);
            if (!executionActive(current.execution) && ['failed', 'canceled', 'interrupted'].includes(current.execution?.run?.status)) {
              throw fail(422, current.execution.run.error || selected?.error || 'The requested shot run did not complete. Its earlier selected take was kept.', 'director_take_production_failed');
            }
            if (!executionActive(current.execution) && selected?.status === 'complete') break;
            if (!executionActive(current.execution) && !['queued', 'running', 'awaiting-output'].includes(selected?.status)) {
              const rejected = selected?.takes?.at(-1);
              throw fail(422, selected?.error || rejected?.error || current.execution?.run?.error || 'This shot did not pass its generated-video inspection. Completed takes were kept.', 'director_take_production_failed');
            }
            await delay(Math.max(20, pollMs), undefined, { signal: controller.signal });
          }
          update({ completedShots: index + 1, phase: 'preparing-shot' });
        }
        update({ status: 'complete', phase: 'complete', finishedAt: stamp() });
      } catch (error) {
        if (activeProduction.get(id)?.token !== token) return;
        if (controller.signal.aborted || closed) {
          const current = stored(id);
          if (executionActive(current.execution)) try {
            const stopped = await execution.stop(clone(current));
            if (stopped?.ownerId === id && stopped.environmentId === current.environmentId) { const latest = stored(id); latest.execution = clone(stopped); persist(latest, { snapshot: false }); }
          } catch { /* Preserve the owned receipt for restart observation. */ }
        }
        const latest = stored(id);
        latest.production = { ...latest.production, status: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed',
          phase: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed', error: controller.signal.aborted ? '' : errorMessage(error),
          errorCode: String(error.code || ''), finishedAt: stamp(), updatedAt: stamp() };
        persist(latest, { snapshot: false });
      } finally { if (activeProduction.get(id)?.token === token) activeProduction.delete(id); }
    });
    active.task = task; track(task).catch(() => {});
    return queued;
  }
  function cancelProduction(id, body = {}) {
    assertOpen(); const project = stored(id); revision(project, inputObject(body), true);
    activeProduction.get(id)?.controller.abort();
    if (AI_ACTIVE.has(project.production?.status)) { project.production = { ...project.production, cancelRequested: true }; return persist(project); }
    return clone(project);
  }
  function cancelAi(id) {
    assertOpen(); const project = stored(id);
    if (!AI_ACTIVE.has(project.ai?.status)) return clone(project);
    const active = activeAi.get(id);
    project.ai.cancelRequested = true; project.ai.status = 'canceled'; project.ai.phase = 'canceled'; project.ai.updatedAt = stamp(); project.ai.finishedAt = stamp();
    const result = persist(project); active?.controller.abort(); return result;
  }
  async function executionAction(id, body = {}, action) {
    assertOpen(); const input = inputObject(body), initial = stored(id); revision(initial, input, ['selectTake', 'saveFilm', 'deleteFilm', 'restoreFilm'].includes(action));
    assertDirectorLocalAuthoring(initial);
    const driver = executionFor(initial);
    const executionEnvironmentId = action === 'stop' ? undefined : executionTarget(initial, input);
    if (!driver || typeof driver[action] !== 'function') throw fail(503, 'Director video execution is unavailable.');
    if (operations.has(id)) throw fail(409, 'Wait for the current Director video operation.');
    if (action === 'stop' && activeProduction.has(id) && initial.production?.nextAction === 'generate') {
      cancelProduction(id, { revision: initial.revision });
      if (!executionActive(initial.execution)) return stored(id);
    }
    if (action !== 'stop') editable(initial);
    if (action === 'generate' && (!initial.plan || initial.plan.shots.some(shot => !shot.prompt.trim()))) throw fail(400, 'Finish the shot prompts before generating the production plan.');
    if (action === 'generate' && initial.plan?.storyId) {
      if (initial.story?.status !== 'confirmed' || initial.plan.storyId !== initial.story.id || initial.plan.storyFingerprint !== directorStoryFingerprint(initial.story)) throw fail(409, 'The story changed after this shot plan. Confirm it and create a current plan before generating.', 'director_story_plan_changed');
      // Automatically assembled plans carry their own server-owned complete
      // text review. Authored/manual plans keep their existing execution path.
      if (!initial.plan.simplePlan && initial.planSemanticReview && !semanticPlanReviewCurrent(initial)) throw fail(409,
        'The story or shot directions changed after their complete plan review. Create a current reviewed shot plan before generating.', 'director_semantic_plan_review_required');
    }
    if (action !== 'stop' && !initial.environmentId) throw fail(400, 'Choose a ComfyUI environment before running video work.');
    if (action === 'generate' && input.shotIds !== undefined && (!Array.isArray(input.shotIds) || !input.shotIds.length || new Set(input.shotIds).size !== input.shotIds.length || input.shotIds.some(shotId => !initial.plan.shots.some(shot => shot.id === shotId)))) throw fail(400, 'Choose shots from this production plan.');
    if (action === 'export' && input.format !== undefined && !['mp4', 'webm', 'avi', 'webp'].includes(input.format)) throw fail(400, 'Choose a supported export format.');
    if (['export', 'saveFilm'].includes(action) && input.saveFolder !== undefined) directorText(input.saveFolder, 2048, 'film save folder');
    if (['saveFilm', 'deleteFilm', 'restoreFilm'].includes(action) && !directorIdentity(input.exportId)) throw fail(400, 'Choose an exported film from this Director work.');
    if (action === 'selectTake' && (!directorIdentity(input.shotId) || !directorIdentity(input.promptId) || !initial.plan?.shots.some(shot => shot.id === input.shotId))) throw fail(400, 'Choose a completed take from a shot in this project.');
    if (action === 'generate' && initial.plan?.simplePlan) return startSimpleFilm(id, input, executionEnvironmentId);
    if (action === 'generate' && initial.plan?.storyId) return startSequentialFilm(id, input, executionEnvironmentId);
    const task = track(performExecution(id, input, action, executionEnvironmentId));
    operations.set(id, task);
    try { return await task; }
    finally {
      if (operations.get(id) === task) operations.delete(id);
      if (!closed) { const project = stored(id); if (executionActive(project.execution)) schedulePoll(id); }
    }
  }
  async function performExecution(id, input, action, executionEnvironmentId, signal) {
      const checkCanceled = () => { if (signal?.aborted || closed) throw Object.assign(new Error('Film preparation canceled.'), { name: 'AbortError' }); };
      checkCanceled();
      if (action === 'generate' && getEnvironment) await getEnvironment(executionEnvironmentId);
      checkCanceled();
      let project = stored(id);
      const driver = executionFor(project);
      if (action === 'generate') {
        const ensured = await driver.ensure(clone(project), { executionEnvironmentId, ...(input.throughShotId ? { throughShotId: input.throughShotId } : {}), ...(signal ? { signal } : {}) });
        if (!object(ensured) || ensured.ownerId !== id || ensured.environmentId !== project.environmentId) throw fail(403, 'This video execution does not belong to the Director project.');
        project = stored(id); project.execution = clone(ensured); persist(project, { snapshot: false });
        // This receipt is durable before ANY GPU submission, including a
        // failed submit or a browser disappearing after the action begins.
        project = stored(id);
      }
      checkCanceled();
      const options = action === 'generate' ? { executionEnvironmentId, ...(input.shotIds ? { shotIds: input.shotIds } : {}), ...(signal ? { signal } : {}) }
        : action === 'export' ? { format: input.format || 'mp4', executionEnvironmentId, ...Object.fromEntries(['width', 'height', 'fps', 'upscale', 'saveFolder'].filter(key => input[key] !== undefined).map(key => [key, input[key]])) }
        : ['saveFilm', 'deleteFilm', 'restoreFilm'].includes(action) ? { exportId: input.exportId, ...(input.saveFolder !== undefined ? { saveFolder: input.saveFolder } : {}) }
        : action === 'selectTake' ? { shotId: input.shotId, promptId: input.promptId } : undefined;
      const result = await driver[action](clone(project), options);
      if (!object(result) || result.ownerId !== id || result.environmentId !== project.environmentId) throw fail(403, 'This video execution does not belong to the Director project.');
      const latest = stored(id); latest.execution = clone(result); return persist(latest);
  }
  // Restart recovery affects only Director AI records. Video execution owns its
  // own job recovery and is re-observed without adopting unrelated projects.
  const mcpAuthoring = createDirectorMcpAuthoring({ db, newProject, persist, stored,
    listStored: options => listSelected(SUMMARY_FIELDS, options), readSourceImage, assertOpen,
    validateReferenceChecks: input => mcpFilm.validateReferenceChecks(input),
    readGuidanceRecipe: project => externalExecution?.readGuidanceRecipe?.(project),
    resolveProductionPresentation: (...args) => mcpFilm.resolveProductionPresentation(...args),
    executionAvailable: () => mcpExecution.available, executionState: (id, options) => mcpExecution.summary(id, options), filmAvailable: () => mcpFilm.available,
    filmState: (id, options) => mcpFilm.state(id, options), changesSince: (id, revision, options) => mcpChanges.since(id, revision, options),
    requestOperation: id => mcpFilm.requestOperation(id) || mcpExecution.requestOperation(id) });
  const mcpExecution = createDirectorMcpExecution({ db, persist, stored, assertOpen, driver: externalExecution, getEnvironment, onActivity, pollMs });
  const mcpFilm = createDirectorMcpFilm({ db, persist, stored, assertOpen, execution: mcpExecution, media: externalFilm?.media, evidence: externalFilm?.evidence, voice: externalFilm?.voice, readSourceImage, onActivity, pollMs,
    readGuidanceRecipe: project => externalExecution?.readGuidanceRecipe?.(project) });
  const mcpGuidance = createDirectorMcpGuidance({ getProject: id => stored(id),
    ...(typeof externalExecution?.readGuidanceRecipe === 'function' ? { readRecipe: project => externalExecution.readGuidanceRecipe(project) } : {}) });
  for (const summary of listSelected(SUMMARY_FIELDS, { includeDeleted: true })) {
    let recovered = summary;
    if (summary.deletedAt) {
      db.prepare('UPDATE director_projects SET startup_pending=? WHERE id=?').run(Number(startupRecoveryPending(summary)), summary.id);
      continue;
    }
    if (AI_ACTIVE.has(summary.ai?.status) || AI_ACTIVE.has(summary.production?.status)) {
      const project = stored(summary.id);
      if (AI_ACTIVE.has(project.ai?.status)) { Object.assign(project.ai, { status: 'interrupted', phase: 'interrupted', finishedAt: stamp(), updatedAt: stamp(), error: 'AWIW stopped before planning finished. The saved story and existing plan were kept.' }); persist(project, { snapshot: false }); }
      if (AI_ACTIVE.has(project.production?.status)) { project.production = { ...project.production, status: 'interrupted', phase: 'interrupted', finishedAt: stamp(), updatedAt: stamp(), error: 'AWIW stopped during material production. Completed artifacts and unacknowledged submissions were kept.' }; persist(project, { snapshot: false }); }
      recovered = project;
    }
    // Backfill old rows only through the existing archive-aware projection.
    // This metadata update changes neither the work nor its revision/history.
    db.prepare('UPDATE director_projects SET startup_pending=? WHERE id=?').run(Number(startupRecoveryPending(recovered)), summary.id);
    if (executionActive(summary.execution)) schedulePoll(summary.id);
  }
  return {
    mcpAuthoring, mcpExecution, mcpFilm, mcpGuidance, workDeletion,
    status, create, save, read, readState, list, delete: (id, body) => setDeleted(id, body, true), restore: (id, body) => setDeleted(id, body, false),
    story: (id, body) => startAi(id, body, 'story'), confirmStory, review: (id, body) => startAi(id, body, 'review'),
    productionCatalog, production: startProduction, cancelProduction,
    plan: (id, body) => startAi(id, body, 'plan'), revise: (id, body) => startAi(id, body, 'revise'), cancelAi,
    generate: (id, body) => executionAction(id, body, 'generate'), stop: (id, body) => executionAction(id, body, 'stop'), export: (id, body) => executionAction(id, body, 'export'), selectTake: (id, body) => executionAction(id, body, 'selectTake'),
    // Activity uses current planning metadata, never past production receipts.
    // Opening, saving and production still hydrate and validate the full archive.
    activityJobs() { assertOpen(); return listSelected(ACTIVITY_FIELDS).map(activity).filter(Boolean); },
    async handle({ method, path: route, query, body = {}, actor, operationExecution, signal }) { return mcpChanges.run(actor, async () => {
      if (route !== PREFIX && !route.startsWith(PREFIX + '/')) return null;
      assertOpen();
      const permanentDeleteResult = await workDeletion.handle({ method, path: route, body });
      if (permanentDeleteResult) return permanentDeleteResult;
      if (method !== 'GET' && method !== 'HEAD') workDeletion.assertWritable();
      const guidanceResult = await mcpGuidance.handle({ method, path: route, query });
      if (guidanceResult) return guidanceResult;
      const changes = /^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/changes$/.exec(route);
      if (changes && method === 'GET') {
        const values = query?.entries ? Object.fromEntries(query.entries()) : query || {};
        if (Object.keys(values).some(key => !['afterRevision', 'offset', 'limit'].includes(key))) throw fail(400, 'Use only exact Director change history page fields.');
        const value = stored(changes[1]); if (!isExternalDirector(value)) throw fail(409, 'Use an external Director work.');
        return { data: mcpChanges.since(value.id, value.revision, { afterRevision: values.afterRevision === undefined ? 0 : Number(values.afterRevision),
          offset: values.offset === undefined ? 0 : Number(values.offset), limit: values.limit === undefined ? 30 : Number(values.limit) }) };
      }
      const filmResult = await mcpFilm.handle({ method, path: route, query, body, actor, operationExecution, signal });
      if (filmResult) return filmResult;
      const externalExecutionResult = await mcpExecution.handle({ method, path: route, query, body, actor, signal });
      if (externalExecutionResult) return externalExecutionResult;
      const external = await mcpAuthoring.handle({ method, path: route, query, body, actor });
      if (external) return external;
      if (route === PREFIX + '/status' && method === 'GET') return { data: await status(query?.get?.('environmentId') ?? query?.environmentId) };
      if (route === PREFIX + '/projects' && method === 'GET') {
        const values = query?.entries ? Object.fromEntries(query.entries()) : query || {};
        if (Object.keys(values).some(key => key !== 'includeDeleted') || values.includeDeleted !== undefined && !['true', 'false'].includes(values.includeDeleted)) throw fail(400, 'Choose whether to include deleted saved works.');
        const projects=listSelected(SUMMARY_FIELDS,{includeDeleted:values.includeDeleted==='true'}),previews=directorStartPreviews(db,projects);
        return {data:{items:projects.map(project=>({...directorClientProjectSummary(project),...(previews.has(project.id)?{preview:previews.get(project.id),...(previews.get(project.id).assetId?{thumbnailAssetId:previews.get(project.id).assetId}:{})}:{previewStatus:'no-result'})}))}};
      }
      if (route === PREFIX + '/projects' && method === 'POST') throw fail(409,
        'Start a new Film from your connected AI chat using awiw_app_director_film_create. Connect your AI client in Settings > AI connections. Existing works remain available in Film.',
        'director_new_film_requires_mcp');
      const stateRead = /^\/api\/director\/projects\/([A-Za-z0-9_-]{1,200})\/state$/.exec(route);
      if (stateRead && method === 'GET') return { data: readState(stateRead[1]) };
      const materials = /^\/api\/director\/projects\/([A-Za-z0-9_-]{1,200})\/production(?:\/(catalog|cancel))?$/.exec(route);
      if (materials?.[2] === 'catalog' && method === 'GET') return { data: await productionCatalog(materials[1], query?.get?.('executionEnvironmentId') ?? query?.executionEnvironmentId) };
      if (materials && method === 'POST') return materials[2] === 'cancel' ? { data: cancelProduction(materials[1], body) } : !materials[2] ? { status: 202, data: await startProduction(materials[1], body) } : (() => { throw fail(404, 'Director endpoint not found.'); })();
      const film = /^\/api\/director\/projects\/([A-Za-z0-9_-]{1,200})\/films\/([A-Za-z0-9_-]{1,200})\/(save|delete|restore)$/.exec(route);
      if (film && method === 'POST') return { data: await executionAction(film[1], { ...body, exportId: film[2] }, { save: 'saveFilm', delete: 'deleteFilm', restore: 'restoreFilm' }[film[3]]) };
      const match = /^\/api\/director\/projects\/([A-Za-z0-9_-]{1,200})(?:\/(save|delete|restore|story|confirm-story|plan|review|revise|cancel-ai|generate|stop|export|select-take))?$/.exec(route);
      if (match && !match[2] && method === 'GET') return { data: directorClientProject(await read(match[1])) };
      if (match?.[2] && method === 'POST') {
        const [id, action] = [match[1], match[2]];
        if (action === 'save') return { data: await save(id, body) };
        if (action === 'delete' || action === 'restore') return { data: await setDeleted(id, body, action === 'delete') };
        if (action === 'cancel-ai') return { data: cancelAi(id) };
        if (action === 'confirm-story') return { data: confirmStory(id, body) };
        if (action === 'select-take') return { data: await executionAction(id, body, 'selectTake') };
        if (['story', 'plan', 'review', 'revise'].includes(action)) return { status: 202, data: await startAi(id, body, action) };
        return { status: ['generate', 'export'].includes(action) ? 202 : 200, data: await executionAction(id, body, action) };
      }
      throw fail(404, 'Director endpoint not found.');
    });
    },
    close() {
      if (closing) return closing;
      closed = true;
      for (const timer of timers.values()) clearTimeout(timer); timers.clear();
      for (const active of activeAi.values()) active.controller.abort();
      for (const active of activeProduction.values()) active.controller.abort();
      closing = (async () => { await workDeletion.close(); await mcpFilm.close(); await mcpExecution.close(); await Promise.allSettled([...pending]); await mcpAuthoring.drain(); db.close(); })();
      return closing; // Shared runtimes and video execution have separate owners.
    },
  };
}
