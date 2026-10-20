import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { timedShotFixture } from './helpers/director-timed-cast-fixture.mjs';
import { directorShotPrompt } from '../backend/director-execution.mjs';
import { directorTimelineCurrent, directorTimelineProvenance, directorTimedDirectionReview, directorStructuredPromptCurrent } from '../backend/director-shot-contract.mjs';
import { directorShotTimelineBoundaries } from '../backend/director-shot-timeline.mjs';
import { directorTakeBoundaryAuthority } from '../backend/director-take-boundary-inspector.mjs';
import { directorTimelineAuthorityDigest } from '../backend/director-plan.mjs';

// Reproduce the former compiler receipt: independently hash both ledgers,
// without asserting their relationship. This is deliberately not new approval.
function oldCompilerReceipt(shot) {
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
  const facts = Object.fromEntries(['beatId', 'duration', 'characterIds', 'locationId', 'connection', 'action', 'dialogue', 'sound', 'camera']
    .filter(key => shot[key] !== undefined).map(key => [key, shot[key]]));
  facts.continuity = Object.fromEntries(['groupId', 'start', 'end', 'cameraSide', 'transitionReason']
    .filter(key => shot.continuity[key] !== undefined).map(key => [key, shot.continuity[key]]));
  return { version: 1, source: 'timed-ai', timelineDigest: hash(shot.timeline), contractDigest: hash(facts), authorityDigest: 'a'.repeat(64) };
}

test('a formerly signed contradictory compiler START or END cannot retain timed authority or mint a replacement receipt', () => {
  const { shot } = timedShotFixture(), before = structuredClone(shot);
  assert.equal(directorTimelineCurrent(shot), true);
  for (const change of [candidate => { candidate.continuity.start.actors[0].position = 'A different compiled starting place.'; },
    candidate => { candidate.continuity.end.actors[0].pose = 'A different compiled ending pose.'; },
    candidate => { candidate.continuity.start.props.push({ id: 'invented', exists: true, location: 'On an unrelated table.', ownerId: '', visibility: 'visible' }); }]) {
    const contradictory = structuredClone(shot); change(contradictory);
    contradictory.timelineProvenance = oldCompilerReceipt(contradictory);
    assert.equal(directorTimelineCurrent(contradictory), false);
    assert.equal(directorTimedDirectionReview(contradictory), undefined);
    assert.throws(() => directorTimelineProvenance(contradictory), /exact compiled START\/END/);
  }
  assert.deepEqual(shot, before);
});

test('exact typed boundary replay preserves inherited cast, Unicode authored facts and moved prop states without semantic approval', () => {
  const { shot } = timedShotFixture(), before = structuredClone(shot);
  const candidate = structuredClone(shot);
  candidate.timeline.opening.actors.james.position = '창가의 정확한 출발 위치 Ω';
  candidate.timeline.opening.props = [{ id: 'token', exists: true, location: '첫 장면의 탁자 Ω', ownerId: '', visibility: 'visible' }];
  candidate.timeline.segments[1].propChanges = { token: { location: '제임스의 오른손 Ω', ownerId: 'james' } };
  candidate.timeline.segments[3].propChanges = { token: { location: '문 옆 선반 Ω', ownerId: '' } };
  const timelineBefore = structuredClone(candidate.timeline), boundaries = directorShotTimelineBoundaries(candidate.timeline);
  assert.deepEqual(boundaries.start.actors.map(actor => actor.id), ['james']);
  assert.deepEqual(boundaries.end.actors.map(actor => actor.id), ['james', 'erik']);
  assert.equal(boundaries.start.actors[0].presence, undefined);
  assert.equal(boundaries.start.actors[0].position, '창가의 정확한 출발 위치 Ω');
  assert.equal(boundaries.start.props[0].location, '첫 장면의 탁자 Ω');
  assert.equal(boundaries.end.props[0].location, '문 옆 선반 Ω'); assert.equal(boundaries.end.props[0].ownerId, '');
  Object.assign(candidate.continuity, boundaries);
  candidate.timelineProvenance = directorTimelineProvenance(candidate);
  assert.equal(directorTimelineCurrent(candidate), true);
  assert.equal(candidate.timeline.semanticApproval, undefined);
  assert.deepEqual(candidate.timeline, timelineBefore); assert.deepEqual(shot, before);
  const invalidDelta = structuredClone(candidate.timeline); invalidDelta.segments[2].propChanges = { unknown: { ownerId: '' } };
  assert.throws(() => directorShotTimelineBoundaries(invalidDelta), /already tracked prop/);
});

