import { directorPlanSemanticReviewCurrent } from './director-plan-semantic-review.mjs';
import { directorFilmPublicResultDescription } from './director-mcp-film-description.mjs';

const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = value => structuredClone(value);
const dates = ['createdAt', 'submittedAt', 'startedAt', 'finishedAt', 'updatedAt'];

function select(value, keys, projections = {}) {
  if (!object(value)) return clone(value);
  const result = {};
  for (const key of keys) if (own(value, key)) result[key] = clone(value[key]);
  for (const [key, project] of Object.entries(projections)) if (own(value, key)) result[key] = project(value[key]);
  return result;
}

const rows = project => value => Array.isArray(value) ? value.map(project) : clone(value);
const error = value => select(value, ['message', 'code', 'status', 'statusCode', 'name']);
const issue = value => select(value, ['check', 'category', 'status', 'severity', 'code', 'message', 'reason', 'evidence', 'expected', 'observed', 'shotId', 'shotIds', 'suggestion']);
const filmReviewSummary = value => select(value, ['automaticCount', 'userCount', 'problemCount', 'disclosureDigest', 'scope', 'playbackVerified'], {
  resultDescription: directorFilmPublicResultDescription,
  automatic: rows(row => select(row, ['id', 'label', 'result'])),
  user: rows(row => select(row, ['id', 'label', 'result', 'observed', 'message'])),
  problems: rows(row => select(row, ['id', 'label', 'message', 'result'])),
});
const filmProduction = value => select(value, ['enabled', 'mode', 'phase', 'complete', 'nextShotId', 'normalChoiceWait', 'nextAction', 'artworkApproval', 'perceptionVerifiedByServer'], {
  delegation: row => select(row, ['id', 'active', 'shotIds', 'authority', 'finalArtworkApprovalIncluded']),
});
function filmWorkingPreview(value) {
  if (!object(value) || !/^[A-Za-z0-9_-]{1,200}$/.test(value.assetId || '') || !/^[a-f0-9]{64}$/.test(value.sourceRevision || '')
    || !/^[A-Za-z0-9_-]{1,200}$/.test(value.renderOperationId || '') || value.status !== 'working-preview-review-in-progress' || value.finalApproval !== false) return null;
  const expected = `/api/gallery/images/${encodeURIComponent(value.assetId)}/file`;
  return { ...select(value, ['assetId', 'sourceRevision', 'renderOperationId', 'status', 'finalApproval']),
    previewUrl: value.previewUrl === expected ? expected : '' };
}
const stage = value => select(value, ['id', 'kind', 'label', 'title', 'name', 'phase', 'description']);
const progress = value => select(value,
  ['status', 'environmentId', 'promptId', 'runId', 'sceneId', 'queuePosition', 'nodeTitle', 'nodeName', 'value', 'max', ...dates],
  { stage, node: node => select(node, ['id', 'label', 'value', 'max']), currentNode: node => select(node, ['id', 'title', 'name']), connectionError: error });
const timing = value => select(value, ['source', 'phaseDurationsMs', 'complete', 'ended']);
const model = value => select(value, ['id', 'name', 'provider']);
const file = value => select(value, ['filename', 'subfolder', 'type', 'mimeType', 'url', 'index', 'fileIndex', 'sizeBytes', 'width', 'height', 'duration']);
const visualResult = value => select(value,
  ['version', 'required', 'status', 'passed', 'visualQualityPassed', 'completeSourceVerified', 'audioVerified', 'scope', 'checks', 'requiredChecks', 'description', 'summary', 'reason', 'attempt', 'maxAttempts', 'inspectedAt', 'reviewedAt', ...dates],
  { issues: rows(issue), warnings: rows(issue), error, model, semanticModel: model });

function quality(value) {
  // These are the recorded verdicts and their scope, never a new approval.
  // Large model requests/answers, hashes and inspection receipts stay on disk.
  return select(value,
    ['version', 'required', 'status', 'passed', 'visualQualityPassed', 'completeSourceVerified', 'audioVerified', 'scope', 'checks', 'requiredChecks', 'description', 'attempt', 'maxAttempts', 'ownerId', 'shotId', 'contextFingerprint', 'inspectionRoles', 'inspectedAt', ...dates],
    { issues: rows(issue), warnings: rows(issue), error, model, semanticModel: model,
      sampleInspection: visualResult, boundaryInspection: visualResult });
}

