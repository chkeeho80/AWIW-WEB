import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createDirectorTakeInspector } from '../backend/director-take-inspector.mjs';
import { directorTakeBoundaryAuthority, directorTakeUsesScopedReviewedPlan, directorTakeRequestTransport,
  directorTakeSourceSemanticRequest, directorTakeFrameObservationReservation, preflightDirectorTakeBoundary,
  directorTakePhysicalRequirementInstructionFor } from '../backend/director-take-boundary-inspector.mjs';
import { directorPlanSemanticReviewCurrent } from '../backend/director-plan-semantic-review.mjs';
import { directorStructuredShotPrompt, directorPromptProvenance } from '../backend/director-shot-contract.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { timedShotFixture } from './helpers/director-timed-cast-fixture.mjs';
import { bindReviewedProductionFixture } from './helpers/director-reviewed-production-fixture.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const analyst = { id: 'analyst', installed: true, provider: 'managed', vision: { installed: true }, context: 16384 };
const reviewer = { id: 'reviewer', installed: true, provider: 'managed', context: 16384 };
const decode = data => unpackDirectorNarrativePlanFacts(directorTakeRequestTransport(data));

// Complete typed timelines and explicit data-only textual receipts exercise
// scope/budget/currentness. They assert no native story, pixel or audio quality.
function film(count, { longCurrent = false } = {}) {
  const base = timedShotFixture({ sourceCues: true });
  const story = structuredClone(base.story);
  story.endingPrompt = 'Their conversation ends with James standing peacefully beside the same window.';
  story.characters.push({ id: 'future-only', name: 'Future visitor', appearance: 'FUTURE_REFERENCE_SENTINEL visitor in a red hat.', referenceIds: ['future-ref'] });
  story.locations[0].referenceIds = ['current-ref'];
  const shots = Array.from({ length: count }, (_, index) => {
    const shot = structuredClone(base.shot);
    shot.id = 'shot-' + index; shot.beatId = 'event-' + index;
    shot.action += ` Current authored shot ${index + 1} of ${count} keeps its complete chronological direction.`;
    if (longCurrent && index === 0) shot.action += ' Exact current authored long instruction, never a future context copy.'.repeat(3000);
    for (const segment of shot.timeline.segments) segment.actors.james.action += ` Authored timed detail ${index}:${segment.startSeconds}.`;
    const { timelineDigest, ...timelineBody } = shot.timeline;
    shot.timeline.timelineDigest = hash(JSON.stringify(timelineBody));
    shot.prompt = directorStructuredShotPrompt(shot, story, { audioEnabled: true });
    shot.promptProvenance = directorPromptProvenance('', shot.prompt);
    return shot;
  });
  const project = { id: 'typed-' + count, environmentId: 'owned', modelId: reviewer.id, analysisModelId: analyst.id,
    targetSeconds: count * 10, language: 'English', spokenLanguage: 'English', idea: 'Keep global source style and all current meaning.',
    script: 'WHOLE_HUMAN_SCRIPT_SENTINEL The visitor belongs only to the later authored film context. '.repeat(count * 30),
    style: 'Natural photographic light.', story, plan: { shots }, comments: [
      { id: 'global', text: 'Keep the global natural light.' },
      { id: 'current', shotId: shots[0].id, text: 'Preserve the exact first-shot window relation.' },
      { id: 'future', shotId: shots.at(-1).id, text: 'FUTURE_COMMENT_SENTINEL belongs to the closing shot.' },
    ], references: [
      { id: 'future-ref', description: 'FUTURE_REFERENCE_SENTINEL only the registered later visitor.' },
      { id: 'current-ref', description: 'CURRENT_REFERENCE_SENTINEL keep this registered room.' },
      { id: 'unassigned', description: 'UNKNOWN_REFERENCE_SENTINEL unassigned references remain complete.' },
    ], videoSettings: { fps: 24, generateAudio: true } };
  bindReviewedProductionFixture(project, { reviewer,
    originalStory: 'WHOLE_ORIGINAL_STORY_SENTINEL An extended conversation develops coherently. '.repeat(count * 25) });
  return project;
}
function authority(project, index) {
  const value = directorTakeBoundaryAuthority(project, project.plan.shots[index]);
  value.finalShot = index === project.plan.shots.length - 1;
  value.endingPrompt = project.story.endingPrompt;
  value.nextShot = index + 1 < project.plan.shots.length ? structuredClone(project.plan.shots[index + 1]) : null;
  value.previousShot = index ? { id: project.plan.shots[index - 1].id, action: project.plan.shots[index - 1].action,
    endState: project.plan.shots[index - 1].endState } : null;
  return value;
}
function inspector() {
  const forbidden = () => { throw new Error('Read-only preflight must not call a model or media port.'); };
  return createDirectorTakeInspector({ runtime: { generate: forbidden },
    modelState: async () => ({ ready: true, models: [analyst, reviewer] }), probeTake: forbidden,
    extractFrame: forbidden, readSourceImage: forbidden });
}

