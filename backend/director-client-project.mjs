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
const filmReviewSummary = value => select(value, ['automaticCount', 'userCount', 'problemCount', 'unverifiedCount', 'automaticTruncated', 'userTruncated', 'unverifiedTruncated', 'disclosureDigest', 'scope', 'requestFulfillment', 'qualityGuaranteed', 'playbackVerified'], {
  productionCoverage: filmWorkflow,
  resultDescription: directorFilmPublicResultDescription,
  automatic: rows(row => select(row, ['id', 'label', 'result'])),
  user: rows(row => select(row, ['id', 'label', 'result', 'observed', 'message'])),
  unverified: rows(row => select(row, ['id', 'label', 'result', 'observed', 'message', 'judgmentId', 'responsibility', 'nextAction', 'nativeAudioVerified'], { target: filmWorkflow })),
  problems: rows(row => select(row, ['id', 'label', 'message', 'result', 'kind', 'reasonCode', 'nextAction', 'judgmentId'], { target: filmWorkflow })),
});
const filmProduction = value => select(value, ['enabled', 'mode', 'phase', 'complete', 'nextShotId', 'normalChoiceWait', 'nextAction', 'artworkApproval', 'perceptionVerifiedByServer'], {
  delegation: row => select(row, ['id', 'active', 'shotIds', 'authority', 'finalArtworkApprovalIncluded']),
  planning: filmWorkflow, materialPreparation: filmWorkflow, nextGenerationInput: filmWorkflow, pendingPresentation: filmWorkflow,
  materialInventory: filmWorkflow, connectionReview: filmWorkflow, connectionAssessment: filmWorkflow,
  meaningReviewContext: filmWorkflow,
});

