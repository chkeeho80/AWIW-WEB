import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIRECTOR_COMPACT_PRODUCT_VERSION, directorCompactProductPlan, directorCompactDirectionCurrent, directorCompactPlanCurrent,
  normalizeDirectorCompactDirectionEnvelope, normalizeDirectorCompactPlanMetadata,
  directorCompactShotPrompt, directorCompactOpeningPrompt,
} from '../backend/director-compact-projection.mjs';
import { directorCompactEvidenceFacts, directorCompactPlanProjection, normalizeDirectorCompactSemanticReview }
  from '../backend/director-compact-plan.mjs';
import { normalizeDirectorCompactFilmDirection } from '../backend/director-compact-film-direction.mjs';

function fixture({ human = false, noCast = false, dialogue = false } = {}) {
  const animal = human ? { id: 'traveler', name: 'Mina', appearance: 'A traveler in a blue coat.' }
    : { id: 'corgi', name: 'Snowy', appearance: 'A Corgi wearing a red winter coat.' };
  const location = { id: 'forest', name: 'Forest', description: 'A snowy forest with a path leading to a village.' };
  const project = { id: 'director_test', idea: '', script: '', style: '', targetSeconds: 12, language: 'English', spokenLanguage: 'Korean',
    recipeId: 'minimax-h3-ref2va', references: noCast ? [] : [{ id: 'reference_one', sourceId: 'saved_image', label: 'Portrait', role: 'auto', description: '' }],
    referenceAnalysis: noCast ? [] : [{ referenceId: 'reference_one', sourceId: 'saved_image', sha256: 'a'.repeat(64) }],
    story: { id: 'story_test', fingerprint: 'b'.repeat(64), title: noCast ? 'The Morning Lake' : 'A Winter Journey',
      synopsis: noCast ? 'The wind moves the mist, revealing a lake.' : 'A traveler finds a sled and goes home.',
      bible: noCast ? 'A lake and shifting morning mist.' : 'One identity and one red wooden sled.',
      script: noCast ? 'Wind passes over the lake. The mist clears and reveals the shore.' : 'A traveler finds a sled, climbs onto it and rides to the village.',
      endingPrompt: noCast ? 'The shore is visible in the clear morning light.' : 'The traveler reaches the village.',
      characters: noCast ? [] : [{ ...animal, imagePrompt: 'A neutral identity portrait.', referenceIds: ['reference_one'] }],
      locations: [{ ...location, imagePrompt: 'One unoccupied forest.', referenceIds: [] }],
      beats: [{ id: 'whole_story', title: 'The complete story', description: 'The full story.', characterIds: noCast ? [] : [animal.id], locationId: location.id }] } };
  const states = noCast ? ['Mist covers the lake.', 'Wind has moved the mist toward the shore.', 'The shore is visible in morning light.']
    : ['The traveler stands beside the red sled.', 'The traveler is seated on the sled.', 'The traveler has reached the village.'];
  const boundaries = Object.fromEntries(states.map((state, index) => ['boundary_' + index, { id: 'boundary_' + index, state }]));
  const shots = [0, 1].map(index => ({ id: 'shot_' + index, title: index ? 'Arrival' : 'Opening', duration: 6,
    transition: index ? 'cut' : 'opening', storyEvent: noCast ? index ? 'Mist clears from the shore.' : 'Wind moves the mist.'
      : index ? 'The traveler rides to the village.' : 'The traveler climbs onto the sled.',
    change: index ? 'The journey reaches its result.' : 'The initial situation changes.',
    connection: index ? 'A side view follows the completed beginning into the next event.' : 'A wide view shows the current starting situation.',
    startState: states[index], endState: states[index + 1], startBoundaryId: 'boundary_' + index, endBoundaryId: 'boundary_' + (index + 1),
    castIds: noCast ? [] : [animal.id], locationId: location.id, referenceIds: noCast ? [] : ['reference_one'],
    direction: { shotId: 'shot_' + index, fulfilledEvent: index ? 'The destination is reached.' : 'The first event is completed.', resultingState: states[index + 1],
      segments: [{ start: 0, end: 3, visual: index ? 'The current movement continues toward its destination.' : 'The current subject begins this event.',
        camera: 'A wide view follows the visible change.', sound: 'Soft wind.',
        dialogue: dialogue && index === 0 ? [{ speakerId: animal.id, text: '집에 가자! “같이.”', delivery: 'Warmly.' }] : [] },
      { start: 3, end: 6, visual: index ? 'The destination is reached and movement ends.' : 'The event reaches the planned new situation.',
        camera: 'The view settles on the completed action.', sound: '', dialogue: [] }] } }));
  const result = { status: 'complete', flow: DIRECTOR_COMPACT_PRODUCT_VERSION, plan: { version: DIRECTOR_COMPACT_PRODUCT_VERSION,
    filmTreatment: 'Natural winter light and one coherent visual style.', audioTreatment: 'A continuous gentle instrumental underscore.', boundaries, shots },
    review: { storyCoverage: 'covered', endingCoverage: 'covered', authoredDirections: 'preserved', summary: 'The written sequence is coherent.', findings: [] } };
  return { project, result };
}

