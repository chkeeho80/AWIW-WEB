import test from 'node:test';
import assert from 'node:assert/strict';
import { directorSemanticVerificationFingerprint, directorShotVerificationFingerprint } from '../backend/director-verification-context.mjs';
import { directorContinuityStateDigest, directorStructuredShotPrompt, directorPromptProvenance } from '../backend/director-shot-contract.mjs';

function context() {
  const value = { id: 'film', environmentId: 'owner', verificationMode: 'per-shot-v1', idea: 'Preserve the authored story.',
    story: { id: 'story', status: 'confirmed', script: 'Mara carries the same note to the door.' },
    plan: { shots: ['first', 'second'].map((id, index) => ({ id, connection: 'cut', characterIds: ['mara'], locationId: index ? 'door' : 'room',
      sourceId: index ? '' : 'opening-first', generatedReferenceIds: index ? ['character-mara', 'location-door'] : ['character-mara', 'location-room', 'opening-first'],
      startState: 'Mara holds one note.', action: 'Mara walks left.', endState: 'Mara arrives at the door.' })) },
    materials: { artifacts: [{ id: 'character-mara', kind: 'character', entityId: 'mara', sourceId: 'identity', sourceHash: 'identity-bytes', fingerprint: 'canonical-one' },
      { id: 'location-room', kind: 'location', entityId: 'room', sourceId: 'room-pixels' },
      { id: 'opening-first', kind: 'opening', shotId: 'first', sourceId: 'opening-first', sourceHash: 'opening-bytes' }] },
    automaticMaterialInputs: { artifactIds: ['character-mara', 'location-room', 'location-door', 'opening-first'], openingSources: { first: ['opening-first'], second: [] } } };
  return value;
}

test('adding later unused materials preserves first-shot approval while inspecting the complete current material context', () => {
  const old = context(), later = structuredClone(old), prior = directorShotVerificationFingerprint(old, 'first');
  later.materials.artifacts.push({ id: 'location-door', kind: 'location', entityId: 'door', sourceId: 'door-pixels' }, { id: 'opening-second', kind: 'opening', shotId: 'second', sourceId: 'second-pixels' });
  later.automaticMaterialInputs.artifactIds.push('opening-second'); later.automaticMaterialInputs.openingSources.second.push('second-pixels');
  later.plan.shots[1].sourceId = 'second-pixels'; later.plan.shots[1].generatedReferenceIds.push('opening-second');
  assert.equal(directorSemanticVerificationFingerprint(old), directorSemanticVerificationFingerprint(later));
  assert.equal(directorShotVerificationFingerprint(later, 'first'), prior);
  assert.notEqual(directorShotVerificationFingerprint(later, 'second'), directorShotVerificationFingerprint(old, 'second'));
  assert.equal(later.materials.artifacts.length, 5, 'Only the fingerprint projection is scoped; real QA retains all current artifacts.');
});

test('every used canonical/opening byte receipt changes its corresponding approval, and missing sources cannot reuse approval', () => {
  const original = context();
  for (const id of ['character-mara', 'location-room', 'opening-first']) {
    const changed = structuredClone(original); changed.materials.artifacts.find(item => item.id === id).sourceHash = 'changed-full-byte-hash';
    assert.notEqual(directorShotVerificationFingerprint(changed, 'first'), directorShotVerificationFingerprint(original, 'first'), id);
  }
  const missing = structuredClone(original); missing.materials.artifacts = missing.materials.artifacts.filter(item => item.id !== 'opening-first');
  assert.notEqual(directorShotVerificationFingerprint(missing, 'first'), directorShotVerificationFingerprint(original, 'first'));
  assert.equal(directorShotVerificationFingerprint(original, 'unknown'), null);
});

test('human instructions, complete plan states and manual source assignments remain semantic authority', () => {
  const original = context(), baseline = directorSemanticVerificationFingerprint(original);
  for (const mutate of [p => { p.idea += ' No music.'; }, p => { p.story.script += ' Keep the note.'; }, p => { p.plan.shots[0].endState = 'The note remains held.'; },
    p => { p.plan.shots[0].sourceId = 'manual-source'; }, p => { p.plan.shots[0].generatedReferenceIds.push('manual-reference'); }]) {
    const changed = structuredClone(original); mutate(changed); assert.notEqual(directorSemanticVerificationFingerprint(changed), baseline);
  }
});

test('only a structured same-location automatic continuation omits its unused planned still from approval inputs', () => {
  const original = context(); original.plan.shots[1].locationId = 'room'; original.plan.shots[1].connection = 'continue';
  for (const shot of original.plan.shots) {
    shot.continuity = { groupId: 'room-world', cameraSide: 'south', start: { actors: [], props: [] }, end: { actors: [], props: [] }, transitionReason: '' };
    shot.continuity.stateDigest = directorContinuityStateDigest(shot); shot.prompt = directorStructuredShotPrompt(shot, original.story); shot.promptProvenance = directorPromptProvenance('', shot.prompt);
  }
  const added = structuredClone(original); added.materials.artifacts.push({ id: 'opening-second', kind: 'opening', shotId: 'second', sourceId: 'unused-still' });
  assert.equal(directorShotVerificationFingerprint(added, 'second'), directorShotVerificationFingerprint(original, 'second'));
  for (const mutate of [p => { p.plan.shots[1].connection = 'cut'; }, p => { p.plan.shots[1].locationId = 'door'; }, p => { p.plan.shots[1].prompt += ' <Reference authored>'; }]) {
    const missing = structuredClone(original), present = structuredClone(added); mutate(missing); mutate(present);
    assert.notEqual(directorShotVerificationFingerprint(present, 'second'), directorShotVerificationFingerprint(missing, 'second'));
  }
});
