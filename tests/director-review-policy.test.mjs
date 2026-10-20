import test from 'node:test';
import assert from 'node:assert/strict';
import { directorCameraReviewPolicy } from '../backend/director-review-policy.mjs';
import { directorGeneratedStoryInputAuthorityDigest, directorGeneratedStoryScriptDigest, directorStoryFingerprint } from '../backend/director-story.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';
import { directorTimelineProvenance, directorStructuredShotPrompt, directorPromptProvenance } from '../backend/director-shot-contract.mjs';
import { directorAutomaticCameraAuthority } from '../backend/director-camera-authority.mjs';
import { normalizeDirectorShotTimeline } from '../backend/director-shot-timeline.mjs';
import { timedShotFixture } from './helpers/director-timed-cast-fixture.mjs';

const clone = value => structuredClone(value);
function fixture(editAuthority = () => {}) {
  const f = timedShotFixture({ sourceCues: true }), { story, shot, input, raw } = f;
  input.sourcePassage = input.sourceAction;
  shot.timeline = normalizeDirectorShotTimeline(raw, input).timeline;
  Object.assign(story, { status: 'confirmed', pipeline: 'narrative-first-v1', script: input.sourceAction,
    title: 'The meeting', synopsis: 'Two men meet in one room.', bible: 'Keep the same two men and room.', endingPrompt: 'The two men wait.',
    beats: [{ id: shot.beatId, description: shot.action, characterIds: shot.characterIds, locationId: shot.locationId, dialogue: shot.dialogue }] });
  story.storyboard = { generatedEvents: clone(story.beats), sourceRanges: [{ eventId: shot.beatId, shotId: shot.id,
    mode: 'temporal-source-coverage', startOffset: 0, endOffset: story.script.length, sourceText: story.script }] };
  const project = { id: 'film', language: 'English', spokenLanguage: 'English', targetSeconds: 10,
    idea: '', script: '', style: 'Cinematic realism.', references: [], comments: [], story };
  editAuthority(project);
  story.generatedSource = { version: 1, scriptDigest: directorGeneratedStoryScriptDigest(story.script),
    inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(project) };
  story.fingerprint = directorStoryFingerprint(story);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  shot.prompt = directorStructuredShotPrompt(shot, story, { audioEnabled: true });
  shot.promptProvenance = directorPromptProvenance('', shot.prompt);
  shot.cameraAuthority = directorAutomaticCameraAuthority(project, shot);
  project.plan = { storyId: story.id, storyFingerprint: story.fingerprint, shots: [shot] };
  return { project, shot };
}

test('only a current automatic story, exact timed source and server shot receipts make camera fidelity advisory', () => {
  const f = fixture(), before = clone(f), result = directorCameraReviewPolicy(f.project, f.shot);
  assert.deepEqual(result, { version: 1, camera: 'advisory', reason: 'current-automatic-camera-preference' });
  assert.deepEqual(f, before);assert.deepEqual(Object.keys(result), ['version', 'camera', 'reason']);
  assert.equal(result.cast, undefined);assert.equal(result.physicalContinuity, undefined);assert.equal(result.passed, undefined);
});

test('an absent spoken-language field and effective English retain identical server authority across verification projection', () => {
  const f = fixture(project => { delete project.spokenLanguage; });
  assert.equal(directorCameraReviewPolicy(f.project, f.shot).camera, 'advisory');
  const verification = { ...clone(f.project), spokenLanguage: 'English' };
  assert.equal(directorCameraReviewPolicy(verification, verification.plan.shots[0]).camera, 'advisory');
  verification.spokenLanguage = 'Korean';
  assert.equal(directorCameraReviewPolicy(verification, verification.plan.shots[0]).camera, 'required');
});

test('English and Korean human camera instructions stay required even with fresh automatic receipts', () => {
  const inputs = [
    p => { p.idea = 'Use a pan-left as Erik enters.'; },
    p => { p.script = 'The camera zooms into James.'; },
    p => { p.style = 'Use a fixed camera.'; },
    p => { p.references = [{ id: 'portrait', sourceId: 'image', label: 'High-angle shot', description: '' }]; },
    p => { p.references = [{ id: 'portrait', sourceId: 'image', label: 'Portrait', description: 'Keep a close-up of James.' }]; },
    p => { p.comments = [{ id: 'note', status: 'applied', text: 'Use an orbit.' }]; },
    p => { p.idea = '카메라를 왼쪽으로 이동하세요.'; },
    p => { p.script = '마지막에는 얼굴을 클로즈업한다.'; },
    p => { p.style = '고정 샷으로 촬영.'; },
    p => { p.references = [{ id: 'portrait', sourceId: 'image', label: '인물', description: '하이 앵글 구도를 유지.' }]; },
    p => { p.comments = [{ id: 'note', status: 'pending', text: '천천히 줌 인으로.' }]; },
  ];
  for (const input of inputs) { const f = fixture(input);assert.deepEqual(directorCameraReviewPolicy(f.project, f.shot),
    { version: 1, camera: 'required', reason: 'human-camera-direction' }); }
});