test('product adapter maps actual transitions separately from entry prose and preserves exact writing', () => {
  const { project, result } = fixture(), before = structuredClone({ project, result });
  const plan = directorCompactProductPlan(result, project);
  assert.deepEqual(plan.shots.map(shot => shot.connection), ['cut', 'cut']);
  assert.equal(plan.shots[1].compactDirection.entryInstruction, result.plan.shots[1].connection);
  assert.equal(plan.shots[0].beatId, project.story.beats[0].id);
  assert.equal(plan.shots[0].endState, plan.shots[1].startState);
  assert.deepEqual(plan.shots[0].compactDirection.direction, result.plan.shots[0].direction);
  assert.ok(plan.shots.every(shot => directorCompactDirectionCurrent(shot, project)));
  assert.ok(directorCompactPlanCurrent(plan, project));
  assert.deepEqual({ project, result }, before);
  assert.equal(plan.review, undefined); assert.equal(plan.planSemanticReview, undefined);
  assert.equal(plan.shots[0].timeline, undefined); assert.equal(plan.shots[0].continuity, undefined);
  assert.equal(plan.shots[0].promptProvenance, undefined); assert.equal(plan.shots[0].timelineProvenance, undefined);
  assert.equal(plan.compactPlan.review.advisory, true);
  assert.equal(plan.compactPlan.review.semanticApproval, false); assert.equal(plan.compactPlan.review.pixelApproval, false);
});

test('blank input with no cast supports environment events without invented actors or body states', () => {
  const { project, result } = fixture({ noCast: true });
  const plan = directorCompactProductPlan(result, project), prompt = directorCompactShotPrompt(project, plan.shots[0]);
  assert.deepEqual(plan.shots[0].characterIds, []);
  assert.match(prompt, /Wind moves the mist/); assert.doesNotMatch(prompt, /Actor|physical pose|body|count/i);
  assert.ok(directorCompactDirectionCurrent(plan.shots[0], project));
});

test('animal metadata remains its actual animal description without inferred typed anatomy', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project);
  assert.equal(plan.shots[0].characterIds[0], 'corgi');
  assert.equal(plan.shots[0].continuity, undefined);
  assert.ok(directorCompactOpeningPrompt(project, plan.shots[0]));
});

test('explicit continue is preserved while a same-place cut remains a cut', () => {
  const { project, result } = fixture(); result.plan.shots[1].transition = 'continue';
  const plan = directorCompactProductPlan(result, project);
  assert.equal(plan.shots[1].connection, 'continue');
  const other = fixture(); assert.equal(directorCompactProductPlan(other.result, other.project).shots[1].connection, 'cut');
});

test('native rendering includes every time window once and exact dialogue in its selected language', () => {
  const { project, result } = fixture({ human: true, dialogue: true });
  const plan = directorCompactProductPlan(result, project), prompt = directorCompactShotPrompt(project, plan.shots[0]);
  assert.equal(prompt.match(/From 0 to 3 seconds:/g)?.length, 1);
  assert.equal(prompt.match(/From 3 to 6 seconds:/g)?.length, 1);
  assert.equal(prompt.match(/집에 가자!/g)?.length, 1);
  assert.ok(prompt.includes('<d>[Korean] 집에 가자! “같이.”</d>'));
  assert.deepEqual(plan.shots[0].dialogue, [{ characterId: 'traveler', text: '집에 가자! “같이.”', delivery: 'Warmly.' }]);
  const silent = directorCompactShotPrompt(project, plan.shots[0], { audioEnabled: false });
  assert.doesNotMatch(silent, /집에 가자|Sound:|Whole-film audio/);
  const noSpeech = directorCompactShotPrompt(project, plan.shots[0], { noSpeech: true });
  assert.doesNotMatch(noSpeech, /집에 가자/); assert.match(noSpeech, /Sound: Soft wind/);
});