test('source-prepared initial staging owns timed authority while generated image attachment does not', () => {
  const { shot, story } = timedShotFixture();
  const project = { language: 'English', story, plan: { shots: [shot] } };
  story.storyboard = { initialStaging: { version: 1, scriptDigest: 'a'.repeat(64), sets: [
    { groupId: shot.continuity.groupId, locationId: shot.locationId, actors: [{ id: 'james',
      presence: 'in-scene', position: 'Room center', facing: 'Front wall', travel: 'Stopped', pose: 'Standing' }] },
  ] } };
  const original = directorTimelineAuthorityDigest(project, shot);
  const imageAttached = structuredClone(project);
  imageAttached.plan.shots[0].generatedReferenceIds = ['material_new_opening'];
  assert.equal(directorTimelineAuthorityDigest(imageAttached, imageAttached.plan.shots[0]), original);
  const changed = structuredClone(project);
  changed.story.storyboard.initialStaging.sets[0].actors[0].position = 'At the doorway';
  assert.notEqual(directorTimelineAuthorityDigest(changed, changed.plan.shots[0]), original);
  assert.equal(story.storyboard.initialStaging.sets[0].actors[0].position, 'Room center');
});

test('the native prompt directs every actor simultaneously by time and preserves exact source speech in order', () => {
  const { shot, story } = timedShotFixture(), before = structuredClone(shot);
  assert.ok(directorTimelineCurrent(shot)); assert.ok(directorStructuredPromptCurrent(shot));
  const prompt = directorShotPrompt(shot, story, true);
  for (const range of ['[0-2s]', '[2-5s]', '[5-8s]', '[8-10s]']) assert.ok(prompt.includes(range));
  assert.ok(prompt.indexOf('Waits beyond the opening door.') < prompt.indexOf('Steps through the doorway'));
  assert.ok(prompt.indexOf('You never came back.') < prompt.indexOf('I had to leave.'));
  assert.equal(prompt.split('You never came back.').length - 1, 1);
  assert.match(prompt, /James: Turns his head toward the entrant/); assert.match(prompt, /Erik at 5s: presence=in-scene/);
  assert.match(prompt, /Camera: close-up/); assert.doesNotMatch(prompt, /In frame at opening and ending/);
  assert.deepEqual(shot, before);
});

test('phase review retains all timed actions and ending camera without treating the opening view as constant', () => {
  const { shot, story } = timedShotFixture();
  const review = directorTimedDirectionReview(shot), authority = directorTakeBoundaryAuthority({ story }, shot);
  assert.equal(review.segments.length, 4); assert.deepEqual(review.segments[1].actors, shot.timeline.segments[1].actors);
  assert.deepEqual(review.segments[1].dialogue, shot.timeline.segments[1].dialogue);
  assert.equal(authority.shot.timedCamera.opening.shotSize, 'medium');
  assert.equal(authority.shot.timedCamera.ending.shotSize, 'close-up');
  assert.deepEqual(authority.boundaryRequirements.castTiming.startIds, ['james']);
  assert.deepEqual(authority.boundaryRequirements.castTiming.endIds, ['james']);
  assert.deepEqual(authority.boundaryRequirements.castTiming.physicalEndIds, ['james', 'erik']);
});

test('native directing and take review retain each exact source event at its assigned time once', () => {
  const { shot, story, input } = timedShotFixture({ sourceCues: true });
  const prompt = directorShotPrompt(shot, story, true), review = directorTimedDirectionReview(shot);
  assert.ok(directorTimelineCurrent(shot));
  assert.deepEqual(review.segments.flatMap(segment => segment.sourceCues), input.sourceCues);
  for (const cue of input.sourceCues) {
    assert.equal(prompt.split(cue.text).length - 1, 1);
    const range = review.segments.find(segment => segment.sourceCues.some(item => item.index === cue.index));
    assert.ok(prompt.indexOf(`[${range.startSeconds}-${range.endSeconds}s]`) < prompt.indexOf(cue.text));
  }
  assert.equal(prompt.split('You never came back.').length - 1, 1);
  assert.equal(prompt.split('I had to leave.').length - 1, 1);
  const changed = structuredClone(shot);
  changed.timeline.segments[1].sourceCues[0].text += ' An invented event.';
  assert.equal(directorTimelineCurrent(changed), false);
});

