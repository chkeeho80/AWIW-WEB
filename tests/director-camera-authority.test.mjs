import test from 'node:test';
import assert from 'node:assert/strict';
import { directorAutomaticCameraAuthority, directorCameraAuthorityCurrent, directorCameraReviewAuthority,
  normalizeDirectorCameraAuthority } from '../backend/director-camera-authority.mjs';
import { directorPromptProvenance } from '../backend/director-shot-contract.mjs';

const clone = value => structuredClone(value);
function fixture(action = 'The camera pans across the room, revealing dark blue drapes and ornate gold decor. James stands with both hands at his sides.') {
  const event = { id: 'event_001', title: 'The room', description: action, cause: 'The room is quiet.', result: 'James stands in the room.',
    characterIds: ['james'], locationId: 'room', dialogue: [] };
  const range = { eventId: event.id, shotId: 'shot-one', mode: 'temporal-source-coverage', startOffset: 0, endOffset: action.length, sourceText: action };
  const project = { id: 'film', language: 'English', idea: '', script: '', style: 'Cinematic realism.', references: [], comments: [],
    story: { id: 'story', pipeline: 'narrative-first-v1', title: 'The room', synopsis: 'James waits in the room.', bible: 'One man in a navy suit.',
      script: action + '\n\nJames hears a knock.', endingPrompt: 'James opens the door.',
      characters: [{ id: 'james', name: 'James', appearance: 'A man in a navy suit.' }],
      locations: [{ id: 'room', name: 'Room', description: 'An ornate room.' }],
      beats: [clone(event)], storyboard: { generatedEvents: [clone(event)], sourceRanges: [range] } } };
  const shot = { id: 'shot-one', beatId: event.id, title: event.title, action, dialogue: [], sound: { ambience: 'Quiet room tone.', effects: '', music: '' },
    duration: 10, connection: 'cut', locationId: 'room', characterIds: ['james'], startState: 'James stands with both hands at his sides.',
    endState: 'James stands with both hands at his sides.',
    continuity: { groupId: 'room', start: { actors: [{ id: 'james', pose: 'Hands at sides.' }], props: [] },
      end: { actors: [{ id: 'james', pose: 'Hands at sides.' }], props: [] }, transitionReason: '' },
    camera: { shotSize: 'wide', angle: 'eye-level', movement: 'pan-left', focusEntityId: 'james', frameCast: { startIds: ['james'], endIds: ['james'] } },
    prompt: 'Only main action: ' + action, referenceIds: [], sourceId: '' };
  shot.promptProvenance = directorPromptProvenance(action, shot.prompt);
  shot.cameraAuthority = directorAutomaticCameraAuthority(project, shot);
  return { project, shot };
}

test('a current automatic pan refinement exposes the source pan family without weakening other camera or scene facts', () => {
  const { project, shot } = fixture(), before = clone({ project, shot });
  assert.equal(directorCameraAuthorityCurrent(project, shot), true);
  const review = directorCameraReviewAuthority(project, shot);
  assert.equal(review.mode, 'automatic-horizontal-pan');
  assert.deepEqual(review.camera, shot.camera);
  assert.deepEqual(review.movement, { kind: 'horizontal-pan', allowedMovements: ['pan-left', 'pan-right'],
    sourceEvidence: 'The camera pans across the room, revealing dark blue drapes and ornate gold decor.' });
  assert.deepEqual({ project, shot }, before);
  // This data is a movement requirement, never a synthetic approval.
  assert.equal(review.passed, undefined);
  assert.equal(review.camera.frameCast.startIds[0], 'james');
});

test('explicit source direction, inward zoom, compound and spoken camera text remain exact', () => {
  const cases = [
    ['The camera pans left across the room. James waits.', 'pan-left'],
    ['The camera pans right across the room. James waits.', 'pan-right'],
    ['The camera slowly zooms toward James. James waits.', 'slow-push-in'],
    ['The camera pans across the room, then zooms toward James.', 'pan-left'],
    ['James says "The camera pans across the room."', 'pan-left'],
    ['The camera may pan across the room. James waits.', 'pan-left'],
    ['The camera pans across the room and the camera tilts down.', 'pan-left'],
  ];
  for (const [action, movement] of cases) {
    const { project, shot } = fixture(action); shot.camera.movement = movement;
    shot.cameraAuthority = directorAutomaticCameraAuthority(project, shot);
    const review = directorCameraReviewAuthority(project, shot);
    assert.equal(review.mode, 'strict', action);
    assert.deepEqual(review.movement.allowedMovements, [movement]);
  }
});