test('generic engines preserve exact words using quoted speech instead of H3 tags', () => {
  const { project, result } = fixture({ human: true, dialogue: true }); project.recipeId = 'ltx23';
  const plan = directorCompactProductPlan(result, project), prompt = directorCompactShotPrompt(project, plan.shots[0]);
  assert.ok(prompt.includes(JSON.stringify('집에 가자! “같이.”'))); assert.doesNotMatch(prompt, /<d>/);
});

test('opening rendering uses the shared start and entry, not the later action or all clip cast as a visible quota', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project);
  const prompt = directorCompactOpeningPrompt(project, plan.shots[0]);
  assert.ok(prompt.includes(result.plan.shots[0].startState));
  assert.ok(prompt.includes(result.plan.shots[0].connection));
  assert.ok(!prompt.includes(result.plan.shots[0].storyEvent));
  assert.ok(!prompt.includes(result.plan.shots[0].endState));
  assert.doesNotMatch(prompt, /EXACT.*COUNT|From 0 to|The event reaches/);
});

test('matching autosave and reopening preserves server binding without granting a client a new one', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project);
  const previousShot = structuredClone(plan.shots[0]), next = JSON.parse(JSON.stringify(previousShot));
  next.compactDirection = normalizeDirectorCompactDirectionEnvelope(next.compactDirection, next, project, { previousShot });
  assert.ok(directorCompactDirectionCurrent(next, project));
  assert.deepEqual(normalizeDirectorCompactPlanMetadata(plan.compactPlan, plan, project, { previousPlan: plan }), plan.compactPlan);
  assert.throws(() => normalizeDirectorCompactDirectionEnvelope(next.compactDirection, next, project), /client cannot issue/i);
  assert.throws(() => normalizeDirectorCompactPlanMetadata(plan.compactPlan, plan, project), /client cannot issue/i);
  assert.ok(normalizeDirectorCompactDirectionEnvelope(next.compactDirection, next, project, { serverIssued: true }));
});

test('human prompt edits keep their literal text and stale source receipt without automatic override', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project), previousShot = plan.shots[0];
  const edited = structuredClone(previousShot); edited.prompt = 'Use my exact framing. 카메라를 오른쪽으로 옮겨.';
  edited.compactDirection = normalizeDirectorCompactDirectionEnvelope(edited.compactDirection, edited, project, { previousShot });
  assert.equal(directorCompactDirectionCurrent(edited, project), false);
  assert.equal(directorCompactShotPrompt(project, edited), null); assert.equal(directorCompactOpeningPrompt(project, edited), null);
  assert.equal(edited.prompt, 'Use my exact framing. 카메라를 오른쪽으로 옮겨.');
  assert.deepEqual(edited.compactDirection, previousShot.compactDirection);
});

test('normalizer domain whitespace trimming preserves raw writing while prompt whitespace remains an exact edit', () => {
  const { project, result } = fixture();
  for (const boundary of Object.values(result.plan.boundaries)) boundary.state = `  ${boundary.state}\n`;
  for (const proposed of result.plan.shots) {
    proposed.startState = result.plan.boundaries[proposed.startBoundaryId].state;
    proposed.endState = result.plan.boundaries[proposed.endBoundaryId].state;
    proposed.storyEvent = `\n ${proposed.storyEvent}  `;
  }
  const plan = directorCompactProductPlan(result, project), saved = structuredClone(plan);
  for (const shot of saved.shots) for (const key of ['startState', 'action', 'endState']) shot[key] = shot[key].trim();
  assert.ok(directorCompactPlanCurrent(saved, project));
  assert.equal(saved.shots[0].compactDirection.startState, result.plan.shots[0].startState);
  assert.equal(saved.shots[0].compactDirection.assignedEvent, result.plan.shots[0].storyEvent);
  assert.equal(saved.compactPlan.boundaries.boundary_1.state, result.plan.boundaries.boundary_1.state);
  saved.shots[0].prompt += ' ';
  assert.equal(directorCompactDirectionCurrent(saved.shots[0], project), false);
  assert.equal(directorCompactShotPrompt(project, saved.shots[0]), null);
});

