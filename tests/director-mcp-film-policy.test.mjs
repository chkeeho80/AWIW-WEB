import test from 'node:test';
import assert from 'node:assert/strict';
import { directorFilmReviewProfile, directorFilmEvidenceSupports, directorFilmBasis, directorFilmLocate, directorFilmRenderFingerprint } from '../backend/director-mcp-film-policy.mjs';

const project = () => ({ story: { title: 'Light' }, plan: { shots: [{ id: 'one', action: 'A figure walks.', characterIds: ['actor'], dialogue: [], sound: {} }] },
  authoring: { requirements: [{ id: 'visible-ending', kind: 'required', text: 'Keep the visible ending.' }], film: { schemaVersion: 1, editVersion: 1, placements: [{ id: 'p0', shotId: 'one', operationId: 'op', sourceIn: 0, sourceOut: 4 }], nextActions: [] } } });
test('the Film profile requires actual audio and exact audiovisual synchronization for visible dialogue', () => {
  const value = project(), shot = value.plan.shots[0]; shot.dialogue = [{ characterId: 'actor', text: 'Hello.' }];
  const profile = directorFilmReviewProfile({ project: value, target: { kind: 'placement' }, shot, range: { start: 0, end: 4 }, measurement: { hasAudio: true } });
  assert.equal(profile.items.find(item => item.id === 'audiovisual-synchrony').modality, 'audiovisual');
  shot.dialogue = []; assert.ok(directorFilmReviewProfile({ project: value, target: { kind: 'placement' }, shot, range: { start: 0, end: 4 }, measurement: { hasAudio: true } }).items.some(item => item.id === 'audio-intent'));
});
test('sampled pictures cannot establish complete temporal or audio evidence and cropped evidence cannot cover a larger target', () => {
  const record = { manifest: { kind: 'frames', range: { start: 0, end: 4 }, fullFrameCoverage: false } };
  assert.equal(directorFilmEvidenceSupports(record, 'pixels', { start: 0, end: 4 }), true);
  assert.equal(directorFilmEvidenceSupports(record, 'temporal', { start: 0, end: 4 }), false);
  record.manifest.kind = 'temporal'; record.manifest.fullFrameCoverage = true;
  assert.equal(directorFilmEvidenceSupports(record, 'temporal', { start: 0, end: 5 }), false);
  assert.equal(directorFilmEvidenceSupports(record, 'audio', { start: 0, end: 4 }), false);
});
test('native generation settings do not erase current-context reuse, while actual criteria and trim changes invalidate a review', () => {
  const value = project(), resolved = { target: { kind: 'placement', placementId: 'p0' }, source: { kind: 'job', promptId: 'p' }, sourceRevision: 'r', range: { start: 0, end: 4 }, shot: value.plan.shots[0] };
  const original = directorFilmBasis(value, resolved); value.recipeId = 'different-model'; value.videoSettings = { seed: 90 };
  assert.equal(directorFilmBasis(value, resolved), original);
  value.plan.shots[0].action = 'A figure turns.'; assert.notEqual(directorFilmBasis(value, resolved), original);
  assert.notEqual(directorFilmBasis(value, { ...resolved, range: { start: 1, end: 4 } }), original);
});
test('whole Film basis covers human requirements and placements, including a new ending requirement', () => {
  const value = project(), before = directorFilmRenderFingerprint(value);
  value.authoring.requirements.push({ id: 'extra', kind: 'required', text: 'A new requirement.' }); assert.notEqual(directorFilmRenderFingerprint(value), before);
  const profile = directorFilmReviewProfile({ project: value, target: { kind: 'render' }, range: { start: 0, end: 4 }, measurement: { hasAudio: false } });
  assert.ok(profile.items.some(item => item.id === 'requirement:extra')); assert.ok(profile.items.every(item => item.blocker));
});
test('feedback locate reports a nominal source clock without inventing retiming or decoded-frame correspondence', () => {
  const delivery = { id: 'delivery', renderOperationId: 'render', measurement: { duration: 1, fps: 24 }, outputOptions: { fps: 24 },
    timeMap: [{ placementId: 'p0', shotId: 'one', candidateOperationId: 'op', sourceRevision: 'r', sourceIn: 2, sourceOut: 3.04, frameStart: 0, frameCount: 24, timelineStart: 0, timelineEnd: 1 }] };
  const result = directorFilmLocate(delivery, .99); assert.equal(result.sourceTime, 2.99);
  assert.equal(result.mappingMethod, 'pinned-output-frame-grid-nominal-source-clock'); assert.equal(result.sourceTimeAccuracy, 'nominal-estimate');
  assert.equal(result.outputFrame.index, 23); assert.ok(result.uncertainty.includes('decoded-source-frame-correspondence-not-recorded'));
  assert.equal(directorFilmLocate(delivery, 1), null);
  const legacy = structuredClone(delivery); delete legacy.outputOptions; delete legacy.measurement.fps;
  const old = directorFilmLocate(legacy, .99); assert.equal(old.sourceTime, 2.99); assert.equal(old.outputFrame, null);
  assert.equal(old.mappingMethod, 'pinned-placement-nominal-source-clock'); assert.ok(old.uncertainty.includes('output-frame-grid-unavailable'));
});
test('locate preserves cut ownership immediately before and at the exact frame boundary and never extrapolates beyond trim or container padding', () => {
  const fps = 24, cut = 22 / fps;
  const first = { placementId: 'p0', shotId: 'one', candidateOperationId: 'op0', sourceRevision: 'r0', sourceIn: 2, sourceOut: 2.9, frameStart: 0, frameCount: 22, timelineStart: 0, timelineEnd: cut };
  const delivery = { id: 'delivery', renderOperationId: 'render', measurement: { duration: 46 / fps, fps }, outputOptions: { fps }, timeMap: [first,
    { placementId: 'p1', shotId: 'two', candidateOperationId: 'op1', sourceRevision: 'r1', sourceIn: 4, sourceOut: 5, frameStart: 22, frameCount: 24, timelineStart: cut, timelineEnd: 46 / fps }] };
  const before = directorFilmLocate(delivery, cut - 5e-8), boundary = directorFilmLocate(delivery, cut);
  assert.equal(before.placementId, 'p0'); assert.equal(before.outputFrame.index, 21); assert.equal(before.sourceTime, null);
  assert.ok(before.nominalSourceFrameRange.start >= 2 && before.nominalSourceFrameRange.end <= 2.9);
  assert.equal(boundary.placementId, 'p1'); assert.equal(boundary.outputFrame.index, 22); assert.equal(boundary.sourceTime, 4);
  const padded = { ...delivery, measurement: { duration: cut + .02, fps }, timeMap: [first] };
  const tail = directorFilmLocate(padded, cut + .01); assert.equal(tail.placementId, null); assert.equal(tail.sourceTime, null);
  assert.equal(tail.mappingMethod, 'outside-pinned-edit-range'); assert.ok(tail.uncertainty.includes('output-time-outside-pinned-edit-range'));
  assert.equal(directorFilmLocate(padded, cut + .02), null);
  for (let frame = 0; frame < 46; frame++) {
    const at = directorFilmLocate(delivery, frame / fps); assert.equal(at.outputFrame.index, frame);
    assert.ok(at.sourceTime === null || at.sourceTime >= at.sourceRange.start && at.sourceTime < at.sourceRange.end);
  }
});
