import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorMaterialPreparation, directorShotMaterials } from './director-mcp-materials.mjs';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const text = maximum => z.string().max(maximum).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/).refine(value => value.trim().length > 0);
const range = z.strictObject({ start: z.number().finite().min(0), end: z.number().finite().positive() }).refine(value => value.end > value.start);
const reference = z.strictObject({ referenceId: id, sourceRevision: hash.nullable(), criteriaFingerprint: hash,
  evidenceId: z.uuid().nullable(), partIndices: z.array(z.number().int().min(0).max(2047)).max(16) });
const previous = z.strictObject({ shotId: id, operationId: z.uuid(), sourceRevision: hash, range, reviewId: z.uuid(),
  evidenceIds: z.array(z.uuid()).min(1).max(64) });
export const directorMcpIdentityComparisonsSchema = z.array(z.strictObject({
  subjectId: id, kind: z.enum(['character', 'location', 'object', 'prop', 'style']).optional(),
  expectedStableTraits: z.array(text(2400)).max(16).optional(),
  expectedState: z.strictObject({ id, description: text(1600) }).nullable().optional(),
  references: z.array(reference).max(18).optional(), previous: previous.nullable().optional(),
  observed: text(4000), result: z.enum(['match', 'mismatch', 'uncertain']),
  differences: z.array(text(1000)).max(24).optional(), intendedStateChange: text(2000).optional(),
  traits: z.array(z.strictObject({ index: z.number().int().min(0).max(15), observed: text(2400),
    result: z.enum(['match', 'mismatch', 'uncertain']) })).max(16).optional(),
})).max(64);
const copy = value => structuredClone(value);
const invalid = (field, reason) => Object.assign(Error('Compare every current scene subject against its exact saved traits, references and applicable preceding result.'),
  { statusCode: 409, code: 'director_identity_comparison_invalid', identityIssue: { field, reason,
    nextAction: reason.startsWith('scope-correction-') ? 'correct-shot-scope-then-reassess-current-evidence'
      : 'Read the current comparisonContext, inspect the issued current/reference/preceding parts, and retain mismatch or uncertainty instead of declaring identity pass.' } });
const exact = (left, right) => left === undefined || right === undefined ? left === right : digest(left) === digest(right);
const referencePin = item => ({ referenceId: item.referenceId, sourceRevision: item.sourceRevision,
  criteriaFingerprint: item.criteriaFingerprint, evidenceId: item.evidenceId || null, partIndices: copy(item.partIndices || []) });

/** Pure projection of authored comparisons, not image recognition or proof of
 * viewing. The owner must validate current target bytes and issued evidence. */
export function directorIdentityComparisonContext(project, resolved, options = {}) {
  const shot = resolved.shot;
  if (!shot || !['candidate', 'placement'].includes(resolved.target?.kind)) return null;
  const preparation = directorMaterialPreparation(project, shot.id, options);
  const subjects = directorShotMaterials(project, shot);
  const index = project.plan.shots.findIndex(item => item.id === shot.id);
  const selections = project.authoring?.production?.selections || [];
  const compared = subjects.map(subject => {
    let earlier = null;
    for (let at = index - 1; at >= 0; at--) {
      const earlierShot = project.plan.shots[at];
      if (!directorShotMaterials(project, earlierShot).some(item => item.id === subject.id && item.kind === subject.kind)) continue;
      earlier = selections.find(item => item.shotId === earlierShot.id && item.action === 'keep') || null;
      if (earlier) break;
    }
    const previousPin = earlier ? { shotId: earlier.shotId, operationId: earlier.operationId, sourceRevision: earlier.sourceRevision,
      range: copy(earlier.range), reviewId: earlier.assessment?.reviewId,
      evidenceIds: copy(earlier.assessment?.temporalEvidenceIds || []) } : null;
    return { subjectId: subject.id, kind: subject.kind, name: subject.name,
      expectedStableTraits: copy(subject.stableTraits),
      expectedState: subject.stateId ? { id: subject.stateId, description: subject.stateDescription } : null,
      references: preparation.references.filter(item => subject.referenceIds.includes(item.referenceId)).map(referencePin),
      referencePolicy: subject.referencePolicy, referenceReady: preparation.references.filter(item => subject.referenceIds.includes(item.referenceId)).every(item => item.ready)
        && (subject.referencePolicy === 'not-required' || subject.referenceIds.length > 0),
      previous: previousPin, previousSource: earlier ? copy(earlier.source) : null,
      previousOwnerValidationRequired: Boolean(earlier) };
  });
  const context = { schemaVersion: 1, projectId: project.id, environmentId: project.environmentId, shotId: shot.id,
    target: copy(resolved.target), source: copy(resolved.source), sourceRevision: resolved.sourceRevision, range: copy(resolved.range),
    subjects: compared, actorScope: 'authenticated-actor-not-proof-of-perception', perceptionVerifiedByServer: false,
    instruction: 'Quote the exact stable traits/state and source pins; compare their visible identity and deliberate state changes in the current ordered result. A different cut or camera does not require the same composition. Check whether each planned subject belongs in this scene before treating its absence as a defect. A later introduction may require a reasoned shot-scope correction and a linked current reassessment, never an invented match.' };
  return { ...context, fingerprint: digest(context), traitGuide: compared.map(subject => ({ subjectId: subject.subjectId,
    traits: subject.expectedStableTraits.map((expected, index) => ({ index, expected, readOnly: true })) })),
    observationTemplate: compared.map(subject => ({ subjectId: subject.subjectId,
    observed: null, result: null, differences: [], intendedStateChange: null,
    traits: subject.expectedStableTraits.map((_, index) => ({ index, observed: null, result: null })) })) };
}

