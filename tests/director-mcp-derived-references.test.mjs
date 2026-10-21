import test from 'node:test';
import assert from 'node:assert/strict';
import { directorDerivedReferenceDependencies, directorDerivedReferenceSnapshotCurrent,
  assertDirectorDerivedReferenceSnapshotCurrent, assertDirectorDerivedReferenceSnapshotIntegrity, directorDerivedReferenceReviewsCurrent } from '../backend/director-mcp-derived-references.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';
import { directorFilmBasis, DIRECTOR_FILM_REVIEW_PROFILE } from '../backend/director-mcp-film-policy.mjs';

const sha = n => n.toString(16).padStart(64, '0');
function fixture() {
  const dependency = { referenceId: 'derived-reference', sourceId: 'edit_cached_frame', environmentId: 'env', targetShotId: 'target-shot', placementId: 'source-placement',
    operationId: 'source-operation', sourceRevision: sha(1), sourceIn: .1, sourceOut: .53, edge: 'end', revision: sha(2), frameIndex: 12, time: .5,
    reviewIds: ['review-one'], basisFingerprint: sha(3), dependencyPurpose: 'generation-visual-reference' };
  const source = { kind: 'job', environmentId: 'env', promptId: 'native-source', fileIndex: 0 };
  const project = { environmentId: 'env', plan: { shots: [{ id: 'source-shot' }, { id: 'target-shot', referenceIds: ['derived-reference'] }] },
    references: [{ id: 'derived-reference', sourceId: 'edit_cached_frame' }],
    authoring: { referenceReceipts: [{ sourceId: 'edit_cached_frame', environmentId: 'env', revision: sha(2) }], derivedReferences: [dependency],
      film: { placements: [{ id: 'source-placement', shotId: 'source-shot', operationId: 'source-operation', sourceRevision: sha(1), sourceIn: .1, sourceOut: .53, source }] } } };
  dependency.basisFingerprint = directorFilmBasis(project, { target: { kind: 'placement', placementId: 'source-placement' }, source, sourceRevision: sha(1),
    range: { start: .1, end: .53 }, shot: project.plan.shots[0] });
  const derived = directorDerivedReferenceDependencies(project, { shotId: 'target-shot', sourceIds: ['edit_cached_frame'] });
  const snapshot = { shotId: 'target-shot', environmentId: 'env', scene: { settings: { referenceSourceIds: ['edit_cached_frame'] } },
    derivedReferenceDependencies: derived.dependencies, derivedReferenceFingerprint: derived.fingerprint,
    sourceReceipts: [{ ...project.authoring.referenceReceipts[0], dependencyFingerprint: digest(derived.dependencies[0]) }] };
  return { project, snapshot };
}

test('only used derived references enter the immutable dependency fingerprint and ordinary references stay compatible', () => {
  const { project, snapshot } = fixture();
  assert.equal(directorDerivedReferenceSnapshotCurrent(project, snapshot), true);
  assert.equal(snapshot.derivedReferenceDependencies[0].source.promptId, 'native-source');
  project.authoring.derivedReferences.push({ sourceId: 'unused-old-cache', sourceOut: 0 });
  assert.equal(directorDerivedReferenceSnapshotCurrent(project, snapshot), true);
  const ordinary = directorDerivedReferenceDependencies(project, { shotId: 'target-shot', sourceIds: ['ordinary-image'] });
  assert.deepEqual(ordinary.dependencies, []); assert.equal(ordinary.fingerprint, digest([]));
  assert.equal(directorDerivedReferenceSnapshotCurrent(project, { shotId: 'target-shot', scene: { settings: {} } }), true);
});

test('upstream trim selected operation bytes target order and receipt changes stale the cached dependency without deleting it', () => {
  for (const mutate of [value => { value.authoring.film.placements[0].sourceIn = .2; }, value => { value.authoring.film.placements[0].sourceOut = .5; },
    value => { value.authoring.film.placements[0].operationId = 'replacement-operation'; }, value => { value.authoring.film.placements[0].sourceRevision = sha(44); },
    value => { value.authoring.film.placements[0].source.promptId = 'replacement-native'; }, value => { value.plan.shots.reverse(); },
    value => { value.plan.shots[1].referenceIds = []; }, value => { value.authoring.referenceReceipts[0].revision = sha(55); },
    value => { value.plan.shots[0].action = 'Changed intended source action'; }, value => { value.story = { logline: 'A different source story' }; },
    value => { value.authoring.requirements = [{ id: 'new-requirement', text: 'New required intent', kind: 'required' }]; },
    value => { value.authoring.derivedReferences[0].reviewIds = []; }, value => { value.authoring.derivedReferences[0].targetShotId = 'another-target'; }]) {
    const { project, snapshot } = fixture(); mutate(project);
    assert.equal(directorDerivedReferenceSnapshotCurrent(project, snapshot), false);
    assert.throws(() => assertDirectorDerivedReferenceSnapshotCurrent(project, snapshot), { statusCode: 409 });
    assert.equal(project.authoring.derivedReferences[0].sourceId, 'edit_cached_frame');
  }
});

test('snapshot and source-receipt dependency substitution is rejected and old unbound derived snapshots are not silently current', () => {
  const { project, snapshot } = fixture();
  assertDirectorDerivedReferenceSnapshotIntegrity(snapshot);
  const changed = structuredClone(snapshot); changed.derivedReferenceDependencies[0].sourceOut = .4;
  assert.throws(() => assertDirectorDerivedReferenceSnapshotIntegrity(changed), { statusCode: 409 });
  const receipt = structuredClone(snapshot); receipt.sourceReceipts[0].dependencyFingerprint = sha(9);
  assert.throws(() => assertDirectorDerivedReferenceSnapshotIntegrity(receipt), { statusCode: 409 });
  const unbound = structuredClone(snapshot); delete unbound.derivedReferenceFingerprint; delete unbound.derivedReferenceDependencies;
  assert.equal(directorDerivedReferenceSnapshotCurrent(project, unbound), false);
});

test('a later exact-basis visual failure invalidates the old pass dependency without erasing its cache or judgment', () => {
  const { project, snapshot } = fixture(), before = structuredClone(project), dependency = snapshot.derivedReferenceDependencies[0];
  let latest = { profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, basisFingerprint: dependency.basisFingerprint,
    items: [{ id: 'visual-integrity', result: 'pass' }, { id: 'intended-action', result: 'pass' }, { id: 'audio-intent', result: 'fail' }] };
  const read = query => { assert.equal(query.placementId, dependency.placementId); assert.equal(query.basisFingerprint, dependency.basisFingerprint); return latest; };
  assert.equal(directorDerivedReferenceReviewsCurrent(project, snapshot, read), true, 'An image-only reference does not require unrelated audio pass.');
  latest = { ...latest, items: latest.items.map(item => item.id === 'visual-integrity' ? { ...item, result: 'fail' } : item) };
  assert.equal(directorDerivedReferenceReviewsCurrent(project, snapshot, read), false);
  latest.items[0].result = 'uncertain'; assert.equal(directorDerivedReferenceReviewsCurrent(project, snapshot, read), false);
  assert.deepEqual(project, before); assert.equal(directorDerivedReferenceReviewsCurrent(project, { derivedReferenceDependencies: [] }), true);
});