// Existing owner workflow data is a bounded handoff, not an execution or a
// second stored state. Unknown fields (including paths, raw requests and keys)
// never cross the UI DTO; truncation has an explicit current-owner recovery.
const workflowKeys = new Set(`schemaVersion scope projectId projectRevision expectedRevision environmentId editVersion renderPlanFingerprint currentSnapshot completed
  fileReady productionReady reviewComplete completion status approvalRequired requestFulfillment qualityGuaranteed problemCount unverifiedCount
  currentRender currentDelivery operationId requestId originalRequestId phase currentRenderOperationId renderOperationId deliveryId assetId sourceRevision source basisFingerprint profileVersion
  saved current versionLabel available valid accessible revisionMatches reviewsMatch target kind placementId leftPlacementId rightPlacementId shotId candidateOperationId candidateId
  range start end sourceIn sourceOut duration sourceKind sourceId offset limit partIndex partIndices evidenceId reviewId judgmentId referenceId criteriaFingerprint
  automaticCount userCount next nextAction nextTools resume guidanceRead filmReview userReview toolName arguments argumentTemplate stillRequired execution instruction read readReference readReferences fullRead sources currentWork procedure select
  items total returned truncated complete completeSourceVerified assessmentAvailable requiredItemIds requiredItemCount requiredItemsTruncated missingItemIds missingItemCount missingItemsTruncated unverifiedItemIds verified prepared serverAssessed
  reviews missing exactWholeReviewId targetRead feedback feedbackId feedbackIds actionId actionIds state reason text textLength textTruncated time location relatedActionIds currentResolutionValid currentResolutionId currentWholeReview resolutionReference recordRead
  inProgress unresolvedActions unresolvedFeedback automaticActions blockers productionBlockers code reasonCode result label labelLength labelTruncated message messageLength messageTruncated observed observedLength observedTruncated
  nextGenerationInput continuity previousShotId previousOperationId previousSourceRevision previousRange previousReviewId observedState nextDirection timeOfDay brightness place objects action mood transition authority sourceVerification
  unverifiedObservations userJudgments nativeAudioVerified responsibility acceptanceScope optionalAcceptance requiredForCompletion recordedApproval approvalAvailable trust issuedIsPerception userAcceptanceIsAiPass inferredUserAcceptance historicalApprovalTransferred
  continuation aiWorkRemaining normalCreativeChoiceWait stopReason presentationState remainingWork unresolvedFeedbackCount missingReviewTargets blockerCount unverifiedObservationCount productionBlockerCount blockerClassificationComplete preparationPending planningPending
  finalAcceptanceSeparate finalAcceptanceOptional finalAcceptanceRequiredForCompletion mayAskFinalDecision normalFlow userDisclosure automaticActionsMayBeManuallyResolved unregisteredChatRequestsVerifiedByServer hostControl automaticTurnContinuationGuaranteed backgroundJudgmentGuaranteed
  production enabled mode complete nextShotId normalChoiceWait planning ready basis checks required compatibility upgradeNextAction prerequisites structural requiredAt pendingPresentation presentationId cumulativeRenderId cumulativeSourceRevision choices current action materialPreparation subjects references issues field referencePolicy referenceReason referenceIds sharedReferenceIds selectedReferenceIds
  preparation renderReady deferred fields missing materialIds materialStates materialId stateId name description stableTraits identityReferenceIds stateReferenceIds stateDescription referenceReady referenceChecks issuanceVerified sourceVerified actorChecked actorScope basisAuthority perceptionVerifiedByServer
  videoReuse candidates savedPlacements order step prerequisite savedPlacementsRequired shotCurrent placedAs sourceRead sourceStatus retainedSourceRange placementReference revisionRule
  evidence evidenceIds priorJudgment basisMatch sourceMatch targetMatch currentRecord issued allPartsIssued issuedPartIndices unissuedPartIndices allParts currentActor issuedIsConsumption parts index partCount partTotal declarationTotal declarations totalDeclarations requiredParts partIndicesTotal partIndicesTruncated
  pollAfterMs recovery waitMs requestedMs elapsedMs endedBy readWait executionStartedByRead callerWaitCancellationCancelsJob hostAutomaticallyReinvoked
  audio measurement streamObservation creativeJudgment available missing requiredRanges totalRanges rangePage method sampleRate sampleStart sampleEnd sourceClock clock interval hasAudio streamKnown executed timing coverage observer limitations failureOfFileOrCreativeQualityEstablished
  visualReuse eligible previousReviewId reusableItemIds verificationRequired visualIdentityVerified currentBasisVerifiedByBatch fullOriginalParts samplingChanged
  resultDescription metadataOnly applied originalAudio muted gainDb fadeIn fadeOut timelineStart cueId role cues originalRequest registeredRequirements changesFromPrevious
  afterExplicitUserCompletion wrapper fullRequestRead current stateRead safety requires explicit requiredEvidenceIds temporalEvidenceIds
  sourceRange outputRange currentSourceRevision snapshotCurrent legacyAudioPolicy originalJudgmentPreserved creativePassInferred feedbackResolution retryable repairReviewId
  exactRecords exactRecordTotal exactRecordsTruncated count error statusCode checkKind selectedRange materialRegistry contractVersion maxAttemptsPerShot dtoTruncated dtoRecovery
  fingerprint context version targetShotId selections choiceId continuityContext assessment findings storyProgression transitions ending sound
  promptId fileIndex productionNextAction workflowPath preparationPath currentPolicyVersion expectedPolicyVersion todoId purpose executionInput settings
  materials scenesAccepted selectionInvalidations assessmentPending stillRequiredForGeneration supported readyToGenerate originalOutcomePreserved
  audioVerified audiovisualVerified approvalGranted artworkAcceptanceRequiredForProductionCompletion acceptanceSuppliesObservation
  materialInventory materialInventoryVersion categories discoveries noRepeatedSubjectsReason semanticCompletenessVerifiedByServer actualAiOmissionDetectionVerified requiresUserAcceptance
  narrative title synopsisSummary requiredFullFields summaryIsFullBasis fullReadReference shots shotPage registry registryPage descriptionSummary stateCount statesTruncated states boundShotIds intendedStates registryId shotIds characterIds locationId beatId
  connection connectionReview connectionAssessment connectionObservations connectionObservation requiredDimensions dimension before after intendedChange left right leftSelectionId rightOperationId currentSceneOperationId prepare requiresNewRequestId windowSeconds windowsCoverOnly
  investigation investigations audioInvestigation audioInvestigations audioInvestigationComplete analysisRequestId intentDigest findingsDigest findingCodes classification support defectReviewId inputHash referencesVerified reasonTruthVerifiedByServer classificationOptions supportedLimitCodes needsInvestigation repairRequired currentRecord history matching returned reviewReference repairReference defectReadReference retainedDefects audioInvestigationPending audioDefectRepairPending
  connectionResolutions connectionFailureResolution connectionScope unresolvedFailures failureDigest judgmentId itemId resolution planChange originalObservation currentComparison allowedPlanChanges leftShotId rightShotId usedRanges failureReason resolvedFailureIds
  analysis adapterAvailable models modelId modelReady runtimeReady preparationWouldInstall startOptions pendingReadRefs recoveryReferences recoveryReference recoveryBlocked analyses retainedOriginalRequest supportedWorkRemaining blockedReason analysisIsListening canSupplyCreativePass actualListeningVerified
  requestedStart requestedEnd gaps overlaps actualDecodedSamples sourceClock sampleCount channels bytes sha256 methodVersion supportedWorkRemaining input bindingDigest
  inspection installOrDownloadPerformed plannedTextClock expectedTextRangeComplete timingVerified voices elementId language binding voiceExpected expectedText musicExpected
  findings severity comparison exactOriginalEqual normalizedWholeTextEqual timingLocalized omissionOrSubstitutionConfirmed detectedLanguage reportedInputDuration transcript
  promptInstructionComparison policyVersion matchingDirections sourceDigest matchedCharacters speechConfirmed actionablePromptRisk specificSupportRequired comparisonComplete legacyPlanningBlockPresent
  purpose frameTimes requestedTimes frameIndices times pts width height fullFrameCoverage reviewScope connectionSide childPartIndex requestedRange rangeNormalization
  appliesOnlyToExactRange nativeFrameDimensions changesSampling claimsPerception exactResultStillRequiresInspection promptPreview compiledPromptReadReference
  assessmentMode observationComplete productionCoverage applicable sceneRefs connectionRefs actorKey completionBasis unsupportedObservationBlocksProduction
  actualAiPerception currentViewingInherited approvalInherited
  meaningReviewContext story synopsis bible objective currentShot startState endState cause native roles elementIds elementCount elementsTruncated planningChecksPath truncatedFields requiredWhen semanticCompletenessVerifiedByServer
  reviewSubmission fieldPolicy targetKind allowedFields omitFields pins evidenceReads responseLoss receiptRead savedReviewRead currentRead
  missingReceiptProvesNonExecution automaticRetryAuthorized sourceAndRangeAreContextNotReviewBodyFields consumptionDeclared judgmentDeclared`.split(/\s+/));