test('direction, boundary and shot creative edits invalidate their source binding', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project);
  for (const mutate of [shot => { shot.action = 'A new event.'; }, shot => { shot.compactDirection.direction.segments[0].visual = 'A different action.'; },
    shot => { shot.compactDirection.entryInstruction = 'A new framing.'; }, shot => { shot.compactDirection.endState = 'Another endpoint.'; }]) {
    const shot = structuredClone(plan.shots[0]); mutate(shot); assert.equal(directorCompactDirectionCurrent(shot, project), false);
  }
  const tampered = structuredClone(plan.shots[0].compactDirection); tampered.direction.segments[0].visual = 'Different prose.';
  assert.throws(() => normalizeDirectorCompactDirectionEnvelope(tampered, plan.shots[0], project, { previousShot: plan.shots[0] }), /cannot issue or replace/);
});

test('story script, identity appearance, place and style changes invalidate directions', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project);
  for (const mutate of [p => { p.story.script += ' A new ending.'; }, p => { p.story.characters[0].appearance = 'A different identity.'; },
    p => { p.story.locations[0].description = 'A different location.'; }, p => { p.style = 'An authored new style.'; }]) {
    const edited = structuredClone(project); mutate(edited); assert.equal(directorCompactDirectionCurrent(plan.shots[0], edited), false);
  }
});

test('material image prompts and generated resource attachment do not revoke unchanged creative directions', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project);
  project.story.characters[0].imagePrompt = 'Prepared identity input.';
  project.story.characters[0].referenceIds.push('generated_identity');
  project.story.locations[0].imagePrompt = 'Prepared empty set input.';
  project.story.fingerprint = 'c'.repeat(64); plan.storyFingerprint = project.story.fingerprint;
  plan.shots[0].sourceId = 'generated_opening'; plan.shots[0].generatedReferenceIds = ['generated_identity'];
  assert.ok(directorCompactDirectionCurrent(plan.shots[0], project)); assert.ok(directorCompactPlanCurrent(plan, project));
});

test('written actual result stays distinct from intended result without coercion or invented approval', () => {
  const { project, result } = fixture(); result.plan.shots[0].direction.resultingState = 'The traveler has only approached the sled.';
  result.review.findings = [{ severity: 'uncertainty', explanation: 'The written boarding result remains unclear.' }];
  const plan = directorCompactProductPlan(result, project);
  assert.equal(plan.shots[0].endState, 'The traveler is seated on the sled.');
  assert.equal(plan.shots[0].compactDirection.direction.resultingState, 'The traveler has only approached the sled.');
  const prompt = directorCompactShotPrompt(project, plan.shots[0]);
  assert.match(prompt, /Written reached state: The traveler has only approached/);
  assert.match(prompt, /Intended shared result: The traveler is seated/);
  assert.equal(plan.compactPlan.review.semanticApproval, false);
});

test('missing assessment is explicitly unavailable and never converted to a passing review', () => {
  const { project, result } = fixture(); result.review = null;
  const plan = directorCompactProductPlan(result, project);
  assert.equal(plan.compactPlan.review.status, 'unavailable'); assert.equal(plan.compactPlan.review.assessment, null);
  assert.equal(plan.compactPlan.review.semanticApproval, false); assert.ok(directorCompactPlanCurrent(plan, project));
});

test('factId review retains exact resolved source evidence without changing the plain timed direction contract', () => {
  const { project, result } = fixture();
  result.review = { storyCoverage: 'partial', endingCoverage: 'unclear', authoredDirections: 'preserved',
    evidenceCodec: 'app-evidence-facts-v1', summary: 'The actual timed result may differ from the planned result.',
    findings: [{ kind: 'boundary', severity: 'uncertainty', shotId: 'shot_0', leftFactId: 'fact_001', rightFactId: 'fact_002',
      explanation: 'These actual source passages need comparison.', repair: { target: 'none', instruction: '' },
      leftEvidence: { id: 'fact_001', scope: 'plan', shotId: 'shot_0', sourcePath: 'authoritativePlan.boundaries.boundary_1.state',
        quote: result.plan.boundaries.boundary_1.state },
      rightEvidence: { id: 'fact_002', scope: 'direction', shotId: 'shot_0', sourcePath: 'writtenDirections[0].segments[1].visual',
        quote: result.plan.shots[0].direction.segments[1].visual } }] };
  const plan = directorCompactProductPlan(result, project);
  assert.deepEqual(plan.compactPlan.review.assessment, result.review);
  assert.deepEqual(plan.shots[0].compactDirection.direction, result.plan.shots[0].direction);
  assert.ok(directorCompactShotPrompt(project, plan.shots[0]).includes(result.plan.shots[0].direction.segments[1].visual));
  assert.ok(directorCompactPlanCurrent(plan, project));
  assert.equal(plan.planSemanticReview, undefined); assert.equal(plan.compactPlan.review.semanticApproval, false);
});

