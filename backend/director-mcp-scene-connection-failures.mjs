import * as z from 'zod/v4';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const uuid = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const text = z.string().min(1).max(4000).refine(value => value.trim().length > 0);
const planFields = ['left.startState', 'left.action', 'left.endState', 'left.connection', 'left.locationId', 'left.beatId',
  'right.startState', 'right.action', 'right.endState', 'right.connection', 'right.locationId', 'right.beatId',
  'leftEvent.cause', 'leftEvent.result', 'rightEvent.cause', 'rightEvent.result'];
export const directorMcpConnectionResolutionsSchema = z.array(z.strictObject({
  judgmentId: uuid, itemId: z.string().min(1).max(240), failureDigest: z.string().regex(/^[a-f0-9]{64}$/),
  resolution: z.enum(['repaired', 'intentional-change-not-applicable']), reason: text, before: text, after: text,
  planChange: z.strictObject({ field: z.enum(planFields), before: z.string().max(4000), after: z.string().max(4000) }).optional(),
})).min(1).max(64);
const copy = value => structuredClone(value);
const at = (value, path) => path.split('.').reduce((entry, key) => entry?.[key], value) ?? '';
const same = (left, right) => digest(left ?? null) === digest(right ?? null);
const issue = (field, reason) => Object.assign(Error('Preserve and address every applicable failed connection item before recording a new pass. Read the exact unresolved failure and current source comparison.'),
  { statusCode: 409, code: 'director_scene_connection_invalid', connectionIssue: { field, reason,
    nextAction: 'read-unresolved-connection-failures-and-submit-exact-reassessment-links' } });

export function directorSceneConnectionFailureScope(project, resolved) {
  if (!resolved.connection) return null;
  const connection = resolved.connection;
  const scene = shot => Object.fromEntries(['id', 'startState', 'action', 'endState', 'connection', 'locationId', 'beatId'].map(key => [key, copy(shot[key] ?? '')]));
  const event = shot => { const beat = project.story?.beats?.find(item => item.id === shot.beatId);
    return { cause: beat?.cause || '', result: beat?.result || '' }; };
  return { schemaVersion: 1, leftShotId: connection.leftShot.id, rightShotId: connection.rightShot.id,
    left: scene(connection.leftShot), right: scene(connection.rightShot), leftEvent: event(connection.leftShot), rightEvent: event(connection.rightShot),
    usedRanges: { left: copy(connection.transitionPlanContext.leftUsedRange), right: copy(connection.transitionPlanContext.rightUsedRange) } };
}

export function directorSceneConnectionUnresolved({ reviews, scope, current, legacyShotId = () => null }) {
  if (!scope) return [];
  // Reworded criteria, different evidence windows and replacement candidates do
  // not erase a defect of the same story connection. Other scenes stay scoped.
  const related = reviews.filter(review => review.target?.kind === 'scene-connection'
    && (review.connectionScope?.rightShotId || legacyShotId(review)) === scope.rightShotId);
  const failures = related.flatMap(review => review.items.filter(item => item.result === 'fail').map(item => ({
    judgmentId: review.id, itemId: item.id, failureDigest: digest({ judgmentId: review.id, item, source: review.source,
      sourceRevision: review.sourceRevision, range: review.range, basisFingerprint: review.basisFingerprint,
      connectionObservation: review.connectionObservation || null, connectionScope: review.connectionScope || null }),
    observed: item.observed, ...(item.reason ? { reason: item.reason } : {}), basisFingerprint: review.basisFingerprint,
    source: copy(review.source), sourceRevision: review.sourceRevision, range: copy(review.range),
    dimensions: (review.connectionObservation?.checks || []).filter(check => ['mismatch', 'uncertain'].includes(check.result)).map(check => check.dimension),
    checks: copy(review.connectionObservation?.checks || []),
    scope: copy(review.connectionScope || null),
  })));
  return failures.filter(failure => !related.some(review => current && review.basisFingerprint === current.basisFingerprint
    && review.sourceRevision === current.sourceRevision && same(review.source, current.source)
    && review.connectionFailureResolution?.schemaVersion === 1
    && review.connectionFailureResolution.items.some(link => link.judgmentId === failure.judgmentId && link.itemId === failure.itemId
      && link.failureDigest === failure.failureDigest && link.currentSourceRevision === review.sourceRevision
      && link.currentBasisFingerprint === review.basisFingerprint && review.items.some(item => item.id === failure.itemId && item.result === 'pass'))));
}

