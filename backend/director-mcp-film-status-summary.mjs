import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const boolean = value => typeof value === 'boolean' ? value : null;
const token = (value, maximum = 64) => typeof value === 'string' && new RegExp('^[A-Za-z0-9_-]{1,' + maximum + '}$').test(value) ? value : null;
const plain = value => value && typeof value === 'object' && !Array.isArray(value);

/** A small leading index of the final owner response, never another readiness
 * or review authority. Unknown facts stay null; the detailed records remain. */
export function directorFilmStatusSummary(state, { reviewTargets } = {}) {
  const workflow = state?.workflow, coverage = workflow?.productionCoverage, reference = coverage?.visualReferenceReuse;
  const current = state?.currentOutput?.valid === true && workflow?.currentSnapshot === true && state?.workflowInspection?.status !== 'unavailable';
  const retained = current && coverage?.applicable === true && coverage.complete === true
    && reference?.kind === 'retained-progressive-visual-reference' && reference.projectId === state.projectId
    && reference.projectRevision === state.projectRevision && reference.currentOperationId === state.currentRenderOperationId
    && reference.identity?.identical === true && reference.actualAiPerception === false && reference.currentViewingInherited === false
    && reference.audioVerified === false && reference.audiovisualVerified === false && reference.wholeReviewCopied === false
    && Array.isArray(coverage.sceneRefs) && Array.isArray(coverage.connectionRefs);
  let audio = null, audiovisual = null;
  const unverified = state?.reviewSummary?.unverified, unverifiedCount = integer(state?.reviewSummary?.unverifiedCount);
  if (current && Array.isArray(reviewTargets) && Array.isArray(unverified) && unverifiedCount !== null
    && unverified.length === unverifiedCount && state.reviewSummary.unverifiedTruncated !== true) {
    audio = 0; audiovisual = 0;
    for (const row of unverified) {
      if (!['not-evaluated', 'uncertain', 'unknown'].includes(row.result)) continue;
      const target = reviewTargets.find(target => digest(target.target) === digest(row.target));
      const item = target?.profile?.items?.find(item => item.reviewer === 'observer'
        && row.id === digest(target.target).slice(0, 12) + ':' + item.id);
      if (!item) { audio = null; audiovisual = null; break; }
      const modalities = item.modalities || [item.modality];
      if (modalities.includes('audio')) audio += 1;
      if (modalities.includes('audiovisual')) audiovisual += 1;
    }
  }
  const next = workflow?.next, kinds = new Map();
  if (Array.isArray(next?.items)) for (const item of next.items) {
    const kind = token(item?.kind) || 'unknown'; kinds.set(kind, (kinds.get(kind) || 0) + 1);
  }
  const production = workflow?.production;
  const summary = { schemaVersion: 1, projectId: token(state?.projectId, 200), projectRevision: integer(state?.projectRevision), editVersion: integer(state?.editVersion),
    fileReady: boolean(state?.fileReady), completed: boolean(state?.completed), productionReady: boolean(state?.productionReady),
    reviewComplete: boolean(state?.reviewComplete), recordedCompleted: boolean(state?.recordedCompleted), currentSnapshot: boolean(workflow?.currentSnapshot),
    phase: token(state?.continuation?.phase),
    retainedVisual: { verified: Boolean(retained), sceneCount: retained ? coverage.sceneRefs.length : null, connectionCount: retained ? coverage.connectionRefs.length : null,
      originalJudgmentOnly: retained ? true : null, noNewPerception: retained ? true : null,
      audioVerified: retained ? false : null, audiovisualVerified: retained ? false : null },
    audioUnverifiedCount: audio, audiovisualUnverifiedCount: audiovisual,
    nextGenerationInputPresent: workflow?.currentSnapshot === true && plain(production) && Object.hasOwn(production, 'nextGenerationInput') ? production.nextGenerationInput !== null && production.nextGenerationInput !== undefined : null,
    next: { total: integer(next?.total), returned: integer(next?.returned), truncated: boolean(next?.truncated),
      kindCounts: [...kinds].slice(0, 8).map(([kind, count]) => ({ kind, count })), kindCountsTruncated: kinds.size > 8,
      kindCountScope: 'returned-actions-only' } };
  // Keep this prefix small even as future owners add more action kinds. This
  // does not trim or relax the existing complete Film response or its limits.
  while (Buffer.byteLength(JSON.stringify(summary), 'utf8') > 1800 && summary.next.kindCounts.length) {
    summary.next.kindCounts.pop(); summary.next.kindCountsTruncated = true;
  }
  return summary;
}