function take(value) {
  return select(value,
    ['id', 'promptId', 'runId', 'environmentId', 'kind', 'name', 'status', 'recipeId', 'takeNumber', 'selected', 'selectable', 'stale', 'staleReason', 'url', 'settings', 'settingsAvailable', 'referenceIds', 'settingsFingerprint', 'elapsedMs', 'actualDuration', 'requestedDuration', 'visibleDuration', 'padded', 'frames', 'fps', 'queuePosition', 'activityUnverified', 'outputsFinalized', ...dates],
    { files: rows(file), admittedRecipe: recipe => select(recipe, ['id', 'name', 'version']), qualityReview: quality,
      stage, progress, timings: timing, preparationTimings: timing, error, connectionError: error });
}

function film(value) {
  return select(value,
    ['id', 'status', 'format', 'filename', 'url', 'previewUrl', 'deletedAt', 'fileAvailable', 'saveStatus', 'outputPath', 'storagePath', 'assetId', 'duration', 'width', 'height', 'fps', 'hasAudio', 'sizeBytes', 'environmentId', ...dates],
    { error, saveError: error, progress,
      clips: rows(clip => select(clip, ['id', 'sceneId', 'promptId', 'environmentId', 'filename', 'url', 'fileIndex', 'trimStart', 'trimEnd', 'duration', 'position'])) });
}

const run = value => select(value,
  ['id', 'status', 'phase', 'executionEnvironmentId', 'environmentId', 'sceneIds', 'currentSceneId', 'currentPromptId', 'completedScenes', 'completed', 'total', 'cancelRequested', ...dates],
  { error, connectionError: error });
const executionProgress = value => select(value,
  ['status', 'phase', 'environmentId', 'runId', 'sceneId', 'sceneIndex', 'sceneTitle', 'promptId', 'completed', 'total', 'runCompleted', 'runTotal', 'settings', 'settingsAvailable', ...dates],
  { stage, job: take, qualityReview: quality, export: film, connectionError: error });
const shot = value => select(value,
  ['id', 'sceneId', 'status', 'stale', 'staleReason', 'staleReasons', 'affectedBy', 'promptId', 'selectedPromptId', 'url', 'queuePosition', 'activityUnverified', 'settings', 'settingsAvailable', 'actualDuration', 'requestedDuration', 'visibleDuration', 'padded', 'frames', 'fps', ...dates],
  { takes: rows(take), files: rows(file), stage, progress, timings: timing, preparationTimings: timing,
    admittedRecipe: recipe => select(recipe, ['id', 'name', 'version']), error, connectionError: error });
const videoProject = value => select(value,
  ['id', 'environmentId', 'name', 'revision', 'saveKind', 'savedAt', 'deletedAt', ...dates],
  { run, exports: rows(film), scenes: rows(scene => select(scene,
    ['id', 'name', 'settings', 'random', 'continuation', 'selectedCandidateId', 'trimStart', 'trimEnd', 'staleContinuation'],
    { candidates: rows(take) })) });
function execution(value) {
  const result = select(value,
    ['ownerId', 'environmentId', 'executionEnvironmentId', 'videoProjectId', 'videoProjectRevision', 'status', 'planChanged', 'planComparisonAvailable', 'timelinePending', ...dates],
    { error, planError: error, pollError: error, run, progress: executionProgress, shots: rows(shot), exports: rows(film), videoProject });
  if (value?.strategy === 'source-scenes-v1') {
    result.strategy = value.strategy;
    if (own(value, 'preparationPhase')) result.preparationPhase = clone(value.preparationPhase);
    if (own(value, 'opening')) result.opening = select(value.opening,
      ['promptId', 'status', 'sourceId', 'url', ...dates], { stage, progress, error, connectionError: error });
  }
  return result;
}

const artifact = value => select(value,
  ['id', 'taskId', 'kind', 'role', 'entityId', 'shotId', 'label', 'prompt', 'description', 'sourceId', 'url', 'promptId', 'fileIndex', 'filename', 'duration', 'width', 'height', 'environmentId', 'generationEnvironmentId', 'conditioning', 'conditioningReason', ...dates],
  { inspection: visualResult, error });
const task = value => select(value,
  ['id', 'kind', 'role', 'entityId', 'shotId', 'label', 'prompt', 'status', 'sourceId', 'url', 'promptId', 'environmentId', 'generationEnvironmentId', 'queuePosition', 'activityUnverified', 'attempt', 'maxAttempts', 'attemptStartedAt', 'attemptFinishedAt', ...dates],
  { stage, progress, error, connectionError: error, artifact, candidateArtifact: artifact, inspection: visualResult });