/** Validation concerns claim consistency and provenance only. It does not decide
 * whether a described polygon, face or location is really present in pixels.
 * validatePreviousSelection must probe and verify the exact current kept review
 * and this actor's issued preceding end parts, then return the same pinned refs. */
export async function validateDirectorIdentityComparisons(project, input, { context, validatePreviousSelection, actor } = {}) {
  const identityResult = input.items?.find(item => item.id === 'identity-and-cast')?.result;
  if (!context || !context.subjects.length) {
    if (input.identityComparisons?.length) throw invalid('identityComparisons', 'no-current-scene-subjects');
    return [];
  }
  const current = directorIdentityComparisonContext(project, { shot: project.plan?.shots?.find(item => item.id === context.shotId),
    target: context.target, source: context.source, sourceRevision: context.sourceRevision, range: context.range }, { actor });
  if (!exact(current, context)) throw invalid('comparisonContext', 'criteria-or-reference-basis-changed');
  if (identityResult !== 'pass' && input.identityComparisons === undefined) return [];
  const parsed = directorMcpIdentityComparisonsSchema.safeParse(input.identityComparisons);
  if (!parsed.success) throw invalid('identityComparisons', 'complete-structured-comparisons-required');
  const rows = parsed.data;
  if (identityResult === 'pass' && rows.length !== context.subjects.length || new Set(rows.map(item => item.subjectId)).size !== rows.length)
    throw invalid('identityComparisons', 'exact-current-subject-coverage-required');
  const normalized = [];
  for (const item of rows) {
    const expected = context.subjects.find(subject => subject.subjectId === item.subjectId && (item.kind === undefined || subject.kind === item.kind));
    if (!expected) throw invalid('identityComparisons.subjectId', 'unknown-current-subject');
    if (identityResult === 'pass' && ['object', 'prop'].includes(expected.kind) && !expected.expectedStableTraits.length)
      throw invalid('story.materials.stableTraits', 'explicit-stable-traits-preparation-required');
    if (item.expectedStableTraits !== undefined && !exact(item.expectedStableTraits, expected.expectedStableTraits)
      || item.expectedState !== undefined && !exact(item.expectedState, expected.expectedState))
      throw invalid('identityComparisons.expectedStableTraits', 'authored-identity-or-state-mismatch');
    if (item.references !== undefined && (new Set(item.references.map(row => row.referenceId)).size !== item.references.length
      || item.references.some(row => !expected.references.some(pin => exact(pin, row)))))
      throw invalid('identityComparisons.references', 'reference-source-or-criteria-mismatch');
    if (item.previous !== undefined && !exact(item.previous, expected.previous)) throw invalid('identityComparisons.previous', 'preceding-selection-mismatch');
    if (item.traits && (new Set(item.traits.map(trait => trait.index)).size !== item.traits.length
      || item.traits.some(trait => trait.index >= expected.expectedStableTraits.length)))
      throw invalid('identityComparisons.traits', 'unknown-or-repeated-stable-trait');
    if (identityResult === 'pass' && (!expected.referenceReady || item.result !== 'match'
      || item.references !== undefined && !exact(item.references, expected.references)
      || !item.intendedStateChange || !Array.isArray(item.differences)
      || expected.expectedStableTraits.length !== (item.traits || []).length || item.traits?.some(trait => trait.result !== 'match')))
      throw invalid('items.identity-and-cast', 'identity-pass-contradicts-comparison-or-missing-basis');
    if (expected.previous && (identityResult === 'pass' || item.previous)) {
      if (!previous.safeParse(expected.previous).success || typeof validatePreviousSelection !== 'function')
        throw invalid('identityComparisons.previous', 'preceding-owner-validation-required');
      const request = { projectId: project.id, environmentId: project.environmentId, ...copy(expected.previous), source: copy(expected.previousSource), actor };
      const checked = await validatePreviousSelection(request);
      const pinned = Object.fromEntries(['shotId', 'operationId', 'sourceRevision', 'range', 'reviewId', 'evidenceIds'].map(key => [key, checked?.[key]]));
      if (checked?.valid !== true || !exact(pinned, expected.previous) || !exact(checked.source, expected.previousSource))
        throw invalid('identityComparisons.previous', 'preceding-source-review-or-issuance-changed');
    }
    normalized.push({ ...copy(item), kind: expected.kind, expectedStableTraits: copy(expected.expectedStableTraits), expectedState: copy(expected.expectedState),
      references: copy(expected.references), previous: copy(expected.previous),
      basisAuthority: 'server-owned-current-comparison-context-not-client-entered-pins',
      previousOwnerValidated: Boolean(expected.previous && (identityResult === 'pass' || item.previous)) });
  }
  return normalized.map(row => ({ ...row, comparisonFingerprint: context.fingerprint,
    claimAuthority: 'client-observation-against-pinned-authored-basis', perceptionVerifiedByServer: false }));
}

