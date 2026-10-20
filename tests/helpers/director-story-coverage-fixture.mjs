import { unpackDirectorPlanSemanticReviewFacts } from '../../backend/director-plan-semantic-review.mjs';

// Explicit lifecycle transport output, never evidence of native meaning or
// pixels. Individual negative tests override its typed source/Plan comparison.
export function directorStoryCoverageFixture(args) {
  const item = args.schema.properties?.checks?.items;
  if (!item?.properties?.sourceRef && !item?.oneOf?.some(branch => branch.properties?.sourceRef)) return undefined;
  const request = unpackDirectorPlanSemanticReviewFacts(JSON.parse(args.messages.at(-1).content));
  const binding = request.storyCoverage;
  return { checks: Object.entries(binding.sourceFields).map(([sourceRef, source]) => ({ sourceRef,
    verdict: 'covered', requiredMeaning: 'The explicit lifecycle fixture realizes this complete original requirement.',
    planRefs: Object.entries(binding.planFields).filter(([, field]) => source.kind !== 'conclusion'
      || field.shotId === binding.finalShotId).slice(0, 3).map(([ref]) => ref),
    ...(source.kind === 'conclusion' ? { finalPlanRef: Object.keys(binding.planFields)
      .find(ref => binding.planFields[ref].shotId === binding.finalShotId) } : {}),
    explanation: 'Explicit mocked source-to-Plan comparison for lifecycle propagation; no native or visual approval.',
    repairShotIds: [], repairDirection: '' })), summary: 'Explicit mocked whole-story coverage; no native or pixel approval.' };
}