test('missing, old, edited and malformed story source authority defaults to required', () => {
  const edits = [
    f => { delete f.project.story.generatedSource; },
    f => { f.project.story.generatedSource.version = 0; },
    f => { f.project.story.generatedSource.scriptDigest = '0'.repeat(64); },
    f => { f.project.story.generatedSource.inputAuthorityDigest = '0'.repeat(64); },
    f => { f.project.story.script += ' James walks away.'; },
    f => { f.project.idea = 'Erik gives James a letter.'; },
    f => { f.project.spokenLanguage = 'Korean'; },
    f => { f.project.story.status = 'draft'; },
    f => { f.project.story.pipeline = 'manual'; },
  ];
  for (const edit of edits) { const f = fixture();edit(f);assert.equal(directorCameraReviewPolicy(f.project, f.shot).camera, 'required'); }
  for (const [project, shot] of [[null, null], [{}, {}], [{ references: {} }, {}]])
    assert.equal(directorCameraReviewPolicy(project, shot).camera, 'required');
});

test('manual camera, prompt, timeline, source allocation and scene-state edits revoke advisory without changing history', () => {
  const edits = [
    f => { f.shot.camera.movement = 'orbit'; },
    f => { f.shot.camera.angle = 'overhead'; },
    f => { f.shot.camera.frameCast.startIds = []; },
    f => { f.shot.prompt += '\nUse my chosen camera.'; },
    f => { delete f.shot.promptProvenance; },
    f => { delete f.shot.cameraAuthority; },
    f => { delete f.shot.timelineProvenance; },
    f => { f.shot.timeline.segments[0].camera.movement = 'orbit'; },
    f => { f.shot.continuity.start.actors[0].pose = 'Seated with hands behind his back.'; },
    f => { f.project.story.storyboard.sourceRanges[0].sourceText += ' Other source.'; },
    f => { f.project.story.beats[0].description += ' A human-edited event.'; },
    f => { f.project.plan.storyFingerprint = 'another-story'; },
    f => { f.project.plan.shots = []; },
  ];
  for (const edit of edits) { const f = fixture();edit(f);const before = clone(f);
    assert.equal(directorCameraReviewPolicy(f.project, f.shot).camera, 'required');assert.deepEqual(f, before); }
});

test('JIT opening and reference image assignments retain current camera policy while unknown copied receipts do not', () => {
  const f = fixture();f.shot.sourceId = 'generated-opening';f.shot.generatedReferenceIds = ['same-cast', 'same-room'];
  assert.equal(directorCameraReviewPolicy(f.project, f.shot).camera, 'advisory');
  const incoming = clone(f.shot);incoming.id = 'unknown-shot';
  assert.equal(directorCameraReviewPolicy(f.project, incoming).camera, 'required');
  incoming.id = f.shot.id;incoming.cameraAuthority = { ...incoming.cameraAuthority, source: 'client-forged' };
  assert.equal(directorCameraReviewPolicy(f.project, incoming).camera, 'required');
});

test('a fresh timeline hash alone cannot establish exact screenplay allocation or literal timed source ownership', () => {
  const edits = [
    f => { f.project.story.storyboard.sourceRanges[0].sourceText = 'An unrelated source passage.'; },
    f => { f.project.story.storyboard.sourceRanges[0].mode = 'whole-story-progression'; },
    f => { delete f.shot.timeline.sourceCues; },
    f => { f.shot.timeline.sourceCues[0].text = 'A newly invented action.'; },
  ];
  for (const edit of edits) {
    const f = fixture();edit(f);
    f.shot.timelineProvenance = directorTimelineProvenance(f.shot, { authorityDigest: directorTimelineAuthorityDigest(f.project, f.shot) });
    f.shot.cameraAuthority = directorAutomaticCameraAuthority(f.project, f.shot);
    assert.equal(directorCameraReviewPolicy(f.project, f.shot).camera, 'required');
  }
});