test('actual joint direction and factId review exports adapt without schema or timed-text mismatch', () => {
  const { project, result } = fixture({ human: true, dialogue: true });
  const allocation = { targetSeconds: project.targetSeconds, shotCount: result.plan.shots.length,
    slots: result.plan.shots.map(({ id, duration }) => ({ id, duration })), boundaryIds: Object.keys(result.plan.boundaries) };
  const board = { filmTreatment: result.plan.filmTreatment, audioTreatment: result.plan.audioTreatment,
    boundaries: structuredClone(result.plan.boundaries), clips: Object.fromEntries(result.plan.shots.map(shot => [shot.id, {
      id: shot.id, duration: shot.duration, title: shot.title, assignedEvent: shot.storyEvent, intendedChange: shot.change,
      transition: shot.transition, entryInstruction: shot.connection, startBoundaryId: shot.startBoundaryId, endBoundaryId: shot.endBoundaryId,
      castIds: shot.castIds, locationId: shot.locationId, referenceIds: shot.referenceIds,
    }])) };
  const rawJoint = { directions: Object.fromEntries(result.plan.shots.map(shot => [shot.id, {
    ...structuredClone(shot.direction), segments: Object.fromEntries(shot.direction.segments.map(({ start, end, ...content }, index) => [
      `segment_${String(index + 1).padStart(2, '0')}`, content,
    ]).reverse()),
  }])) };
  const originalRawJoint = structuredClone(rawJoint);
  const joint = normalizeDirectorCompactFilmDirection(rawJoint, project, project.story, board, allocation);
  const directions = allocation.slots.map(slot => joint.directions[slot.id]);
  assert.deepEqual(rawJoint, originalRawJoint);
  assert.deepEqual(directions[0].segments.map(({ start, end }) => ({ start, end })), [{ start: 0, end: 3 }, { start: 3, end: 6 }]);
  assert.deepEqual(directions[0], result.plan.shots[0].direction);
  const evidence = directorCompactEvidenceFacts(project, project.story, board, allocation, directions);
  const planned = evidence.facts.find(fact => fact.scope === 'plan' && fact.sourcePath.endsWith('boundary_1.state'));
  const written = evidence.facts.find(fact => fact.scope === 'direction' && fact.sourcePath.endsWith('[0].segments[1].visual'));
  const review = normalizeDirectorCompactSemanticReview({ storyCoverage: 'covered', endingCoverage: 'covered', authoredDirections: 'preserved',
    summary: 'The completed writing remains available for independent semantic assessment.',
    findings: [{ kind: 'boundary', severity: 'uncertainty', shotId: 'shot_0', leftFactId: planned.id, rightFactId: written.id,
      explanation: 'A reviewer compares the reached written action to the intended boundary.', repair: { target: 'none', instruction: '' } }] },
  project.story, board, allocation, directions, project);
  const projected = directorCompactPlanProjection(board, allocation, directions, review);
  const plan = directorCompactProductPlan({ status: 'complete', flow: DIRECTOR_COMPACT_PRODUCT_VERSION, plan: projected, review }, project);
  assert.ok(directorCompactPlanCurrent(plan, project));
  assert.deepEqual(plan.shots[0].compactDirection.direction, joint.directions.shot_0);
  assert.deepEqual(plan.compactPlan.review.assessment.findings[0].leftEvidence, planned);
  assert.deepEqual(plan.compactPlan.review.assessment.findings[0].rightEvidence, written);
  assert.ok(directorCompactShotPrompt(project, plan.shots[0]).includes('<d>[Korean] 집에 가자! “같이.”</d>'));
});