for (const count of [6, 12]) test(`${count} distinct reviewed shots fit 16K admission without replaying the whole human screenplay`, async () => {
  const project = film(count), before = structuredClone(project);
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  await inspector().preflight(project, 'owned');
  for (const index of [0, Math.floor(count / 2), count - 1]) {
    const current = authority(project, index), packet = decode({ expected: current });
    assert.equal(directorTakeUsesScopedReviewedPlan(current), true);
    const target = packet.expected, physical = target.physicalRequirementAuthority;
    assert.deepEqual(target.shot, current.shot);
    assert.deepEqual(target.boundaryRequirements, current.boundaryRequirements);
    assert.deepEqual(target.cameraReviewAuthority, current.cameraReviewAuthority);
    assert.deepEqual(physical.reviewedPlan.shot.timeline, project.plan.shots[index].timeline);
    assert.equal(physical.currentAction, project.plan.shots[index].action);
    assert.deepEqual(physical.sourcePassage, current.physicalRequirementAuthority.sourcePassage);
    assert.deepEqual(target.previousShot, current.previousShot, 'the relevant actual preceding plan endpoint remains available');
    assert.equal(Object.hasOwn(target, 'nextShot'), false);
    assert.equal(Object.hasOwn(physical.humanDirections || {}, 'script'), false);
    assert.equal(JSON.stringify(packet).includes('WHOLE_HUMAN_SCRIPT_SENTINEL'), false);
    assert.equal(JSON.stringify(packet).includes('WHOLE_ORIGINAL_STORY_SENTINEL'), false);
    assert.deepEqual(target.cast.map(actor => actor.id), ['james', 'erik']);
    if (physical.humanDirections) {
      assert.equal(JSON.stringify(packet).includes('FUTURE_REFERENCE_SENTINEL'), false);
      assert.ok(JSON.stringify(packet).includes('CURRENT_REFERENCE_SENTINEL'));
      assert.ok(JSON.stringify(packet).includes('UNKNOWN_REFERENCE_SENTINEL'));
    }
    if (target.finalShot) {
      assert.equal(target.endingPrompt, project.story.endingPrompt);
      assert.deepEqual(physical.reviewedPlan.sourceCoverage.canonicalEnding, project.planSemanticReview.sourceCoverage.canonicalEnding);
    } else {
      assert.equal(Object.hasOwn(target, 'endingPrompt'), false);
      assert.equal(Object.hasOwn(physical.reviewedPlan.sourceCoverage, 'canonicalEnding'), false);
    }
    assert.deepEqual(current.physicalRequirementAuthority.reviewedPlan.originalStory, project.story.script);
    assert.deepEqual(current.physicalRequirementAuthority.reviewedPlan.productionScript, project.story.productionScript);
    assert.deepEqual(current.physicalRequirementAuthority.reviewedPlan.sourceCoverage, project.planSemanticReview.sourceCoverage);
  }
  assert.deepEqual(project, before, 'all original source/whole Plan/normalized review archives remain immutable');
});

test('old, omitted or tampered source coverage cannot opt into current-shot scope', () => {
  for (const mutation of [p => delete p.planSemanticReview.sourceCoverage,
    p => p.planSemanticReview.sourceCoverage.checks.pop(),
    p => p.planSemanticReview.sourceCoverage.checks[0].source.text = 'Forged original source.',
    p => p.script += ' Changed exact human direction after approval.']) {
    const project = film(6); mutation(project);
    assert.equal(directorPlanSemanticReviewCurrent(project), false);
    const current = authority(project, 0), packet = decode({ expected: current });
    assert.equal(directorTakeUsesScopedReviewedPlan(current), false);
    assert.deepEqual(packet.expected.physicalRequirementAuthority, current.physicalRequirementAuthority,
      'a stale source uses its existing conservative authority without enabling any new language narrowing');
    if (current.physicalRequirementAuthority.humanDirections)
      assert.equal(packet.expected.physicalRequirementAuthority.humanDirections.script, project.script);
    assert.equal(packet.expected.endingPrompt, project.story.endingPrompt);
    assert.deepEqual(packet.expected.nextShot, current.nextShot);
  }
});