const production = value => select(value,
  ['id', 'status', 'phase', 'action', 'nextAction', 'sequential', 'environmentId', 'executionEnvironmentId', 'storyId', 'shotId', 'shotIndex', 'shotCount', 'shotTitle', 'completedShots', 'errorCode', ...dates],
  { error, tasks: rows(task) });
const ai = value => select(value,
  ['id', 'status', 'operation', 'phase', 'modelId', 'analysisModelId', 'reviewModelId', 'executionEnvironmentId', 'environmentId', 'errorCode', 'completedStages', 'totalStages', 'cancelRequested', 'role', 'sceneIndex', 'sceneCount', 'sceneTitle', 'progressionIndex', 'progressionCount', 'reviewIndex', 'reviewCount', 'reviewAttempt', ...dates],
  { error });
const semanticReview = value => select(value,
  ['version', 'scope', 'status', 'passed', 'required', 'summary', 'inputFingerprint', 'reviewedAt', 'repairAttempts', ...dates],
  { reviewer: model, issues: rows(issue), warnings: rows(issue), error });

// Saved-work tabs and the picker use identity/lifecycle metadata plus the active
// operation statuses that prevent deleting a running project. They do not need
// authored content, media, progress or any inspection history.
export function directorClientProjectSummary(value) {
  return select(value,
    ['id', 'revision', 'name', 'saveKind', 'savedAt', 'deletedAt', 'createdAt', 'updatedAt'],
    { authoring: value => select(value, ['mode', 'genre', 'state']),
      ai: value => select(value, ['status']), production: value => select(value, ['status']),
      execution: value => select(value, ['ownerId', 'status'],
        { run: value => select(value, ['status']), exports: rows(value => select(value, ['status'])) }) });
}

// HTTP presentation only. Internal reads, selection, assembly and persistence
// retain complete source bindings and review history. Authored fields must be
// exact because the editor sends them back in its next save request.
export function directorClientProject(value) {
  const result = select(value,
    ['id', 'revision', 'name', 'idea', 'script', 'style', 'targetSeconds', 'language', 'spokenLanguage', 'modelId', 'analysisModelId', 'environmentId', 'recipeId', 'videoSettings', 'references', 'referenceAnalysis', 'story', 'plan', 'comments', 'saveKind', 'savedAt', 'deletedAt', 'materialState', ...dates],
    { authoring: value => select(value, ['mode', 'genre', 'inputMode', 'originalRequest', 'requirements', 'state', 'planStale', 'production', 'soundPlan']),
      externalFilm: film => select(film, ['available', 'editVersion', 'placementCount', 'currentRenderOperationId', 'currentDeliveryId', 'nextActionCount', 'completed', 'recordedCompleted', 'recordedCompletionScope', 'retainedCompletedDeliveryCount', 'hasCompletedDeliveryHistory', 'completionScope', 'reviewStage', 'approvalAvailable'], {
        production: filmProduction, preview: filmWorkingPreview,
        currentOutput: output => select(output, ['status', 'accessible', 'revisionMatches', 'reviewsMatch', 'valid', 'checkedAt']),
        counts: counts => select(counts, ['evidence', 'reviews', 'operations', 'deliveries', 'feedback', 'candidates']),
        approval: approval => select(approval, ['id', 'deliveryId', 'renderOperationId', 'sourceRevision', 'source', 'createdAt', 'wholeResult', 'playbackVerified', 'humanAttestationVerifiedByServer']),
        reviewSummary: filmReviewSummary,
        delivery: delivery => select(delivery, ['id', 'assetId', 'sourceRevision', 'duration', 'renderOperationId', 'versionLabel', 'previewUrl', 'reviewUrl', 'approvalAvailable'], {reviewSummary:filmReviewSummary}),
      }),
      ai, production, execution, planSemanticReview: semanticReview,
      music: audio => select(audio, ['id', 'url', 'filename', 'duration', 'environmentId', 'promptId', 'sourceId', 'status', ...dates], { error }),
      materials: materials => select(materials, ['version', 'storyId', 'sequential', 'stylePrompt', 'styleFingerprint', 'imageSettings', 'verificationRequired'], { artifacts: rows(artifact) }) });
  // Presentation reflects the same current receipt required by execution.
  // Keep the stored verdict/source untouched, including its diagnostic history.
  if (value?.planSemanticReview?.status === 'passed' && !directorPlanSemanticReviewCurrent(value)) {
    result.planSemanticReview.status = 'stale';
    if (own(result.planSemanticReview, 'passed')) result.planSemanticReview.passed = false;
  }
  return result;
}