test('unavailable semantic review leaves a valid written plan and its timed instructions available', () => {
  const { project, result } = fixture(); result.review = null;
  result.reviewDiagnostics = [{ stage: 'whole-plan-review', status: 'unavailable',
    error: { code: 'ai-context-too-large', message: 'The semantic assessment did not fit.' } }];
  result.writtenSemanticAssessment = { status: 'unavailable', evidenceGrounded: false, mediaVerified: false };
  const plan = directorCompactProductPlan(result, project);
  assert.ok(directorCompactPlanCurrent(plan, project));
  assert.equal(plan.compactPlan.review.status, 'unavailable'); assert.equal(plan.compactPlan.review.assessment, null);
  assert.equal(plan.planSemanticReview, undefined); assert.equal(plan.review, undefined);
  assert.ok(directorCompactShotPrompt(project, plan.shots[0]));
  assert.ok(directorCompactOpeningPrompt(project, plan.shots[0]));
});

test('assembled paged output retains the existing structural ceiling of 96 clips and 1440 seconds', () => {
  const { project, result } = fixture({ noCast: true }); project.targetSeconds = 1440;
  const template = result.plan.shots[0];
  result.plan.boundaries = Object.fromEntries(Array.from({ length: 97 }, (_, index) => [
    'boundary_' + index, { id: 'boundary_' + index, state: `The environment has reached stage ${index}.` },
  ]));
  result.plan.shots = Array.from({ length: 96 }, (_, index) => {
    const shot = structuredClone(template), start = result.plan.boundaries['boundary_' + index], end = result.plan.boundaries['boundary_' + (index + 1)];
    return { ...shot, id: 'shot_' + index, title: `Stage ${index + 1}`, duration: 15, transition: index ? 'cut' : 'opening',
      storyEvent: `The environment advances from stage ${index} to stage ${index + 1}.`,
      startBoundaryId: start.id, endBoundaryId: end.id, startState: start.state, endState: end.state,
      direction: { ...shot.direction, shotId: 'shot_' + index, resultingState: end.state,
        segments: [{ ...shot.direction.segments[0], start: 0, end: 7.5 }, { ...shot.direction.segments[1], start: 7.5, end: 15 }] } };
  });
  const plan = directorCompactProductPlan(result, project);
  assert.equal(plan.shots.length, 96); assert.equal(plan.shots.reduce((total, shot) => total + shot.duration, 0), 1440);
  assert.equal(plan.shots[95].compactDirection.endBoundaryId, 'boundary_96');
  assert.ok(directorCompactPlanCurrent(plan, project));
  result.plan.shots.push(structuredClone(result.plan.shots[95]));
  assert.throws(() => directorCompactProductPlan(result, project), /completed written compact Plan/);
});

test('structural admission rejects unknown IDs, gaps, bad durations and broken shared boundaries', () => {
  for (const mutate of [r => { r.plan.shots[0].castIds = ['unknown']; }, r => { r.plan.shots[0].locationId = 'unknown'; },
    r => { r.plan.shots[0].referenceIds = ['unknown']; }, r => { r.plan.shots[0].duration = 30; },
    r => { r.plan.shots[0].direction.segments[1].start = 4; }, r => { r.plan.shots[0].direction.shotId = 'other'; },
    r => { r.plan.shots[1].startBoundaryId = 'boundary_0'; }, r => { r.plan.shots[0].startState = 'An invented replacement.'; }]) {
    const { project, result } = fixture(); mutate(result); assert.throws(() => directorCompactProductPlan(result, project), { code: 'director_compact_projection_invalid' });
  }
  const { project, result } = fixture(); project.targetSeconds = 13;
  assert.throws(() => directorCompactProductPlan(result, project), /complete requested film duration/);
});

test('oversized text and partial results cannot enter the product Plan', () => {
  const { project, result } = fixture(); result.plan.shots[0].direction.segments[0].visual = 'x'.repeat(551);
  assert.throws(() => directorCompactProductPlan(result, project), /bounded timed visible/);
  const other = fixture(); other.result.status = 'failed';
  assert.throws(() => directorCompactProductPlan(other.result, other.project), /completed written compact Plan/);
});

test('final ending context does not add another chronological event and Plan metadata tampering is detected', () => {
  const { project, result } = fixture(), plan = directorCompactProductPlan(result, project);
  const prompt = directorCompactShotPrompt(project, plan.shots[1], { finalOutcome: project.story.endingPrompt });
  assert.match(prompt, /context, not an extra event after this clip/);
  plan.compactPlan.review.semanticApproval = true;
  assert.equal(directorCompactPlanCurrent(plan, project), false);
  assert.throws(() => normalizeDirectorCompactPlanMetadata(plan.compactPlan, plan, project, { serverIssued: true }), /advisory assessment only/);
});