test('human camera directions, edited events, unverified ranges and whole manual prompts cannot acquire pan-family authority', () => {
  const cases = [
    f => { f.project.idea = 'Use a pan-left throughout.'; },
    f => { f.project.script = 'Camera: pan-right.'; },
    f => { f.project.style = 'Use a fixed camera.'; },
    f => { f.project.references = [{ id: 'ref', label: 'Use a static camera.', description: '' }]; },
    f => { f.project.comments = [{ id: 'note', text: 'Please pan right.', status: 'applied' }]; },
    f => { f.project.story.beats[0].cause += ' Authored revision.'; },
    f => { f.project.story.storyboard.sourceRanges[0].sourceText += ' Authored revision.'; },
    f => { f.project.story.storyboard.sourceRanges[0].mode = 'whole-story-progression'; },
    f => { f.shot.prompt = 'Exact manual shot prompt: camera pans left.'; },
    f => { delete f.shot.promptProvenance; },
  ];
  for (const alter of cases) {
    const f = fixture(); alter(f);
    f.shot.cameraAuthority = directorAutomaticCameraAuthority(f.project, f.shot);
    assert.equal(directorCameraReviewAuthority(f.project, f.shot).mode, 'strict');
  }
  const unknown = fixture(); delete unknown.shot.cameraAuthority;
  assert.equal(directorCameraReviewAuthority(unknown.project, unknown.shot).mode, 'strict');
});

test('exact camera, source and physical contract edits revoke a receipt while JIT pixel assignments preserve it', () => {
  const alterations = [
    f => { f.shot.camera.movement = 'pan-right'; },
    f => { f.shot.camera.shotSize = 'close-up'; },
    f => { f.shot.camera.frameCast.endIds = []; },
    f => { f.shot.continuity.end.actors[0].pose = 'Hands behind his back.'; },
    f => { f.shot.action += ' James leaves.'; },
    f => { f.shot.dialogue = [{ characterId: 'james', text: 'Stay.', delivery: '' }]; },
    f => { f.project.story.script += '\nAn authored extra ending.'; },
    f => { f.project.comments.push({ id: 'note', text: 'Use a left pan.', status: 'pending' }); },
    f => { f.shot.prompt += '\nManual direction.'; },
  ];
  for (const alter of alterations) {
    const f = fixture(); alter(f);
    assert.equal(directorCameraAuthorityCurrent(f.project, f.shot), false);
    assert.equal(directorCameraReviewAuthority(f.project, f.shot).mode, 'strict');
  }
  const f = fixture(); f.shot.sourceId = 'generated-opening'; f.shot.generatedReferenceIds = ['identity', 'room'];
  assert.equal(directorCameraAuthorityCurrent(f.project, f.shot), true);
});

test('normal save preservation uses the stored receipt; only the internal compiler can admit a new receipt', () => {
  const f = fixture(), incoming = clone(f.shot);
  assert.equal(normalizeDirectorCameraAuthority(incoming, incoming, f.project), undefined);
  assert.deepEqual(normalizeDirectorCameraAuthority(incoming, incoming, f.project, { automaticCameraAuthority: true }), incoming.cameraAuthority);
  f.project.plan = { shots: [clone(f.shot)] };
  assert.deepEqual(normalizeDirectorCameraAuthority(incoming, incoming, f.project), incoming.cameraAuthority);
  const edited = clone(incoming); edited.camera.movement = 'pan-right';
  edited.cameraAuthority = directorAutomaticCameraAuthority(f.project, edited);
  assert.equal(normalizeDirectorCameraAuthority(edited, edited, f.project), undefined);
  const forged = clone(incoming); forged.cameraAuthority.movement.allowedMovements.push('slow-push-in');
  assert.equal(normalizeDirectorCameraAuthority(forged, forged, f.project), undefined);
  assert.equal(normalizeDirectorCameraAuthority(forged, forged, f.project, { automaticCameraAuthority: true }), undefined);
});
