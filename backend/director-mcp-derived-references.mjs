import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmBasis, DIRECTOR_FILM_REVIEW_PROFILE } from './director-mcp-film-policy.mjs';

const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const copy = value => structuredClone(value);
const fail = () => Object.assign(Error('A used derived reference no longer matches its reviewed source placement. Preserve its cached image and prepare a current reference before generation.'),
  { statusCode: 409, code: 'director_external_derived_reference_stale' });
const selectedSources = snapshot => [...new Set([snapshot.scene?.settings?.sourceId, snapshot.scene?.settings?.lastSourceId,
  snapshot.scene?.settings?.guideSourceId, ...(snapshot.scene?.settings?.referenceSourceIds || [])].filter(Boolean))];

/** Current, used generation dependencies only; cache files are never modified. */
export function directorDerivedReferenceDependencies(project, { shotId, sourceIds }) {
  if (!id(shotId) || !Array.isArray(sourceIds) || sourceIds.some(value => !id(value)) || new Set(sourceIds).size !== sourceIds.length) throw fail();
  const records = project.authoring?.derivedReferences || [], placements = project.authoring?.film?.placements || [], shots = project.plan?.shots || [];
  const targetIndex = shots.findIndex(shot => shot.id === shotId), target = shots[targetIndex];
  const dependencies = [];
  for (const sourceId of sourceIds) {
    const recorded = records.filter(value => value.sourceId === sourceId);
    if (!recorded.length) continue;
    const matching = recorded.filter(value => value.targetShotId === shotId && target?.referenceIds?.includes(value.referenceId));
    if (matching.length !== 1) throw fail();
    const value = matching[0], placement = placements.find(item => item.id === value.placementId);
    const sourceIndex = shots.findIndex(shot => shot.id === placement?.shotId);
    const receipt = (project.authoring.referenceReceipts || []).find(item => item.sourceId === sourceId && item.environmentId === project.environmentId);
    if (targetIndex < 0 || sourceIndex < 0 || sourceIndex >= targetIndex || value.environmentId !== project.environmentId
      || value.dependencyPurpose !== 'generation-visual-reference' || !placement || placement.operationId !== value.operationId
      || placement.sourceRevision !== value.sourceRevision || placement.sourceIn !== value.sourceIn || placement.sourceOut !== value.sourceOut
      || !sha(value.sourceRevision) || !sha(value.revision) || !sha(value.basisFingerprint) || !Array.isArray(value.reviewIds) || !value.reviewIds.length
      || value.reviewIds.some(reviewId => !id(reviewId)) || !['start', 'end'].includes(value.edge) || !Number.isSafeInteger(value.frameIndex) || value.frameIndex < 0
      || !Number.isFinite(value.time) || value.time < 0 || value.time >= value.sourceOut || !receipt || receipt.revision !== value.revision
      || !project.references?.some(item => item.id === value.referenceId && item.sourceId === sourceId)) throw fail();
    const currentBasis = directorFilmBasis(project, { target: { kind: 'placement', placementId: placement.id }, source: placement.source,
      sourceRevision: placement.sourceRevision, range: { start: placement.sourceIn, end: placement.sourceOut }, shot: shots[sourceIndex] });
    if (currentBasis !== value.basisFingerprint) throw fail();
    dependencies.push({ ...Object.fromEntries(['referenceId', 'sourceId', 'environmentId', 'targetShotId', 'placementId', 'operationId',
      'sourceRevision', 'sourceIn', 'sourceOut', 'edge', 'revision', 'frameIndex', 'time', 'reviewIds', 'basisFingerprint', 'dependencyPurpose']
      .map(key => [key, copy(value[key])])), source: copy(placement.source) });
  }
  return { dependencies, fingerprint: digest(dependencies) };
}

export function assertDirectorDerivedReferenceSnapshotIntegrity(snapshot) {
  const dependencies = snapshot.derivedReferenceDependencies;
  if (dependencies === undefined && snapshot.derivedReferenceFingerprint === undefined) return;
  if (!Array.isArray(dependencies) || !sha(snapshot.derivedReferenceFingerprint) || digest(dependencies) !== snapshot.derivedReferenceFingerprint) throw fail();
  for (const dependency of dependencies) {
    const receipt = snapshot.sourceReceipts?.find(item => item.sourceId === dependency.sourceId && item.environmentId === snapshot.environmentId);
    if (!receipt || receipt.revision !== dependency.revision || receipt.dependencyFingerprint !== digest(dependency)
      || dependency.targetShotId !== snapshot.shotId || !selectedSources(snapshot).includes(dependency.sourceId)) throw fail();
  }
}
export function directorDerivedReferenceSnapshotCurrent(project, snapshot) {
  try {
    assertDirectorDerivedReferenceSnapshotIntegrity(snapshot);
    const current = directorDerivedReferenceDependencies(project, { shotId: snapshot.shotId, sourceIds: selectedSources(snapshot) });
    if (snapshot.derivedReferenceFingerprint === undefined) return current.dependencies.length === 0;
    return current.fingerprint === snapshot.derivedReferenceFingerprint;
  } catch { return false; }
}
export function assertDirectorDerivedReferenceSnapshotCurrent(project, snapshot) {
  if (!directorDerivedReferenceSnapshotCurrent(project, snapshot)) throw fail();
}

// The pure placement digest cannot observe a newer saved failure. The SQLite
// owner supplies its latest exact-basis visual judgment inside admission/dispatch.
export function directorDerivedReferenceReviewsCurrent(project, snapshot, readLatestReview) {
  try {
    return (snapshot.derivedReferenceDependencies || []).every(dependency => {
      const placement = project.authoring?.film?.placements?.find(item => item.id === dependency.placementId);
      const shot = project.plan?.shots?.find(item => item.id === placement?.shotId);
      if (!placement || !shot || typeof readLatestReview !== 'function') return false;
      const review = readLatestReview({ projectId: project.id, placementId: placement.id, basisFingerprint: dependency.basisFingerprint });
      const wanted = ['visual-integrity', 'intended-action', ...(shot.characterIds?.length ? ['identity-and-cast'] : [])];
      return review?.profileVersion === DIRECTOR_FILM_REVIEW_PROFILE && review.basisFingerprint === dependency.basisFingerprint
        && wanted.every(id => review.items?.find(item => item.id === id)?.result === 'pass');
    });
  } catch { return false; }
}
