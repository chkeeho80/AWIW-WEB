import { directorBuildProductionSource, directorReviewedProductionAuthority } from '../../backend/director-production-source.mjs';
import { directorPlanSemanticReviewFingerprint, directorPlanSemanticReviewCheckpointFingerprint,
  directorPlanSemanticReviewCurrent, directorPlanStoryCoverageScope,
  normalizeDirectorPlanStoryCoverage } from '../../backend/director-plan-semantic-review.mjs';
import { directorTimelineProvenance } from '../../backend/director-shot-contract.mjs';
import { directorTimelineAuthorityDigest } from '../../backend/director-plan.mjs';

// Data-only receipt fixture. This represents an already completed textual Plan
// review, never a mocked video or material pixel approval.
export function bindReviewedProductionFixture(project, { originalStory = project.story?.script || 'A quiet journey unfolds through a shared place.', reviewer = { id: 'reviewer', provider: 'managed', context: 16384 } } = {}) {
  const shots = project.plan.shots;
  project.story.script = originalStory;
  project.story.endingPrompt ??= shots.at(-1).endState || shots.at(-1).action;
  project.targetSeconds ??= shots.reduce((sum, shot) => sum + shot.duration, 0);
  let seconds = 0;
  const allocation = { targetSeconds: project.targetSeconds, shots: shots.map(shot => {
    const startSeconds = seconds; seconds += shot.duration;
    return { id: shot.id, beatId: shot.beatId, duration: shot.duration, startSeconds, endSeconds: seconds };
  }) };
  const events = shots.map(shot => ({ ...(project.story.beats?.find(beat => beat.id === shot.beatId) || {}),
    id: shot.beatId, description: shot.action, dialogue: structuredClone(shot.dialogue || []),
    characterIds: structuredClone(shot.characterIds || []), locationId: shot.locationId }));
  const source = directorBuildProductionSource(project, allocation, events);
  project.story.beats = events;
  project.story.productionScript = source.productionScript;
  project.story.storyboard = { ...(project.story.storyboard || {}), generatedEvents: structuredClone(events),
    productionSource: source.productionSource, sourceRanges: source.sourceRanges };
  for (const shot of shots) if (shot.timeline) shot.timelineProvenance = directorTimelineProvenance(shot,
    { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  const shotIds = shots.map(shot => shot.id);
  // Normalized source/Plan selectors exercise receipt provenance only. This
  // explicit mock neither makes an AI judgment nor approves generated pixels.
  // The large fixture-only context permits separate tests of take admission
  // rejecting an oversized current shot without truncating its authored text.
  const scope = directorPlanStoryCoverageScope(project, project.plan, { contextTokens: 1_048_576 });
  const sourceCoverage = normalizeDirectorPlanStoryCoverage({
    checks: Object.entries(scope.storyCoverageBinding.sourceFields).map(([sourceRef, source]) => {
      const planRef = Object.entries(scope.storyCoverageBinding.planFields)
        .find(([, field]) => source.kind !== 'conclusion' || field.shotId === shotIds.at(-1))[0];
      return { sourceRef, verdict: 'covered', requiredMeaning: 'Explicit mocked textual coverage for this complete source field.',
        ...(source.kind === 'conclusion' ? { finalPlanRef: planRef } : {}),
        planRefs: [planRef], explanation: 'Data-only normalized Plan receipt fixture; no native semantic or pixel approval.',
        repairShotIds: [], repairDirection: '' };
    }), summary: 'Explicit mocked complete-story and conclusion coverage for receipt routing.',
  }, scope);
  project.planSemanticReview = { version: 2, scope: 'whole-plan-preproduction', status: 'passed', reviewer: structuredClone(reviewer),
    allocation, globalReview: { passed: true, issues: [] }, sourceCoverage,
    checkpoints: shots.map((shot, index) => ({ version: 1, scopeId: `shot-detail-${index + 1}-${index + 1}`, shotId: shot.id,
      status: 'passed', passed: true, issues: [], reviewer: structuredClone(reviewer),
      coverage: { kind: 'shot-checkpoint', purpose: 'focused-source-and-state', focusShotIds: [shot.id], completeStory: false,
        chronologicalShotIds: [shot.id], reservedForGlobal: ['whole-story', 'other-shot-events', 'film-ending'],
        boundaryPairs: index ? [[shotIds[index - 1], shot.id]] : [], detailedShotIds: [shot.id],
        allWindowDetails: false, wholePlanApproval: false },
      inputFingerprint: directorPlanSemanticReviewCheckpointFingerprint(project, project.plan, allocation, index, { reviewer }) })),
    inputFingerprint: directorPlanSemanticReviewFingerprint(project, project.plan, { reviewer }) };
  if (!directorPlanSemanticReviewCurrent(project) || !directorReviewedProductionAuthority(project, shots[0], { reviewCurrent: directorPlanSemanticReviewCurrent }))
    throw new Error('The data-only production Plan review fixture is not current.');
  return project;
}
