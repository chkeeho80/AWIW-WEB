import { directorOpeningSourceBinding, directorOpeningRequirementContext } from '../../backend/director-opening-requirements.mjs';
import { buildDirectorOpeningIntentReviewReceipt, directorOpeningIntentReviewInput } from '../../backend/director-opening-intent-review.mjs';
import { unpackDirectorNarrativePlanFacts } from '../../backend/director-narrative-plan.mjs';

// Synthetic proof fixtures exercise immutable source binding and currentness.
// These observation rows are not semantic approval or native quality evidence.
export function bindDirectorOpeningProofFixture(project, shot, evidence, options = {}) {
  evidence.version = 3;
  evidence.sourceBinding = directorOpeningSourceBinding(project, shot);
  if (!project.analysisModelId) throw new TypeError('An approved-opening fixture requires its explicit selected image analyst ID.');
  evidence.actualComparison = { version: 1,
    model: { id: project.analysisModelId, name: project.analysisModelId, provider: 'managed' },
    role: 'image-analyst', visualInputFormat: 'direct', sourceId: evidence.sourceId, sourceHash: evidence.sourceHash };
  for (const actor of evidence.actorStates) {
    actor.evidence ||= evidence.evidenceBindings[actor.id].observedFacts.map(item => item.facts).join('\n');
    delete actor.aspectComparisons;
    if (actor.evidence.length > 300) throw new TypeError('Keep synthetic actor observations within the actual v3 schema bounds.');
  }
  for (const row of [...evidence.actorStates, ...evidence.propStates, ...evidence.sceneStates]) {
    if (!['matches', 'observed'].includes(row.verdict)) throw new TypeError('Do not rewrite a rejected semantic fixture as an observation.');
    row.verdict = 'observed'; delete row.reason;
  }
  const authority = options.authority || { projectId: project.id || '', shotId: shot.id, ...directorOpeningRequirementContext(project, shot) };
  const gate = { expectedMatch: false, sourceId: evidence.sourceId, sourceHash: evidence.sourceHash,
    ...Object.fromEntries(['sourceBinding', 'actualComparison', 'actorStates', 'propStates', 'sceneStates', 'evidenceBindings', 'independentCandidateInventory', 'observableScope']
      .filter(key => evidence[key] !== undefined).map(key => [key, structuredClone(evidence[key])])),
    authority: structuredClone(authority), observation: { frames: [structuredClone(evidence.observation)] } };
  const inspection = options.inspection || { passed: true, sourceId: evidence.sourceId, sourceHash: evidence.sourceHash,
    description: 'Explicit synthetic independent opening observation; no native quality approval.', openingStateGate: gate };
  if (inspection.openingStateGate?.expectedMatch !== false) throw new TypeError('Bind independent intent only to the original pre-intent observation gate.');
  const reviewArgs = { project, task: { id: options.taskId || 'synthetic-opening',
    fingerprint: options.taskFingerprint || 'synthetic-opening-fingerprint', kind: 'opening', shotId: shot.id },
    picture: directorOpeningRequirementContext(project, shot).currentFirstFrame, requiredOpening: authority,
    inspection, references: options.references || [], environmentId: options.environmentId || project.environmentId || 'synthetic-environment',
    candidateImage: options.candidateImage || { sourceId: evidence.sourceId, sourceHash: evidence.sourceHash } };
  evidence.intentReview = buildDirectorOpeningIntentReviewReceipt(reviewArgs,
  options.model || { id: project.analysisModelId, name: 'Synthetic selected image analyst', context: 16384, provider: 'managed', vision: { installed: true }, canAnalyze: true },
  directorOpeningIntentFixtureReply(directorOpeningIntentReviewInput(reviewArgs), options.raw || {
    passed: true, reason: 'Explicit synthetic comparison of current full source and frozen opening observations; no native quality approval.', neededChanges: [] }));
  return evidence;
}

// Synthetic setup summaries retain the complete input as their source authority.
// Keep every explicit negative result and correction supplied by the fixture.
export function directorOpeningIntentFixtureReply(input, decision = {}) {
  if (decision.sourceSetup || decision.observedSetup) return structuredClone(decision);
  const authority = input.sourceAuthority || input.target, observed = unpackDirectorNarrativePlanFacts(input.observedEvidence);
  // Reviewed intent transports its approved first instant rather than replaying
  // archived later source. This literal target is still separate from pixels.
  const candidateTarget = input.reviewedPlanOpening || authority?.reviewedPlanOpening;
  const reviewed = candidateTarget?.source === 'reviewed-production-plan' ? candidateTarget : null;
  const source = [reviewed?.firstPicture?.text, authority?.sourcePassage?.sourceText, authority?.currentAction, authority?.humanDirections?.idea,
    authority?.humanDirections?.script, authority?.humanDirections?.style].find(value => typeof value === 'string' && value.trim());
  const facts = [observed?.frame?.facts, ...(observed?.inventory?.items || []).map(item => item.facts)]
    .find(value => typeof value === 'string' && value.trim());
  if (!source || !facts) throw new TypeError('Synthetic intent replies require actual literal source and independently observed facts.');
  return { sourceSetup: { meaning: 'The complete literal source establishes this synthetic opening setup.' },
    observedSetup: { meaning: 'The independent frozen facts establish the synthetic image setup.' },
    comparison: decision.comparison ?? decision.reason ?? 'Explicit synthetic source and observed setup comparison; no native quality approval.',
    neededChanges: structuredClone(decision.neededChanges || []), passed: decision.passed ?? true };
}

export function decodeDirectorPackedFixture(payload) {
  return unpackDirectorNarrativePlanFacts(payload);
}