test('same-window native and review projections retain interleaved screenplay action and speech order', () => {
  const { shot, story, input } = timedShotFixture({ orderedSourceEvents: true });
  const before = structuredClone(shot), prompt = directorShotPrompt(shot, story, true);
  const review = directorTimedDirectionReview(shot);
  const expected = [input.sourceCues[0].text, 'You never came back.', input.sourceCues[1].text, 'I had to leave.'];
  let previous = prompt.indexOf('[2-5s]');
  for (const text of expected) {
    const position = prompt.indexOf(text);
    assert.ok(position > previous, 'Each event keeps its combined written order inside the window.');
    assert.ok(position < prompt.indexOf('[5-8s]'));
    assert.equal(prompt.split(text).length - 1, 1);
    previous = position;
  }
  assert.deepEqual(review.segments[1].sourceSequence, input.sourceSequence);
  assert.deepEqual(review.segments[1].sourceCues, input.sourceCues);
  assert.deepEqual(shot, before);
  const edited = structuredClone(shot);
  edited.timeline.segments[1].sourceSequence.reverse();
  assert.equal(directorTimelineCurrent(edited), false);
  assert.equal(directorTimedDirectionReview(edited), undefined);
});

test('muted audio retains ordered visual source events without leaking their exact speech', () => {
  const { shot, story, input } = timedShotFixture({ orderedSourceEvents: true });
  const prompt = directorShotPrompt(shot, story, false);
  assert.ok(prompt.indexOf(input.sourceCues[0].text) < prompt.indexOf(input.sourceCues[1].text));
  assert.doesNotMatch(prompt, /You never came back\.|I had to leave\./);
});

test('verbatim source-event copies stay in saved AI evidence but do not become repeated native actor events', () => {
  const { shot, story, input } = timedShotFixture({ sourceCues: true, copiedSourcePerformance: true });
  const before = structuredClone(shot), prompt = directorShotPrompt(shot, story, true), review = directorTimedDirectionReview(shot);
  assert.equal(prompt.split(input.sourceCues[0].text).length - 1, 1);
  for (const index of [0, 3]) {
    assert.equal(review.segments[index].actors.james.action, input.sourceCues[0].text);
    assert.deepEqual(review.segments[index].actors.james.sourceCueCopyIndices, [0]);
    assert.deepEqual(review.segments[index].actors.james.endState, shot.timeline.segments[index].actors.james.endState);
  }
  assert.deepEqual(shot, before);
});

test('an explicit timed fade has a black endpoint but retains physical actors and chronological result inspection', () => {
  const { shot, story } = timedShotFixture({ finalBlack: true });
  const authority = directorTakeBoundaryAuthority({ story }, shot);
  assert.equal(authority.shot.timedCamera.ending.endPicture, 'black');
  assert.deepEqual(authority.boundaryRequirements.castTiming.endIds, []);
  assert.deepEqual(authority.boundaryRequirements.castTiming.physicalEndIds, ['james', 'erik']);
  assert.equal(authority.boundaryRequirements.priorResultScope, 'chronological-current-take-review');
  assert.equal(directorTimedDirectionReview(shot).segments[1].actors.erik.action, 'Steps through the doorway and stops facing James.');
});

test('manual edits invalidate automatic timeline authority instead of silently overwriting authored direction', () => {
  const { shot, story } = timedShotFixture();
  for (const mutate of [s => { s.duration = 9; }, s => { s.action = 'A manually changed action.'; }, s => { s.timeline.segments[0].actors.james.action = 'A forged timed action.'; }, s => { s.camera.movement = 'pan-left'; }, s => { s.continuity.end.actors[0].position = 'outside'; }]) {
    const changed = structuredClone(shot); mutate(changed);
    assert.equal(directorTimelineCurrent(changed), false); assert.equal(directorTimedDirectionReview(changed), undefined);
  }
  const manual = { ...structuredClone(shot), prompt: 'An exact manually authored prompt with its own timing.' };
  assert.equal(directorShotPrompt(manual, story, true), manual.prompt);
  assert.equal(directorTimelineCurrent(shot, { authorityDigest: 'b'.repeat(64) }), false);
});