/** A narrow correction of an uncertain, wrongly included future material. This
 * links two immutable judgments; it neither edits the old observation nor
 * recognizes pixels. Existing media/evidence/guidance validation is still
 * required by the review owner before this receipt can be stored. */
export function directorIdentityScopeResolutions(project, resolved, input, { context, comparisons, previousReviews, currentBasis, actorKey, currentProfile, scopeChanges } = {}) {
  if (!context || !['candidate', 'placement'].includes(resolved.target?.kind)
    || input.items?.find(item => item.id === 'identity-and-cast')?.result !== 'pass') return [];
  const latest = new Set(), observations = previousReviews.filter(review => {
    if (review.projectId !== project.id || !exact(review.target, resolved.target) || !exact(review.source, resolved.source)
      || review.sourceRevision !== resolved.sourceRevision || !exact(review.range, resolved.range) || review.basisFingerprint === currentBasis) return false;
    const identity = review.items.find(item => item.id === 'identity-and-cast');
    if (!identity || !['uncertain', 'fail'].includes(identity.result)) return false;
    if (identity.result === 'fail') return true; // A later uncertain must never hide a failure.
    if (latest.has(review.basisFingerprint)) return false;
    latest.add(review.basisFingerprint); return true;
  });
  const currentSubjects = new Map(context.subjects.map(item => [item.subjectId, item]));
  const receipts = [];
  for (const review of observations) {
    const oldComparisons = review.identityComparison?.items || [];
    const removed = oldComparisons.filter(item => !currentSubjects.has(item.subjectId));
    if (!removed.length) continue;
    const repair = input.repairs?.find(item => item.judgmentId === review.id);
    const decision = repair?.decisions.find(item => item.defectId === 'identity-and-cast');
    if (!repair || !decision) throw invalid('repairs', 'scope-correction-link-required');
    const automaticReady = (profile, items, prior = false) => profile?.items.every(item => {
      const result = items.find(row => row.id === item.id)?.result;
      return item.id === 'identity-and-cast' && prior ? result === 'uncertain'
        : item.reviewer === 'observer' ? result !== 'fail' : result === 'pass';
    });
    const shotIndex = project.plan.shots.findIndex(item => item.id === resolved.shot.id);
    const actorMatches = actorKey(review.actor) === actorKey();
    const removedIds = new Set(removed.map(item => item.subjectId));
    const oldUnknown = oldComparisons.filter(item => item.result === 'uncertain');
    const remaining = oldComparisons.filter(item => !removedIds.has(item.subjectId));
    const change = scopeChanges(review);
    const referenceCriteria = entries => entries.map(({ referenceId, sourceRevision, criteriaFingerprint }) => ({ referenceId, sourceRevision, criteriaFingerprint }));
    const eligible = change.verified && actorMatches && decision.chosenAction === 'reuse' && decision.reason?.trim()
      && automaticReady(review.profile, review.items, true)
      && automaticReady(currentProfile, input.items)
      && !oldComparisons.some(item => item.result === 'mismatch' || item.traits?.some(trait => trait.result === 'mismatch'))
      && context.subjects.length > 0 && oldUnknown.length === removed.length
      && removed.every(item => item.result === 'uncertain')
      && remaining.length === context.subjects.length && remaining.every(item => {
        const now = currentSubjects.get(item.subjectId);
        return now && item.kind === now.kind && exact(item.expectedStableTraits, now.expectedStableTraits)
          && exact(item.expectedState, now.expectedState) && exact(referenceCriteria(item.references), referenceCriteria(now.references)) && exact(item.previous, now.previous);
      })
      && removed.every(item => {
        const material = project.story?.materials?.find(row => row.id === item.subjectId);
        return material && ['object', 'prop', 'style'].includes(item.kind) && material.kind === item.kind
          && exact(material.stableTraits, item.expectedStableTraits)
          && project.plan.shots.slice(shotIndex + 1).some(shot => shot.materialIds?.includes(item.subjectId));
      })
      && context.subjects.every(subject => comparisons.some(item => item.subjectId === subject.subjectId && item.result === 'match'));
    if (!eligible) throw invalid('repairs', 'scope-correction-not-established');
    receipts.push({ judgmentId: review.id, previousBasisFingerprint: review.basisFingerprint, currentBasisFingerprint: currentBasis,
      source: copy(resolved.source), sourceRevision: resolved.sourceRevision, range: copy(resolved.range),
      removedSubjectIds: [...removedIds], reason: decision.reason,
      planPatchRequestIds: copy(change.requestIds), criteriaChangeAuthority: 'journaled-current-shot-material-binding-only',
      authority: 'current-scene-scope-reassessment-not-source-repair', perceptionVerifiedByServer: false });
  }
  return receipts;
}