export function directorSceneConnectionFailureContext(failures, scope) {
  return { total: failures.length, returned: Math.min(failures.length, 64), truncated: failures.length > 64,
    items: failures.slice(0, 64).map(entry => ({ ...copy(entry),
      availablePlanChanges: entry.scope ? planFields.filter(field => at(entry.scope, field) !== at(scope, field))
        .map(field => ({ field, before: at(entry.scope, field), after: at(scope, field) })) : [],
      readReference: { judgmentId: entry.judgmentId } })),
    instruction: 'An uncertain observation does not erase a fail. Address every listed failed item explicitly on the current exact pair. Actual source/use changes alone do not resolve it. Retain the original judgment; links establish reassessment provenance, not server perception.',
    ...(failures.length > 64 ? { nextAction: 'read-complete-review-history-before-reassessment' } : {}),
    perceptionVerifiedByServer: false };
}

export function validateDirectorConnectionFailureResolutions({ input, resolved, scope, failures }) {
  if (!resolved.connection) { if (input.connectionResolutions) throw issue('connectionResolutions', 'wrong-review-target'); return null; }
  const passes = input.items.filter(item => item.result === 'pass');
  if (!passes.length) { if (input.connectionResolutions) throw issue('connectionResolutions', 'resolution-requires-current-pass'); return null; }
  if (!failures.length) { if (input.connectionResolutions) throw issue('connectionResolutions', 'no-matching-unresolved-failure'); return null; }
  if (failures.length > 64) throw issue('connectionResolutions', 'failure-list-limit');
  const links = input.connectionResolutions || [];
  if (links.length !== failures.length) throw issue('connectionResolutions', 'unresolved-failure-links-required');
  const seen = new Set(), items = [];
  for (const link of links) {
    const key = link.judgmentId + ':' + link.itemId;
    if (seen.has(key)) throw issue('connectionResolutions', 'duplicate-failure-link'); seen.add(key);
    const failure = failures.find(item => item.judgmentId === link.judgmentId && item.itemId === link.itemId);
    if (!failure || link.failureDigest !== failure.failureDigest) throw issue('connectionResolutions', 'failure-reference-mismatch');
    if (link.before !== failure.observed) throw issue('connectionResolutions', 'original-observation-mismatch');
    if (!passes.some(item => item.id === failure.itemId)) throw issue('connectionResolutions', 'failed-item-not-reassessed');
    const changedSource = ['left', 'right'].some(side => !same(failure.source?.[side]?.source, resolved.source[side].source)
      || failure.source?.[side]?.sourceRevision !== resolved.source[side].sourceRevision);
    // Old pair receipts retain comparison windows, not necessarily the actual
    // whole selected uses. Changing a window is no proof that an edit repaired
    // an old source defect; keep that historical uncertainty rather than infer.
    const changedUse = Boolean(failure.scope && !same(failure.scope.usedRanges, scope.usedRanges));
    const planChange = link.planChange;
    if (link.resolution === 'repaired') {
      if (!changedSource && !changedUse) throw issue('connectionResolutions', 'actual-repair-change-required');
      if (planChange) throw issue('connectionResolutions.planChange', 'unexpected-plan-change');
    } else {
      if (!failure.scope || !planChange || !planFields.includes(planChange.field)
        || at(failure.scope, planChange.field) === at(scope, planChange.field)
        || planChange.before !== at(failure.scope, planChange.field) || planChange.after !== at(scope, planChange.field))
        throw issue('connectionResolutions.planChange', 'exact-related-plan-change-required');
      const dimensions = failure.dimensions.length ? failure.dimensions : ['story', 'time', 'place', 'mood', 'action'];
      if (dimensions.some(dimension => !input.connectionObservations?.checks.some(check => check.dimension === dimension
        && check.result === 'intended-change' && check.intendedChange?.trim())))
        throw issue('connectionResolutions', 'intended-change-comparison-required');
    }
    items.push({ ...copy(link), currentSourceRevision: resolved.sourceRevision, currentBasisFingerprint: input.basisFingerprint,
      actualSourceChanged: changedSource, actualUsedRangeChanged: changedUse,
      validation: 'exact-failure-link-and-declared-reassessment-not-server-perception' });
  }
  return { schemaVersion: 1, items, perceptionVerifiedByServer: false };
}