function filmWorkflow(value) {
  let remaining = 24000, nodes = 2000, truncated = false;
  const walk = (item, depth = 0) => {
    if (depth > 14 || --nodes < 0) { truncated = true; return undefined; }
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'number') return Number.isFinite(item) ? item : undefined;
    if (typeof item === 'string') { if (remaining <= 0) { truncated = true; return undefined; }
      const size = Math.min(2400, remaining), text = item.slice(0, size); remaining -= text.length;
      if (text.length !== item.length) truncated = true; return text; }
    if (Array.isArray(item)) { if (item.length > 160) truncated = true; return item.slice(0, 160).map(row => walk(row, depth + 1)).filter(row => row !== undefined); }
    if (!object(item)) return undefined;
    const result = {};
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(item))) if (workflowKeys.has(key) && own(descriptor, 'value')) {
      const projected = walk(descriptor.value, depth + 1); if (projected !== undefined) result[key] = projected;
    }
    return result;
  };
  const result = walk(value);
  if (object(result) && truncated) { result.dtoTruncated = true; result.dtoRecovery = 'Read the exact current Film owner through the existing film_get tool and its fullRead references.'; }
  return result;
}
const filmCompletion = value => select(value, ['status', 'assessmentMode', 'observationComplete', 'approvalRequired', 'fileReady', 'productionReady', 'reviewComplete', 'requestFulfillment', 'qualityGuaranteed', 'problemCount', 'unverifiedCount', 'perceptionVerifiedByServer']);
function filmWorkingPreview(value) {
  if (!object(value) || !/^[A-Za-z0-9_-]{1,200}$/.test(value.assetId || '') || !/^[a-f0-9]{64}$/.test(value.sourceRevision || '')
    || !/^[A-Za-z0-9_-]{1,200}$/.test(value.renderOperationId || '') || !['working-preview-review-in-progress', 'saved-production-result'].includes(value.status) || value.finalApproval !== false) return null;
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
    { authoring: value => select(value, ['mode', 'genre', 'inputMode', 'originalRequest', 'requirements', 'state', 'planStale', 'production', 'soundPlan', 'materialInventoryVersion'], { materialInventory: filmWorkflow }),
      materialInventory: filmWorkflow,
      externalFilm: film => select(film, ['available', 'editVersion', 'placementCount', 'currentRenderOperationId', 'currentDeliveryId', 'nextActionCount', 'completed', 'fileReady', 'productionReady', 'reviewComplete', 'recordedCompleted', 'recordedCompletionScope', 'retainedCompletedDeliveryCount', 'hasCompletedDeliveryHistory', 'completionScope', 'reviewStage', 'approvalAvailable', 'acceptancePolicy', 'artworkAcceptanceRequired', 'legacyAudioPolicy'], {
        production: filmProduction, preview: filmWorkingPreview,
        completion: filmCompletion, workflow: filmWorkflow, continuation: filmWorkflow,
        currentOutput: output => select(output, ['status', 'accessible', 'revisionMatches', 'reviewsMatch', 'valid', 'checkedAt', 'deliveryId', 'renderOperationId', 'sourceRevision']),
        counts: counts => select(counts, ['evidence', 'reviews', 'operations', 'deliveries', 'feedback', 'candidates']),
        approval: approval => select(approval, ['id', 'status', 'deliveryId', 'renderOperationId', 'sourceRevision', 'source', 'createdAt', 'wholeResult', 'playbackVerified', 'humanAttestationVerifiedByServer']),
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