test('changing a bound current source or human direction disables narrowing instead of hiding that edit', () => {
  for (const field of ['currentAction', 'humanDirections']) {
    const project = film(6), current = authority(project, 0);
    assert.equal(directorTakeUsesScopedReviewedPlan(current), true);
    if (field === 'humanDirections') current.physicalRequirementAuthority.humanDirections.script += ' Exact newly edited instruction.';
    else current.physicalRequirementAuthority.currentAction += ' Exact new current source instruction.';
    assert.equal(directorTakeUsesScopedReviewedPlan(current), false);
    const packet = decode({ expected: current });
    assert.deepEqual(packet.expected.physicalRequirementAuthority[field], current.physicalRequirementAuthority[field]);
    assert.equal(packet.expected.physicalRequirementAuthority.humanDirections.script,
      current.physicalRequirementAuthority.humanDirections.script);
  }
});

test('scoped chronology keeps every frozen negative fact and canonical hard gate while full prior judgments stay archived', () => {
  const project = film(6), current = authority(project, 0), frames = directorTakeFrameObservationReservation();
  frames.frames[3].facts = 'The observed subject is replaced and the required physical object is absent.';
  const defect = { verdict: 'uncertain', evidence: 'An actual canonical comparison cannot establish the second subject.', correction: 'Keep the registered participants visibly consistent.' };
  const data = { scope: 'current-shot-source-chronology', currentAuthority: current, frameObservations: frames,
    visualInspection: { model: analyst, verdicts: { identity: defect, cast: defect,
      causal_action: { ...defect, verdict: 'failed', evidence: 'A prior physical interpretation recorded an apparent reset.' } } } };
  const before = structuredClone(data), packet = decode(directorTakeSourceSemanticRequest(data));
  assert.deepEqual(packet.visualInspection.verdicts, { identity: defect, cast: defect });
  assert.deepEqual(packet.frameObservations, frames);
  assert.deepEqual(packet.currentAuthority.shot, current.shot);
  assert.deepEqual(data, before, 'the prior physical negative and complete archive remain intact for final gates');
  assert.match(directorTakePhysicalRequirementInstructionFor(current), /no physical quality check is advisory/);
  assert.match(directorTakePhysicalRequirementInstructionFor(current), /expected text never supplies unseen evidence/);
});

test('a complete long current authored shot still rejects before models or media, rather than truncating to fit', async () => {
  const project = film(6, { longCurrent: true }), before = structuredClone(project);
  await assert.rejects(inspector().preflight(project, 'owned', { shotIds: [project.plan.shots[0].id] }),
    { code: 'director_take_inspection_context_too_large' });
  const current = authority(project, 0), packet = decode({ expected: current });
  assert.equal(packet.expected.shot.action, project.plan.shots[0].action);
  assert.equal(packet.expected.physicalRequirementAuthority.currentAction, project.plan.shots[0].action);
  assert.deepEqual(project, before);
});

test('boundary reservation and runtime language use the same scoped current-shot packet and unchanged reserves', () => {
  const project = film(12), index = 5, current = authority(project, index), frames = directorTakeFrameObservationReservation();
  const negative = { verdict: 'failed', evidence: 'The actual canonical figure does not match.', correction: 'Preserve the canonical subject.' };
  const visualInspection = { model: analyst, verdicts: { identity: negative, cast: negative } };
  assert.doesNotThrow(() => preflightDirectorTakeBoundary(analyst, project, project.plan.shots[index], {
    semanticAuthority: current, comparisonModel: reviewer, frameObservations: frames, visualInspection,
  }));
  const packet = decode(directorTakeSourceSemanticRequest({ scope: 'current-shot-source-chronology', currentAuthority: current,
    frameObservations: frames, visualInspection }));
  assert.deepEqual(packet.frameObservations, frames);
  assert.deepEqual(packet.visualInspection.verdicts, visualInspection.verdicts);
  assert.equal(packet.currentAuthority.physicalRequirementAuthority.currentAction, project.plan.shots[index].action);
});
