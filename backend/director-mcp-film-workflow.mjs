import { directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';
import { directorFilmAutomaticAction } from './director-mcp-film-actions.mjs';
import { directorProductionWorkflow, directorProductionShotBasis } from './director-mcp-production.mjs';
import { directorSceneConnectionNext } from './director-mcp-scene-connection.mjs';
import { directorFilmReviewSubmissionContext, directorFilmReviewRecoveryContext } from './director-mcp-review-submission.mjs';
import { directorOperationWaitMs, directorOperationPollAfterMs } from './director-operation-wait.mjs';

const copy = value => structuredClone(value);
const active = new Set(['queued', 'running', 'canceling', 'unknown']);
const tool = (name, args) => ({ toolName: 'awiw_app_director_' + name, arguments: copy(args) });
const operationRead = (projectId, operationId, status) => {
  const waitMs = directorOperationWaitMs(status);
  return tool('film_operation_get', { projectId, operationId, ...(waitMs ? { waitMs } : {}) });
};
const brief = (value, maximum) => typeof value === 'string' ? value.slice(0, maximum) : null;
const briefText = (name, value, maximum) => ({ [name]: brief(value, maximum),
  [name + 'Truncated']: typeof value === 'string' && value.length > maximum,
  [name + 'Length']: typeof value === 'string' ? value.length : 0 });
function productionCandidateSteps(project, production, candidates, film) {
  if (!production.enabled || production.complete || production.phase === 'stopped' || !production.nextShotId) return null;
  const rows = candidates.filter(row => row.projectId === project.id && row.shotId === production.nextShotId && row.status === 'succeeded')
    .sort((left, right) => (right.createdAt || '').localeCompare(left.createdAt || ''));
  const retained = [...new Map(rows.map(row => [row.id, row])).values()];
  const decidedIndex = retained.findIndex(row => row.id === production.lastSceneDecision?.operationId);
  const newer = new Set(retained.slice(0, Math.max(0, decidedIndex)).map(row => row.id));
  const unique = retained.filter(row => row.stale !== true && (row.snapshot?.productionContractVersion !== 2
    || row.snapshot.productionShotBasis === directorProductionShotBasis(project, row.shotId)));
  const items = unique.slice(0, 8).map(row => {
    const retained = film.candidateRepairContexts?.find(item => item.target?.kind === 'candidate' && item.target.operationId === row.id);
    const sourceRevision = row.sourceRevision || row.result?.measurement?.revision || row.result?.sourceRevision;
    const range = row.snapshot?.visibleRange || row.range;
    return { operationId: row.id, shotId: row.shotId,
      reviewRecommended: !production.lastSceneDecision || newer.has(row.id),
      read: row.origin === 'registered-asset-adoption' ? tool('candidate_get', { projectId: project.id, candidateOperationId: row.id }) : tool('operation_get', { operationId: row.id }),
      ...(retained ? { reviewRead: copy(retained.reviewReadReference), repairGuidance: copy(retained.guidanceReadReference) } : {}),
      present: { toolName: 'awiw_app_director_plan_save', argumentTemplate: { projectId: project.id, expectedRevision: project.revision,
        productionUpdate: { kind: 'present', shotId: row.shotId, operationId: row.id,
          ...(/^[a-f0-9]{64}$/.test(sourceRevision || '') ? { sourceRevision } : {}), ...(range ? { range: copy(range) } : {}) } },
        stillRequired: ['requestId', 'new presentationId', 'current owner-verified sourceRevision and used range',
          ...(production.contractVersion === 1 && project.plan.shots[0]?.id !== row.shotId ? ['exact current cumulativeRenderId and cumulativeSourceRevision'] : [])] },
      sourceVerification: 'pending-current-owner-recheck', selectionMade: false };
  });
  return { items, total: unique.length, returned: items.length, truncated: unique.length > items.length,
    schemaRead: { toolName: 'awiw_app_describe', arguments: { toolName: 'awiw_app_director_plan_save' } },
    choose: { toolName: 'awiw_app_director_plan_save', argumentTemplate: { projectId: project.id, expectedRevision: project.revision,
      productionUpdate: { kind: 'choose', ...(production.mode === 'automatic' ? { authority: 'ai-director' } : {}) } },
      stillRequired: ['requestId', 'exact current presentationId', 'authored action and instruction',
        ...(production.mode === 'automatic' ? [] : ['authority backed by the existing explicit user choice or current scoped delegation']),
        'all existing keep review/connection/continuity/transition requirements'] },
    instruction: 'Use the existing plan_save.productionUpdate kinds present and choose; no separate presentation/selection tool is required. Read the exact candidate and retained current judgments first. Reuse valid same-source/basis evidence and inspect only missing or genuinely new detail instead of repeating the unchanged whole sequence. Present pins actual media without claiming a pass or choosing it. Keep still needs every current owner review and connection requirement; revise/stop preserves uncertainty and prior failures. Compare supported targeted repair or an explicit story-consistent plan change when observation remains uncertain; another lookup is not a creative decision. Refresh expectedRevision after reads/writes. These pointers never select a candidate or authorize another attempt.' };
}
// Prefix production must not inherit final-only readiness requirements, but a
// real failure or missing technical proof cannot become a creative-choice wait.
// Classify the complete owner list before pagination; unknown kinds fail closed.
function productionBlocker(item) {
  if (item.result === 'fail' || item.kind === 'actual-defect') return true;
  if (item.id === 'sound-direction-pending' && item.kind === 'technical-evidence'
    && item.code === 'director_sound_plan_incomplete') return false;
  if (item.kind === 'technical-evidence') return true;
  if (item.kind === 'render') return !['no-current-render', 'render-in-progress-or-unknown'].includes(item.code);
  if (item.kind === 'production-choice') return item.code !== 'scene-choices-required';
  return !['preparation', 'ai-review', 'revision-request'].includes(item.kind);
}

/** A turn handoff from the current owner projection, not a host scheduler. */
export function directorFilmWorkflowContinuation(workflow) {
  const resume = tool('film_get', { projectId: workflow.projectId });
  const production = workflow.production;
  const workStopped=production?.phase==='stopped'||production?.stopped===true;
  const audio = workflow.audio?.analysis;
  const audioReads = Array.isArray(audio?.pendingReadRefs) ? audio.pendingReadRefs : [];
  const audioWaiting = audioReads.length > 0;
  const audioWork = audio?.available === true && audio.supportedWorkRemaining === true;
  const audioRecoveryBlocked=audio?.recoveryBlocked===true;
  const audioRecoveries=Array.isArray(audio?.recoveryReferences)?audio.recoveryReferences:[];
  const audioOptions = audioRecoveries.concat((audio?.rangePage?.items || []).flatMap(item => item.startOptions || []))
    .concat((audio?.targets || []).flatMap(target => (target.rangePage?.items || []).flatMap(item => item.startOptions || [])));
  const audioSuspicions=(audio?.analyses||[]).filter(item=>item.status==='complete'&&item.currentBasis!==false&&!item.historical
    &&item.findings?.some(finding=>finding.severity==='suspected-not-confirmed'));
  const investigationPending=audioSuspicions.filter(item=>!item.investigation||item.investigation.needsInvestigation);
  const audioDefectPending=(audio?.retainedDefects?.total||0)>0||audioSuspicions.some(item=>item.investigation?.repairRequired);
  const audioFindingsWork=investigationPending.length>0||audioDefectPending;
  const investigationNext=investigationPending.map(item=>({kind:'investigate-current-asr-suspicion',execution:'separate-explicit-action',
    ...(item.investigation?.reviewReference||{...tool('audio_analysis_get',{projectId:workflow.projectId,requestId:item.requestId}),execution:'read'}),
    instruction:item.investigation?.actionablePromptRisk
      ? 'The exact generation prompt has a source-specific input-risk clue: either lexical direction overlap or an unexpected ASR transcript alongside a known forwarded planning block. Generic hearing limits alone do not settle it. Compare exact counterevidence or preserve an uncertain observation and choose a supported targeted correction; no actual-speech declaration or old-source pass is required before making a corrective preview. Reassess the changed source and preserve the original analysis.'
      : 'Investigate this exact retained suspicion. Distinguish actual defect, owner-supported transcription error and a specific observation limit. Do not repeat inference or assume speech existed.'}));
  for(const item of investigationPending.filter(item=>item.investigation?.actionablePromptRisk))investigationNext.push({
    kind:'compare-targeted-correction-for-prompt-direction-risk',execution:'read',
    ...(item.investigation.repairReference||tool('guidance_get',{topic:'repair-choice'})),
    instruction:'Compare existing prompt/reference/regeneration, used-range and whole-track replacement options against this source-specific suspicion. An unsupported uncertain audio judgment need not become an actual defect or a formal repair declaration to use an otherwise permitted ordinary correction. Preserve required sound-role coverage, generation limits and all existing execution checks; this clue does not force regeneration or authorize an unrelated edit.'});
  if(audioDefectPending)investigationNext.push({kind:'repair-investigated-audio-defect',execution:'read',...tool('guidance_get',{topic:'repair-choice'}),
    retainedDefects:copy(audio?.retainedDefects||{}),instruction:'Use the exact failed review and existing compared repair execution, then recheck its changed result. New source, a later uncertainty or an explanation alone does not resolve this defect.'});
  const audioStart = audioOptions.find(item => item?.toolName === 'awiw_app_director_audio_analysis_start');
  const audioNext = audioWaiting ? audioReads.map(read => ({ kind: 'recover-original-audio-analysis', execution: 'read', ...copy(read),
    instruction: 'Read this same retained Voice analysis request. Do not transcribe again or change IDs after a wait or uncertain reply.' }))
    : audioWork && audioStart ? [{ kind: audioStart.originalRequestId?'recover-not-admitted-original-audio-analysis':'analyze-current-audio-content-assistance', execution: 'separate-explicit-action', ...copy(audioStart),
      instruction: audioStart.originalRequestId?'Replay only this exact server-journaled original request and cached source after its confirmed missing Voice run. Do not change its ID, import another source, or retry on an unknown transport/source error.'
        : 'Use one exact ready existing ASR option for this current range, then inspect its original result. Text is auxiliary suspicion, not listening, quality pass or proof of absence. Never run every model alternative automatically.' }] : [];
  audioNext.unshift(...investigationNext);
  if (production?.enabled && !production.complete && workflow.currentSnapshot !== false) {
    const waiting = (workflow.inProgress?.total || 0) > 0 || audioWaiting;
    const stopped = workStopped;
    const retained = workflow.productionBlockers;
    const visibleBlockers = (workflow.blockers?.items || []).filter(productionBlocker);
    const unresolvedBlockers = retained ? retained.total > 0
      : visibleBlockers.length > 0 || workflow.blockers?.truncated === true || (workflow.blockers?.total || 0) > (workflow.blockers?.items?.length || 0);
    const pendingFeedback = (workflow.unresolvedActions?.total || 0) > 0 || (workflow.unresolvedFeedback?.total || 0) > 0;
    const preparationItems = workflow.preparation?.next;
    const legacySelectedScene = production.contractVersion !== 2
      && Boolean(production.pendingPresentation || production.choices?.some(item => item.current === true));
    // The first native scene must exist before it can be placed. Missing
    // placements alone is render preparation, not a prerequisite to generation.
    const preparationPending = workflow.preparation?.ready === false && (legacySelectedScene || !Array.isArray(preparationItems) || !preparationItems.length
      || preparationItems.some(item => item.code !== 'placements-missing'));
    const planningPending = production.planning?.ready === false || production.phase === 'planning-check-required';
    const normalChoiceWait = !stopped && !waiting && !audioWork && !audioRecoveryBlocked && !audioFindingsWork && !unresolvedBlockers && !pendingFeedback && !preparationPending && !planningPending
      && production.mode === 'user-confirmation' && production.normalChoiceWait === true;
    const phase = stopped ? 'stopped' : waiting ? audioWaiting ? 'waiting-original-audio-analysis' : 'waiting-original-operation' : unresolvedBlockers ? 'blocked'
      : pendingFeedback ? 'ai-work-remains' : preparationPending ? 'preparing-current-plan'
        : planningPending ? 'planning-check-required' : audioFindingsWork ? audioDefectPending?'audio-defect-repair-required':'audio-findings-investigation-required' : audioWork ? 'audio-analysis-required' : audioRecoveryBlocked?'audio-analysis-recovery-blocked':normalChoiceWait ? 'awaiting-scene-choice'
          : production.phase === 'awaiting-scene-choice' ? 'automatic-scene-assessment' : production.phase;
    const fullRead = copy(retained?.fullRead || workflow.blockers?.fullRead || resume);
    return { schemaVersion: 1, phase,
      aiWorkRemaining: !waiting && !normalChoiceWait && !stopped&&(!audioRecoveryBlocked||audioWork||audioFindingsWork||unresolvedBlockers||pendingFeedback||preparationPending||planningPending),
      normalCreativeChoiceWait: normalChoiceWait, production,
      stopReason: stopped ? 'honor-explicit-stop' : waiting ? 'wait-for-original-operation'
        : unresolvedBlockers ? 'inspect-retained-production-blockers-without-approval-override'
          : audioRecoveryBlocked?'original-audio-analysis-needs-inspection-without-blind-retry':normalChoiceWait ? 'explicit-scene-direction-choice-required' : null,
      presentationState: production.pendingPresentation ? 'working-preview-not-final' : 'planning-current-scene',
      remainingWork: { productionBlockerCount: retained?.total ?? visibleBlockers.length,
        blockerClassificationComplete: Boolean(retained || workflow.blockers?.truncated !== true && (workflow.blockers?.total || 0) <= (workflow.blockers?.items?.length || 0)),
        unresolvedFeedback: workflow.unresolvedFeedback?.total || 0, planningPending, preparationPending, fullRead },
      resume, guidanceRead: tool('guidance_get', { topic: 'scene-direction' }),
      ...(audioNext.length && (!stopped || audioWaiting) ? { audioNextTools: copy(audioNext.slice(0, 10)),
        audioNextTotal: audioNext.length, audioNextTruncated: audioNext.length > 10, audioNextFullRead: resume } : {}),
      finalAcceptanceSeparate: true, finalAcceptanceOptional: true, finalAcceptanceRequiredForCompletion: false, mayAskFinalDecision: false,
      automaticActionsMayBeManuallyResolved: false, unregisteredChatRequestsVerifiedByServer: false,
      hostControl: { automaticTurnContinuationGuaranteed: false, backgroundJudgmentGuaranteed: false },
      instruction: stopped ? 'Honor the saved STOP. Preserve the checkpoint and media; inspect an already running original operation without starting new work or assuming immediate cancellation.'
        : waiting ? 'Recover or wait for the exact original operation using its current read reference. Do not submit another render or generation or describe an active/unknown operation as a user-choice wait.'
          : unresolvedBlockers ? 'Read the exact retained technical/actual-error blockers and full references first. Preserve failures and repair or supply required evidence; do not ask the user to override them, relabel them as a normal choice wait or submit final acceptance.'
            : pendingFeedback ? 'Process the pending revision intent and its affected current sources before another scene decision. Preserve unrelated good scenes and late obsolete results; do not hide unresolved feedback behind a keep/accept question.'
              : preparationPending ? 'Finish the current request mapping, plan and explicit edit preparation through their returned references. Do not treat missing preparation as a creative user-choice wait.'
                : planningPending ? 'Check story progression, actual state continuity, transition reasons, ending and sound for the current saved plan. Correct failed/uncertain findings, then record its five plan-check assessments before generation; do not invent passing checks.'
                  :audioRecoveryBlocked&&!audioWork?'Preserve the original audio analysis and disclose its recovery blocker. Do not retry inference after an unknown read error or missing original actor/journal/source, and do not request acceptance to hide it. Continue unrelated supported work only.'
                  : normalChoiceWait ? 'This work explicitly requested user-confirmation. Show the exact playable scene/cumulative preview, complete its required current assessment and explain the result, then ask keep or revise. Tool permission and silence are not a user decision or final artwork approval.'
                    : 'Continue the default automatic AI-director loop: inspect actual ordered temporal scene evidence, record its current assessment, keep/revise with observed continuity and a justified cut/continue/ending, show the actual playable scene/prefix and continue without a routine user reply. Correct defects within the actual bounded attempts and STOP policy. Do not batch future scenes or fabricate viewing, user choice or final acceptance. Reuse valid exact stage evidence; final-only whole-Film bookkeeping is not a prerequisite for an unfinished prefix.' };
  }
  const snapshotCurrent = workflow.currentSnapshot !== false;
  const waiting = (workflow.inProgress?.total || 0) > 0 || audioWaiting;
  const reviewsMissing = workflow.reviews?.missing?.total || 0;
  const unresolved = workflow.unresolvedActions?.total || 0;
  const blockers = workflow.blockers?.total || 0;
  const next = workflow.next?.items || [];
  const reviewAssessmentComplete = workflow.reviews?.assessmentAvailable === true && workflow.reviews?.missing?.total === 0;
  const unverifiedCount = workflow.unverifiedObservations?.total || 0;
  const progressive = workflow.productionCoverage?.mode === 'progressive-production';
  const observationLimited = !progressive && !workStopped && !waiting && !reviewsMissing && !unresolved && !blockers && unverifiedCount > 0 && !audioWork&&!audioRecoveryBlocked&&!audioFindingsWork;
  const ready = snapshotCurrent && workflow.fileReady === true && !waiting && !reviewsMissing && !unresolved && !blockers
    && reviewAssessmentComplete && (progressive || unverifiedCount === 0)&&!audioWork&&!audioFindingsWork&&!audioRecoveryBlocked;
  const completed = snapshotCurrent && workflow.completed === true&&!audioWaiting&&!audioWork&&!audioFindingsWork&&!audioRecoveryBlocked && (!progressive || ready);
  const presentationPending = Boolean(workflow.currentRender?.saved && !workflow.currentDelivery?.current);
  const aiWorkRemaining = !workStopped && !waiting && (!snapshotCurrent || presentationPending || !completed && !observationLimited)
    &&(!audioRecoveryBlocked||audioWork||audioFindingsWork||!snapshotCurrent||presentationPending||reviewsMissing>0||unresolved>0||blockers>0);
  const phase = !snapshotCurrent ? 'blocked' : workStopped ? 'stopped' : completed && !presentationPending ? 'completed' : waiting ? audioWaiting ? 'waiting-original-audio-analysis' : 'waiting-original-operation'
    : presentationPending && ready ? 'presentation-pending' : audioFindingsWork&&!blockers&&!unresolved?audioDefectPending?'audio-defect-repair-required':'audio-findings-investigation-required':audioWork && !blockers && !unresolved ? 'audio-analysis-required'
      : audioRecoveryBlocked&&!reviewsMissing&&!unresolved&&!blockers?'audio-analysis-recovery-blocked':observationLimited ? 'observation-capability-blocked' : workflow.preparation?.ready === false ? 'preparing-current-plan'
      : !workflow.currentRender?.current ? 'awaiting-current-render'
        : reviewsMissing || unresolved ? 'ai-work-remains' : !workflow.currentDelivery?.current ? 'presentation-pending' : 'blocked';
  const stopReason = !snapshotCurrent ? 'work-changed-during-inspection' : workStopped ? 'honor-explicit-stop' : completed && !presentationPending ? 'current-exact-result-completed'
    : waiting ? 'wait-for-original-operation' :audioRecoveryBlocked?'original-audio-analysis-needs-inspection-without-blind-retry': observationLimited ? 'required-observation-unverified-not-a-user-approval-wait'
      : phase === 'blocked' ? 'inspect-retained-blockers-without-approval-override' : null;
  const allRequired = [...audioNext, ...next.filter(item => item.kind !== 'ask-exact-result-user-decision'
    && !((audioWork || audioWaiting||audioRecoveryBlocked||audioFindingsWork) && item.kind === 'report-observation-capability-limit'))];
  const required = allRequired.slice(0, 10);
  const nextTools = !snapshotCurrent||workStopped ? { items: [{ execution: 'read', ...resume }], total: 1, returned: 1, truncated: false, complete: true, fullRead: resume }
    : { items: copy(required), total: Math.max(allRequired.length, (workflow.next?.total || 0) - Number(next.some(item => item.kind === 'ask-exact-result-user-decision'))),
      returned: required.length, truncated: allRequired.length > required.length || workflow.next?.truncated === true,
      complete: allRequired.length <= required.length && workflow.next?.complete === true, fullRead: copy(workflow.next?.fullRead || resume) };
  return {
    schemaVersion: 1, phase, aiWorkRemaining, stopReason,
    presentationState: completed && !presentationPending ? unverifiedCount > 0 ? 'completed-with-explicit-observation-limits' : 'verified-production-result' : !snapshotCurrent || reviewsMissing || unresolved ? 'review-in-progress' : workflow.fileReady ? 'saved-result-with-explicit-coverage'
      : workflow.currentRender?.saved ? 'review-in-progress' : 'not-ready',
    basis: { projectId: workflow.projectId, projectRevision: workflow.projectRevision, editVersion: workflow.editVersion,
      renderPlanFingerprint: workflow.renderPlanFingerprint, renderOperationId: workflow.currentRender?.operationId || null,
      deliveryId: workflow.currentDelivery?.deliveryId || null, sourceRevision: workflow.currentRender?.sourceRevision || null },
    remainingWork: { missingReviewTargets: reviewsMissing, unresolvedActions: unresolved,
      unresolvedFeedback: workflow.unresolvedFeedback?.total || 0, blockerCount: blockers, unverifiedObservationCount: unverifiedCount,
      supportedAudioAnalysisRemaining: audioWork, originalAudioAnalysisPending: audioWaiting,
      audioInvestigationPending:investigationPending.length, audioDefectRepairPending:audioDefectPending,
      instruction: 'Finish known current AI-owned obligations, not merely rendering or preview display. Inspect actual failures instead of weakening them or asking the user to override technical gates.' },
    nextTools, resume,
    guidanceRead: { filmReview: tool('guidance_get', { topic: 'film-review' }), userReview: tool('guidance_get', { topic: 'user-review' }) },
    normalFlow: ['record-specific-feedback-before-edit', 'edit-and-render-current-plan', 'measure-and-judge-current-evidence',
      'settle-exact-feedback-with-actual-current-judgment', 'present-current-saved-result-with-coverage',
      'report-unresolved-defects-and-observation-capability-limits', 'read-current-production-state'],
    finalAcceptanceSeparate: true, finalAcceptanceOptional: true, finalAcceptanceRequiredForCompletion: false, mayAskFinalDecision: false,
    userDisclosure: { total: workflow.userJudgments?.total || 0, returned: workflow.userJudgments?.returned || 0,
      truncated: workflow.userJudgments?.truncated === true, fullRead: copy(workflow.userJudgments?.fullRead || resume),
      instruction: 'Explain the exact remaining current observation limits, following fullRead when truncated. Do not ask for artwork acceptance to replace a missing observation or treat a retained disclosure as verified listening.' },
    automaticActionsMayBeManuallyResolved: false, unregisteredChatRequestsVerifiedByServer: false,
    hostControl: { automaticTurnContinuationGuaranteed: false, backgroundJudgmentGuaranteed: false,
      instruction: 'Continue authorized ordinary AI work within the current host turn and explicit STOP instructions. If a real host limit prevents it, preserve this exact resume reference and disclose the observed limitation. This response cannot force another model turn or authenticate user chat.' },
    instruction: audioFindingsWork&&snapshotCurrent&&!workStopped&&!waiting&&!blockers&&!unresolved ? 'Complete the exact ASR finding investigation or retained defect repair and changed-result reassessment before a capability-limit stop. Suspicion is not confirmed speech; no mandatory user acceptance or listening gate is introduced.' : workStopped ? 'Honor STOP and preserve the exact checkpoint. Observe only already running original work; do not start investigation actions or inference until explicitly resumed.' : !snapshotCurrent ? 'Read the current work before any new analysis or change; retain old requests and files without using stale next arguments.'
      : completed ? 'Present this current saved result and its verified observation scope. No final acceptance is required for production completion and no quality guarantee is implied.'
      : audioWaiting ? 'Recover this original Voice analysis while preserving the current result. A running or unknown transcription is neither proof of a defect nor permission to submit a duplicate. Do not request artwork acceptance to finish it.'
        : audioWork ? 'Perform the exact remaining supported audio analysis using one ready existing model option, compare the source-bound transcript with the planned content and retain hallucination/timing limitations. Do not omit possible analysis merely because direct listening is unavailable.'
      :audioRecoveryBlocked?'Preserve and report this original analysis and its exact recovery blocker. A missing actor/journal/source, failed run or transient read error is not a capability verdict or permission to retry inference. Do not create another request, loop on unchanged reads, or substitute user acceptance; continue unrelated supported obligations only.'
      : observationLimited ? 'Present the saved result now and name the exact unsupported or missing observations and supported repair alternatives. Available analysis and required technical work have been handled; stop this ordinary flow at its precise capability limit without repeating unchanged lookups, full visual evidence or transcription. Do not call this complete, turn uncertainty into pass, or request user acceptance as a substitute.'
        : 'Continue the current required production and affected review work, then present the saved result with exact coverage. Do not wait for a final approval, fabricate completion, or ask for routine continue messages merely because a preview exists.',
  };
}

/**
 * A projection of the existing owners' current assessment, never a second gate.
 * reviewTargets come from acceptance.inspect's exact source/basis checks; actions
 * carry the existing action owner's resolved flag. No I/O or durable state lives
 * here, so response recovery and restart always derive from the same journals.
 */
export function directorFilmWorkflowContext({ project, film, operations = [], candidates = [], reviewTargets = [], feedback = [], actions, preparation = null, execution = null, limit = 12 }) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) throw new RangeError('Use a workflow list limit from 1 to 50.');
  const edit = directorFilmEdit(project), projectId = project.id, projectRevision = project.revision;
  const production = directorProductionWorkflow(project);
  const attemptSnapshot = execution?.attemptsByShot, attempt = attemptSnapshot?.projectId === projectId && attemptSnapshot.projectRevision === projectRevision
    && attemptSnapshot.complete === true ? attemptSnapshot.items?.find(item => item.shotId === production.nextShotId) : null;
  if (Number.isSafeInteger(attempt?.count) && attempt.count >= 0) {
    const policy = execution.policy, workLimit = Number.isSafeInteger(policy?.maxNewCandidates) && policy.maxNewCandidates >= 0
      && Number.isSafeInteger(policy.spent) && policy.spent >= 0 && Number.isSafeInteger(policy.reserved) && policy.reserved >= 0 ? policy : null;
    production.generationAttempts = { shotId: production.nextShotId, count: attempt.count, maximum: production.maxAttemptsPerShot,
      shotLimitReached: attempt.count >= production.maxAttemptsPerShot,
      workCandidatePolicy: workLimit ? { maximum: workLimit.maxNewCandidates, spent: workLimit.spent, reserved: workLimit.reserved,
        remaining: Math.max(0, workLimit.maxNewCandidates - workLimit.spent - workLimit.reserved) } : null,
      workLimitReached: Boolean(workLimit && workLimit.spent + workLimit.reserved >= workLimit.maxNewCandidates),
      countingBasis: attemptSnapshot.countingBasis, scope: 'read-only-attempt-guidance-not-generation-admission', limitsChanged: false };
  }
  const retained = film.reviewSummary?.productionCoverage;
  const visualReferenceReuse = retained?.complete && retained.visualReferenceReuse;
  if (visualReferenceReuse && film.currentOutput?.valid === true && visualReferenceReuse.projectId === projectId
    && visualReferenceReuse.projectRevision === projectRevision && visualReferenceReuse.currentOperationId === edit.currentRenderOperationId) {
    // Output-only projection. The saved production/planning hashes and actual
    // generation admission stay unchanged; no new keep or pass is recorded.
    Object.assign(production, { complete: true, scenesAccepted: true, phase: 'retained-visuals-audio-delivery-review',
      completionScope: 'exact-retained-stage-visual-references-not-current-generation-basis',
      generationBasisCurrent: false, generationAdmissionUnchanged: true, nextShotId: null, pendingPresentation: null,
      nextGenerationInput: null, nextReferencePreparation: null, normalChoiceWait: false,
      nextAction: 'finish-current-audio-output-and-feedback-obligations',
      retainedVisualReference: { previousOperationId: visualReferenceReuse.previousOperationId,
        currentOperationId: visualReferenceReuse.currentOperationId, currentViewingInherited: false, audioVerified: false, audiovisualVerified: false } });
  }
  const connectionNext=directorSceneConnectionNext(project,production,candidates);
  if(connectionNext)production.connectionReview=connectionNext;
  const candidateSteps = productionCandidateSteps(project, production, candidates, film);
  if (candidateSteps) production.candidateSteps = candidateSteps;
  const nextCandidate = candidateSteps?.items.find(item => item.reviewRecommended);
  const generationLimited = production.generationAttempts?.shotLimitReached || production.generationAttempts?.workLimitReached;
  if (generationLimited && production.phase !== 'stopped') {
    production.nextGenerationInput = null;
    if (production.nextAction === 'prepare-current-scene-with-accepted-continuity')
      production.nextAction = production.pendingPresentation || nextCandidate ? 'assess-current-scene-and-record-director-decision' : 'compare-existing-production-alternatives';
  }
  let workflowPreparation = copy(preparation);
  const initialProductionScene = production.enabled && !production.complete && !production.pendingPresentation
    && !production.choices?.some(item => item.current === true);
  const unfinishedProduction = production.enabled && !production.complete && !production.scenesAccepted
    && (production.contractVersion === 2 || initialProductionScene);
  if (unfinishedProduction && preparation?.ready === false && Array.isArray(preparation.next)
    && preparation.next.some(item => item.code === 'placements-missing')) {
    const stageItems = preparation.next.filter(item => item.code !== 'placements-missing');
    workflowPreparation = { ...copy(preparation), ready: stageItems.length === 0, next: copy(stageItems),
      scope: 'current-production-authoring-preparation-not-render-admission', renderReady: false,
      deferredRenderOnly: { codes: ['placements-missing'],
        instruction: 'Finish the current scene assessment and explicit production decision before assembling its used placement. Actual render admission still requires the saved edit.' } };
  }
  const common = { projectId }, expected = { projectId, expectedRevision: projectRevision };
  const fingerprint = directorFilmRenderFingerprint(project);
  const fullState = { ...tool('film_get', common), select: 'placements, nextActions, currentRenderOperationId, currentDeliveryId, reviewSummary' };
  const history = kind => tool('film_history_list', { projectId, kind, offset: 0, limit: 50 });
  const record = (kind, recordId) => tool('film_record_get', { projectId, kind, recordId, offset: 0, limit: 50 });
  const renderId = edit.currentRenderOperationId || null;
  const render = operations.find(item => item.id === renderId) || null;
  const renderRead = renderId ? operationRead(projectId, renderId, render?.status) : null;
  const renderCurrent = Boolean(render && render.status === 'succeeded' && render.result?.saveStatus === 'saved'
    && render.result?.assetId && render.snapshot?.renderPlanFingerprint === fingerprint);
  const delivery = film.delivery || null;
  const deliveryCurrent = Boolean(renderCurrent && delivery && delivery.id === edit.currentDeliveryId
    && delivery.renderOperationId === renderId && delivery.renderPlanFingerprint === fingerprint
    && delivery.sourceRevision === render.result.sourceRevision && delivery.assetId === render.result.assetId);
  const outputCurrent = Boolean(renderCurrent && film.currentOutput?.valid === true
    && (film.currentOutput.renderOperationId ? film.currentOutput.renderOperationId === renderId : deliveryCurrent)
    && (film.currentOutput.sourceRevision ? film.currentOutput.sourceRevision === render.result.sourceRevision : deliveryCurrent));
  const operationRef = item => ({ operationId: item.id, requestId: item.requestId || null, status: item.status,
    phase: item.phase || null, currentRender: item.id === renderId,
    renderBasisCurrent: item.snapshot?.renderPlanFingerprint === fingerprint,
    read: operationRead(projectId, item.id, item.status),
    recovery: item.status === 'unknown' ? 'inspect-original-operation-do-not-resubmit' : 'follow-original-operation',
    pollAfterMs: directorOperationPollAfterMs(item.status, item.pollAfterMs) });
  const page = (items, fullRead, total = items.length) => ({ items: copy(items.slice(0, limit)), total,
    returned: Math.min(items.length, limit), truncated: total > Math.min(items.length, limit),
    complete: total === items.length && items.length <= limit, fullRead: copy(fullRead) });
  const reuseCandidates = candidates.filter(item => item.projectId === projectId && item.origin === 'registered-asset-adoption'
    && item.status === 'succeeded' && item.source?.kind === 'asset').map(item => {
    const shotCurrent = project.plan?.shots?.some(shot => shot.id === item.shotId) === true;
    return { candidateOperationId: item.id, candidateId: item.candidateId, projectId, shotId: item.shotId, shotCurrent,
      source: copy(item.source), sourceRevision: item.sourceRevision,
      retainedSourceRange: copy(item.snapshot?.visibleRange || null),
      sourceStatus: 'retained-pin-not-probed-by-workflow',
      readReference: tool('candidate_get', { projectId, candidateOperationId: item.id }),
      sourceRead: tool('candidate_source_get', { projectId, assetId: item.source.assetId }),
      placementReference: shotCurrent ? { shotId: item.shotId, operationId: item.id, sourceRevision: item.sourceRevision } : null,
      stillRequired: shotCurrent ? ['placement id', 'explicit sourceIn/sourceOut within the retained source range']
        : ['explicit adoption to a current authored shot using an unused logical candidateId'],
      placedAs: edit.placements.filter(placement => placement.operationId === item.id).map(placement => placement.id) };
  });
  const videoReuse = {
    scope: 'current-work-retained-candidate-links-not-source-verification-or-quality-pass',
    candidates: page(reuseCandidates, history('candidates')),
    savedPlacements: page(edit.placements.map(item => ({ id: item.id, shotId: item.shotId, operationId: item.operationId,
      sourceRevision: item.sourceRevision, sourceRange: { start: item.sourceIn, end: item.sourceOut },
      ...(item.colorTransform ? { colorTransform: copy(item.colorTransform), pictureEvidenceScope: 'original-source-only-render-to-inspect-color-transform' } : {}) })), fullState),
    order: [
      { step: 'read-registered-video-source', toolName: 'awiw_app_director_candidate_source_get', argumentTemplate: common,
        stillRequired: ['assetId from an actual registered asset result'],
        instruction: 'Read this source for the CURRENT work. An older work may identify an allowed asset, but its candidate operation is not owned by this work.' },
      { step: 'adopt-into-current-work', toolName: 'awiw_app_director_candidate_adopt', argumentTemplate: expected,
        stillRequired: ['requestId', 'assetId and opaque sourceRevision from candidate_source_get', 'current saved shotId', 'unused logical candidateId', 'purpose'],
        instruction: 'Reuse an already returned candidate for this exact work/shot when suitable. Otherwise explicitly adopt the registered asset into this work; do not copy a candidate operation from another work.' },
      { step: 'save-current-work-placements', toolName: 'awiw_app_director_edit_save', argumentTemplate: expected,
        stillRequired: ['requestId', 'reason', 'explicit ordered placements'],
        instruction: 'Copy candidate_adopt.candidateOperationId/candidate.id (or operation.id from an exact request replay) into placement.operationId, with the same saved shotId and sourceRevision. candidate_get returns this record as id. Choose each placement id and sourceIn/sourceOut explicitly; do not invent an operation ID or use the assetId as one.' },
      { step: 'bind-offscreen-narration-after-saved-edit', toolName: 'awiw_app_director_narration_bind', argumentTemplate: expected,
        sourceRead: { toolName: 'awiw_app_director_audio_source_get', argumentTemplate: common, stillRequired: ['registered voice assetId'] },
        prerequisite: { savedPlacementsRequired: true, currentlySaved: edit.placements.length > 0 },
        stillRequired: ['requestId', 'reason', 'explicit narrator and saved-shot dialogue selection or append', 'exact role:dialogue cue from audio_source_get'],
        instruction: 'Save the video placements first so the complete Film duration exists, then bind narration once. Do not relabel dialogue as ambience or split/repeat the take per cut.' },
    ],
    revisionRule: 'Templates describe this read snapshot. After every authored write use its returned project.revision, or recover the original request/current Film after response loss; do not reuse the earlier expectedRevision.',
    instruction: 'These are existing-tool references, not automatic adoption/editing or permission to bypass ownership. Source revision and current work/shot are rechecked by the existing owners.',
  };
  const targets = renderCurrent ? reviewTargets.map(item => {
    const valid = item.prepared === true && (typeof item.reviewId === 'string' || item.serverAssessed === true) && Boolean(item.basisFingerprint)
      && item.profileVersion === film.profileVersion
      && (!['render', 'boundary'].includes(item.target.kind) || item.sourceRevision === render.result.sourceRevision);
    const submission = valid ? null : directorFilmReviewSubmissionContext({ projectId, projectRevision: project.revision,
      target: item.target, basisFingerprint: item.basisFingerprint, profileVersion: item.profileVersion,
      source: item.source, sourceRevision: item.sourceRevision, range: item.range, currentBasisVerified: true });
    return { target: copy(item.target), basisFingerprint: item.basisFingerprint || null,
      source: copy(item.source || null), sourceRevision: item.sourceRevision || null, range: copy(item.range || null),
      profileVersion: item.profileVersion || null, prepared: valid, reviewId: valid ? item.reviewId : null,
      verified: item.verified === true, serverAssessed: item.serverAssessed === true,
      unverifiedItemIds: copy(item.unverifiedItemIds || []),
      requiredItemIds: copy((item.requiredItemIds || []).slice(0, limit)), requiredItemCount: (item.requiredItemIds || []).length,
      requiredItemsTruncated: (item.requiredItemIds || []).length > limit,
      missingItemIds: copy((item.missingItemIds || []).slice(0, limit)), missingItemCount: (item.missingItemIds || []).length,
      missingItemsTruncated: (item.missingItemIds || []).length > limit,
      itemReadInstruction: 'Read the exact review record pages when present; for an unreviewed target use evidence_prepare to obtain the complete current profile. These bounded ID lists are not the complete profile.',
      ...(item.reviewId ? { recordRead: record('review', item.reviewId) } : {}),
      ...(submission ? { reviewSubmission: submission } : {}),
      ...(!valid ? { reviewTemplate: { ...expected, target: copy(item.target), basisFingerprint: item.basisFingerprint,
        profileVersion: item.profileVersion }, guidanceRead: tool('guidance_get', { topic: 'film-review' }),
      evidencePreparation: { ...tool('evidence_prepare', { ...expected, target: copy(item.target), kind: 'temporal', range: copy(item.range) }),
        stillRequired: ['requestId'], instruction: 'First inspect exact current workflow.evidence and same-actor issued parts; prepare only missing suitable material for this exact target, basis and full required range. Another target or a narrower range is not a substitute. Actual required evidence and every current profile item remain necessary.' },
      stillRequired: ['requestId', 'actual evidence and consumption', 'every current profile item', 'appliedGuidance'] } : {}) };
  }) : [];
  const validReviews = targets.filter(item => item.prepared), missingReviews = targets.filter(item => !item.prepared);
  const whole = validReviews.find(item => item.target.kind === 'render' && item.target.operationId === renderId && typeof item.reviewId === 'string');
  const wholeRefs = whole ? [whole.reviewId] : [];
  const actionRows = (actions || edit.nextActions.map(item => ({ ...item, resolved: false })))
    .filter(item => !directorFilmAutomaticAction(item) && item.resolved !== true)
    .map(item => ({ actionId: item.id, feedbackId: item.feedbackId || null, state: item.state,
      ...briefText('reason', item.reason, 512), resolutionId: item.resolutionId || null,
      currentResolutionValid: false,
      ...(whole ? { resolutionReference: { renderOperationId: renderId, reviewIds: wholeRefs } } : {}),
      instruction: 'Resolve only after applying this request and its required current reassessment; withdrawal needs explicit cancellation.' }));
  const pendingFeedback = actionRows.filter(item => item.feedbackId).map(item => {
    const retained = feedback.find(row => row.id === item.feedbackId);
    return { ...item, deliveryId: retained?.deliveryId || null, ...briefText('text', retained?.text, 1024), time: retained?.time ?? null,
      recordRead: record('feedback', item.feedbackId) };
  });
  const summary = film.reviewSummary || {}, problems = summary.problems || [], user = summary.user || [], unverified = summary.unverified || [];
  const progressive = summary.productionCoverage?.mode === 'progressive-production';
  const problemCount = Math.max(problems.length, Number.isSafeInteger(summary.problemCount) ? summary.problemCount : 0);
  const userCount = Math.max(user.length, Number.isSafeInteger(summary.userCount) ? summary.userCount : 0);
  const findingsRead = { sources: [fullState, history('reviews')],
    procedure: 'Read current exact target/basis references, then film_record_get(kind:review, offset/limit) for their complete items. History alone does not establish current validity.',
    ...(whole ? { currentWholeReview: record('review', whole.reviewId) } : {}),
    ...(renderRead ? { currentRender: renderRead } : {}) };
  const blockers = [
    ...(preparation?.ready === false ? [{ code: 'render-preparation-incomplete', kind: 'preparation', nextAction: 'complete-render-preparation' }] : []),
    ...(!renderId ? [{ code: 'no-current-render', kind: 'render', nextAction: 'prepare-then-render' }]
      : !renderCurrent ? [{ code: render && active.has(render.status) ? 'render-in-progress-or-unknown'
        : render?.status === 'failed' ? 'current-render-failed' : 'current-render-not-ready', kind: 'render', nextAction: 'inspect-original-render', read: renderRead }] : []),
    ...(renderCurrent && !reviewTargets.length ? [{ code: 'current-target-assessment-unavailable', kind: 'technical-evidence', nextAction: 'read-current-state' }] : []),
    ...missingReviews.map(item => ({ code: 'current-review-not-prepared', kind: 'ai-review', target: item.target,
      basisFingerprint: item.basisFingerprint, missingItemIds: item.missingItemIds, nextAction: 'review-current-target' })),
    ...problems.map(item => ({ id: item.id, code: item.reasonCode || 'retained-review-problem', kind: item.kind || 'technical-evidence',
      result: item.result, target: copy(item.target || null), judgmentId: item.judgmentId || null,
      nextAction: item.nextAction || 'inspect-current-review', ...briefText('message', item.message, 800) })),
    ...actionRows.map(item => ({ code: 'unresolved-action', kind: 'revision-request', actionId: item.actionId,
      feedbackId: item.feedbackId, nextAction: whole ? 'apply-feedback-and-record-current-resolution' : 'finish-current-review-before-resolution' })),
    ...(film.currentOutput?.valid === false && deliveryCurrent ? [{ code: film.currentOutput.status || 'current-output-unverified', kind: 'technical-evidence', nextAction: 'inspect-current-output' }] : []),
    ...(problemCount > problems.length || userCount > user.length ? [{ code: 'assessment-summary-incomplete', kind: 'technical-evidence', nextAction: 'read-complete-current-assessment' }] : []),
  ];
  const next = [];
  const inflight = operations.filter(item => active.has(item.status));
  for (const op of inflight) next.push({ kind: 'inspect-operation', execution: 'read', ...operationRead(projectId, op.id, op.status),
    originalRequestId: op.requestId || null, instruction: op.status === 'unknown' ? 'Recover the original operation; do not create a replacement request.' : 'Wait using the operation polling advice; do not duplicate rendering.' });
  if (!inflight.length) {
    if (preparation?.ready === false) next.push({ kind: 'complete-preparation', execution: 'guidance-only',
      preparationPath: 'workflow.preparation', instruction: 'Finalize request mapping and current plan before rendering; do not mutate criteria after rendering merely to fill missing records.' });
    else if (!renderCurrent) next.push(renderId ? { kind: 'inspect-render', execution: 'read', ...renderRead,
      instruction: 'Inspect the original failure/save/source state before deciding whether another render is necessary.' }
      : { kind: 'render-current-plan', execution: 'separate-explicit-action', toolName: 'awiw_app_director_render',
        argumentTemplate: expected, stillRequired: ['requestId', 'output options', 'applicable repair decisions'], instruction: 'Use current prepared plan and strict render admission checks.' });
    else {
      for (const item of missingReviews) next.push({ kind: 'review-current-target', execution: 'separate-explicit-action', toolName: 'awiw_app_director_review_save',
        argumentTemplate: item.reviewTemplate, reviewSubmission: item.reviewSubmission,
        guidanceRead: item.guidanceRead, evidencePreparation: item.evidencePreparation, stillRequired: item.stillRequired,
        ...(item.target.kind === 'render' ? { feedbackSettlement: { field: 'feedbackResolutions',
          renderOperationId: item.target.operationId,
          feedbackIds: pendingFeedback.slice(0, limit).map(row => row.feedbackId), feedbackIdTotal: pendingFeedback.length,
          feedbackIdsTruncated: pendingFeedback.length > limit, fullFeedbackRead: { sources: [fullState, history('feedback')] },
          instruction: 'After judging the affected current assembly result, explicitly name only implemented returned feedbackId values with their actual resolution reason. Retain valid exact scene observations; never infer pass, settle unrelated feedback or use review-current-edit as a manual action.' } } : {}) });
      if (whole && actionRows.length) next.push({ kind: 'resolve-current-feedback', execution: 'separate-explicit-action', toolName: 'awiw_app_director_next_actions_save',
        argumentTemplate: expected, currentWholeReview: { renderOperationId: renderId, reviewIds: wholeRefs }, actionIds: actionRows.slice(0, limit).map(item => item.actionId),
        actionIdTotal: actionRows.length, actionIdsTruncated: actionRows.length > limit, fullActionRead: fullState,
        instruction: 'After applying the actual request, cite this exact current assembly review and each exact action. Do not treat this suggestion as a done decision or cancel feedback through optional acceptance.' });
      if (!whole && actionRows.length) {
        const assembly = targets.find(item => item.target.kind === 'render');
        if (assembly) next.push({ kind: 'record-current-feedback-assessment', execution: 'separate-explicit-action', toolName: 'awiw_app_director_review_save',
          argumentTemplate: { ...expected, target: assembly.target, basisFingerprint: assembly.basisFingerprint, profileVersion: assembly.profileVersion },
          stillRequired: ['requestId', 'exact current assembly profile items', 'actual required observation references', 'explicit feedback resolution links'],
          instruction: 'Record the actual affected current assembly/feedback assessment. Server-only technical items need no invented image consumption; unsupported sound observations cannot resolve feedback. This is not a repeated whole-movie visual review.' });
      }
      if (!deliveryCurrent) next.push({ kind: 'present-current-result', execution: 'separate-explicit-action', toolName: 'awiw_app_director_deliver',
        argumentTemplate: { ...expected, renderOperationId: renderId }, stillRequired: ['requestId'], instruction: 'Present the exact saved result now with its current observation coverage. No final acceptance is required, and presentation does not finish outstanding checks.' });
      if (!progressive && unverified.length && !missingReviews.length && !actionRows.length && problemCount === 0)
        next.push({ kind: 'report-observation-capability-limit', execution: 'guidance-only',
          observationCount: Math.max(unverified.length, summary.unverifiedCount || 0),
          capabilities: copy(film.mediaCapabilities || null),
          instruction: 'The exact saved file is available, but required sound/AV observations remain unverified. Inspect the existing supported observer/repair paths and report the precise capability limit; do not repeat unrelated image evidence, substitute user acceptance, or silently install a model/service.' });
    }
    if (!edit.placements.length) next.push({ kind: 'prepare-current-work-video-reuse', execution: 'guidance-only',
      workflowPath: 'workflow.videoReuse', candidatesRead: history('candidates'),
      instruction: 'For existing registered media follow source read, current-work adoption and returned candidate operation placements before narration binding. This does not require another generation or authorize any write automatically.' });
  }
  const productionBlocking = blockers.filter(productionBlocker);
  if (unfinishedProduction && !inflight.length) {
    // Current scene work precedes assembly of the accepted production prefix.
    // Reuse the existing owner tools as advisory references, not a dispatcher.
    next.length = 0;
    if (production.phase === 'stopped') { /* STOP leaves no new authored action. */ }
    else if (productionBlocking.length || problemCount > problems.length) next.push({ kind: 'inspect-production-blockers', execution: 'read',
      ...tool('film_get', common), fullRead: findingsRead,
      instruction: 'Inspect the exact actual/technical blockers and retained source records before another production action. Do not bypass them with another generation or a user acceptance.' });
    else if (workflowPreparation?.ready === false) next.push({ kind: 'complete-preparation', execution: 'guidance-only',
      preparationPath: 'workflow.preparation',
      instruction: 'Complete the exact remaining plan/request/source preparation items. Render-only missing placements are deferred during scene assessment; other errors are not waived.' });
    else if (production.planning?.ready === false) next.push(
      { kind: 'check-current-production-plan', execution: 'separate-explicit-action', toolName: 'awiw_app_director_plan_save',
        argumentTemplate: expected, productionNextAction: production.nextAction,
        stillRequired: ['requestId', 'productionUpdate kind:plan-check with actual current storyProgression, continuity, transitions, ending and sound assessments'],
        instruction: 'Inspect the current authored split plan and sound direction, correct problems and explicitly record the five assessments. This reference neither creates a pass nor executes a write.' }
      );
    else if (nextCandidate) next.push({ kind: 'assess-current-production-candidate', execution: 'read',
      ...copy(nextCandidate.read), candidateStepsPath: 'workflow.production.candidateSteps',
      instruction: candidateSteps.instruction, candidateAlternatives: candidateSteps.items.map(item => item.operationId),
      decisionTools: { schemaRead: copy(candidateSteps.schemaRead), present: copy(nextCandidate.present), choose: copy(candidateSteps.choose) } });
    else if (generationLimited) next.push({
      kind: 'compare-existing-production-alternatives', execution: 'read-and-author-separate-explicit-action', ...tool('film_get', common),
      limit: copy(production.generationAttempts), candidateStepsPath: 'workflow.production.candidateSteps',
      reviewHistory: history('reviews'), repairGuidance: tool('guidance_get', { topic: 'repair-choice' }),
      alternatives: [
        { kind: 'compare-retained-candidates', reads: (candidateSteps?.items || []).map(item => ({ candidate: copy(item.read), ...(item.reviewRead ? { review: copy(item.reviewRead) } : {}) })) },
        { kind: 'edit-retained-material', schemaRead: { toolName: 'awiw_app_describe', arguments: { toolName: 'awiw_app_director_edit_save' } },
          stillRequired: ['explicit current placements/audio and exact source revisions', 'applicable compared repair declarations', 'current revision and review of changed result'] },
        { kind: 'story-consistent-replanning', schemaRead: { toolName: 'awiw_app_describe', arguments: { toolName: 'awiw_app_director_plan_save' } },
          stillRequired: ['authored reason and retained original requirements', 'explicit affected existing-shot patch or complete story/plan', 'current planning and changed-scope review'] },
      ],
      instruction: 'The existing native generation limit is reached for this shot or work. Preserve its sources, failed/uncertain judgments and the limit. Compare retained candidates and supported edit or story-consistent plan changes within the original request; choose a concrete permitted action or report the precise unresolved constraint. A plan change never resets attempts: do not rename shots or raise limits to obtain another attempt. These references neither select/keep a candidate nor create a pass, approval, edit or new generation. Read exact current sources and repair requirements before any separately authored change.' });
    else next.push({ kind: 'prepare-current-production-scene', execution: 'separate-explicit-action', toolName: 'awiw_app_director_shot_generate',
        argumentTemplate: { ...expected, shotId: production.nextShotId }, productionNextAction: production.nextAction,
        nextGenerationInput: copy(production.nextGenerationInput),
        stillRequired: ['requestId', 'planned todoId and matching purpose', 'unused candidateId', 'current expectedPolicyVersion', 'explicit supported executionInput prompt/settings and exact returned continuity when present'],
        instruction: 'Prepare one actual current scene using the existing execution owner. Recover an original active/unknown request before another submission. This reference does not generate, select media, authorize another attempt or approve the artwork.' });
  }
  const result = { schemaVersion: 1, scope: 'read-only-current-owner-projection-not-an-execution-or-approval', projectId, projectRevision,
    production, productionCoverage: copy(summary.productionCoverage || null),
    editVersion: edit.editVersion, renderPlanFingerprint: fingerprint,
    currentRender: render ? { ...operationRef(render), saved: render.result?.saveStatus === 'saved', assetId: render.result?.assetId || null,
      sourceRevision: render.result?.sourceRevision || null, current: renderCurrent } : null,
    currentDelivery: delivery ? { deliveryId: delivery.id, renderOperationId: delivery.renderOperationId, sourceRevision: delivery.sourceRevision,
      assetId: delivery.assetId, versionLabel: delivery.versionLabel || null, current: deliveryCurrent } : null,
    completed: film.completed === true && outputCurrent,
    fileReady: film.fileReady === true, productionReady: film.productionReady === true, reviewComplete: film.reviewComplete === true,
    completion: copy(film.completion || null),
    approvalAvailable: film.approvalAvailable === true && deliveryCurrent && outputCurrent,
    trust: { issuedIsPerception: false, userAcceptanceIsAiPass: false, inferredUserAcceptance: false, historicalApprovalTransferred: false },
    preparation: workflowPreparation, videoReuse,
    ...(missingReviews.length ? { responseLoss: directorFilmReviewRecoveryContext({ projectId }) } : {}),
    inProgress: page(inflight.map(operationRef), history('operations')),
    reviews: { valid: page(validReviews, findingsRead), missing: page(missingReviews, findingsRead), assessmentAvailable: renderCurrent && reviewTargets.length > 0,
      exactWholeReviewId: whole?.reviewId || null, targetRead: { sources: [fullState, ...(renderRead ? [renderRead] : [])],
        procedure: 'Current placements and changed assembly boundaries define exact observation scopes. Assembly technical checks do not repeat scene visual judgments. Explicit global requirements remain visible; old history is not current evidence.' } },
    unresolvedActions: page(actionRows, fullState), unresolvedFeedback: page(pendingFeedback, { sources: [fullState, history('feedback')],
      exactRecords: pendingFeedback.slice(0, limit).map(item => item.recordRead), exactRecordTotal: pendingFeedback.length, exactRecordsTruncated: pendingFeedback.length > limit }),
    automaticActions: page(edit.nextActions.filter(directorFilmAutomaticAction).map(item => ({ actionId: item.id, state: item.state,
      manualUpdateAllowed: false, owner: 'exact-required-production-observations',
      instruction: 'This derived review gate is not a user feedback action. Never submit its ID to next_actions_save; use only actual returned feedback/action IDs.' })), fullState),
    blockers: page(blockers, findingsRead, blockers.length + Math.max(0, problemCount - problems.length)),
    productionBlockers: page(productionBlocking, findingsRead, productionBlocking.length + Math.max(0, problemCount - problems.length)),
    userJudgments: page(user.map(item => ({ id: item.id, ...briefText('label', item.label, 240), result: item.result, target: copy(item.target), judgmentId: item.judgmentId || null,
      ...briefText('observed', item.observed, 1000), ...briefText('message', item.message, 800), acceptanceScope: item.acceptanceScope,
      nativeAudioVerified: false })), findingsRead, userCount),
    unverifiedObservations: page(unverified.map(item => ({ id: item.id, ...briefText('label', item.label, 240), result: item.result,
      target: copy(item.target), judgmentId: item.judgmentId || null, responsibility: item.responsibility,
      ...briefText('observed', item.observed, 1000), ...briefText('message', item.message, 800), nextAction: item.nextAction,
      nativeAudioVerified: false })), findingsRead, Math.max(unverified.length, summary.unverifiedCount || 0)),
    optionalAcceptance: { requiredForCompletion: false, recordedApproval: Boolean(film.approval),
      instruction: 'An explicit optional artwork acceptance remains separately protected and retained. It cannot resolve unverified observations or actual defects.' },
    next: page(next, { sources: [fullState, ...(renderRead ? [renderRead] : [])] }),
    safety: 'Suggestions never execute checks, edits, feedback resolution, render retries or final approval. Required technical failures remain blocking; issued evidence is not proven perception.' };
  result.continuation = directorFilmWorkflowContinuation(result);
  return result;
}
